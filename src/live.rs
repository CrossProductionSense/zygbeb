// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
//! Local live-feed bridge (Rithmic Paper). The engine proxies a small loopback
//! HTTP service run by the C# bridge process `QBitEngineLive.exe`; no orders are
//! routed here. Only live market data is read.

use crate::data::Res;
use serde_json::{Value, json};
use std::{
    io::{Read, Write},
    net::TcpStream,
    path::PathBuf,
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

pub const DEFAULT_ADDR: &str = "127.0.0.1:38428";
static LAUNCH_TRIED: AtomicBool = AtomicBool::new(false);

fn addr() -> String {
    std::env::var("QBIT_LIVE_ADDR")
        .ok()
        .filter(|s| {
            s.strip_prefix("127.0.0.1:")
                .is_some_and(|p| p.parse::<u16>().is_ok_and(|port| port > 0))
        })
        .unwrap_or_else(|| DEFAULT_ADDR.to_string())
}

fn port() -> u16 {
    addr()
        .rsplit_once(':')
        .and_then(|(_, p)| p.parse().ok())
        .unwrap_or(38428)
}

fn offline(message: &str, starting: bool) -> Value {
    json!({
        "ok": true, "available": false, "state": "offline", "bridge": false,
        "user": null, "system": null, "gateway": null, "symbols": [],
        "message": message, "since": null, "last_tick": null,
        "version": crate::agent::VER, "starting": starting,
        "catalog": null,
        "capabilities": {
            "timeframes": ["15s", "1m", "5m"],
            "ranges": ["60m", "120m", "390m", "prev", "1d", "1w", "1m"],
            "trade_history_sessions": 5
        }
    })
}

/// Minimal HTTP/1.1 client for the loopback bridge (JSON, Connection: close).
fn http(method: &str, path: &str, body: Option<&str>) -> Res<Value> {
    http_timeout(method, path, body, 4000)
}

fn http_timeout(method: &str, path: &str, body: Option<&str>, timeout_ms: u64) -> Res<Value> {
    let a = addr();
    let mut stream = TcpStream::connect(&a).map_err(|e| format!("offline: {e}"))?;
    stream
        .set_read_timeout(Some(Duration::from_millis(timeout_ms)))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_millis(timeout_ms)))
        .map_err(|e| e.to_string())?;
    let payload = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: {a}\r\nX-Qbit: local\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{payload}",
        payload.len()
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    stream
        .take(32_000_000)
        .read_to_end(&mut raw)
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| "Bad response from live bridge".to_string())?;
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse::<u16>().ok())
        .unwrap_or(0);
    let parsed: Value =
        serde_json::from_str(body).map_err(|e| format!("Bad JSON from live bridge: {e}"))?;
    if status >= 500 {
        return Err(parsed["error"]
            .as_str()
            .unwrap_or("Live bridge error")
            .to_string());
    }
    Ok(parsed)
}

