// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
using com.omnesys.rapi;

namespace QBitEngineLive;

internal sealed class BridgeConfig
{
    public string User { get; set; } = "";
    public string Pass { get; set; } = "";
    public string System { get; set; } = "Rithmic Paper Trading";
    public string Gateway { get; set; } = "Europe";
    public string Exchange { get; set; } = "CME";
    public List<string> Symbols { get; set; } = new();
    public string AppName { get; } = (Environment.GetEnvironmentVariable("QBIT_RITHMIC_APP_NAME") ?? "").Trim();
    public string AppVersion { get; } = (Environment.GetEnvironmentVariable("QBIT_RITHMIC_APP_VERSION") ?? "").Trim();

    public static List<string> SanitizeSymbols(IEnumerable<string>? symbols)
    {
        var list = new List<string>();
        foreach (var raw in symbols ?? Array.Empty<string>())
        {
            var s = (raw ?? "").Trim().ToUpperInvariant();
            if (s.Length is < 1 or > 12) continue;
            if (!s.All(c => char.IsLetterOrDigit(c))) continue;
            if (!list.Contains(s)) list.Add(s);
            if (list.Count >= 8) break;
        }
        if (list.Count == 0) list.AddRange(new[] { "NQ", "ES" });
        return list;
    }
}

/// <summary>Owns the Rithmic R|API+ engine, the login sequence and the live subscriptions.</summary>
internal sealed class FeedController
{
    public const string Version = "0.6.1";
    public readonly string Home;
    public readonly Market Market = new();

    private readonly object _stateLock = new();
    private string _state = "unconfigured";
    private string _message = "Live feed is not configured.";
    private string _user = "";
    private string _system = "Rithmic Paper Trading";
    private string _gateway = "Europe";
    private List<string> _symbols = new() { "NQ", "ES" };
    private long? _since;
    private int _gen;
    private readonly HashSet<string> _unavailableSymbols = new(StringComparer.OrdinalIgnoreCase);

    private REngine? _engine;
    private Adm? _adm;
    private string _envKey = "";
    private BridgeConfig? _config;

    private readonly ManualResetEventSlim _repoComplete = new(false);
    private readonly ManualResetEventSlim _repoClosed = new(false);
    private readonly ManualResetEventSlim _mdLogin = new(false);
    private readonly ManualResetEventSlim _historyLogin = new(false);
    private string? _repoError;
    private string? _mdError;
    private bool _subscribed;
    private bool _historyRequested;
    private volatile bool _historyTried;
    private readonly HashSet<string> _seenTrades = new(StringComparer.OrdinalIgnoreCase);

    public FeedController(string home) => Home = home;

    // ---------------------------------------------------------------- status

    private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private void SetState(int gen, string state, string message)
    {
        lock (_stateLock)
        {
            if (gen != 0 && gen != _gen) return;
            _state = state;
            _message = message;
            if (state == "connected") _since = NowMs();
            else if (state is "error" or "disconnected" or "unconfigured") _since = null;
        }
    }

    public string StateName
    {
        get { lock (_stateLock) return _state; }
    }

    private void RefreshDisplay()
    {
        lock (_stateLock)
        {
            if (_config is not null)
            {
                _user = "Paper session";
                _system = _config.System;
                _gateway = _config.Gateway;
                _symbols = _config.Symbols.ToList();
            }
        }
    }

    public Dictionary<string, object?> Status()
    {
        long lastTick = Market.LastTickMs();
        lock (_stateLock)
        {
            return new Dictionary<string, object?>
            {
                ["ok"] = true,
                ["available"] = true,
                ["state"] = _state,
                ["user"] = _user.Length > 0 ? _user : null,
                ["system"] = _system,
                ["gateway"] = _gateway,
                ["symbols"] = _symbols.Where(s => !_unavailableSymbols.Contains(s)).ToList(),
                ["unavailable_symbols"] = _unavailableSymbols.ToList(),
                ["message"] = _message,
                ["since"] = _since,
                ["last_tick"] = lastTick > 0 ? lastTick : null,
                ["version"] = Version,
                ["bridge"] = true,
                ["catalog"] = new Dictionary<string, object?>
                {
                    ["systems"] = ServerCatalog.Catalog(),
                    ["symbols"] = SymbolCatalog.Json(),
                },
                ["capabilities"] = new Dictionary<string, object?>
                {
                    ["timeframes"] = Market.Timeframes.Select(x => x.Name).ToList(),
                    ["ranges"] = new[] { "60m", "120m", "390m", "prev", "1d", "1w", "1m" },
                    ["indicators"] = new[] { "bigtrades", "vwap", "volume", "delta" },
                    ["trade_history_sessions"] = 5,
                },
            };
        }
    }

    private void BeginLogin(BridgeConfig cfg)
    {
        int gen;
        lock (_stateLock)
        {
            _gen++;
            gen = _gen;
            _state = "connecting";
            _message = "Connecting to the market data provider...";
            _since = null;
        }
        Log.Line($"begin login gen={gen} system={cfg.System} gateway={cfg.Gateway}");
        _ = Task.Run(() => RunSession(cfg, gen));
    }

    // --------------------------------------------------------------- control

