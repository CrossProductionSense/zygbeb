// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace QBitEngineLive;

/// <summary>Minimal loopback HTTP/1.1 JSON server used by QBit Engine.</summary>
internal sealed class HttpApi
{
    private readonly int _port;
    private readonly FeedController _ctl;
    private readonly TcpListener _listener;
    private volatile bool _stop;

    public HttpApi(int port, FeedController ctl)
    {
        _port = port;
        _ctl = ctl;
        _listener = new TcpListener(IPAddress.Loopback, port);
    }

    public void Run()
    {
        try
        {
            _listener.Start();
        }
        catch (Exception e)
        {
            Log.Line($"HTTP bind 127.0.0.1:{_port} failed: {e.Message}");
            return;
        }
        Log.Line($"bridge HTTP listening on http://127.0.0.1:{_port}/");
        while (!_stop)
        {
            TcpClient client;
            try
            {
                client = _listener.AcceptTcpClient();
            }
            catch
            {
                if (_stop) break;
                continue;
            }
            _ = Task.Run(() => Handle(client));
        }
    }

    public void Stop()
    {
        _stop = true;
        try { _listener.Stop(); } catch { }
    }

    private void Handle(TcpClient client)
    {
        try
        {
            using (client)
            {
                client.ReceiveTimeout = 5000;
                client.SendTimeout = 5000;
                using var stream = client.GetStream();
                var req = ReadRequest(stream);
                if (req is null) return;
                var (method, path, query, body) = req.Value;
                var (status, json) = Route(method, path, query, body);
                WriteResponse(stream, status, json);
                if (path == "/shutdown" && status == 200)
                {
                    _ = Task.Run(async () =>
                    {
                        await Task.Delay(150);
                        Environment.Exit(0);
                    });
                }
            }
        }
        catch (Exception e)
        {
            Log.Line("http handler: " + e.Message);
        }
    }

    private (int status, string json) Route(string method, string path, Dictionary<string, string> query, string body)
    {
        if (method == "GET")
        {
            switch (path)
            {
                case "/health":
                    return (200, JsonSerializer.Serialize(new Dictionary<string, object?> { ["ok"] = true, ["version"] = FeedController.Version }));
                case "/status":
                    return (200, JsonSerializer.Serialize(_ctl.Status()));
                case "/bars":
                {
                    query.TryGetValue("symbol", out var symbol);
                    query.TryGetValue("tf", out var tf);
                    query.TryGetValue("range", out var range);
                    int? minutes = null;
                    if (query.TryGetValue("minutes", out var m) && int.TryParse(m, out var mv)) minutes = mv;
                    return (200, JsonSerializer.Serialize(_ctl.Bars(symbol, tf, range, minutes)));
                }
                case "/trades":
                {
                    query.TryGetValue("symbol", out var symbol);
                    query.TryGetValue("tf", out var tf);
                    query.TryGetValue("range", out var range);
                    int? minutes = null;
                    if (query.TryGetValue("minutes", out var m) && int.TryParse(m, out var mv)) minutes = mv;
                    long min = 10, max = 0;
                    double sd = 0;
                    if (query.TryGetValue("min", out var mins) && long.TryParse(mins, out var minv)) min = minv;
                    if (query.TryGetValue("max", out var maxs) && long.TryParse(maxs, out var maxv)) max = maxv;
                    if (query.TryGetValue("sd", out var sds) && double.TryParse(sds, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var sdv)) sd = sdv;
                    query.TryGetValue("sd_window", out var sdw);
                    return (200, JsonSerializer.Serialize(_ctl.Trades(symbol, tf, range, minutes, min, max, sd, sdw ?? "session")));
                }
                case "/book":
                {
                    query.TryGetValue("symbol", out var symbol);
                    return (200, JsonSerializer.Serialize(_ctl.Book(symbol)));
                }
                case "/catalog":
                {
                    return (200, JsonSerializer.Serialize(new Dictionary<string, object?>
                    {
                        ["ok"] = true,
                        ["systems"] = ServerCatalog.Catalog(),
                        ["symbols"] = SymbolCatalog.Json(),
                    }));
                }
                case "/quote":
                {
                    query.TryGetValue("symbol", out var symbol);
                    return (200, JsonSerializer.Serialize(_ctl.Quote(symbol)));
                }
                case "/options/status":
                    return (200, JsonSerializer.Serialize(OptionsFeed.Status()));
                case "/options/heatmap":
                    return (200, JsonSerializer.Serialize(OptionsFeed.Heatmap(query)));
                default:
                    return (404, ErrorJson("Not found"));
            }
        }
        if (method == "POST")
        {
            switch (path)
            {
                case "/login":
                    return Login(body);
                case "/logout":
                    return (200, JsonSerializer.Serialize(_ctl.Disconnect()));
                case "/shutdown":
                    return (200, JsonSerializer.Serialize(new Dictionary<string, object?> { ["ok"] = true, ["message"] = "Bridge is shutting down." }));
                default:
                    return (404, ErrorJson("Not found"));
            }
        }
        return (405, ErrorJson("Method not allowed"));
    }

