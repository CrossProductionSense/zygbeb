// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
namespace QBitEngineLive;

/// <summary>Keep the SPX endpoints available without proprietary market data dependencies.</summary>
internal sealed class FeedController
{
    public const string Version = "0.6.1";
    private const string Reason = "Options are available. For live futures, see docs/RITHMIC.md and build with your R | API+ SDK.";
    public FeedController(string home) { }
    public Dictionary<string, object?> Status() => new()
    {
        ["ok"] = true, ["available"] = false, ["state"] = "unconfigured",
        ["bridge"] = true, ["options_only"] = true, ["message"] = Reason,
        ["version"] = Version, ["symbols"] = Array.Empty<string>(),
        ["catalog"] = new { systems = Array.Empty<string>(), symbols = SymbolCatalog.Json() }
    };
    private static Dictionary<string, object?> Unavailable() => new()
    {
        ["ok"] = false, ["error"] = Reason, ["message"] = Reason
    };
    public Dictionary<string, object?> Bars(string? symbol, string? tf, string? range, int? minutes) => Unavailable();
    public Dictionary<string, object?> Trades(string? symbol, string? tf, string? range, int? minutes, long min, long max, double sd, string sdWindow) => Unavailable();
    public Dictionary<string, object?> Quote(string? symbol) => Unavailable();
    public Dictionary<string, object?> Book(string? symbol) => Unavailable();
    public Dictionary<string, object?> SubmitLogin(string user, string pass, string? system, string? gateway, string? symbolsRaw, string? exchange) => Unavailable();
    public Dictionary<string, object?> Disconnect() => Unavailable();
}
