# SPX options exposure API

Reference for the third-party, read-only options-exposure service that powers the **Options** tab of QBit Engine. The recorded sessions and examples below are a snapshot from development. Availability can change. Follow the provider’s terms before requesting data. It is a third-party, unauthenticated service; treat it as best-effort and cache what you draw.

- **Base URL:** `https://options-data.orderflowtrading.net`
- **Auth:** none. A plain anonymous `GET` returns the data. No key, cookie or header is required.
- **Symbol:** `SPX` only. Other tickers are not populated.
- **Transport:** HTTPS behind nginx; `Cache-Control: max-age=5` on `/live`.
- **Network:** force IPv4. IPv6 paths have historically stalled the TLS handshake.
- **Body format:** gzip-compressed MessagePack (`.mpk.gz` is literal gzip, not zstd).
- **Content:** finished per-minute, per-strike exposure series already attributed to a participant class and already bucketed by expiration. There are no option quotes, IVs, chains or open interest to price.
- **Archive (checked 2026-12-21):** **112 sessions**, `2026-07-14` → `2026-12-18`, oldest first. It grows by one session per trading day. Nothing older than the first entry is served.
- **Weight:** a full session across all 156 streams is roughly 140 MB compressed. Fetch only the streams you render.

## Endpoints

| Method | Path | Returns |
|---|---|---|
| GET | `/v1/tickers/SPX/sessions` | Archive index: `[{"session":"2026-07-14","rev":321}, …]`, oldest first |
| GET | `/v1/tickers/SPX/live` | Current manifest for the active session: `{schemaVersion, ticker, session, rev, manifestUrl, publishedAtUnixMs, completeThroughUnixMs, streams{…}}` |
| GET | `/v1/tickers/SPX/sessions/{date}/{rev}` | Full manifest for that session/rev (about 250 KB) |
| GET | `/chunks/SPX/{date}/{family}/{name}_{sha12}.mpk.gz` | One chunk body |

`GET /` and `GET /v1/tickers` return 404 with an empty body; that is normal. `session` is an expiration date, not a trading day (for 0DTE they coincide). `/live` lists only streams that have published chunks so far; the full 156-stream set is in `/sessions/{date}/{rev}`.

### Manifest entry

```json
{
  "url": "/chunks/SPX/2026-12-18/strikes/gex_mm_0dte/h04_44694a212d3e.mpk.gz",
  "sha256": "44694a212d3e…",
  "size": 95132,
  "fromUnixMs": 1797584400000,
  "toUnixMs": 1797627000000
}
```

Chunks are hourly and named `h{HH}_{sha12}`. URLs change when `rev` changes; a stale URL returns 404 rather than old bytes. Always verify the `sha256` from the manifest.

## Decoding

`gzip → MessagePack`. The top level of a chunk is a **list**; the `streams` map exists only in the manifest.

```python
import gzip, hashlib, json, urllib.request, msgpack

BASE = "https://options-data.orderflowtrading.net"

def get(path: str) -> bytes:
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "QBit Engine demo"})
    return urllib.request.urlopen(req, timeout=30).read()

def manifest(session: str, rev: int):
    return json.loads(get(f"/v1/tickers/SPX/sessions/{session}/{rev}"))

def chunk(entry):
    raw = get(entry["url"])
    assert hashlib.sha256(raw).hexdigest() == entry["sha256"]
    return msgpack.unpackb(gzip.decompress(raw), strict_map_key=False, raw=False)

m = manifest("2026-12-18", 2076)
stream = m["streams"]["strikes.gex.mm.0dte"]
frame = chunk(stream["chunks"][-1])[6][-1]   # envelope[6] is the frames list
print(len(frame[3]), "strikes")               # frame = [1, ts_ms, spot, strikes[], calls[], puts[], …]
```

`tools/options_api_demo.py` in this repository is a working CLI (`pip install msgpack`): `sessions`, `live`, `manifest`, `fetch`, `dump`.

## Streams — 156 in six families

| Family | Count | Contents |
|---|---|---|
| `strikes.<greek>.<class>.<bucket>` | 88 | Per-minute standing exposure per strike, by participant class |
| `flow.dex.<class>.<bucket>` | 44 | Per-minute traded flow, sparse strike axis (only strikes that traded) |
| `pressure.<bucket>` | 11 | One scalar per minute plus spot |
| `surface.{observed,forecast,nextday}` | 3 | Full Greek grid, one array per strike per minute |
| `plane.<greek>.{observed,forecast,nextday}` | 9 | Same grid, float32-packed |
| `levels.gamma.v1` | 1 | Computed horizontal levels (walls / flip) |

### Greeks