    private (int status, string json) Login(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            string? Str(string name) => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            var user = Str("user") ?? "";
            var pass = Str("pass") ?? "";
            var system = Str("system");
            var gateway = Str("gateway");
            var exchange = Str("exchange");
            string? symbols = null;
            if (root.TryGetProperty("symbols", out var s))
            {
                if (s.ValueKind == JsonValueKind.String) symbols = s.GetString();
                else if (s.ValueKind == JsonValueKind.Array)
                    symbols = string.Join(",", s.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()));
            }
            var result = _ctl.SubmitLogin(user, pass, system, gateway, symbols, exchange);
            return (200, JsonSerializer.Serialize(result));
        }
        catch (JsonException)
        {
            return (400, ErrorJson("Invalid JSON body."));
        }
        catch (Exception e)
        {
            return (500, ErrorJson(e.Message));
        }
    }

    private static string ErrorJson(string message) => JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["ok"] = false,
        ["error"] = message,
        ["message"] = message,
    });

    private static void WriteResponse(NetworkStream stream, int status, string json)
    {
        var reason = status switch
        {
            200 => "OK",
            400 => "Bad Request",
            404 => "Not Found",
            405 => "Method Not Allowed",
            _ => "Error",
        };
        var bytes = Encoding.UTF8.GetBytes(json);
        var head = $"HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {bytes.Length}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n";
        var hb = Encoding.ASCII.GetBytes(head);
        stream.Write(hb, 0, hb.Length);
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }

    private (string method, string path, Dictionary<string, string> query, string body)? ReadRequest(NetworkStream s)
    {
        var buf = new List<byte>(4096);
        var one = new byte[1];
        var headerEnd = -1;
        while (buf.Count < 16384)
        {
            var n = s.Read(one, 0, 1);
            if (n <= 0) return null;
            buf.Add(one[0]);
            if (buf.Count >= 4 && buf[^4] == (byte)'\r' && buf[^3] == (byte)'\n' && buf[^2] == (byte)'\r' && buf[^1] == (byte)'\n')
            {
                headerEnd = buf.Count;
                break;
            }
        }
        if (headerEnd < 0) return null;
        var head = Encoding.ASCII.GetString(buf.ToArray(), 0, headerEnd);
        var lines = head.Split("\r\n");
        var parts = lines[0].Split(' ');
        if (parts.Length < 2) return null;
        var method = parts[0].ToUpperInvariant();
        var target = parts[1];
        var path = target;
        var queryStr = "";
        var q = target.IndexOf('?');
        if (q >= 0)
        {
            path = target[..q];
            queryStr = target[(q + 1)..];
        }
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 1; i < lines.Length; i++)
        {
            var c = lines[i].IndexOf(':');
            if (c > 0) headers[lines[i][..c].Trim()] = lines[i][(c + 1)..].Trim();
        }
        // Browser clients use the Rust panel. Only local, non-browser requests reach this API.
        if (headers.GetValueOrDefault("Host") != $"127.0.0.1:{_port}" ||
            headers.ContainsKey("Origin") || headers.ContainsKey("Sec-Fetch-Site") ||
            headers.ContainsKey("Transfer-Encoding") ||
            (method == "POST" && (headers.GetValueOrDefault("X-Qbit") != "local" ||
              !(headers.GetValueOrDefault("Content-Type") ?? "").StartsWith("application/json", StringComparison.OrdinalIgnoreCase))))
            return null;
        var len = 0;
        if (headers.TryGetValue("Content-Length", out var cl)) int.TryParse(cl, out len);
        if (len < 0 || len > 65536) return null;
        var body = new byte[len];
        var read = 0;
        while (read < len)
        {
            var n = s.Read(body, read, len - read);
            if (n <= 0) break;
            read += n;
        }
        if (read != len) return null;
        var query = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var pair in queryStr.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var kv = pair.Split('=', 2);
            query[Uri.UnescapeDataString(kv[0])] = kv.Length > 1 ? Uri.UnescapeDataString(kv[1].Replace('+', ' ')) : "";
        }
        return (method, path, query, Encoding.UTF8.GetString(body, 0, read));
    }
}
