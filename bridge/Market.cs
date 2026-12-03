// free signals: https://194-242-56-10.sslip.io/m/gh
using System.Globalization;

namespace QBitEngineLive;

internal static class Et
{
    public static readonly TimeZoneInfo Tz = TimeZoneInfo.FindSystemTimeZoneById("Eastern Standard Time");

    public static DateTime Now() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, Tz);

    public static long ToEpoch(DateTime local)
    {
        var utc = TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), Tz);
        return new DateTimeOffset(utc).ToUnixTimeSeconds();
    }

    public static string Label(long epochSec) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTimeOffset.FromUnixTimeSeconds(epochSec).UtcDateTime, Tz).ToString("HH:mm");

    public static string ClockLabel(long epochSec) =>
        TimeZoneInfo.ConvertTimeFromUtc(DateTimeOffset.FromUnixTimeSeconds(epochSec).UtcDateTime, Tz).ToString("HH:mm:ss");

    public static long Align(long epochSec, int seconds) => epochSec - (((epochSec % seconds) + seconds) % seconds);

    /// <summary>Futures session date: the trading day that starts at 18:00 ET the prior evening.</summary>
    public static DateTime SessionDate(long epochSec)
    {
        var et = TimeZoneInfo.ConvertTimeFromUtc(DateTimeOffset.FromUnixTimeSeconds(epochSec).UtcDateTime, Tz);
        var d = et.Date;
        if (et.Hour >= 18)
        {
            d = d.AddDays(1);
            if (d.DayOfWeek == DayOfWeek.Saturday) d = d.AddDays(2);
            else if (d.DayOfWeek == DayOfWeek.Sunday) d = d.AddDays(1);
        }
        else
        {
            if (d.DayOfWeek == DayOfWeek.Saturday) d = d.AddDays(-1);
            else if (d.DayOfWeek == DayOfWeek.Sunday) d = d.AddDays(-2);
        }
        return d;
    }

    public static DateTime CurrentSessionDate() => SessionDate(DateTimeOffset.UtcNow.ToUnixTimeSeconds());

    public static DateTime PrevWeekday(DateTime d)
    {
        do { d = d.AddDays(-1); } while (d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday);
        return d;
    }

    /// <summary>Epoch of the 18:00 ET open for a session date (previous calendar day 18:00 ET).</summary>
    public static long SessionStartEpoch(DateTime sessionDate) =>
        ToEpoch(sessionDate.Date.AddDays(-1).AddHours(18));

    public static string SessionKey(DateTime sessionDate) => sessionDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static DateTime WeekMonday(DateTime d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));

    public static string WeekKey(DateTime sessionDate) => SessionKey(WeekMonday(sessionDate));

    public static string MonthKey(DateTime sessionDate) => sessionDate.ToString("yyyy-MM", CultureInfo.InvariantCulture);
}

internal sealed class Bar
{
    public long Key;
    public double O, H, L, C;
    public long V;
    public bool History;
}

internal sealed class DeltaBucket
{
    public long Buy, Sell, Other;
    public long TradeVolume => Buy + Sell + Other;
}

internal sealed class SizeStats
{
    public long N;
    public double Sum;
    public double SumSq;

    public void Add(long size)
    {
        N++;
        Sum += size;
        SumSq += (double)size * size;
    }

    public double Mean => N > 0 ? Sum / N : 0;
    public double Std => N > 0 ? Math.Sqrt(Math.Max(0, SumSq / N - Mean * Mean)) : 0;
}

internal struct TapeTrade
{
    public long Ms;
    public long Epoch;
    public double Price;
    public long Size;
    public int Side;
}

internal struct OrderEntry
{
    public double Price;
    public long Size;
    public bool IsBid;
}

internal sealed class SymbolBook
{
    public string Symbol = "";
    public string Exchange = "CME";
    public string Contract = "";
    public readonly Dictionary<string, SortedDictionary<long, Bar>> Bars = new();
    public readonly Dictionary<string, Dictionary<long, DeltaBucket>> Deltas = new();
    public readonly Dictionary<string, SizeStats> SessionStats = new();
    public readonly Dictionary<string, SizeStats> WeekStats = new();
    public readonly Dictionary<string, SizeStats> MonthStats = new();
    public readonly List<TapeTrade> Tape = new();
    public readonly SortedDictionary<double, long> Bids = new();
    public readonly SortedDictionary<double, long> Asks = new();
    public readonly Dictionary<long, OrderEntry> Orders = new();
    public long BookMs;
    public double Bid, Ask, Last;
    public long BidSize, AskSize, LastSize;
    public long LastMs, BidMs, AskMs;
    public long LastEpoch;

