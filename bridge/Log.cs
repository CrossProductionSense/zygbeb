// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
using System.Text;

namespace QBitEngineLive;

/// <summary>Tiny append-only log writer. Secrets are never logged.</summary>
internal static class Log
{
    private static readonly object Gate = new();
    private static string? _path;

    public static void Open(string path)
    {
        lock (Gate)
        {
            try
            {
                var dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                if (File.Exists(path) && new FileInfo(path).Length > 2 * 1024 * 1024)
                {
                    var old = path + ".old";
                    File.Delete(old);
                    File.Move(path, old);
                }
            }
            catch { /* logging must never break the feed */ }
            _path = path;
        }
    }

    public static void Line(string message)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}";
        lock (Gate)
        {
            try { Console.WriteLine(message); } catch { }
            if (_path is null) return;
            try { File.AppendAllText(_path, line + Environment.NewLine, Encoding.UTF8); } catch { }
        }
    }
}