| Code | Meaning |
|---|---|
| `gex` | Gamma exposure — dealer gamma per strike |
| `dex` | Delta exposure (notional direction) |
| `vex` | Vanna exposure (vol-shock sensitivity) |
| `cex` | Charm exposure (decay-driven) |

`gex`, `vex`, `cex` are published for `mm` (market makers) only. `dex` exists for all five classes.

### Participant classes

`mm` dealers · `firm` proprietary firms · `broker` broker-routed · `procust` processed customer flow · `nonprocust` unsigned customer flow.

### Expiration buckets

`0dte` (today), `0_7dte` (0–7 DTE), `next_expiry`, `this_week`, `week_rest`, `expiry_2`, `expiry_3`, `expiry_4`, `opex`, `eom`, `all` (every listed expiry summed).

`0dte` is a pin/convexity read; `all` is the structural regime. `eom` can equal `expiry_4` and both move with the calendar. Buckets are aliases resolved by the service.

## Row layouts

### `strikes.<greek>.<class>.<bucket>`

```
[1, "SPX", session, greek, class, bucket, frames]
frame = [1, ts_ms, spot, strikes[], calls[], puts[], expiry_ms, bool, session_end_ms, flag]
```

`strikes`, `calls`, `puts` are equally long and index-aligned. Negative call gamma at a strike is normal. The strike axis can change intraday (the 0DTE stream adds and removes strikes), so do not assume one axis for the whole session. Frames are sparse in time: minutes are missing pre/post market and in thin buckets.

Frames in the current feed run roughly 04:00–16:00 New York time (about 714 frames for a full 0DTE session; other buckets can differ). A full session is commonly 533–756 strikes.

### `flow.dex.<class>.<bucket>`

Same shape as `strikes.*`, but with a **sparse** strike axis — only strikes that traded in that minute (usually 50–60 entries). Magnitudes are small (single digits to low tens). Do not align it with `strikes.*` axes by position. There is no `mm` flow variant; dealer flow is represented by `strikes.*`.

### `pressure.<bucket>`

```
[1, "SPX", session, bucket, ts[], spot[], series[], series_dup[], session_end_ms]
```

One value per minute (about 343); `series_dup` equals `series`. Values are roughly −100…+120. Treat it as an opaque derived series: positive suggests buying pressure, negative selling pressure, but the formula is not published.

### `surface.{observed,forecast,nextday}`

```
[1, "SPX", session, kind, strikes[], rows]
row = [ts_ms, ts_ms, [value per strike]]
```

`observed` is measured, `forecast` is the projected remainder of the session, `nextday` is a next-session projection. Axes are about 242 strikes.

### `plane.<greek>.<kind>`

```
[1, "SPX", session, kind, greek, strikes[], ts[], last_ts_ms, ticks, packed]
```

`packed` is little-endian float32, length `4 × len(strikes) × len(ts)`, reshaped `[strike][ts]`. Guard for sentinel or huge values (up to ±3.4e38, occasionally non-finite). Some streams have `-head`, `-t0`, `-t1` shards: stitch them by `fromUnixMs`/`toUnixMs`.

### `levels.gamma.v1`

```
[1, "SPX", session, "gamma", 1, bundle, null]
bundle = [strike_axis[242], ts_axis[343], last_ts_ms, step_ms, [side_down, side_up]]
side   = [2, ts_offset, overlays[], strike_idx[], strength[], secondary_idx[], greek_value[]]
```

The strike axis is 2.5 points apart and the arrays hold **indices** into it: `price = axis[0] + idx * 2.5`. Two chunks per session: `gamma-observed` and `gamma-outlook`. `outlook` is a forward projection.

## Indicator concepts and useful views

| View | Stream to read |
|---|---|
| Dealer gamma / net-GEX profile | `strikes.gex.mm.<bucket>` |
| Dealer delta profile | `strikes.dex.mm.<bucket>` |
| Vanna / charm profiles | `strikes.vex.mm.<bucket>`, `strikes.cex.mm.<bucket>` |
| Per-class delta flow tape | `flow.dex.<class>.<bucket>` |
| Delta-pressure gauge | `pressure.<bucket>` |
| Gamma/vanna/charm heatmap | `surface.*`, `plane.*` |
| Walls / flip levels | `levels.gamma.v1` |

Net exposure at a strike is `calls[i] + puts[i]`. Values are already in display scale: do not multiply by contract size or clamp. The sign crossing of the cumulative profile is a common "flip" read.

## How QBit Engine uses the API

### Bridge endpoints (loopback, `http://127.0.0.1:38428`)

