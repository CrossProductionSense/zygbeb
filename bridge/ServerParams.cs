// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
using System.Text;

namespace QBitEngineLive;

/// <summary>Parsed Rithmic connection-parameter file (rithmic_servers/*.txt).</summary>
internal sealed class ServerParams
{
    public string SystemName = "";
    public string GatewayName = "";
    public string FilePath = "";
    public Dictionary<string, string> Mml = new(StringComparer.OrdinalIgnoreCase);
    public string sCnnctPt = "";
    public string sMdCnnctPt = "";
    public string sMdCnnctPtAgg = "";
    public string sTsCnnctPt = "";
    public string sPnLCnnctPt = "";
    public string sIhCnnctPt = "";

    public string Domain => Environment.GetEnvironmentVariable("QBIT_RITHMIC_DOMAIN") ?? Mml.GetValueOrDefault("MML_DOMAIN_NAME", "");
    public string Dmn => Mml.GetValueOrDefault("MML_DMN_SRVR_ADDR", "");
    public string Lic => Mml.GetValueOrDefault("MML_LIC_SRVR_ADDR", "");
    public string LocBrok => Mml.GetValueOrDefault("MML_LOC_BROK_ADDR", "");
    public string Logger => Mml.GetValueOrDefault("MML_LOGGER_ADDR", "");

    public static ServerParams Parse(string path)
    {
        var r = new ServerParams { FilePath = path };
        string? current = null;
        var sb = new StringBuilder();
        foreach (var raw in File.ReadLines(path))
        {
            var text2 = raw.Trim();
            if (text2.StartsWith("System Name", StringComparison.OrdinalIgnoreCase))
            {
                var n = text2.IndexOf(':');
                if (n >= 0) r.SystemName = text2[(n + 1)..].Trim();
            }
            else if (text2.StartsWith("Gateway Name", StringComparison.OrdinalIgnoreCase))
            {
                var n = text2.IndexOf(':');
                if (n >= 0) r.GatewayName = text2[(n + 1)..].Trim();
            }

            var text3 = text2.TrimStart('*').Trim();
            var eq = text3.IndexOf('=');
            if (eq > 0 && text3[..eq].StartsWith("MML_")
                && text3[..eq].All(c => char.IsLetterOrDigit(c) || c == '_'))
            {
                if (current is not null) r.Mml[current] = sb.ToString();
                current = text3[..eq];
                sb.Clear();
                sb.Append(text3[(eq + 1)..].Trim());
            }
            else if (current is not null && text3.Length > 0
                     && (text3.Contains("rithmic") || text3.Contains('~') || text3.Contains(':')))
            {
                sb.Append(text3);
            }
            else if (current is not null)
            {
                r.Mml[current] = sb.ToString();
                current = null;
                sb.Clear();
            }

            if (!text3.Contains(':')) continue;
            var colon = text3.IndexOf(':');
            var key = text3[..colon].Trim().TrimStart('*').Trim();
            var val = text3[(colon + 1)..].Trim();
            if (key.EndsWith("sCnnctPt", StringComparison.OrdinalIgnoreCase)
                && !key.EndsWith("sMdCnnctPt", StringComparison.OrdinalIgnoreCase)
                && !key.EndsWith("sTsCnnctPt", StringComparison.OrdinalIgnoreCase)
                && !key.EndsWith("sPnLCnnctPt", StringComparison.OrdinalIgnoreCase)
                && !key.EndsWith("sIhCnnctPt", StringComparison.OrdinalIgnoreCase))
            {
                if (val.Length > 0) r.sCnnctPt = val;
            }
            else if (key.EndsWith("sMdCnnctPt", StringComparison.OrdinalIgnoreCase)
                     || key.EndsWith("sMdCnnctPtAgg", StringComparison.OrdinalIgnoreCase))
            {
                var cut = val.IndexOf('(');
                var clean = (cut >= 0 ? val[..cut] : val).Trim();
                if (key.EndsWith("sMdCnnctPtAgg", StringComparison.OrdinalIgnoreCase)
                    || val.Contains("(for aggregated", StringComparison.OrdinalIgnoreCase))
                    r.sMdCnnctPtAgg = clean;
                else
                    r.sMdCnnctPt = clean;
            }
            else if (key.EndsWith("sTsCnnctPt", StringComparison.OrdinalIgnoreCase))
                r.sTsCnnctPt = val;
            else if (key.EndsWith("sPnLCnnctPt", StringComparison.OrdinalIgnoreCase))
                r.sPnLCnnctPt = val;
            else if (key.EndsWith("sIhCnnctPt", StringComparison.OrdinalIgnoreCase))
                r.sIhCnnctPt = val;
        }
        if (current is not null) r.Mml[current] = sb.ToString();
        return r;
    }