    public SymbolBook()
    {
        foreach (var (name, _) in Market.Timeframes)
        {
            Bars[name] = new SortedDictionary<long, Bar>();
            Deltas[name] = new Dictionary<long, DeltaBucket>();
        }
    }
}

internal readonly struct RangeSpec
{
    public readonly bool Prev;
    public readonly string Name;
    public readonly int Minutes;

    public RangeSpec(string name, bool prev, int minutes)
    {
        Name = name;
        Prev = prev;
        Minutes = minutes;
    }
}

/// <summary>Thread-safe per-symbol live bars (15s / 1m / 5m), trade tape, size statistics and quotes.</summary>
internal sealed class Market
{
    public static readonly (string Name, int Seconds)[] Timeframes =
    {
        ("15s", 15),
        ("1m", 60),
        ("5m", 300),
    };

    public const long TapeFloor = 5; // trades below this size are not kept for Big Trades
    public const int TapeCap = 400_000;
    private const int MaxBarsOut = 50_000;

    private readonly object _lock = new();
    private readonly Dictionary<string, SymbolBook> _books = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _dboActive = new(StringComparer.OrdinalIgnoreCase);

    public static bool TryTimeframe(string? tf, out string name, out int seconds)
    {
        name = (tf ?? "").Trim().ToLowerInvariant();
        if (name.Length == 0) name = "1m";
        foreach (var (n, s) in Timeframes)
        {
            if (n == name)
            {
                seconds = s;
                return true;
            }
        }
        seconds = 60;
        return false;
    }

    public static (bool ok, RangeSpec spec, string error) ParseRange(string? range, int? minutes)
    {
        var r = (range ?? "").Trim().ToLowerInvariant();
        if (r.Length == 0 && minutes is int m0)
        {
            if (m0 is < 1 or > 44640) return (false, default, "minutes must be between 1 and 44640");
            return (true, new RangeSpec(m0 + "m", false, m0), "");
        }
        if (r.Length == 0) r = "390m";
        switch (r)
        {
            case "60m": return (true, new RangeSpec(r, false, 60), "");
            case "120m": return (true, new RangeSpec(r, false, 120), "");
            case "390m": return (true, new RangeSpec(r, false, 390), "");
            case "prev": return (true, new RangeSpec(r, true, 0), "");
            case "1d": return (true, new RangeSpec(r, false, 1440), "");
            case "1w": return (true, new RangeSpec(r, false, 10080), "");
            case "1m": return (true, new RangeSpec(r, false, 43200), "");
            case "1mo": return (true, new RangeSpec("1m", false, 43200), "");
        }
        if (r.EndsWith('m') && int.TryParse(r[..^1], out var mm) && mm is >= 1 and <= 44640)
            return (true, new RangeSpec(r, false, mm), "");
        return (false, default, "Unknown range (use 60m, 120m, 390m, prev, 1d, 1w, 1m)");
    }

    public void Reset()
    {
        lock (_lock)
        {
            _books.Clear();
            _dboActive.Clear();
        }
    }

    public void Register(string symbol, string exchange)
    {
        lock (_lock)
        {
            if (_books.TryGetValue(symbol, out var existing))
            {
                existing.Exchange = exchange;
                return;
            }
            _books[symbol] = new SymbolBook { Symbol = symbol, Exchange = exchange };
        }
    }

    public List<string> Symbols
    {
        get { lock (_lock) return _books.Keys.ToList(); }
    }

    public long LastTickMs()
    {
        lock (_lock) return _books.Values.Select(b => b.LastMs).DefaultIfEmpty(0).Max();
    }

    private SymbolBook? Resolve(string cbSymbol)
    {
        if (string.IsNullOrEmpty(cbSymbol)) return null;
        if (_books.TryGetValue(cbSymbol, out var exact)) return exact;
        SymbolBook? best = null;
        var bestLen = -1;
        foreach (var (key, book) in _books)
        {
            if ((cbSymbol.StartsWith(key, StringComparison.OrdinalIgnoreCase)
                 || key.StartsWith(cbSymbol, StringComparison.OrdinalIgnoreCase)) && key.Length > bestLen)
            {
                best = book;
                bestLen = key.Length;
            }
        }
        return best;
    }

