// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;

namespace QBitEngineLive;

/// <summary>
/// Read-only client for the open SPX options exposure feed
/// (options-data.orderflowtrading.net). Fetches gzip+msgpack chunks, verifies
/// their sha256 and converts the per-strike standing exposure into frames that
/// the engine / browser can render as a heatmap and overlay on live ES.
/// </summary>
internal static class OptionsFeed
{
    public const string BaseUrl = "https://options-data.orderflowtrading.net";
    private const int MaxChunkCache = 180;

    private sealed class Chunk
    {
        public string Url = "";
        public string Sha = "";
        public long Size;
        public long FromMs;
        public long ToMs;
    }

    private sealed class Manifest
    {
        public string Session = "";
        public string ManifestUrl = "";
        public long Rev;
        public long PublishedAtMs;
        public long CompleteThroughMs;
        public long FetchedAtMs;
        public Dictionary<string, List<Chunk>> Streams = new();
    }

    private sealed class StrikeFrame
    {
        public long T;
        public double Spot;
        public float[] Strikes = Array.Empty<float>();
        public float[] Net = Array.Empty<float>();
    }

    private static readonly (string Key, string Label, string Greek, string Class, string Metric)[] ExposureDefs =
    {
        ("gamma", "Gamma — dealers", "gex", "mm", "GEX"),
        ("vanna", "Vanna — dealers", "vex", "mm", "VEX"),
        ("charm", "Charm — dealers", "cex", "mm", "CEX"),
        ("delta", "Delta — dealers", "dex", "mm", "DEX"),
        ("dex-retail", "Delta — retail", "dex", "nonprocust", "DEX"),
        ("dex-pros", "Delta — pros", "dex", "procust", "DEX"),
        ("dex-firms", "Delta — firms", "dex", "firm", "DEX"),
        ("dex-brokers", "Delta — brokers", "dex", "broker", "DEX"),
        ("dex-all", "Delta — all customers", "dex", "allcustomers", "DEX"),
    };

    private static readonly (string Key, string Label)[] BucketDefs =
    {
        ("all", "All expirations"),
        ("0dte", "0DTE (today)"),
        ("next_expiry", "Next expiration"),
        ("0_7dte", "0–7 DTE"),
        ("this_week", "This week"),
        ("week_rest", "Rest of week"),
        ("opex", "OPEX (monthly)"),
        ("eom", "End of month"),
        ("expiry_2", "2nd expiration"),
        ("expiry_3", "3rd expiration"),
        ("expiry_4", "4th expiration"),
    };

    private static readonly HttpClient Http = CreateHttp();
    private static readonly object Gate = new();
    private static readonly Dictionary<string, Manifest> Manifests = new();
    private static readonly Dictionary<string, List<StrikeFrame>> Chunks = new();
    private static readonly LinkedList<string> ChunkOrder = new();
    private static Manifest? _live;
    private static long _liveAt;
    private static List<(string Session, long Rev)>? _sessions;
    private static long _sessionsAt;

    private static HttpClient CreateHttp()
    {
        var handler = new SocketsHttpHandler
        {
            ConnectCallback = async (ctx, ct) =>
            {
                var addrs = await Dns.GetHostAddressesAsync(ctx.DnsEndPoint.Host, ct).ConfigureAwait(false);
                Exception? last = null;
                foreach (var addr in addrs)
                {
                    if (addr.AddressFamily != AddressFamily.InterNetwork) continue;
                    var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                    try
                    {
                        await socket.ConnectAsync(addr, ctx.DnsEndPoint.Port, ct).ConfigureAwait(false);
                        return new NetworkStream(socket, ownsSocket: true);
                    }
                    catch (Exception e)
                    {
                        last = e;
                        socket.Dispose();
                    }
                }
                throw last ?? new HttpRequestException("Could not resolve " + ctx.DnsEndPoint.Host + " over IPv4.");
            },
            PooledConnectionLifetime = TimeSpan.FromMinutes(3),
        };
        var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(45) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("QBitEngine/0.6");
        http.DefaultRequestHeaders.Accept.ParseAdd("application/json, */*");
        return http;
    }

    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private static Dictionary<string, object?> Error(Exception e) => new()
    {
        ["ok"] = false,
        ["available"] = false,
        ["error"] = e.Message,
        ["message"] = e.Message,
    };

