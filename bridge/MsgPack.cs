// free signals: https://194-242-56-10.sslip.io/m/gh
using System.Buffers.Binary;
using System.Text;

namespace QBitEngineLive;

/// <summary>Small, self-contained MessagePack reader used for the SPX options chunks.</summary>
internal static class MsgPack
{
    public static object? Parse(byte[] data)
    {
        var pos = 0;
        return Read(data, ref pos);
    }

    private static object? Read(byte[] d, ref int p)
    {
        if (p >= d.Length) throw new InvalidDataException("MessagePack input ended early.");
        var b = d[p++];
        if (b <= 0x7f) return (long)b;
        if (b >= 0xe0) return (long)(sbyte)b;
        if ((b & 0xe0) == 0xa0) return ReadStr(d, ref p, b & 0x1f);
        if ((b & 0xf0) == 0x90) return ReadArray(d, ref p, b & 0x0f);
        if ((b & 0xf0) == 0x80) return ReadMap(d, ref p, b & 0x0f);
        switch (b)
        {
            case 0xc0: return null;
            case 0xc2: return false;
            case 0xc3: return true;
            case 0xc4: { var n = d[p++]; return ReadBin(d, ref p, n); }
            case 0xc5: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; return ReadBin(d, ref p, n); }
            case 0xc6: { var n = (int)BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; return ReadBin(d, ref p, n); }
            case 0xc7: { var n = d[p++]; p++; return ReadBin(d, ref p, n); }
            case 0xc8: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; p++; return ReadBin(d, ref p, n); }
            case 0xc9: { var n = (int)BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; p++; return ReadBin(d, ref p, n); }
            case 0xca: { var f = BinaryPrimitives.ReadSingleBigEndian(d.AsSpan(p)); p += 4; return (double)f; }
            case 0xcb: { var f = BinaryPrimitives.ReadDoubleBigEndian(d.AsSpan(p)); p += 8; return f; }
            case 0xcc: return (long)d[p++];
            case 0xcd: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; return (long)n; }
            case 0xce: { var n = BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; return (long)n; }
            case 0xcf: { var n = BinaryPrimitives.ReadUInt64BigEndian(d.AsSpan(p)); p += 8; return n <= long.MaxValue ? (long)n : (object)(double)n; }
            case 0xd0: return (long)(sbyte)d[p++];
            case 0xd1: { var n = BinaryPrimitives.ReadInt16BigEndian(d.AsSpan(p)); p += 2; return (long)n; }
            case 0xd2: { var n = BinaryPrimitives.ReadInt32BigEndian(d.AsSpan(p)); p += 4; return (long)n; }
            case 0xd3: { var n = BinaryPrimitives.ReadInt64BigEndian(d.AsSpan(p)); p += 8; return n; }
            case 0xd4: { p++; return ReadBin(d, ref p, 1); }
            case 0xd5: { p++; return ReadBin(d, ref p, 2); }
            case 0xd6: { p++; return ReadBin(d, ref p, 4); }
            case 0xd7: { p++; return ReadBin(d, ref p, 8); }
            case 0xd8: { p++; return ReadBin(d, ref p, 16); }
            case 0xd9: { var n = d[p++]; return ReadStr(d, ref p, n); }
            case 0xda: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; return ReadStr(d, ref p, n); }
            case 0xdb: { var n = (int)BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; return ReadStr(d, ref p, n); }
            case 0xdc: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; return ReadArray(d, ref p, n); }
            case 0xdd: { var n = (int)BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; return ReadArray(d, ref p, n); }
            case 0xde: { var n = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(p)); p += 2; return ReadMap(d, ref p, n); }
            case 0xdf: { var n = (int)BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(p)); p += 4; return ReadMap(d, ref p, n); }
            default: throw new InvalidDataException($"Unsupported MessagePack byte 0x{b:x2}.");
        }
    }

    private static string ReadStr(byte[] d, ref int p, int n)
    {
        var s = Encoding.UTF8.GetString(d, p, n);
        p += n;
        return s;
    }

    private static byte[] ReadBin(byte[] d, ref int p, int n)
    {
        var b = new byte[n];
        Buffer.BlockCopy(d, p, b, 0, n);
        p += n;
        return b;
    }

    private static List<object?> ReadArray(byte[] d, ref int p, int n)
    {
        var list = new List<object?>(n);
        for (var i = 0; i < n; i++) list.Add(Read(d, ref p));
        return list;
    }

    private static Dictionary<string, object?> ReadMap(byte[] d, ref int p, int n)
    {
        var map = new Dictionary<string, object?>(n);
        for (var i = 0; i < n; i++)
        {
            var k = Read(d, ref p);
            map[k?.ToString() ?? ""] = Read(d, ref p);
        }
        return map;
    }
}