fn bridge_exe() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("QBIT_LIVE_EXE") {
        let p = PathBuf::from(p);
        if p.is_file() {
            return Some(p);
        }
    }
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let candidates = [
        dir.join("live").join("QBitEngineLive.exe"),
        dir.join("QBitEngineLive.exe"),
        dir.join("..")
            .join("..")
            .join("bridge")
            .join("dist")
            .join("QBitEngineLive.exe"),
        dir.join("..")
            .join("..")
            .join("bridge")
            .join("bin")
            .join("Release")
            .join("net10.0")
            .join("QBitEngineLive.exe"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

fn spawn_bridge() -> bool {
    if LAUNCH_TRIED.swap(true, Ordering::SeqCst) {
        return false;
    }
    let Some(exe) = bridge_exe() else {
        return false;
    };
    let mut cmd = Command::new(&exe);
    cmd.arg("serve").arg("--port").arg(port().to_string());
    if let Some(parent) = exe.parent() {
        cmd.current_dir(parent);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.spawn().is_ok()
}

/// Launch the bridge in the background when QBit Engine starts (best effort).
pub fn warm() {
    if TcpStream::connect(addr()).is_ok() {
        return;
    }
    spawn_bridge();
}

/// True when the bridge process could be located on disk.
fn bridge_installed() -> bool {
    bridge_exe().is_some()
}

fn wait_for_bridge(ms: u64) -> bool {
    let deadline = std::time::Instant::now() + Duration::from_millis(ms);
    while std::time::Instant::now() < deadline {
        if TcpStream::connect(addr()).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    false
}

fn ensure_bridge() -> bool {
    if TcpStream::connect(addr()).is_ok() {
        return true;
    }
    let launched = spawn_bridge();
    wait_for_bridge(if launched { 4000 } else { 0 })
}

pub fn status() -> Value {
    match http("GET", "/status", None) {
        Ok(v) => v,
        Err(_) => {
            let installed = bridge_installed();
            let started = if installed { spawn_bridge() } else { false };
            let msg = if started {
                "Live bridge is starting..."
            } else if installed {
                "Live bridge is not responding. It may still be starting; retry in a moment."
            } else {
                "Live bridge not installed. Place QBitEngineLive.exe in the live\\ folder next to QBitEngine.exe."
            };
            offline(msg, started)
        }
    }
}

/// Bridge status for the agent, non-spawning variant used by server startup.
fn arg_symbol(a: &Value) -> Res<String> {
    let s = a["symbol"]
        .as_str()
        .unwrap_or("NQ")
        .trim()
        .to_ascii_uppercase();
    if s.is_empty() || s.len() > 12 || !s.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Invalid symbol (use 1-12 letters/digits, e.g. NQ)".into());
    }
    Ok(s)
}

const TIMEFRAMES: [&str; 3] = ["15s", "1m", "5m"];
const RANGES: [&str; 7] = ["60m", "120m", "390m", "prev", "1d", "1w", "1m"];
const OFFLINE_HINT: &str =
    "Live bridge is offline. Open the Live tab to start it, or run QBitEngineLive.exe serve.";

fn arg_tf(a: &Value) -> Res<String> {
    let tf = a["tf"].as_str().unwrap_or("1m").trim().to_ascii_lowercase();
    if !TIMEFRAMES.contains(&tf.as_str()) {
        return Err("Invalid tf (use 15s, 1m or 5m)".into());
    }
    Ok(tf)
}

fn arg_range(a: &Value) -> Res<String> {
    if let Some(r) = a["range"].as_str().map(|s| s.trim().to_ascii_lowercase()) {
        if RANGES.contains(&r.as_str()) {
            return Ok(r);
        }
        if !r.is_empty() {
            return Err("Invalid range (use 60m, 120m, 390m, prev, 1d, 1w or 1m)".into());
        }
    }
    if let Some(m) = a["minutes"].as_u64() {
        if !(1..=44640).contains(&m) {
            return Err("minutes must be between 1 and 44640".into());
        }
        return Ok(format!("{m}m"));
    }
    Ok("390m".to_string())
}

fn bridge_get(path: &str) -> Res<Value> {
    let v = http("GET", path, None).map_err(|_| OFFLINE_HINT.to_string())?;
    if v["ok"] == false {
        return Err(v["error"]
            .as_str()
            .unwrap_or("Live data is unavailable")
            .to_string());
    }
    Ok(v)
}

pub fn bars(a: &Value) -> Res<Value> {
    let symbol = arg_symbol(a)?;
    let tf = arg_tf(a)?;
    let range = arg_range(a)?;
    bridge_get(&format!("/bars?symbol={symbol}&tf={tf}&range={range}"))
}

pub fn quote(a: &Value) -> Res<Value> {
    let symbol = arg_symbol(a)?;
    bridge_get(&format!("/quote?symbol={symbol}"))
}

pub fn trades(a: &Value) -> Res<Value> {
    let symbol = arg_symbol(a)?;
    let tf = arg_tf(a)?;
    let range = arg_range(a)?;
    let min = a["min"].as_u64().unwrap_or(10).clamp(1, 1_000_000);
    let max = a["max"].as_u64().unwrap_or(0).min(1_000_000);
    let sd = a["sd"].as_f64().unwrap_or(0.0).clamp(0.0, 20.0);
    let window = a["sd_window"]
        .as_str()
        .unwrap_or("session")
        .trim()
        .to_ascii_lowercase();
    if !matches!(window.as_str(), "session" | "weekly" | "monthly") {
        return Err("Invalid sd_window (use session, weekly or monthly)".into());
    }
    let sd_s = if sd.fract() == 0.0 {
        format!("{}", sd as i64)
    } else {
        format!("{sd}")
    };
    bridge_get(&format!(
        "/trades?symbol={symbol}&tf={tf}&range={range}&min={min}&max={max}&sd={sd_s}&sd_window={window}"
    ))
}

pub fn book(a: &Value) -> Res<Value> {
    let symbol = arg_symbol(a)?;
    bridge_get(&format!("/book?symbol={symbol}"))
}

fn safe_token(s: &str, extra: &[char]) -> bool {
    !s.is_empty()
        && s.len() <= 40
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(&c))
}

pub fn options_status() -> Value {
    match http_timeout("GET", "/options/status", None, 30_000) {
        Ok(v) => v,
        Err(e) => json!({
            "ok": false, "available": false, "error": e, "message": format!("Options feed unavailable: {e}"),
            "bridge": format!("http://{}", addr())
        }),
    }
}

/// SPX options exposure heatmap data (per-minute, per-strike) from the open
/// options-data.orderflowtrading.net feed, proxied through the local bridge.
pub fn options_heatmap(a: &Value) -> Res<Value> {
    let exposure = a["exposure"]
        .as_str()
        .unwrap_or("gamma")
        .trim()
        .to_ascii_lowercase();
    if !safe_token(&exposure, &['-']) {
        return Err("Invalid exposure (use gamma, vanna, charm, delta, dex-retail, dex-pros, dex-firms, dex-brokers or dex-all)".into());
    }
    let bucket = a["bucket"]
        .as_str()
        .unwrap_or("0dte")
        .trim()
        .to_ascii_lowercase();
    if !safe_token(&bucket, &['_']) {
        return Err("Invalid bucket (use all, 0dte, next_expiry, 0_7dte, this_week, week_rest, expiry_2, expiry_3, expiry_4, opex or eom)".into());
    }
    let mut path = format!("/options/heatmap?exposure={exposure}&bucket={bucket}");
    if let Some(d) = a["date"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        if !safe_token(d, &['-']) || d.len() != 10 {
            return Err("Invalid date (use YYYY-MM-DD)".into());
        }
        path.push_str(&format!("&date={d}"));
    }
    if let Some(rev) = a["rev"].as_u64() {
        path.push_str(&format!("&rev={rev}"));
    }
    if let Some(since) = a["since"].as_u64() {
        path.push_str(&format!("&since={since}"));
    }
    http_timeout("GET", &path, None, 120_000).map_err(|e| format!("Options feed unavailable: {e}"))
}

/// Panel-only. Credentials go to the local bridge for this session.
pub fn connect(a: &Value) -> Res<Value> {
    let user = a["user"].as_str().unwrap_or_default().trim().to_string();
    let pass = a["pass"].as_str().unwrap_or_default().to_string();
    if user.is_empty() {
        return Err("Email / user id is required".into());
    }
    if pass.is_empty() {
        return Err("Password is required".into());
    }
    if user.len() > 254 || pass.len() > 256 {
        return Err("Credentials are too long".into());
    }
    let mut body = json!({"user": user, "pass": pass});
    for key in ["system", "gateway", "exchange"] {
        if let Some(v) = a[key].as_str().filter(|s| !s.trim().is_empty()) {
            body[key] = json!(v.trim());
        }
    }
    if let Some(syms) = a.get("symbols") {
        match syms {
            Value::String(s) if !s.trim().is_empty() => body["symbols"] = json!(s.trim()),
            Value::Array(_) => body["symbols"] = syms.clone(),
            _ => {}
        }
    }
    let payload = body.to_string();
    let mut last_err = String::new();
    for attempt in 0..3 {
        match http("POST", "/login", Some(&payload)) {
            Ok(v) => {
                if v["ok"] == false {
                    return Err(v["error"]
                        .as_str()
                        .unwrap_or("Rithmic login was refused")
                        .to_string());
                }
                return Ok(v);
            }
            Err(e) => {
                last_err = e;
                if attempt == 0 && ensure_bridge() {
                    continue;
                }
                if attempt == 0 {
                    break;
                }
            }
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    if bridge_installed() {
        Err(format!(
            "Live bridge is offline or not responding: {last_err}"
        ))
    } else {
        Err(
            "Live bridge is not installed. Place QBitEngineLive.exe in the live\\ folder next to QBitEngine.exe."
                .to_string(),
        )
    }
}

pub fn disconnect() -> Res<Value> {
    http("POST", "/logout", Some("{}")).map_err(|_| "Live bridge is offline.".to_string())
}

pub fn hint_message() -> Value {
    json!({
        "view": "live",
        "bridge": format!("http://{}", addr()),
        "installed": bridge_installed(),
        "live_tools": ["live_status", "live_quote", "live_bars", "live_trades", "live_book"],
        "options_tools": ["options_status", "options_heatmap"],
        "execution": false,
    })
}