    public long BarCount(string symbol, string tf)
    {
        lock (_lock)
        {
            if (_books.TryGetValue(symbol, out var b) && b.Bars.TryGetValue(tf, out var series)) return series.Count;
            return 0;
        }
    }

    public int TapeCount(string symbol)
    {
        lock (_lock) return _books.TryGetValue(symbol, out var b) ? b.Tape.Count : 0;
    }

    private static void AddStats(Dictionary<string, SizeStats> map, string key, long size)
    {
        if (!map.TryGetValue(key, out var s)) map[key] = s = new SizeStats();
        s.Add(size);
    }

    private void ApplyTrade(string cbSymbol, long epochSec, long ms, double price, long size, int side, bool live)
    {
        if (price <= 0 || size <= 0 || epochSec <= 0) return;
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null) return;
            foreach (var (name, sec) in Timeframes)
            {
                var key = Et.Align(epochSec, sec);
                if (live)
                {
                    if (b.Bars[name].TryGetValue(key, out var bar))
                    {
                        bar.H = Math.Max(bar.H, price);
                        bar.L = Math.Min(bar.L, price);
                        bar.C = price;
                        bar.V += size;
                    }
                    else
                    {
                        b.Bars[name][key] = new Bar { Key = key, O = price, H = price, L = price, C = price, V = size };
                    }
                }
                if (!b.Deltas[name].TryGetValue(key, out var d)) b.Deltas[name][key] = d = new DeltaBucket();
                if (side > 0) d.Buy += size;
                else if (side < 0) d.Sell += size;
                else d.Other += size;
            }

            var sd = Et.SessionDate(epochSec);
            AddStats(b.SessionStats, Et.SessionKey(sd), size);
            AddStats(b.WeekStats, Et.WeekKey(sd), size);
            AddStats(b.MonthStats, Et.MonthKey(sd), size);

            if (size >= TapeFloor)
            {
                b.Tape.Add(new TapeTrade { Ms = ms, Epoch = epochSec, Price = price, Size = size, Side = side });
                if (b.Tape.Count > TapeCap)
                    b.Tape.RemoveRange(0, TapeCap / 10);
            }