| Route | Parameters | Returns |
|---|---|---|
| `GET /options/status` | none | `ok`, `available`, `base`, `session`, `rev`, `publishedAt`, `completeThrough`, `sessionCount`, `firstSession`, `lastSession`, `sessions`, `streams[*]`, `exposures[*]`, `buckets[*]`, `serverTime` |
| `GET /options/heatmap` | `exposure`, `bucket`, optional `date`, `rev`, `since` | `ok`, `session`, `rev`, `stream`, `exposure`, `label`, `greek`, `class`, `metric`, `bucket`, `bucketLabel`, `completeThrough`, `axisConstant`, `frameCount`, `frames`, optional `strikes`, `serverTime`, `historical` |

Bridge implementation: `bridge/OptionsFeed.cs` (fetch/decode/cache) and `bridge/MsgPack.cs` (MessagePack reader). It forces IPv4, verifies size and SHA-256 of every chunk, caches decoded chunks (LRU, 180), caches manifests by session/rev, and only fetches chunks newer than `since` for incremental polling.

### Exposure mapping

| `exposure` | Stream | Label |
|---|---|---|
| `gamma` | `strikes.gex.mm.<bucket>` | Gamma — dealers |
| `vanna` | `strikes.vex.mm.<bucket>` | Vanna — dealers |
| `charm` | `strikes.cex.mm.<bucket>` | Charm — dealers |
| `delta` | `strikes.dex.mm.<bucket>` | Delta — dealers |
| `dex-retail` | `strikes.dex.nonprocust.<bucket>` | Delta — retail |
| `dex-pros` | `strikes.dex.procust.<bucket>` | Delta — pros |
| `dex-firms` | `strikes.dex.firm.<bucket>` | Delta — firms |
| `dex-brokers` | `strikes.dex.broker.<bucket>` | Delta — brokers |
| `dex-all` | `procust` + `nonprocust` summed by timestamp | Delta — all customers |

Bucket names are passed through unchanged: `all`, `0dte`, `next_expiry`, `0_7dte`, `this_week`, `week_rest`, `opex`, `eom`, `expiry_2`, `expiry_3`, `expiry_4`.

### Engine agent tools

```powershell
.\qbit.ps1 options_status
.\qbit.ps1 options_heatmap '{"exposure":"gamma","bucket":"0dte"}'
.\qbit.ps1 options_heatmap '{"exposure":"vanna","bucket":"0_7dte"}'
.\qbit.ps1 options_heatmap '{"exposure":"gamma","bucket":"all","date":"2026-12-18"}'
.\qbit.ps1 options_heatmap '{"exposure":"gamma","bucket":"0dte","since":1797627540000}'
```

The UI fetches `/options/heatmap` through the Rust proxy (`src/live.rs`), renders the heatmap on a canvas, draws ES 1-minute candles from `live_bars`, and computes the ES–SPX basis offset for every visible window (median of matched minutes; latest ES minus spot as fallback). It polls ES bars and new frames every five seconds. The session picker opens archived dates; for older dates the UI tries `prev` or a month of 1-minute ES bars to find the matching Rithmic session.

## Pitfalls

- A chunk is a **list**, never a dict. Do not look for `o["streams"]` in a chunk.
- `.mpk.gz` is gzip (`1f 8b`), not zstd.
- `gex`/`vex`/`cex` have no `firm`/`broker`/`procust`/`nonprocust` variants. Decide from manifest keys.
- The last chunk of a session may be post-close padding with empty strike arrays. Walk chunks backwards until you find non-empty frames.
- `flow.*` axes are sparse. Do not index them by position expecting `strikes.*` axes.
- `plane.*` contains sentinels and occasional huge cells. Guard before scaling.
- Minutes are absent pre/post market and in thin buckets. Plot gaps, do not interpolate.
- Always verify SHA-256. Chunks are re-sharded on every `rev` change.
- `/live` advertises `max-age=5`. Poll no faster than that and cache the session manifest.
- The service is someone else's: handle 404/429/503 with backoff and keep a local cache.
- Only SPX exists. Map ES/SPY/NQ client-side; in QBit Engine the price axis is ES and the heatmap uses the measured ES–SPX basis.
- There is no overlap between this archive (starting 2026-07-14) and the historical NQ CSV in QBit Engine (ending 2026-04-29). Use it for live/forward work or add a newer NQ dataset.

## Provenance and terms

The API documentation describes observed behavior only. The service belongs to its operator and is unauthenticated today; it may change, require a key or close at any time. Values are signed exposures in the platform's display scale. Signs and magnitudes are taken as published.

A standalone decoder is included as `tools/options_api_demo.py`:

```powershell
python -m pip install msgpack
python tools\options_api_demo.py sessions
python tools\options_api_demo.py live
python tools\options_api_demo.py fetch strikes.gex.mm.0dte --date 2026-12-18 --frames 3
```


---

[📡 free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
