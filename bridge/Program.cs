using System.Net.Http;
using System.Text;
using System.Text.Json;

namespace QBitEngineLive;

internal static class Program
{
    private const int DefaultPort = 38428;

    private static int Main(string[] args)
    {
        var cmd = "serve";
        var opts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < args.Length; i++)
        {
            var a = args[i];
            if (a.StartsWith("--", StringComparison.Ordinal))
            {
                var key = a[2..];
                if (i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal))
                {
                    opts[key] = args[++i];
                }
                else
                {
                    opts[key] = "true";
                }
            }
            else if (i == 0)
            {
                cmd = a.ToLowerInvariant();
            }
        }

        var home = opts.GetValueOrDefault("home");
        if (string.IsNullOrWhiteSpace(home))
            home = Environment.GetEnvironmentVariable("QBIT_LIVE_HOME");
        if (string.IsNullOrWhiteSpace(home))
            home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QBitEnginePublic");
        home = Path.GetFullPath(home);
        Directory.CreateDirectory(home);

        var port = DefaultPort;
        if (opts.TryGetValue("port", out var ps) && int.TryParse(ps, out var p) && p is > 0 and < 65536) port = p;
        else if (int.TryParse(Environment.GetEnvironmentVariable("QBIT_LIVE_PORT"), out var ep) && ep is > 0 and < 65536) port = ep;

        Log.Open(Path.Combine(home, "bridge.log"));

        switch (cmd)
        {
            case "stop":
                return SimplePost(port, "/shutdown");
            case "status":
                return StatusCommand(port);
            case "serve":
                return Serve(home, port);
            default:
                Console.WriteLine("Usage: QBitEngineLive.exe [serve|status|stop] [--home DIR] [--port N]");
                Console.WriteLine("  serve  (default) start the local bridge");
                Console.WriteLine("  status | stop   query or stop a running bridge");
                return cmd is "help" or "--help" or "-h" ? 0 : 2;
        }
    }

    private static int Serve(string home, int port)
    {
        Console.WriteLine($"QBitEngineLive {FeedController.Version}  |  home {home}  |  http://127.0.0.1:{port}/");
        var ctl = new FeedController(home);
        var api = new HttpApi(port, ctl);
        Console.CancelKeyPress += (_, e) =>
        {
            e.Cancel = true;
            api.Stop();
        };
        try
        {
            api.Run();
        }
        catch (Exception e)
        {
            Log.Line("serve failed: " + e.Message);
            return 1;
        }
        return 0;
    }

    private static int SimplePost(int port, string path)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            http.DefaultRequestHeaders.Add("X-Qbit", "local");
            var res = http.PostAsync($"http://127.0.0.1:{port}{path}", new StringContent("{}", Encoding.UTF8, "application/json")).GetAwaiter().GetResult();
            var text = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
            Console.WriteLine(text);
            return res.IsSuccessStatusCode ? 0 : 1;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"Bridge is not running on 127.0.0.1:{port}: {e.Message}");
            return 1;
        }
    }

    private static int StatusCommand(int port)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
            var text = http.GetStringAsync($"http://127.0.0.1:{port}/status").GetAwaiter().GetResult();
            try
            {
                using var doc = JsonDocument.Parse(text);
                Console.WriteLine(JsonSerializer.Serialize(doc.RootElement, new JsonSerializerOptions { WriteIndented = true }));
            }
            catch
            {
                Console.WriteLine(text);
            }
            return 0;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"Bridge is not running on 127.0.0.1:{port}: {e.Message}");
            return 1;
        }
    }
}