    public string Missing()
    {
        var missing = new List<string>();
        if (Dmn.Length == 0) missing.Add("MML_DMN_SRVR_ADDR");
        if (Lic.Length == 0) missing.Add("MML_LIC_SRVR_ADDR");
        if (LocBrok.Length == 0) missing.Add("MML_LOC_BROK_ADDR");
        if (Logger.Length == 0) missing.Add("MML_LOGGER_ADDR");
        if (sCnnctPt.Length == 0) missing.Add("sCnnctPt");
        if (sMdCnnctPt.Length == 0) missing.Add("sMdCnnctPt");
        if (sTsCnnctPt.Length == 0) missing.Add("sTsCnnctPt");
        if (sIhCnnctPt.Length == 0) missing.Add("sIhCnnctPt");
        return string.Join(", ", missing);
    }
}

internal static class ServerCatalog
{
    public static string Dir => Path.Combine(AppContext.BaseDirectory, "vendor", "rithmic_servers");

    public static List<ServerParams> All()
    {
        var list = new List<ServerParams>();
        if (!Directory.Exists(Dir)) return list;
        foreach (var f in Directory.EnumerateFiles(Dir, "*.txt"))
        {
            try { list.Add(ServerParams.Parse(f)); } catch { }
        }
        return list;
    }

    public static (ServerParams? server, string error) Resolve(string system, string gateway)    {
        system = string.IsNullOrWhiteSpace(system) ? "Rithmic Paper Trading" : system.Trim();
        gateway = gateway.Trim();
        var all = All();
        if (all.Count == 0)
            return (null, $"No Rithmic connection files found under {Dir}.");
        var sys = all.Where(x => x.SystemName.Equals(system, StringComparison.OrdinalIgnoreCase)).ToList();
        if (sys.Count == 0)
            sys = all.Where(x => x.SystemName.Contains(system, StringComparison.OrdinalIgnoreCase)).ToList();
        if (sys.Count == 0)
            return (null, $"System '{system}' not found. Available: {string.Join(", ", all.Select(x => x.SystemName + " / " + x.GatewayName).Distinct())}.");
        ServerParams? pick;
        if (gateway.Length > 0)
        {
            pick = sys.FirstOrDefault(x => x.GatewayName.Equals(gateway, StringComparison.OrdinalIgnoreCase))
                   ?? sys.FirstOrDefault(x => x.GatewayName.Contains(gateway, StringComparison.OrdinalIgnoreCase));
            if (pick is null)
                return (null, $"Gateway '{gateway}' not found for {system}. Available: {string.Join(", ", sys.Select(x => x.GatewayName))}.");
        }
        else
        {
            pick = sys.FirstOrDefault(x => x.GatewayName.Equals("Europe", StringComparison.OrdinalIgnoreCase))
                   ?? sys.FirstOrDefault(x => x.GatewayName.Equals("Chicago Area", StringComparison.OrdinalIgnoreCase))
                   ?? sys.FirstOrDefault(x => x.GatewayName.Equals("Frankfurt", StringComparison.OrdinalIgnoreCase))
                   ?? sys[0];
        }
        var missing = pick.Missing();
        if (missing.Length > 0)
            return (null, $"Connection file {Path.GetFileName(pick.FilePath)} is missing: {missing}.");
        if (pick.sMdCnnctPtAgg.Length > 0 && pick.sMdCnnctPt.Length == 0) pick.sMdCnnctPt = pick.sMdCnnctPtAgg;
        return (pick, "");
    }

    /// <summary>Systems and gateways discovered from the user-supplied Rithmic connection files.</summary>
    public static List<object?> Catalog()
    {
        var list = new List<object?>();
        var groups = All()
            .GroupBy(x => x.SystemName, StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => g.Key.Equals("Rithmic Paper Trading", StringComparison.OrdinalIgnoreCase) ? 0 : 1)
            .ThenBy(g => g.Key, StringComparer.OrdinalIgnoreCase);
        foreach (var g in groups)
        {
            var gws = g.Select(x => x.GatewayName)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(x => x.Equals("Europe", StringComparison.OrdinalIgnoreCase) ? 0
                    : x.Equals("Chicago Area", StringComparison.OrdinalIgnoreCase) ? 1
                    : x.Equals("Frankfurt", StringComparison.OrdinalIgnoreCase) ? 2 : 3)
                .ThenBy(x => x, StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (gws.Count == 0) continue;
            list.Add(new Dictionary<string, object?>
            {
                ["name"] = g.First().SystemName,
                ["gateways"] = gws,
                ["default"] = gws.Contains("Europe") ? "Europe" : gws[0],
            });
        }
        return list;
    }
}
