// free signals: https://194-242-56-10.sslip.io/m/gh
namespace QBitEngineLive;

internal sealed record SymbolDef(string Symbol, string Exchange, string Name, string Group);

/// <summary>Curated list of CME Group futures roots carried by Rithmic Paper.</summary>
internal static class SymbolCatalog
{
    public static readonly SymbolDef[] All =
    {
        // Equity indices
        new("ES", "CME", "E-mini S&P 500", "Indices"),
        new("NQ", "CME", "E-mini Nasdaq-100", "Indices"),
        new("YM", "CBOT", "E-mini Dow", "Indices"),
        new("RTY", "CME", "E-mini Russell 2000", "Indices"),
        new("NKD", "CME", "Nikkei 225 (USD)", "Indices"),
        new("MES", "CME", "Micro E-mini S&P 500", "Indices"),
        new("MNQ", "CME", "Micro E-mini Nasdaq-100", "Indices"),
        new("MYM", "CBOT", "Micro E-mini Dow", "Indices"),
        new("M2K", "CME", "Micro E-mini Russell 2000", "Indices"),
        // Metals
        new("GC", "COMEX", "Gold", "Metals"),
        new("SI", "COMEX", "Silver", "Metals"),
        new("HG", "COMEX", "Copper", "Metals"),
        new("PL", "NYMEX", "Platinum", "Metals"),
        new("PA", "NYMEX", "Palladium", "Metals"),
        new("MGC", "COMEX", "Micro Gold", "Metals"),
        new("SIL", "COMEX", "Micro Silver", "Metals"),
        new("MHG", "COMEX", "Micro Copper", "Metals"),
        // Energy
        new("CL", "NYMEX", "Crude Oil (WTI)", "Energy"),
        new("BZ", "NYMEX", "Brent Crude Oil", "Energy"),
        new("NG", "NYMEX", "Natural Gas", "Energy"),
        new("RB", "NYMEX", "RBOB Gasoline", "Energy"),
        new("HO", "NYMEX", "Heating Oil", "Energy"),
        new("QM", "NYMEX", "E-mini Crude Oil", "Energy"),
        new("MCL", "NYMEX", "Micro Crude Oil", "Energy"),
        // FX
        new("6E", "CME", "Euro FX", "FX"),
        new("6B", "CME", "British Pound", "FX"),
        new("6J", "CME", "Japanese Yen", "FX"),
        new("6A", "CME", "Australian Dollar", "FX"),
        new("6C", "CME", "Canadian Dollar", "FX"),
        new("6S", "CME", "Swiss Franc", "FX"),
        new("6N", "CME", "New Zealand Dollar", "FX"),
        new("6M", "CME", "Mexican Peso", "FX"),
        new("M6E", "CME", "Micro Euro FX", "FX"),
        new("M6B", "CME", "Micro British Pound", "FX"),
        // Rates
        new("ZB", "CBOT", "30-Year T-Bond", "Rates"),
        new("UB", "CBOT", "Ultra T-Bond", "Rates"),
        new("ZN", "CBOT", "10-Year T-Note", "Rates"),
        new("TN", "CBOT", "Ultra 10-Year T-Note", "Rates"),
        new("ZF", "CBOT", "5-Year T-Note", "Rates"),
        new("ZT", "CBOT", "2-Year T-Note", "Rates"),
        new("SR3", "CME", "3-Month SOFR", "Rates"),
        new("SR1", "CME", "1-Month SOFR", "Rates"),
        // Agriculture
        new("ZC", "CBOT", "Corn", "Ags"),
        new("ZS", "CBOT", "Soybeans", "Ags"),
        new("ZW", "CBOT", "Wheat", "Ags"),
        new("KE", "CBOT", "KC HRW Wheat", "Ags"),
        new("ZL", "CBOT", "Soybean Oil", "Ags"),
        new("ZM", "CBOT", "Soybean Meal", "Ags"),
        new("ZO", "CBOT", "Oats", "Ags"),
        // Livestock
        new("LE", "CME", "Live Cattle", "Livestock"),
        new("HE", "CME", "Lean Hogs", "Livestock"),
        new("GF", "CME", "Feeder Cattle", "Livestock"),
        // Crypto
        new("BTC", "CME", "Bitcoin", "Crypto"),
        new("ETH", "CME", "Ether", "Crypto"),
        new("MBT", "CME", "Micro Bitcoin", "Crypto"),
        new("MET", "CME", "Micro Ether", "Crypto"),
    };

    public static string[] Symbols() => All.Select(x => x.Symbol).ToArray();

    public static string ExchangeOf(string symbol) =>
        All.FirstOrDefault(x => x.Symbol.Equals(symbol, StringComparison.OrdinalIgnoreCase))?.Exchange ?? "CME";

    /// <summary>Suggested display decimals per instrument (tick-aware enough for the Live tab).</summary>
    public static int DecimalsOf(string symbol) => symbol.ToUpperInvariant() switch
    {
        "SI" or "SIL" => 3,
        "HG" or "MHG" => 4,
        "NG" => 3,
        "RB" or "HO" => 4,
        "6E" or "6A" or "6C" or "6S" or "6N" or "M6E" => 5,
        "6B" or "M6B" => 4,
        "6J" or "6M" => 6,
        "ZB" or "UB" or "ZF" => 5,
        "ZN" or "TN" or "ZT" => 6,
        "SR3" or "SR1" => 3,
        _ => 2,
    };

    public static List<object?> Json() =>
        All.Select(x => (object?)new Dictionary<string, object?>
        {
            ["symbol"] = x.Symbol,
            ["exchange"] = x.Exchange,
            ["name"] = x.Name,
            ["group"] = x.Group,
            ["decimals"] = DecimalsOf(x.Symbol),
        }).ToList();
}