    public Dictionary<string, object?> SubmitLogin(string user, string pass, string? system, string? gateway, string? symbolsRaw, string? exchange)
    {
        user = (user ?? "").Trim();
        pass ??= "";
        if (user.Length == 0) return Error("Email / user id is required.");
        if (pass.Length == 0) return Error("Password is required.");
        if (user.Length > 254 || pass.Length > 256) return Error("Credentials are too long.");
        string state = StateName;
        if (state == "connecting")
            return Error("A Rithmic login is already in progress. Wait for it to finish.");
        if (state == "connected")
        {
            // Reconnecting with new credentials: drop the current session first.
            DisconnectInternal();
        }
        var existing = _config;
        List<string> symbols;
        if (string.IsNullOrWhiteSpace(symbolsRaw))
            symbols = existing is { Symbols.Count: > 0 } ? existing.Symbols.ToList() : new List<string> { "NQ", "ES" };
        else
            symbols = BridgeConfig.SanitizeSymbols(symbolsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries));
        if (symbols.Count > 8) symbols = new List<string> { "NQ", "ES" };
        var cfg = new BridgeConfig
        {
            User = user,
            Pass = pass,
            System = string.IsNullOrWhiteSpace(system) ? (existing?.System ?? "Rithmic Paper Trading") : system.Trim(),
            Gateway = string.IsNullOrWhiteSpace(gateway) ? (existing?.Gateway ?? "Europe") : gateway.Trim(),
            Exchange = string.IsNullOrWhiteSpace(exchange) ? (existing?.Exchange ?? "CME") : exchange.Trim().ToUpperInvariant(),
            Symbols = symbols,
        };
        if (cfg.AppName.Length == 0 || cfg.AppVersion.Length == 0)
            return Error("Set the approved application name and version as described in docs/RITHMIC.md.");
        _config = cfg;
        RefreshDisplay();
        BeginLogin(cfg);
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["state"] = "connecting",
            ["message"] = "Connecting to Rithmic Paper...",
        };
    }

    private static Dictionary<string, object?> Error(string message) => new()
    {
        ["ok"] = false,
        ["error"] = message,
        ["message"] = message,
    };

    public Dictionary<string, object?> Disconnect()
    {
        DisconnectInternal();
        return new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["state"] = "disconnected",
            ["message"] = "Disconnected from Rithmic.",
        };
    }

    private void DisconnectInternal()
    {
        lock (_stateLock)
        {
            _gen++;
            _state = "disconnected";
            if (_config != null) _config.Pass = "";
            _config = null;
            _user = "";
            _message = "Disconnected from Rithmic.";
            _since = null;
        }
        _subscribed = false;
        _historyRequested = false;
        lock (_histLock)
        {
            _histQueue.Clear();
            _histWorkerStarted = false;
            _histWorkerRunning = false;
            _barJob = null;
            _tradeJob = null;
        }
        lock (_histReqLock) _histSymbols.Clear();
        lock (_bookLock)
        {
            _activeBookSymbol = "";
            _activeBookContract = "";
        }
        try { _engine?.logout(); } catch (Exception e) { Log.Line("logout: " + e.Message); }
    }

    public Dictionary<string, object?> Bars(string? symbol, string? tf, string? range, int? minutes)
    {
        try
        {
            var sym = ResolveRequestedSymbol(symbol);
            EnsureSubscribed(sym);
            if (!Market.TryTimeframe(tf, out var tfn, out _))
                return Error("Unknown timeframe (use 15s, 1m or 5m)");
            var (ok, spec, rerr) = Market.ParseRange(range, minutes);
            if (!ok) return Error(rerr);
            var dict = Market.Snapshot(sym, tfn, spec);
            dict["state"] = StateName;
            dict["source"] = "Rithmic Paper";
            dict["updated_ms"] = NowMs();
            return dict;
        }
        catch (Exception e)
        {
            return Error(e.Message);
        }
    }

    public Dictionary<string, object?> Trades(string? symbol, string? tf, string? range, int? minutes, long min, long max, double sd, string sdWindow)
    {
        try
        {
            var sym = ResolveRequestedSymbol(symbol);
            EnsureSubscribed(sym);
            if (!Market.TryTimeframe(tf, out var tfn, out _))
                return Error("Unknown timeframe (use 15s, 1m or 5m)");
            var (ok, spec, rerr) = Market.ParseRange(range, minutes);
            if (!ok) return Error(rerr);
            var sw = (sdWindow ?? "session").Trim().ToLowerInvariant();
            if (sw is not ("session" or "weekly" or "monthly")) return Error("sd_window must be session, weekly or monthly");
            if (min < 1) min = 1;
            if (min > 1_000_000) min = 1_000_000;
            if (max < 0) max = 0;
            if (sd < 0) sd = 0;
            if (sd > 20) sd = 20;
            var dict = Market.Trades(sym, tfn, spec, min, max, sd, sw);
            dict["state"] = StateName;
            dict["source"] = "Rithmic Paper";
            dict["updated_ms"] = NowMs();
            return dict;
        }
        catch (Exception e)
        {
            return Error(e.Message);
        }
    }

    public Dictionary<string, object?> Book(string? symbol)
    {
        try
        {
            var sym = ResolveRequestedSymbol(symbol);
            EnsureSubscribed(sym);
            EnsureBook(sym);
            var dict = Market.Book(sym);
            dict["state"] = StateName;
            dict["source"] = "Rithmic Paper";
            dict["updated_ms"] = NowMs();
            return dict;
        }
        catch (Exception e)
        {
            return Error(e.Message);
        }
    }

    private readonly object _bookLock = new();
    private string _activeBookSymbol = "";
    private string _activeBookContract = "";
    private readonly HashSet<string> _histSymbols = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _histReqLock = new();

    /// <summary>Queue history (bars + trades) for one symbol the first time it is needed.</summary>
    private void EnsureHistoryFor(string symbol)
    {
        var cfg = _config;
        var engine = _engine;
        if (cfg is null || engine is null || !_subscribed || !_historyRequested) return;
        bool added;
        lock (_histReqLock) added = _histSymbols.Add(symbol);
        if (added)
        {
            var jobs = BuildHistoryJobs(symbol, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            lock (_histLock)
            {
                // Bars go to the front so a newly selected symbol fills quickly; trade replay goes to the back.
                for (var i = jobs.Count - 1; i >= 0; i--)
                {
                    if (jobs[i].IsBars) _histQueue.AddFirst(jobs[i]);
                    else _histQueue.AddLast(jobs[i]);
                }
            }
            Log.Line($"queued history for {symbol}: {jobs.Count} jobs");
        }
        KickHistWorker(_gen);
    }

    private void KickHistWorker(int gen)
    {
        lock (_histLock)
        {
            if (_histWorkerRunning || !_histWorkerStarted || _histQueue.Count == 0) return;
            _histWorkerRunning = true;
        }
        _ = Task.Run(() => HistWorker(gen));
    }

    private List<HistJob> BuildHistoryJobs(string symbol, long now)
    {
        var to = now + 60;
        var jobs = new List<HistJob>();
        // 1m bars: 35 days in 7-day chunks (Rithmic caps a replay at ~10k bars).
        for (long start = now - 35L * 86400; start < to; start += 7L * 86400)
            jobs.Add(new HistJob { Kind = "bars", Symbol = symbol, Tf = "1m", From = start, To = Math.Min(start + 7L * 86400, to) });
        // 5m bars: 35 days fits one request (~7k bars).
        jobs.Add(new HistJob { Kind = "bars", Symbol = symbol, Tf = "5m", From = now - 35L * 86400, To = to });
        // 15s bars: 3 days in 1-day chunks (~5.5k bars each).
        for (long start = now - 3L * 86400; start < to; start += 86400)
            jobs.Add(new HistJob { Kind = "bars", Symbol = symbol, Tf = "15s", From = start, To = Math.Min(start + 86400, to) });

        // Trade prints: the last five sessions, one request per session.
        var sessions = new List<DateTime>();
        var sd = Et.CurrentSessionDate();
        for (var i = 0; i < 5; i++)
        {
            sessions.Add(sd);
            sd = Et.PrevWeekday(sd);
        }
        for (var i = 0; i < sessions.Count; i++)
        {
            long a = Et.SessionStartEpoch(sessions[i]);
            long b = i == 0 ? to : Et.SessionStartEpoch(sessions[i - 1]);
            if (b > a) jobs.Add(new HistJob { Kind = "trades", Symbol = symbol, From = a, To = b });
        }
        return jobs;
    }

    private readonly HashSet<string> _bookLogged = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, int> _bookLogCount = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, int> _dboLogCount = new(StringComparer.OrdinalIgnoreCase);

    internal void LogDboSample(string symbol, string? ordId, int updateType, string? side, double price, long size, bool sizeFlag)
    {
        lock (_bookLock)
        {
            _dboLogCount.TryGetValue(symbol, out var n);
            if (n >= 6) return;
            _dboLogCount[symbol] = n + 1;
            Log.Line($"DBO sample {symbol}: id={ordId} ut={updateType} side={side} px={price} size={size} sizeFlag={sizeFlag}");
        }
    }

    private readonly Dictionary<string, int> _bookRawCount = new(StringComparer.OrdinalIgnoreCase);

    internal void LogBookRaw(string symbol, string side, double price, long size)
    {
        lock (_bookLock)
        {
            _bookRawCount.TryGetValue(symbol, out var n);
            if (n >= 4) return;
            _bookRawCount[symbol] = n + 1;
            Log.Line($"LimitOrderBook raw {symbol} {side}: px={price} size={size}");
        }
    }

    internal void LogQuoteSample(string kind, string symbol, double price, long size)
    {
        lock (_bookLock)
        {
            var key = "q:" + kind + ":" + symbol;
            _bookRawCount.TryGetValue(key, out var n);
            if (n >= 4) return;
            _bookRawCount[key] = n + 1;
            Log.Line($"{kind}Quote sample {symbol}: px={price} size={size}");
        }
    }

    internal void LogBookOnce(string symbol)
    {
        lock (_bookLock)
        {
            if (_bookLogged.Add(symbol)) Log.Line($"first LimitOrderBook callback for {symbol}");
        }
    }

    internal void LogBookPayload(string symbol, int bids, int asks)
    {
        lock (_bookLock)
        {
            _bookLogCount.TryGetValue(symbol, out var n);
            if (n >= 3) return;
            _bookLogCount[symbol] = n + 1;
            Log.Line($"LimitOrderBook payload {symbol}: bids={bids} asks={asks}");
        }
    }

    private void EnsureBook(string symbol)
    {
        var engine = _engine;
        if (engine is null || StateName != "connected") return;
        var exchange = SymbolCatalog.ExchangeOf(symbol);
        // Rithmic resolves root symbols for trades/quotes, but DBO/book requests work on the
        // actual contract symbol (e.g. NQH7), so wait for RefData and switch when it arrives.
        var bookSymbol = Market.ResolvedContract(symbol);
        string prevSymbol, prevContract;
        lock (_bookLock)
        {
            if (_activeBookSymbol.Equals(symbol, StringComparison.OrdinalIgnoreCase)
                && _activeBookContract.Equals(bookSymbol, StringComparison.OrdinalIgnoreCase)) return;
            prevSymbol = _activeBookSymbol;
            prevContract = _activeBookContract;
        }
        if (prevSymbol.Length > 0)
        {
            try { engine.unsubscribeDbo(SymbolCatalog.ExchangeOf(prevSymbol), prevContract, double.NaN, null); }
            catch (Exception e) { Log.Line($"unsubscribeDbo {prevContract}: {e.Message}"); }
        }
        Market.ResetBook(symbol);
        var ok = true;
        try { engine.subscribeDbo(exchange, bookSymbol, double.NaN, null); }
        catch (Exception e) { if (!e.Message.Contains("already exists", StringComparison.OrdinalIgnoreCase)) { Log.Line($"subscribeDbo {bookSymbol}: {e.Message}"); ok = false; } }
        try { engine.rebuildDboBook(exchange, bookSymbol, double.NaN, null); }
        catch (Exception e) { Log.Line($"rebuildDboBook {bookSymbol}: {e.Message}"); ok = false; }
        if (ok)
        {
            lock (_bookLock)
            {
                _activeBookSymbol = symbol;
                _activeBookContract = bookSymbol;
                _bookLogged.Remove(symbol);
                _bookLogCount.Remove(symbol);
                _bookRawCount.Remove(symbol);
                _dboLogCount.Remove(symbol);
            }
            Log.Line($"requested DBO order book for {symbol} as {bookSymbol} on {exchange}");
        }
        else
        {
            lock (_bookLock)
            {
                _activeBookSymbol = "";
                _activeBookContract = "";
            }
        }
    }

    public Dictionary<string, object?> Quote(string? symbol)
    {
        try
        {
            var sym = ResolveRequestedSymbol(symbol);
            EnsureSubscribed(sym);
            var dict = Market.Snapshot(sym, "1m", new RangeSpec("1m", false, 1));
            dict.Remove("bars");
            dict["state"] = StateName;
            dict["source"] = "Rithmic Paper";
            dict["updated_ms"] = NowMs();
            return dict;
        }
        catch (Exception e)
        {
            return Error(e.Message);
        }
    }

    private string ResolveRequestedSymbol(string? symbol)
    {
        List<string> avail;
        lock (_stateLock) avail = _symbols.ToList();
        var requested = (symbol ?? "").Trim().ToUpperInvariant();
        if (requested.Length == 0) requested = avail.FirstOrDefault() ?? "NQ";
        if (avail.Contains(requested, StringComparer.OrdinalIgnoreCase)) return avail.First(x => x.Equals(requested, StringComparison.OrdinalIgnoreCase));
        return requested;
    }

    // --------------------------------------------------------------- session

    private REngine EnsureEngine(BridgeConfig cfg, ServerParams srv)
    {
        if (_engine is not null)
        {
            ApplyEnv(_engine, srv);
            return _engine;
        }
        var envKey = "QBITLIVE_" + Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        var adm = new Adm(this);
        var p = new REngineParams
        {
            AppName = cfg.AppName,
            AppVersion = cfg.AppVersion,
            DomainName = srv.Domain,
            LogFilePath = Path.Combine(Home, "rapiplus.rapi.log"),
            AdmCallbacks = adm,
            DmnSrvrAddr = srv.Dmn,
            LicSrvrAddr = srv.Lic,
            LocBrokAddr = srv.LocBrok,
            LoggerAddr = srv.Logger,
        };
        Log.Line($"creating REngine app={cfg.AppName}/{cfg.AppVersion} domain={srv.Domain} params={Path.GetFileName(srv.FilePath)}");
        var engine = new REngine(p);
        _engine = engine;
        _adm = adm;
        _envKey = envKey;
        ApplyEnv(engine, srv);
        return engine;
    }

    private void ApplyEnv(REngine engine, ServerParams srv)
    {
        void Set(string k, string v) { if (!string.IsNullOrEmpty(v)) engine.setEnvironmentVariable(_envKey, k, v); }
        Set("MML_DMN_SRVR_ADDR", srv.Dmn);
        Set("MML_DOMAIN_NAME", srv.Domain);
        Set("MML_LIC_SRVR_ADDR", srv.Lic);
        Set("MML_LOC_BROK_ADDR", srv.LocBrok);
        Set("MML_LOGGER_ADDR", srv.Logger);
        Set("MML_DV_OPEN_TIMEOUT", "10000");
        try { engine.unsetEnvironmentVariable(_envKey, "RAPI_MD_ENCODING"); } catch { }
        try { engine.unsetEnvironmentVariable(_envKey, "RAPI_IH_ENCODING"); } catch { }
    }

    private void RunSession(BridgeConfig cfg, int gen)
    {
        try
        {
            Log.Line("RunSession enter");
            SetState(gen, "connecting", "Connecting to the market data provider...");
            Market.Reset();
            var (srv, err) = ServerCatalog.Resolve(cfg.System, cfg.Gateway);
            if (srv is null) throw new Exception(err);
            Log.Line($"server {srv.SystemName} / {srv.GatewayName} file={Path.GetFileName(srv.FilePath)} repoPt={srv.sCnnctPt} mdPt={srv.sMdCnnctPt}");

            if (string.IsNullOrWhiteSpace(srv.Domain))
                throw new Exception("Use your provider's MML_DOMAIN_NAME or set QBIT_RITHMIC_DOMAIN.");
            if (srv.Mml.TryGetValue("MML_LOG_TYPE", out var logType) && logType.Length > 0)
                Environment.SetEnvironmentVariable("MML_LOG_TYPE", logType);

            var engine = EnsureEngine(cfg, srv);
            if (gen != _gen) return;

            Exception? lastError = null;
            for (var attempt = 1; attempt <= 3; attempt++)
            {
                if (gen != _gen) return;
                lastError = null;
                _repoComplete.Reset();
                _repoClosed.Reset();
                _mdLogin.Reset();
                _historyLogin.Reset();
                _repoError = null;
                _mdError = null;
                _subscribed = false;
                _historyRequested = false;
                _historyTried = false;
                _seenTrades.Clear();
                _unavailableSymbols.Clear();
                lock (_histLock)
                {
                    _histQueue.Clear();
                    _histWorkerStarted = false;
                    _histWorkerRunning = false;
                    _barJob = null;
                    _tradeJob = null;
                }
                lock (_histReqLock) _histSymbols.Clear();
                lock (_bookLock)
                {
                    _activeBookSymbol = "";
                    _activeBookContract = "";
                    _bookLogged.Clear();
                    _bookRawCount.Clear();
                    _dboLogCount.Clear();
                    _bookLogCount.Clear();
                }

                var md = new Md(this, gen);
                try
                {
                    SetState(gen, "connecting", "Authenticating with Rithmic repository...");
                    try
                    {
                        engine.loginRepository(md, _envKey, cfg.User, cfg.Pass, srv.sCnnctPt);
                    }
                    catch (Exception e)
                    {
                        throw new Exception("Rithmic repository login failed: " + e.Message);
                    }
                    if (!_repoComplete.Wait(15000))
                        throw new Exception("Rithmic repository login timed out after 15s. Check the network and gateway.");
                    if (_repoError is not null)
                    {
                        _repoClosed.Wait(3000);
                        throw new Exception("Rithmic authentication failed: " + _repoError);
                    }
                    try { engine.logoutRepository(); } catch (Exception e) { Log.Line("logoutRepository: " + e.Message); }
                    _repoClosed.Wait(5000);
                    Thread.Sleep(50);
                    if (gen != _gen) return;

                    SetState(gen, "connecting", "Logging into Rithmic Paper...");
                    try
                    {
                        engine.login(md, _envKey, cfg.User, cfg.Pass, srv.sMdCnnctPt,
                            _envKey, cfg.User, cfg.Pass, srv.sTsCnnctPt,
                            srv.sPnLCnnctPt,
                            _envKey, cfg.User, cfg.Pass, srv.sIhCnnctPt);
                    }
                    catch (Exception e)
                    {
                        throw new Exception("Rithmic login failed: " + e.Message);
                    }
                    if (!_mdLogin.Wait(40000))
                        throw new Exception("Rithmic Paper did not respond within 40s. Check the gateway and whether the account is active.");
                    if (_mdError is not null)
                        throw new Exception("Rithmic login failed: " + _mdError);
                    Log.Line($"login sequence complete (attempt {attempt})");
                    return;
                }
                catch (Exception e)
                {
                    lastError = e;
                    if (gen != _gen) return;
                    Log.Line($"login attempt {attempt} failed: {e.Message}");
                    try { _engine?.logout(); } catch { }
                    var wait = attempt * 4000;
                    SetState(gen, "connecting", $"Rithmic login did not complete; retrying in {wait / 1000}s ({attempt + 1}/3)...");
                    Thread.Sleep(wait);
                }
            }
            throw lastError ?? new Exception("Rithmic login failed after three attempts.");
        }
        catch (Exception e)
        {
            if (gen != _gen) return;
            Log.Line("session failed: " + e.Message);
            SetState(gen, "error", e.Message);
            try { _engine?.logout(); } catch { }
        }
    }

    // ------------------------------------------------------- callbacks from Rithmic

    internal void HandleAlert(AlertInfo a, int gen)
    {
        var conn = a.ConnectionId;
        var type = a.AlertType;
        Log.Line($"alert conn={conn} type={type} rp={a.RpCode} sym={a.Symbol} msg={a.Message}");
        if (conn == ConnectionId.Repository)
        {
            if (type == AlertType.LoginComplete) _repoComplete.Set();
            else if (type == AlertType.ConnectionClosed) _repoClosed.Set();
            else if (type is AlertType.LoginFailed or AlertType.ConnectionBroken or AlertType.ServiceError or AlertType.ForcedLogout or AlertType.ShutdownSignal)
            {
                _repoError = string.IsNullOrEmpty(a.Message) ? type.ToString() : a.Message;
                _repoComplete.Set();
            }
            return;
        }
        if (gen != 0 && gen != _gen) return;
        if (conn == ConnectionId.MarketData)
        {
            if (type == AlertType.LoginComplete)
            {
                _mdLogin.Set();
                StartData(gen);
            }
            else if (type == AlertType.ServiceError)
            {
                // A symbol may be unavailable on this gateway; keep the session alive and remember it.
                lock (_stateLock)
                {
                    if (!string.IsNullOrEmpty(a.Symbol)) _unavailableSymbols.Add(a.Symbol.ToUpperInvariant());
                }
            }
            else if (type == AlertType.ConnectionClosed)
            {
                lock (_stateLock)
                {
                    if (_state == "connected")
                    {
                        _state = "disconnected";
                        _message = "Rithmic closed the market-data connection.";
                        _since = null;
                    }
                }
            }
            else if (type is AlertType.LoginFailed or AlertType.ConnectionBroken or AlertType.ForcedLogout or AlertType.ShutdownSignal)
            {
                var msg = string.IsNullOrEmpty(a.Message) ? type.ToString() : a.Message;
                _mdError = msg;
                _mdLogin.Set();
                lock (_stateLock)
                {
                    if (_state == "connected")
                    {
                        _state = "error";
                        _message = "Rithmic: " + msg;
                        _since = null;
                    }
                }
            }
            return;
        }
        if (conn == ConnectionId.History)
        {
            if (type == AlertType.LoginComplete)
            {
                _historyLogin.Set();
                TryRequestHistory(gen);
            }
            return;
        }
        // TradingSystem / PnL: logged only. Market data is the authoritative session here.
    }

    // ------------------------------------------------------- history backfill

    private sealed class HistJob
    {
        public string Kind = ""; // "bars" | "trades"
        public string Symbol = "";
        public string Tf = "";
        public long From;
        public long To;
        public bool IsBars => Kind == "bars";
    }

    private readonly object _histLock = new();
    private readonly LinkedList<HistJob> _histQueue = new();
    private bool _histWorkerStarted;
    private bool _histWorkerRunning;
    private HistJob? _barJob;
    private HistJob? _tradeJob;
    private readonly ManualResetEventSlim _barReply = new(false);
    private readonly ManualResetEventSlim _tradeReply = new(false);
    private int _barReplyRp = -1;
    private int _tradeReplyRp = -1;
    private long _tradeMaxSec;
    private long _tradeSeen;

    private readonly object _subLock = new();
    private const int MaxActiveSymbols = 8;

    private void StartData(int gen)
    {
        try
        {
            var cfg = _config ?? throw new Exception("No configuration.");
            var engine = _engine ?? throw new Exception("No engine.");
            List<string> toBook;
            lock (_bookLock)
            {
                toBook = _activeBookSymbol.Length > 0 ? new List<string> { _activeBookSymbol } : new List<string>();
                _activeBookSymbol = "";
                _activeBookContract = "";
                _bookLogged.Clear();
                _bookRawCount.Clear();
                _dboLogCount.Clear();
                _bookLogCount.Clear();
            }
            List<string> active;
            lock (_subLock)
            {
                // Fresh session: start from the configured default pair. Automatic reconnect:
                // keep whatever symbols were activated at runtime.
                if (!_subscribed) _symbols = cfg.Symbols.ToList();
                foreach (var sym in _symbols.ToList()) SubscribeOne(engine, sym);
                active = _symbols.ToList();
            }
            foreach (var sym in toBook) EnsureBook(sym);
            _subscribed = true;
            SetState(gen, "connected", $"Connected to {cfg.System} ({cfg.Gateway}). Streaming {string.Join(", ", active)}.");
            TryRequestHistory(gen);
            _ = Task.Run(async () =>
            {
                await Task.Delay(20000);
                if (!_historyLogin.IsSet && !_historyTried && gen == _gen)
                {
                    _historyTried = true;
                    Log.Line("history session did not report login within 20s; trying a history replay anyway");
                    RequestHistory(gen);
                }
            });
        }
        catch (Exception e)
        {
            Log.Line("StartData failed: " + e.Message);
            SetState(gen, "error", "Subscription failed: " + e.Message);
        }
    }

    private void SubscribeOne(REngine engine, string sym)
    {
        var ex = SymbolCatalog.ExchangeOf(sym);
        Market.Register(sym, ex);
        try { engine.getRefData(ex, sym, null); } catch (Exception e) { Log.Line($"getRefData {sym}: {e.Message}"); }
        try { engine.getPriceIncrInfo(ex, sym, null); } catch (Exception e) { Log.Line($"getPriceIncrInfo {sym}: {e.Message}"); }
        try
        {
            engine.subscribe(ex, sym, (SubscriptionFlags)4975, null);
            Log.Line($"subscribed {sym} on {ex}");
        }
        catch (Exception e)
        {
            if (!e.Message.Contains("already exists", StringComparison.OrdinalIgnoreCase))
                Log.Line($"subscribe {sym} failed: {e.Message}");
        }
    }

    /// <summary>Subscribe to a catalog symbol on demand (keeps the active set small).</summary>
    private void EnsureSubscribed(string symbol)
    {
        var engine = _engine;
        if (engine is null || !_subscribed || StateName != "connected")
        {
            EnsureHistoryFor(symbol);
            return;
        }
        lock (_subLock)
        {
            if (!_symbols.Contains(symbol, StringComparer.OrdinalIgnoreCase))
            {
                if (_symbols.Count >= MaxActiveSymbols)
                {
                    var evict = _symbols.FirstOrDefault(s =>
                        !s.Equals("NQ", StringComparison.OrdinalIgnoreCase)
                        && !s.Equals("ES", StringComparison.OrdinalIgnoreCase)
                        && !s.Equals(symbol, StringComparison.OrdinalIgnoreCase));
                    if (evict is not null)
                    {
                        try { engine.unsubscribe(SymbolCatalog.ExchangeOf(evict), evict); } catch (Exception e) { Log.Line($"unsubscribe {evict}: {e.Message}"); }
                        _symbols.Remove(evict);
                        Log.Line($"evicted {evict} from active subscriptions");
                    }
                }
                _symbols.Add(symbol);
                SubscribeOne(engine, symbol);
                Log.Line($"activated {symbol}; active={string.Join(",", _symbols)}");
            }
        }
        EnsureHistoryFor(symbol);
    }

    private void TryRequestHistory(int gen)
    {
        if (gen != _gen || !_subscribed || _historyRequested) return;
        if (!_historyLogin.IsSet) return;
        RequestHistory(gen);
    }

    private void RequestHistory(int gen)
    {
        if (gen != _gen || _historyRequested || !_subscribed) return;
        _historyRequested = true;
        var cfg = _config;
        var engine = _engine;
        if (cfg is null || engine is null) return;

        var first = _symbols.FirstOrDefault() ?? cfg.Symbols.FirstOrDefault();
        if (first is null) return;
        lock (_histReqLock) _histSymbols.Add(first);
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var jobs = BuildHistoryJobs(first, now);
        lock (_histLock)
        {
            _histWorkerStarted = true;
            foreach (var j in jobs) _histQueue.AddLast(j);
        }
        Log.Line($"history queue: {jobs.Count} jobs for {first}; other symbols load on first use");
        KickHistWorker(gen);
    }

    private void HistWorker(int gen)
    {
        var cfg = _config;
        var engine = _engine;
        if (cfg is null || engine is null) return;
        try
        {
            while (true)
            {
                HistJob? job;
                lock (_histLock)
                {
                    if (gen != _gen || _histQueue.Count == 0)
                    {
                        _histWorkerRunning = false;
                        break;
                    }
                    job = _histQueue.First!.Value;
                    _histQueue.RemoveFirst();
                }
                if (job.IsBars) RunBarJob(engine, job);
                else RunTradeJob(engine, job);
                if (gen != _gen) break;
            }
            Log.Line("history worker idle");
        }
        catch (Exception e)
        {
            Log.Line("history worker failed: " + e.Message);
        }
        finally
        {
            lock (_histLock) _histWorkerRunning = false;
        }
    }

    private void RunBarJob(REngine engine, HistJob job)
    {
        var exchange = SymbolCatalog.ExchangeOf(job.Symbol);
        _barReply.Reset();
        _barReplyRp = -1;
        lock (_histLock) _barJob = job;
        Log.Line($"bar job start {job.Symbol} {job.Tf} {job.From}..{job.To}");
        try
        {
            var p = new ReplayBarParams
            {
                Symbol = job.Symbol,
                Exchange = exchange,
                Type = job.Tf == "15s" ? BarType.Second : BarType.Minute,
                SpecifiedMinutes = job.Tf == "5m" ? 5 : job.Tf == "1m" ? 1 : 0,
                SpecifiedSeconds = job.Tf == "15s" ? 15 : 0,
                StartSsboe = (int)job.From,
                EndSsboe = (int)job.To,
                Profile = false,
            };
            long before = Market.BarCount(job.Symbol, job.Tf);
            engine.replayBars(p);
            if (!_barReply.Wait(30000))
                Log.Line($"bar replay TIMEOUT {job.Symbol} {job.Tf} {job.From}..{job.To}");
            else
                Log.Line($"bar replay {job.Symbol} {job.Tf} rp={_barReplyRp} +{Market.BarCount(job.Symbol, job.Tf) - before} bars");
        }
        catch (Exception e)
        {
            Log.Line($"replayBars {job.Symbol} {job.Tf} failed: {e.Message}");
        }
        lock (_histLock) _barJob = null;
    }

    private void RunTradeJob(REngine engine, HistJob job)
    {
        var exchange = SymbolCatalog.ExchangeOf(job.Symbol);
        _tradeReply.Reset();
        _tradeReplyRp = -1;
        lock (_histLock)
        {
            _tradeJob = job;
            _tradeMaxSec = 0;
            _tradeSeen = 0;
        }
        long ticksBefore = Market.TapeCount(job.Symbol);
        int replyRp = -1;
        long maxSecSeen = 0;
        try
        {
            engine.replayTrades(exchange, job.Symbol, (int)job.From, (int)job.To, null);
            if (!_tradeReply.Wait(25000))
            {
                Log.Line($"trade replay TIMEOUT {job.Symbol} {job.From}..{job.To}");
            }
            else
            {
                lock (_histLock)
                {
                    replyRp = _tradeReplyRp;
                    maxSecSeen = _tradeMaxSec;
                }
                if (replyRp != 0 && replyRp != 7)
                {
                    Log.Line($"trade replay refused {job.Symbol} rp={replyRp} {job.From}..{job.To}");
                }
                else if (maxSecSeen > job.From && maxSecSeen < job.To - 2)
                {
                    // Rithmic stops a trade replay when its reply limit is reached: continue from there.
                    var cont = new HistJob { Kind = "trades", Symbol = job.Symbol, From = maxSecSeen, To = job.To };
                    lock (_histLock) _histQueue.AddFirst(cont);
                }
            }
        }
        catch (Exception e)
        {
            Log.Line($"replayTrades {job.Symbol} failed: {e.Message}");
        }
        finally
        {
            long seen;
            lock (_histLock)
            {
                _tradeJob = null;
                seen = _tradeSeen;
            }
            var added = Market.TapeCount(job.Symbol) - ticksBefore;
            Log.Line($"trade replay {job.Symbol} {job.From}..{job.To} rp={replyRp} seen={seen} tape+{added} maxSec={maxSecSeen}");
        }
    }

    internal void OnBarReplay(BarReplayInfo o)
    {
        lock (_histLock)
        {
            var job = _barJob;
            Log.Line($"barReplay cb sym={o.Symbol} rp={o.RpCode} job={job?.Symbol}/{job?.Tf}");
            if (job is not null && job.Symbol.Equals(o.Symbol, StringComparison.OrdinalIgnoreCase))
            {
                _barReplyRp = o.RpCode;
                _barReply.Set();
            }
        }
    }

    internal void OnTradeReplay(TradeReplayInfo o)
    {
        lock (_histLock)
        {
            var job = _tradeJob;
            if (job is not null && job.Symbol.Equals(o.Symbol, StringComparison.OrdinalIgnoreCase))
            {
                _tradeReplyRp = o.RpCode;
                _tradeReply.Set();
            }
        }
    }

    private static int Side(string? aggressor)
    {
        if (string.IsNullOrEmpty(aggressor)) return 0;
        var c = aggressor[0];
        if (c is 'B' or 'b') return 1;
        if (c is 'S' or 's') return -1;
        return 0;
    }

    internal void FirstTrade(string symbol)
    {
        lock (_seenTrades)
        {
            if (_seenTrades.Add(symbol)) Log.Line("first live trade received for " + symbol);
        }
    }

    // ------------------------------------------------------------- callbacks

    private sealed class Md : RCallbacks
    {
        private readonly FeedController _ctl;
        private readonly int _gen;

        public Md(FeedController ctl, int gen)
        {
            _ctl = ctl;
            _gen = gen;
        }

        private static long TickMs(int ssboe, int usecs)
        {
            if (ssboe <= 0) return 0;
            return ssboe * 1000L + Math.Max(0, usecs) / 1000L;
        }

        public override void Alert(AlertInfo oInfo) => _ctl.HandleAlert(oInfo, _gen);

        public override void TradePrint(TradeInfo o)
        {
            if (o.Price <= 0 || o.Size <= 0) return;
            int ss = o.SourceSsboe > 0 ? o.SourceSsboe : o.Ssboe;
            int us = o.SourceSsboe > 0 ? o.SourceUsecs : o.Usecs;
            if (ss <= 0) return;
            if (o.CallbackType == CallbackType.History)
            {
                lock (_ctl._histLock)
                {
                    if (_ctl._tradeJob is not null
                        && _ctl._tradeJob.Symbol.Equals(o.Symbol, StringComparison.OrdinalIgnoreCase))
                    {
                        _ctl._tradeSeen++;
                        if (ss > _ctl._tradeMaxSec) _ctl._tradeMaxSec = ss;
                    }
                }
                _ctl.Market.OnHistoryTrade(o.Symbol, ss, TickMs(ss, us), o.Price, (long)o.Size, Side(o.AggressorSide));
                return;
            }
            if (o.CallbackType == CallbackType.Image) return;
            if (_gen != _ctl._gen) return;
            _ctl.FirstTrade(o.Symbol);
            _ctl.Market.OnTrade(o.Symbol, ss, TickMs(ss, us), o.Price, (long)o.Size, Side(o.AggressorSide));
        }

        public override void LimitOrderBook(OrderBookInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.LogBookOnce(o.Symbol);
            var bids = new List<(double, long)>();
            var asks = new List<(double, long)>();
            if (o.Bids is not null)
            {
                foreach (var b in o.Bids)
                {
                    _ctl.LogBookRaw(o.Symbol, "bid", b.Price, b.Size);
                    if (b.Size > 0 && b.Price > 0) bids.Add((b.Price, (long)b.Size));
                }
            }
            if (o.Asks is not null)
            {
                foreach (var a in o.Asks)
                {
                    _ctl.LogBookRaw(o.Symbol, "ask", a.Price, a.Size);
                    if (a.Size > 0 && a.Price > 0) asks.Add((a.Price, (long)a.Size));
                }
            }
            _ctl.LogBookPayload(o.Symbol, bids.Count, asks.Count);
            _ctl.Market.OnBook(o.Symbol, bids, asks, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        }

        public override void Dbo(DboInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.LogBookOnce(o.Symbol);
            _ctl.LogDboSample(o.Symbol, o.ExchOrdId, (int)o.DboUpdateType, o.Side, o.Price, o.Size, o.SizeFlag);
            _ctl.Market.OnDbo(o.Symbol, o.ExchOrdId, (int)o.DboUpdateType, o.Side, o.Price, o.Size);
        }

        public override void DboBookRebuild(DboBookRebuildInfo o)
        {
            Log.Line($"DboBookRebuild complete rp={o.RpCode}");
        }

        public override void BidQuote(BidInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.LogQuoteSample("bid", o.Symbol, o.Price, o.Size);
        }

        public override void AskQuote(AskInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.LogQuoteSample("ask", o.Symbol, o.Price, o.Size);
        }

        public override void BestBidQuote(BidInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.Market.OnBestBid(o.Symbol, o.Price, (long)o.Size, TickMs(o.Ssboe, o.Usecs));
        }

        public override void BestAskQuote(AskInfo o)
        {
            if (_gen != _ctl._gen) return;
            _ctl.Market.OnBestAsk(o.Symbol, o.Price, (long)o.Size, TickMs(o.Ssboe, o.Usecs));
        }

        public override void BestBidAskQuote(BidInfo oBid, AskInfo oAsk)
        {
            if (_gen != _ctl._gen) return;
            if (oBid is not null)
                _ctl.Market.OnBestBid(oBid.Symbol, oBid.Price, (long)oBid.Size, TickMs(oBid.Ssboe, oBid.Usecs));
            if (oAsk is not null)
                _ctl.Market.OnBestAsk(oAsk.Symbol, oAsk.Price, (long)oAsk.Size, TickMs(oAsk.Ssboe, oAsk.Usecs));
        }

        public override void RefData(RefDataInfo o)
        {
            if (_gen != _ctl._gen) return;
            var contract = !string.IsNullOrEmpty(o.TradingSymbol) ? o.TradingSymbol : o.Description;
            if (!string.IsNullOrEmpty(contract)) _ctl.Market.OnRefData(o.Symbol, contract);
        }

        public override void Bar(BarInfo o)
        {
            if (_gen != _ctl._gen) return;
            string tf;
            int sec;
            if (o.Type == BarType.Minute && o.SpecifiedMinutes == 5)
            {
                tf = "5m";
                sec = 300;
            }
            else if (o.Type == BarType.Minute)
            {
                tf = "1m";
                sec = 60;
            }
            else if (o.Type == BarType.Second && o.SpecifiedSeconds == 15)
            {
                tf = "15s";
                sec = 15;
            }
            else
            {
                return;
            }
            long start = o.StartSsboe > 0 ? o.StartSsboe : o.EndSsboe - sec;
            if (start <= 0) return;
            _ctl.Market.OnHistoryBar(o.Symbol, tf, start, o.OpenPrice, o.HighPrice, o.LowPrice, o.ClosePrice, o.Volume);
        }

        public override void BarReplay(BarReplayInfo o)
        {
            _ctl.OnBarReplay(o);
        }

        public override void TradeReplay(TradeReplayInfo o)
        {
            _ctl.OnTradeReplay(o);
        }
    }

    private sealed class Adm : AdmCallbacks
    {
        private readonly FeedController _ctl;
        public Adm(FeedController ctl) => _ctl = ctl;
        public override void Alert(AlertInfo oInfo) => _ctl.HandleAlert(oInfo, 0);
        public override void Environment(EnvironmentInfo oInfo) { }
        public override void EnvironmentList(EnvironmentListInfo oInfo) { }
    }
}