    private static string Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    private static long Long(JsonElement e, string name)
    {
        if (!e.TryGetProperty(name, out var v)) return 0;
        if (v.ValueKind != JsonValueKind.Number) return 0;
        if (v.TryGetInt64(out var n)) return n;
        return v.TryGetDouble(out var d) ? (long)d : 0;
    }

    private static Manifest ParseManifest(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) throw new InvalidDataException("Options manifest is not an object.");
        var m = new Manifest
        {
            Session = Str(root, "session"),
            ManifestUrl = Str(root, "manifestUrl"),
            Rev = Long(root, "rev"),
            PublishedAtMs = Long(root, "publishedAtUnixMs"),
            CompleteThroughMs = Long(root, "completeThroughUnixMs"),
            FetchedAtMs = Now(),
        };
        if (root.TryGetProperty("streams", out var streams) && streams.ValueKind == JsonValueKind.Object)
        {
            foreach (var p in streams.EnumerateObject())
            {
                var list = new List<Chunk>();
                if (p.Value.TryGetProperty("chunks", out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var c in arr.EnumerateArray())
                    {
                        var ch = new Chunk
                        {
                            Url = Str(c, "url"),
                            Sha = Str(c, "sha256"),
                            Size = Long(c, "size"),
                            FromMs = Long(c, "fromUnixMs"),
                            ToMs = Long(c, "toUnixMs"),
                        };
                        if (ch.Url.Length > 0) list.Add(ch);
                    }
                }
                list.Sort((a, b) => a.FromMs.CompareTo(b.FromMs));
                m.Streams[p.Name] = list;
            }
        }
        if (m.Session.Length == 0)
        {
            var s = Str(root, "session");
            if (s.Length == 0) throw new InvalidDataException("Options manifest has no session.");
            m.Session = s;
        }
        return m;
    }

    private static Manifest GetLive()
    {
        lock (Gate)
        {
            if (_live != null && Now() - _liveAt < 4000) return _live;
        }
        var text = Http.GetStringAsync(BaseUrl + "/v1/tickers/SPX/live").GetAwaiter().GetResult();
        using var doc = JsonDocument.Parse(text);
        var m = ParseManifest(doc.RootElement);
        m.FetchedAtMs = Now();
        lock (Gate)
        {
            _live = m;
            _liveAt = Now();
        }
        return m;
    }

    private static Manifest GetManifest(string session, long rev, string? manifestUrl = null, long fallbackCompleteThrough = 0)
    {
        var key = session + "|" + rev.ToString(CultureInfo.InvariantCulture);
        lock (Gate)
        {
            if (Manifests.TryGetValue(key, out var hit)) return hit;
        }
        var path = string.IsNullOrWhiteSpace(manifestUrl) ? $"/v1/tickers/SPX/sessions/{session}/{rev}" : manifestUrl;
        var text = Http.GetStringAsync(BaseUrl + path).GetAwaiter().GetResult();
        using var doc = JsonDocument.Parse(text);
        var m = ParseManifest(doc.RootElement);
        if (m.Session.Length == 0) m.Session = session;
        if (m.Rev == 0) m.Rev = rev;
        if (m.CompleteThroughMs == 0) m.CompleteThroughMs = fallbackCompleteThrough;
        m.FetchedAtMs = Now();
        lock (Gate)
        {
            Manifests[key] = m;
            if (Manifests.Count > 40)
            {
                var oldest = Manifests.OrderBy(kv => kv.Value.FetchedAtMs).First().Key;
                if (oldest != key) Manifests.Remove(oldest);
            }
        }
        return m;
    }

    private static List<(string Session, long Rev)> GetSessions()
    {
        lock (Gate)
        {
            if (_sessions != null && Now() - _sessionsAt < 60_000) return _sessions;
        }
        var text = Http.GetStringAsync(BaseUrl + "/v1/tickers/SPX/sessions").GetAwaiter().GetResult();
        using var doc = JsonDocument.Parse(text);
        var list = new List<(string, long)>();
        if (doc.RootElement.ValueKind == JsonValueKind.Array)
        {
            foreach (var e in doc.RootElement.EnumerateArray())
            {
                var s = Str(e, "session");
                if (s.Length > 0) list.Add((s, Long(e, "rev")));
            }
        }
        lock (Gate)
        {
            _sessions = list;
            _sessionsAt = Now();
        }
        return list;
    }

    private static (string Key, string Label, string Greek, string Class, string Metric) ResolveExposure(string key)
    {
        var k = key.Trim().ToLowerInvariant();
        foreach (var def in ExposureDefs)
        {
            if (def.Key == k) return def;
        }
        return k switch
        {
            "gex" or "gammadealers" or "gamma-dealers" => ExposureDefs[0],
            "vex" or "vannadealers" or "vanna-dealers" => ExposureDefs[1],
            "cex" or "charmdealers" or "charm-dealers" => ExposureDefs[2],
            "dex" or "deltadealers" or "delta-dealers" => ExposureDefs[3],
            "retail" or "dexretail" => ExposureDefs[4],
            "pros" or "dexpros" => ExposureDefs[5],
            "firms" or "dexfirms" => ExposureDefs[6],
            "brokers" or "dexbrokers" => ExposureDefs[7],
            "allcustomers" or "all-customers" => ExposureDefs[8],
            _ => throw new ArgumentException("Unknown exposure '" + key + "'."),
        };
    }

    private static string BucketLabel(string key)
    {
        foreach (var b in BucketDefs)
        {
            if (b.Key == key) return b.Label;
        }
        throw new ArgumentException("Unknown expiration bucket '" + key + "'.");
    }

    private static float[] ToFloats(object? o)
    {
        if (o is not List<object?> list) return Array.Empty<float>();
        var a = new float[list.Count];
        for (var i = 0; i < list.Count; i++) a[i] = (float)ToDouble(list[i]);
        return a;
    }

    private static double ToDouble(object? o) => o switch
    {
        long v => v,
        int v => v,
        double v => v,
        float v => v,
        _ => 0,
    };

    private static long ToLong(object? o) => o switch
    {
        long v => v,
        int v => v,
        double v => (long)v,
        float v => (long)v,
        _ => 0,
    };

    private static List<StrikeFrame> ExtractStrikeFrames(object? root)
    {
        if (root is not List<object?> env || env.Count < 7)
            throw new InvalidDataException("Unexpected options chunk envelope.");
        if (env[6] is not List<object?> rawFrames)
            throw new InvalidDataException("Options chunk has no frames list.");
        var list = new List<StrikeFrame>(rawFrames.Count);
        foreach (var item in rawFrames)
        {
            if (item is not List<object?> f || f.Count < 6) continue;
            var strikes = ToFloats(f[3]);
            var calls = ToFloats(f[4]);
            var puts = ToFloats(f[5]);
            if (strikes.Length == 0) continue;
            var n = Math.Min(strikes.Length, Math.Min(calls.Length, puts.Length));
            var net = new float[n];
            for (var i = 0; i < n; i++) net[i] = MathF.Round(calls[i] + puts[i], 4);
            list.Add(new StrikeFrame
            {
                T = ToLong(f[1]),
                Spot = ToDouble(f[2]),
                Strikes = strikes.Length == n ? strikes : strikes[..n],
                Net = net,
            });
        }
        return list;
    }

    private static List<StrikeFrame> GetChunkFrames(Chunk c)
    {
        lock (Gate)
        {
            if (Chunks.TryGetValue(c.Url, out var hit)) return hit;
        }
        var raw = Http.GetByteArrayAsync(BaseUrl + c.Url).GetAwaiter().GetResult();
        if (c.Size > 0 && raw.Length != c.Size)
            throw new InvalidDataException($"Options chunk size mismatch for {c.Url}.");
        if (c.Sha.Length > 0)
        {
            var hex = Convert.ToHexString(SHA256.HashData(raw)).ToLowerInvariant();
            if (!string.Equals(hex, c.Sha, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException($"Options chunk checksum mismatch for {c.Url}.");
        }
        using var ms = new MemoryStream(raw);
        using var gz = new GZipStream(ms, CompressionMode.Decompress);
        using var outMs = new MemoryStream();
        gz.CopyTo(outMs);
        var frames = ExtractStrikeFrames(MsgPack.Parse(outMs.ToArray()));
        lock (Gate)
        {
            Chunks[c.Url] = frames;
            ChunkOrder.AddLast(c.Url);
            while (ChunkOrder.Count > MaxChunkCache)
            {
                var old = ChunkOrder.First!.Value;
                ChunkOrder.RemoveFirst();
                Chunks.Remove(old);
            }
        }
        return frames;
    }

    private static List<StrikeFrame> GetFrames(List<Chunk> chunks, long since)
    {
        var frames = new List<StrikeFrame>();
        var seen = new HashSet<long>();
        foreach (var c in chunks)
        {
            if (since > 0 && c.ToMs <= since) continue;
            foreach (var f in GetChunkFrames(c))
            {
                if (f.T > since && seen.Add(f.T)) frames.Add(f);
            }
        }
        frames.Sort((a, b) => a.T.CompareTo(b.T));
        return frames;
    }

    private static bool SameAxis(float[] a, float[] b)
    {
        if (a.Length != b.Length) return false;
        for (var i = 0; i < a.Length; i++)
        {
            if (MathF.Abs(a[i] - b[i]) > 0.001f) return false;
        }
        return true;
    }

    public static Dictionary<string, object?> Status()
    {
        try
        {
            var live = GetLive();
            var manifest = GetManifest(live.Session, live.Rev, live.ManifestUrl, live.CompleteThroughMs);
            var sessions = GetSessions();
            var streams = manifest.Streams.Keys.OrderBy(x => x, StringComparer.Ordinal).ToList();
            var exposureList = ExposureDefs.Select(d => new Dictionary<string, object?>
            {
                ["key"] = d.Key,
                ["label"] = d.Label,
                ["greek"] = d.Greek,
                ["class"] = d.Class,
                ["metric"] = d.Metric,
            }).ToList();
            var bucketList = BucketDefs.Select(b => new Dictionary<string, object?>
            {
                ["key"] = b.Key,
                ["label"] = b.Label,
            }).ToList();
            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["available"] = true,
                ["base"] = BaseUrl,
                ["session"] = manifest.Session,
                ["rev"] = manifest.Rev,
                ["publishedAt"] = live.PublishedAtMs,
                ["completeThrough"] = manifest.CompleteThroughMs > 0 ? manifest.CompleteThroughMs : live.CompleteThroughMs,
                ["sessionCount"] = sessions.Count,
                ["firstSession"] = sessions.Count > 0 ? sessions[0].Session : null,
                ["lastSession"] = sessions.Count > 0 ? sessions[^1].Session : null,
                ["sessions"] = sessions.Select(x => new Dictionary<string, object?>
                {
                    ["session"] = x.Session,
                    ["rev"] = x.Rev,
                }).ToList(),
                ["streams"] = streams,
                ["exposures"] = exposureList,
                ["buckets"] = bucketList,
                ["serverTime"] = Now(),
            };
        }
        catch (Exception e)
        {
            return Error(e);
        }
    }

    public static Dictionary<string, object?> Heatmap(Dictionary<string, string> q)
    {
        try
        {
            var exposureKey = q.TryGetValue("exposure", out var ex) && ex.Length > 0 ? ex : "gamma";
            var def = ResolveExposure(exposureKey);
            var bucket = q.TryGetValue("bucket", out var b) && b.Length > 0 ? b.Trim().ToLowerInvariant() : "0dte";
            var bucketLabel = BucketLabel(bucket);

            long since = 0;
            if (q.TryGetValue("since", out var sinceStr))
                long.TryParse(sinceStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out since);
            long rev = 0;
            if (q.TryGetValue("rev", out var revStr))
                long.TryParse(revStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out rev);
            var date = q.TryGetValue("date", out var d) ? d.Trim() : "";

            Manifest manifest;
            if (date.Length > 0)
            {
                if (rev <= 0)
                {
                    var sessions = GetSessions();
                    var hit = sessions.FirstOrDefault(x => x.Session == date);
                    if (hit.Session == null) throw new ArgumentException("Unknown options session '" + date + "'.");
                    rev = hit.Rev;
                }
                manifest = GetManifest(date, rev);
            }
            else
            {
                var live = GetLive();
                manifest = GetManifest(live.Session, live.Rev, live.ManifestUrl, live.CompleteThroughMs);
            }

            List<StrikeFrame> frames;
            string stream;
            if (def.Class == "allcustomers")
            {
                var a = manifest.Streams.TryGetValue($"strikes.{def.Greek}.procust.{bucket}", out var ca) ? ca : null;
                var b2 = manifest.Streams.TryGetValue($"strikes.{def.Greek}.nonprocust.{bucket}", out var cb) ? cb : null;
                if (a == null && b2 == null)
                    throw new ArgumentException($"Stream strikes.{def.Greek}.cust.{bucket} is not published for session {manifest.Session}.");
                var fa = a != null ? GetFrames(a, since) : new List<StrikeFrame>();
                var fb = b2 != null ? GetFrames(b2, since) : new List<StrikeFrame>();
                var byT = new Dictionary<long, StrikeFrame>();
                foreach (var f in fa)
                    byT[f.T] = new StrikeFrame { T = f.T, Spot = f.Spot, Strikes = f.Strikes, Net = (float[])f.Net.Clone() };
                foreach (var f in fb)
                {
                    if (byT.TryGetValue(f.T, out var hit) && SameAxis(hit.Strikes, f.Strikes))
                    {
                        for (var i = 0; i < hit.Net.Length; i++) hit.Net[i] = MathF.Round(hit.Net[i] + f.Net[i], 4);
                    }
                    else
                    {
                        byT[f.T] = new StrikeFrame { T = f.T, Spot = f.Spot, Strikes = f.Strikes, Net = (float[])f.Net.Clone() };
                    }
                }
                frames = byT.Values.OrderBy(x => x.T).ToList();
                stream = $"strikes.{def.Greek}.procust+nonprocust.{bucket}";
            }
            else
            {
                stream = $"strikes.{def.Greek}.{def.Class}.{bucket}";
                if (!manifest.Streams.TryGetValue(stream, out var chunks))
                    throw new ArgumentException($"Stream {stream} is not published for session {manifest.Session}.");
                frames = GetFrames(chunks, since);
            }

            bool axisConstant = frames.Count > 0;
            var axis = frames.Count > 0 ? frames[0].Strikes : Array.Empty<float>();
            if (axisConstant)
            {
                foreach (var f in frames)
                {
                    if (!SameAxis(axis, f.Strikes)) { axisConstant = false; break; }
                }
            }

            var frameOut = new List<Dictionary<string, object?>>(frames.Count);
            foreach (var f in frames)
            {
                var fd = new Dictionary<string, object?>
                {
                    ["t"] = f.T,
                    ["spot"] = Math.Round(f.Spot, 4),
                    ["net"] = f.Net,
                };
                if (!axisConstant) fd["s"] = f.Strikes;
                frameOut.Add(fd);
            }

            var resp = new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["available"] = true,
                ["session"] = manifest.Session,
                ["rev"] = manifest.Rev,
                ["stream"] = stream,
                ["exposure"] = def.Key,
                ["label"] = def.Label,
                ["greek"] = def.Greek,
                ["class"] = def.Class,
                ["metric"] = def.Metric,
                ["bucket"] = bucket,
                ["bucketLabel"] = bucketLabel,
                ["completeThrough"] = manifest.CompleteThroughMs,
                ["axisConstant"] = axisConstant,
                ["frameCount"] = frames.Count,
                ["frames"] = frameOut,
                ["serverTime"] = Now(),
                ["historical"] = date.Length > 0,
            };
            if (axisConstant && axis.Length > 0) resp["strikes"] = axis;
            return resp;
        }
        catch (Exception e)
        {
            return Error(e);
        }
    }
}
