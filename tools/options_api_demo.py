#!/usr/bin/env python3
# 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
"""Standalone SPX options exposure API probe for QBit Engine.

The options service publishes finished per-minute, per-strike exposure series as
gzip-compressed MessagePack chunks. This demo verifies a chunk's SHA-256, decodes
it and prints a summary. It needs `msgpack` (pip install msgpack).

    python tools/options_api_demo.py sessions
    python tools/options_api_demo.py live
    python tools/options_api_demo.py manifest 2026-12-18 2076
    python tools/options_api_demo.py fetch strikes.gex.mm.0dte --date 2026-12-18 --frames 3
    python tools/options_api_demo.py dump somefile.mpk.gz

The same data is available inside QBit Engine through `options_status` and
`options_heatmap`, and from the local bridge at http://127.0.0.1:38428/options/.
"""

import argparse
import gzip
import hashlib
import json
import sys
import urllib.request

import msgpack

BASE = "https://options-data.orderflowtrading.net"


def get(path: str) -> bytes:
    req = urllib.request.Request(
        BASE + path, headers={"User-Agent": "QBit Engine options probe"}
    )
    return urllib.request.urlopen(req, timeout=40).read()


def get_json(path: str):
    return json.loads(get(path))


def decode(raw: bytes):
    if raw[:2] != b"\x1f\x8b":
        raise ValueError("not gzip (chunk bodies are always gzip)")
    return msgpack.unpackb(gzip.decompress(raw), strict_map_key=False, raw=False)


def skeleton(obj, depth=0, max_items=3):
    """Print the envelope shape without dumping huge arrays."""
    pad = "  " * depth
    if isinstance(obj, list):
        print(f"{pad}list[{len(obj)}]")
        for i, value in enumerate(obj[:max_items]):
            if isinstance(value, (list, dict)) and depth < 2:
                skeleton(value, depth + 1)
            else:
                print(f"{pad}  [{i}] {type(value).__name__} {str(value)[:80]}")
        if len(obj) > max_items:
            print(f"{pad}  ... {len(obj) - max_items} more")
    elif isinstance(obj, dict):
        print(f"{pad}dict {list(obj)[:12]}")
        for key, value in list(obj.items())[:max_items]:
            if isinstance(value, (list, dict)) and depth < 2:
                print(f"{pad}  {key}:")
                skeleton(value, depth + 2)
            else:
                print(f"{pad}  {key} = {str(value)[:80]}")
    else:
        print(f"{pad}{type(obj).__name__} {str(obj)[:80]}")


def archive_rev(session: str) -> int:
    for item in get_json("/v1/tickers/SPX/sessions"):
        if item["session"] == session:
            return int(item["rev"])
    raise SystemExit(f"Unknown session: {session}")


def fetch_stream(session: str, rev: int, stream: str, show_frames: int):
    manifest = get_json(f"/v1/tickers/SPX/sessions/{session}/{rev}")
    entries = manifest["streams"][stream]["chunks"]
    family = stream.split(".")[0]
    frames_out = []
    last = None
    for entry in reversed(entries):
        raw = get(entry["url"])
        if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
            raise SystemExit(f"sha256 mismatch for {entry['url']}")
        obj = decode(raw)
        last = obj
        if family in ("strikes", "flow") and isinstance(obj, list) and len(obj) > 6:
            frames = obj[6]
            if any(fr[3] for fr in frames):
                frames_out = frames
                break
    print("header:", [x if not isinstance(x, list) or len(x) < 8 else f"list[{len(x)}]" for x in last[:6]])
    if family in ("strikes", "flow") and frames_out:
        print(f"frames in last non-empty chunk: {len(frames_out)}")
        for fr in frames_out[-show_frames:]:
            top = sorted(range(len(fr[3])), key=lambda j: -abs(fr[4][j] + fr[5][j]))[:5]
            print(
                f"  ts={fr[1]} spot={fr[2]:.4f} strikes={len(fr[3])}",
                [(fr[3][j], round(fr[4][j] + fr[5][j], 2)) for j in top],
            )
    else:
        skeleton(last)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("sessions")
    sub.add_parser("live")
    m = sub.add_parser("manifest")
    m.add_argument("session")
    m.add_argument("rev", type=int)
    f = sub.add_parser("fetch")
    f.add_argument("stream")
    f.add_argument("--date", required=True)
    f.add_argument("--rev", type=int, default=0)
    f.add_argument("--frames", type=int, default=3, help="how many end frames to summarize")
    d = sub.add_parser("dump")
    d.add_argument("path")
    args = ap.parse_args()

    if args.cmd == "sessions":
        sessions = get_json("/v1/tickers/SPX/sessions")
        print(f"{len(sessions)} sessions")
        if sessions:
            print("first:", sessions[0])
            print("last:", sessions[-1])
        return 0
    if args.cmd == "live":
        live = get_json("/v1/tickers/SPX/live")
        print(json.dumps({k: live.get(k) for k in ("schemaVersion", "ticker", "session", "rev", "manifestUrl", "publishedAtUnixMs", "completeThroughUnixMs")}, indent=2))
        print("published streams:", list(live.get("streams", {}).keys()))
        return 0
    if args.cmd == "manifest":
        manifest = get_json(f"/v1/tickers/SPX/sessions/{args.session}/{args.rev}")
        streams = manifest.get("streams", {})
        print(f"session={manifest.get('session')} rev={manifest.get('rev')} streams={len(streams)}")
        for key in sorted(streams):
            print(" ", key, len(streams[key].get("chunks", [])), "chunks")
        return 0
    if args.cmd == "fetch":
        rev = args.rev or archive_rev(args.date)
        fetch_stream(args.date, rev, args.stream, max(1, args.frames))
        return 0
    if args.cmd == "dump":
        with open(args.path, "rb") as fh:
            skeleton(decode(fh.read()))
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