            if (live)
            {
                b.Last = price;
                b.LastSize = size;
                b.LastMs = ms;
                b.LastEpoch = epochSec;
            }
            Trim(b);
        }
    }

    public void OnTrade(string cbSymbol, long epochSec, long ms, double price, long size, int side)
        => ApplyTrade(cbSymbol, epochSec, ms, price, size, side, live: true);

    public void OnHistoryTrade(string cbSymbol, long epochSec, long ms, double price, long size, int side)
        => ApplyTrade(cbSymbol, epochSec, ms, price, size, side, live: false);

    public void OnBestBid(string cbSymbol, double price, long size, long ms)
    {
        if (price <= 0) return;
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null) return;
            b.Bid = price;
            b.BidSize = size;
            b.BidMs = ms;
        }
    }

    public void OnBestAsk(string cbSymbol, double price, long size, long ms)
    {
        if (price <= 0) return;
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null) return;
            b.Ask = price;
            b.AskSize = size;
            b.AskMs = ms;
        }
    }

    public void OnRefData(string cbSymbol, string contract)
    {
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is not null && contract.Length > 0) b.Contract = contract;
        }
    }

    public void OnBook(string cbSymbol, List<(double price, long size)> bids, List<(double price, long size)> asks, long ms)
    {
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null) return;
            if (_dboActive.Contains(b.Symbol)) return; // DBO stream is authoritative and live
            b.Bids.Clear();
            b.Asks.Clear();
            foreach (var (price, size) in bids)
                if (price > 0 && size > 0) b.Bids[price] = size;
            foreach (var (price, size) in asks)
                if (price > 0 && size > 0) b.Asks[price] = size;
            b.BookMs = ms;
        }
    }

    private static void AddLevel(SortedDictionary<double, long> levels, double price, long size)
    {
        if (size <= 0) return;
        levels[price] = levels.TryGetValue(price, out var cur) ? cur + size : size;
    }

    private static void RemoveLevel(SortedDictionary<double, long> levels, double price, long size)
    {
        if (!levels.TryGetValue(price, out var cur)) return;
        var left = cur - size;
        if (left > 0) levels[price] = left;
        else levels.Remove(price);
    }

    /// <summary>Order-by-order depth update; aggregates into price levels.</summary>
    public void OnDbo(string cbSymbol, string? exchOrdId, int updateType, string? side, double price, long size)
    {
        if (!long.TryParse(exchOrdId, out var id) || id <= 0) return;
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null) return;
            if (!_dboActive.Contains(b.Symbol))
            {
                _dboActive.Add(b.Symbol);
                b.Bids.Clear();
                b.Asks.Clear();
                b.Orders.Clear();
            }
            var has = b.Orders.TryGetValue(id, out var old);
            if (updateType is 1 or 2 or 3) // Image, New, Change
            {
                if (has)
                {
                    var oldLevels = old.IsBid ? b.Bids : b.Asks;
                    RemoveLevel(oldLevels, old.Price, old.Size);
                }
                var isBid = old.IsBid;
                if (!string.IsNullOrEmpty(side)) isBid = side[0] is 'B' or 'b';
                else if (!has) return;
                if (price <= 0 || size <= 0)
                {
                    b.Orders.Remove(id);
                }
                else if (b.Last > 0 && (price < b.Last * 0.5 || price > b.Last * 1.5))
                {
                    // Off-market stale orders (e.g. old spread/contract remnants at 500/850) would distort the ladder.
                    b.Orders.Remove(id);
                }
                else
                {
                    b.Orders[id] = new OrderEntry { Price = price, Size = size, IsBid = isBid };
                    AddLevel(isBid ? b.Bids : b.Asks, price, size);
                }
            }
            else if (updateType == 4) // Delete
            {
                if (has)
                {
                    RemoveLevel(old.IsBid ? b.Bids : b.Asks, old.Price, old.Size);
                    b.Orders.Remove(id);
                }
            }
            b.BookMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
    }

    public void ResetBook(string symbol)
    {
        lock (_lock)
        {
            if (_books.TryGetValue(symbol, out var b))
            {
                b.Bids.Clear();
                b.Asks.Clear();
                b.Orders.Clear();
                b.BookMs = 0;
            }
            _dboActive.Remove(symbol);
        }
    }

    public string ResolvedContract(string symbol)
    {
        lock (_lock)
        {
            if (_books.TryGetValue(symbol, out var b) && b.Contract.Length > 0) return b.Contract;
            return symbol;
        }
    }

    public Dictionary<string, object?> Book(string symbol)
    {
        lock (_lock)
        {
            if (!_books.TryGetValue(symbol, out var b))
                b = Resolve(symbol) ?? throw new InvalidOperationException($"Symbol '{symbol}' is not subscribed.");
            // DBO rebuild can contain a few stale off-market orders; keep levels near the last trade.
            bool Sane(double p) => b.Last <= 0 || (p >= b.Last * 0.85 && p <= b.Last * 1.15);
            var bidAll = b.Bids.Where(kv => Sane(kv.Key)).ToList();
            var askAll = b.Asks.Where(kv => Sane(kv.Key)).ToList();
            var bids = bidAll.AsEnumerable().Reverse().Take(24)
                .Select(kv => (object?)new object?[] { Math.Round(kv.Key, 6), kv.Value }).ToList();
            var asks = askAll.Take(24)
                .Select(kv => (object?)new object?[] { Math.Round(kv.Key, 6), kv.Value }).ToList();
            var fullDepth = bids.Count > 1 || asks.Count > 1;
            // Rithmic Paper may stream only top-of-book for some symbols; fall back to L1 so the DOM still shows best bid/ask.
            if (bids.Count == 0 && asks.Count == 0)
            {
                if (b.Bid > 0) bids.Add(new object?[] { Math.Round(b.Bid, 6), b.BidSize });
                if (b.Ask > 0) asks.Add(new object?[] { Math.Round(b.Ask, 6), b.AskSize });
            }
            double? bestBid = bidAll.Count > 0 ? Math.Round(bidAll[^1].Key, 6) : (b.Bid > 0 ? b.Bid : null);
            double? bestAsk = askAll.Count > 0 ? Math.Round(askAll[0].Key, 6) : (b.Ask > 0 ? b.Ask : null);
            double? spread = bestBid is not null && bestAsk is not null ? Math.Round(bestAsk.Value - bestBid.Value, 6) : null;
            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["symbol"] = b.Symbol,
                ["exchange"] = b.Exchange,
                ["contract"] = b.Contract.Length > 0 ? b.Contract : b.Symbol,
                ["bids"] = bids,
                ["asks"] = asks,
                ["has_book"] = bids.Count > 0 || asks.Count > 0,
                ["full_depth"] = fullDepth,
                ["bid_levels"] = bidAll.Count,
                ["ask_levels"] = askAll.Count,
                ["bid_total"] = bidAll.Sum(kv => kv.Value),
                ["ask_total"] = askAll.Sum(kv => kv.Value),
                ["best_bid"] = bestBid,
                ["best_ask"] = bestAsk,
                ["spread"] = spread,
                ["last"] = b.Last > 0 ? b.Last : null,
                ["last_size"] = b.LastSize > 0 ? b.LastSize : null,
                ["last_time"] = b.LastEpoch > 0 ? Et.ClockLabel(b.LastEpoch) : null,
                ["updated_ms"] = b.BookMs > 0 ? b.BookMs : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        }
    }

    public void OnHistoryBar(string cbSymbol, string tf, long startSec, double o, double h, double l, double c, long volume)
    {
        if (o <= 0 || h <= 0 || l <= 0 || c <= 0) return;
        lock (_lock)
        {
            var b = Resolve(cbSymbol);
            if (b is null || !b.Bars.TryGetValue(tf, out var series)) return;
            var sec = Timeframes.First(x => x.Name == tf).Seconds;
            var key = Et.Align(startSec, sec);
            var nowKey = Et.Align(DateTimeOffset.UtcNow.ToUnixTimeSeconds(), sec);
            if (series.TryGetValue(key, out var existing) && !existing.History && key >= nowKey)
            {
                // Live ticks for the in-progress bucket are fresher than replayed history.
            }
            else
            {
                var bar = existing ?? new Bar { Key = key };
                bar.O = o;
                bar.H = h;
                bar.L = l;
                bar.C = c;
                bar.V = volume;
                bar.History = true;
                series[key] = bar;
            }
            Trim(b);
        }
    }

    private static void Trim(SymbolBook b)
    {
        foreach (var (name, sec) in Timeframes)
        {
            var limit = name == "15s" ? 40_000 : name == "1m" ? 60_000 : 25_000;
            var series = b.Bars[name];
            while (series.Count > limit) series.Remove(series.Keys.First());
            var deltas = b.Deltas[name];
            if (deltas.Count > limit * 2)
            {
                var cutoff = series.Count > 0 ? series.Keys.First() : 0;
                foreach (var k in deltas.Keys.Where(k => k < cutoff).Take(deltas.Count - limit * 2).ToList())
                    deltas.Remove(k);
            }
        }
    }

    private (long start, long end, DateTime sessionDate) Window(SymbolBook b, string tf, RangeSpec spec)
    {
        var current = Et.CurrentSessionDate();
        if (spec.Prev)
        {
            var prev = Et.PrevWeekday(current);
            return (Et.SessionStartEpoch(prev), Et.SessionStartEpoch(current), prev);
        }
        var sec = Timeframes.First(x => x.Name == tf).Seconds;
        var series = b.Bars[tf];
        long newest = 0;
        foreach (var k in series.Keys)
        {
            if (k > newest) newest = k;
        }
        var end = newest > 0 ? newest + sec : Et.Align(DateTimeOffset.UtcNow.ToUnixTimeSeconds(), sec) + sec;
        var start = end - spec.Minutes * 60L;
        return (start, end, current);
    }

    /// <summary>Snapshot of bars for one timeframe and range, with quote, delta and session stats.</summary>
    public Dictionary<string, object?> Snapshot(string symbol, string tf, RangeSpec spec)
    {
        lock (_lock)
        {
            if (!_books.TryGetValue(symbol, out var b))
                b = Resolve(symbol) ?? throw new InvalidOperationException($"Symbol '{symbol}' is not subscribed.");
            if (!b.Bars.TryGetValue(tf, out var series))
                throw new InvalidOperationException($"Unknown timeframe '{tf}'.");
            var sec = Timeframes.First(x => x.Name == tf).Seconds;
            var (winStart, winEnd, sessionDate) = Window(b, tf, spec);

            var barsAll = new List<(long key, Bar bar)>();
            foreach (var (key, bar) in series)
            {
                if (key >= winStart && key < winEnd) barsAll.Add((key, bar));
            }
            var truncated = false;
            if (barsAll.Count > MaxBarsOut)
            {
                barsAll.RemoveRange(0, barsAll.Count - MaxBarsOut);
                truncated = true;
            }

            // Session statistics (current session) or the previous session for range "prev".
            long statStart, statEnd;
            if (spec.Prev)
            {
                statStart = winStart;
                statEnd = winEnd;
            }
            else
            {
                statStart = Et.SessionStartEpoch(sessionDate);
                statEnd = winEnd;
            }
            double sOpen = 0, sHigh = double.MinValue, sLow = double.MaxValue;
            long sVol = 0;
            var haveSession = false;
            foreach (var (key, bar) in series)
            {
                if (key < statStart || key >= statEnd) continue;
                if (!haveSession)
                {
                    sOpen = bar.O;
                    sHigh = bar.H;
                    sLow = bar.L;
                    haveSession = true;
                }
                else
                {
                    sHigh = Math.Max(sHigh, bar.H);
                    sLow = Math.Min(sLow, bar.L);
                }
                sVol += bar.V;
            }
            if (!haveSession && !spec.Prev && barsAll.Count > 0)
            {
                // No bars in the current session yet: fall back to the displayed window.
                foreach (var (_, bar) in barsAll)
                {
                    if (!haveSession)
                    {
                        sOpen = bar.O;
                        sHigh = bar.H;
                        sLow = bar.L;
                        haveSession = true;
                    }
                    else
                    {
                        sHigh = Math.Max(sHigh, bar.H);
                        sLow = Math.Min(sLow, bar.L);
                    }
                    sVol += bar.V;
                }
            }

            var deltas = b.Deltas[tf];
            var outBars = new List<object?>(barsAll.Count);
            foreach (var (key, bar) in barsAll)
            {
                long delta;
                int known;
                if (deltas.TryGetValue(key, out var db) && db.TradeVolume > 0)
                {
                    delta = db.Buy - db.Sell;
                    known = 1;
                }
                else
                {
                    var est = bar.H > bar.L ? bar.V * (2 * bar.C - bar.H - bar.L) / (bar.H - bar.L) : 0;
                    delta = (long)Math.Round(Math.Clamp(est, -bar.V, bar.V));
                    known = 0;
                }
                outBars.Add(new object?[]
                {
                    Et.Label(key),
                    Math.Round(bar.O, 6), Math.Round(bar.H, 6), Math.Round(bar.L, 6), Math.Round(bar.C, 6),
                    bar.V, key, delta, known,
                });
            }

            var lastBar = barsAll.Count > 0 ? barsAll[^1].bar : null;
            double? last = b.Last > 0 ? b.Last : lastBar?.C;
            double? bid = b.Bid > 0 ? b.Bid : null;
            double? ask = b.Ask > 0 ? b.Ask : null;
            double? spread = bid is not null && ask is not null ? Math.Round(ask.Value - bid.Value, 6) : null;
            double? change = last is not null && haveSession && sOpen > 0 ? Math.Round(last.Value - sOpen, 6) : null;
            double? changePct = change is not null && sOpen > 0 ? Math.Round(change.Value / sOpen * 100, 6) : null;

            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["symbol"] = b.Symbol,
                ["exchange"] = b.Exchange,
                ["contract"] = b.Contract.Length > 0 ? b.Contract : b.Symbol,
                ["tf"] = tf,
                ["range"] = spec.Name,
                ["session_date"] = Et.SessionKey(sessionDate),
                ["session_open"] = haveSession ? Math.Round(sOpen, 6) : null,
                ["open"] = haveSession ? Math.Round(sOpen, 6) : null,
                ["high"] = haveSession ? Math.Round(sHigh, 6) : null,
                ["low"] = haveSession ? Math.Round(sLow, 6) : null,
                ["volume"] = haveSession ? sVol : null,
                ["change"] = change,
                ["change_pct"] = changePct,
                ["bars"] = outBars,
                ["truncated"] = truncated,
                ["quote"] = new Dictionary<string, object?>
                {
                    ["last"] = last,
                    ["bid"] = bid,
                    ["ask"] = ask,
                    ["bid_size"] = bid is not null ? b.BidSize : null,
                    ["ask_size"] = ask is not null ? b.AskSize : null,
                    ["last_size"] = b.LastSize > 0 ? b.LastSize : null,
                    ["last_time"] = b.LastEpoch > 0 ? Et.ClockLabel(b.LastEpoch) : null,
                    ["spread"] = spread,
                },
                ["updated_ms"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        }
    }

    private static object? StatsOut(Dictionary<string, SizeStats> map, string key)
    {
        map.TryGetValue(key, out var s);
        return new Dictionary<string, object?>
        {
            ["n"] = s?.N ?? 0,
            ["mean"] = s is null ? null : Math.Round(s.Mean, 3),
            ["std"] = s is null ? null : Math.Round(s.Std, 3),
        };
    }

    /// <summary>Big-trade tape filtered by size and optional standard-deviation autofilter.</summary>
    public Dictionary<string, object?> Trades(string symbol, string tf, RangeSpec spec, long min, long max, double sd, string sdWindow)
    {
        lock (_lock)
        {
            if (!_books.TryGetValue(symbol, out var b))
                b = Resolve(symbol) ?? throw new InvalidOperationException($"Symbol '{symbol}' is not subscribed.");
            if (!b.Bars.TryGetValue(tf, out _))
                throw new InvalidOperationException($"Unknown timeframe '{tf}'.");
            var (winStart, winEnd, _) = Window(b, tf, spec);

            var candidates = new List<TapeTrade>();
            foreach (var t in b.Tape)
            {
                if (t.Epoch < winStart || t.Epoch >= winEnd) continue;
                if (t.Size < min) continue;
                if (max > 0 && t.Size > max) continue;
                if (sd > 0)
                {
                    var date = Et.SessionDate(t.Epoch);
                    var key = sdWindow switch
                    {
                        "weekly" => Et.WeekKey(date),
                        "monthly" => Et.MonthKey(date),
                        _ => Et.SessionKey(date),
                    };
                    var map = sdWindow switch
                    {
                        "weekly" => b.WeekStats,
                        "monthly" => b.MonthStats,
                        _ => b.SessionStats,
                    };
                    if (map.TryGetValue(key, out var st) && st.N >= 10)
                    {
                        var threshold = st.Mean + sd * st.Std;
                        if (t.Size + 1e-9 < threshold) continue;
                    }
                }
                candidates.Add(t);
            }
            var total = candidates.Count;
            if (candidates.Count > 2000)
            {
                candidates = candidates.OrderByDescending(x => x.Size).ThenByDescending(x => x.Ms).Take(2000).ToList();
            }
            candidates.Sort((x, y) => x.Ms.CompareTo(y.Ms));

            var cur = Et.CurrentSessionDate();
            var sKey = Et.SessionKey(cur);
            var wKey = Et.WeekKey(cur);
            var mKey = Et.MonthKey(cur);
            object? thresholdNow = null;
            {
                var map = sdWindow switch
                {
                    "weekly" => b.WeekStats,
                    "monthly" => b.MonthStats,
                    _ => b.SessionStats,
                };
                var k = sdWindow switch
                {
                    "weekly" => wKey,
                    "monthly" => mKey,
                    _ => sKey,
                };
                if (sd > 0 && map.TryGetValue(k, out var st) && st.N >= 10)
                    thresholdNow = Math.Round(st.Mean + sd * st.Std, 3);
            }

            var arr = new List<object?>(candidates.Count);
            foreach (var t in candidates)
                arr.Add(new object?[] { t.Ms, Math.Round(t.Price, 6), t.Size, t.Side });

            long tapeFrom = b.Tape.Count > 0 ? b.Tape[0].Epoch : 0;
            long tapeTo = b.Tape.Count > 0 ? b.Tape[^1].Epoch : 0;

            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["symbol"] = b.Symbol,
                ["exchange"] = b.Exchange,
                ["tf"] = tf,
                ["range"] = spec.Name,
                ["trades"] = arr,
                ["count"] = arr.Count,
                ["total"] = total,
                ["filter"] = new Dictionary<string, object?>
                {
                    ["min"] = min,
                    ["max"] = max,
                    ["sd"] = sd,
                    ["sd_window"] = sdWindow,
                    ["tape_floor"] = TapeFloor,
                    ["trade_history_sessions"] = 5,
                },
                ["stats"] = new Dictionary<string, object?>
                {
                    ["session"] = StatsOut(b.SessionStats, sKey),
                    ["weekly"] = StatsOut(b.WeekStats, wKey),
                    ["monthly"] = StatsOut(b.MonthStats, mKey),
                    ["threshold"] = thresholdNow,
                },
                ["trade_history_from"] = tapeFrom > 0 ? tapeFrom : null,
                ["trade_history_to"] = tapeTo > 0 ? tapeTo : null,
                ["updated_ms"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
        }
    }
}
