#![recursion_limit = "512"]
// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
mod agent;
mod data;
mod engine;
mod live;
mod prop;
#[cfg(test)]
mod tests;
mod validation;

use agent::*;
use data::*;
use serde_json::{Value, json};
use std::{env, io::Read, path::PathBuf, process::Command};
use tiny_http::{Header, Method, Request, Response, Server};

fn open_browser() {
    let url = format!("http://{HOST}/");
    #[cfg(windows)]
    let _ = Command::new("rundll32.exe")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn();
    #[cfg(not(windows))]
    let _ = Command::new("xdg-open").arg(url).spawn();
}
fn header<'a>(req: &'a Request, k: &'static str) -> &'a str {
    req.headers()
        .iter()
        .find(|h| h.field.equiv(k))
        .map(|h| h.value.as_str())
        .unwrap_or_default()
}
fn send(req: Request, code: u16, mime: &str, body: Vec<u8>) {
    let mut res = Response::from_data(body)
        .with_status_code(code)
        .with_chunked_threshold(32_000_000);
    for (k, v) in [
        ("Content-Type", mime),
        ("Cache-Control", "no-store"),
        ("X-Content-Type-Options", "nosniff"),
        (
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        ),
    ] {
        res.add_header(Header::from_bytes(k, v).unwrap());
    }
    let _ = req.respond(res);
}
fn serve(headless: bool) -> Res<()> {
    let root = env::current_exe()
        .map_err(|e| e.to_string())?
        .parent()
        .unwrap()
        .to_path_buf();
    let src = env::var_os("QBIT_CSV").map(PathBuf::from);
    let pinned = env::var("QBIT_CSV_SHA256").ok();
    let server = match Server::http(HOST) {
        Ok(server) => server,
        Err(e) => {
            if !headless && client("describe_engine", &json!({})).is_ok() {
                open_browser();
                return Ok(());
            }
            return Err(format!("Cannot open {HOST}: {e}"));
        }
    };
    println!(
        "QBit Engine   |   http://{HOST}/\nReading {}\nKeep this window open. Close it to stop the engine.",
        src.as_ref().map_or_else(
            || "built-in synthetic NQ demo".into(),
            |p| p.display().to_string()
        )
    );
    live::warm();
    if !headless {
        open_browser()
    }
    let mut app = Dataset::load(src.as_deref(), pinned.as_deref()).and_then(|data| {
        let folder = root.join("runs").join(&data.sha256);
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let exposed = folder.join("reserve-opened.json").is_file();
        Ok(App {
            data,
            folder,
            source: src,
            allow: false,
            reserve: false,
            exposed,
            rev: 0,
            event: Value::Null,
            ui: Value::Null,
        })
    });
    if let Ok(a) = &app {
        println!(
            "Ready. {} bars in daytime windows. No active strategy.",
            a.data.visible
        )
    } else if let Err(e) = &app {
        eprintln!("{e}")
    }
    for mut req in server.incoming_requests() {
        if header(&req, "Host") != HOST {
            send(req, 403, "text/plain", vec![]);
            continue;
        }
        if *req.method() == Method::Get {
            let (mime, content) = match req.url() {
                "/" => ("text/html; charset=utf-8", include_str!("../ui/index.html")),
                "/app.js" => (
                    "text/javascript; charset=utf-8",
                    include_str!("../ui/app.js"),
                ),
                "/style.css" => ("text/css; charset=utf-8", include_str!("../ui/style.css")),
                "/icon.svg" => ("image/svg+xml", include_str!("../ui/icon.svg")),
                _ => {
                    send(req, 404, "text/plain", vec![]);
                    continue;
                }
            };
            send(req, 200, mime, content.as_bytes().to_vec());
            continue;
        }
        let panel = req.url() == "/panel";
        if *req.method() != Method::Post
            || !(panel || req.url() == "/tools")
            || header(&req, "X-Qbit") != "local"
            || !header(&req, "Content-Type").starts_with("application/json")
            || req.body_length().is_none_or(|n| n > 16384)
            || (panel || !header(&req, "Origin").is_empty())
                && header(&req, "Origin") != format!("http://{HOST}")
        {
            send(req, 403, "text/plain", vec![]);
            continue;
        }
        let mut body = String::new();
        let mut stop = false;
        let result = (|| -> Res<Value> {
            req.as_reader()
                .take(16385)
                .read_to_string(&mut body)
                .map_err(|e| e.to_string())?;
            let q: Value = serde_json::from_str(&body).map_err(|_| "Invalid JSON")?;
            if panel && q["name"] == "shutdown" {
                stop = true;
                return Ok(json!({"stopped":true}));
            }
            app.as_mut().map_err(|s| s.clone())?.invoke(
                q["name"].as_str().unwrap_or_default(),
                &q["arguments"],
                panel,
            )
        })();
        let response = match result {
            Ok(v) => json!({"result":v}),
            Err(e) => json!({"error":e}),
        };
        send(
            req,
            200,
            "application/json",
            response.to_string().into_bytes(),
        );
        if stop {
            // Let the local client receive the acknowledgement before Windows closes the socket.
            std::thread::sleep(std::time::Duration::from_millis(150));
            break;
        }
    }
    Ok(())
}
fn start() -> Res<()> {
    let args: Vec<String> = env::args().collect();
    match args.get(1).map(String::as_str) {
        None => serve(false),
        Some("serve") => serve(true),
        Some("mcp") => {
            mcp();
            Ok(())
        }
        Some("map") => {
            println!("{}", serde_json::to_string_pretty(&tools()).unwrap());
            Ok(())
        }
        Some("agent") => {
            let name = args.get(2).ok_or("Expected an engine tool name")?;
            let raw = args.get(3).cloned().unwrap_or_else(|| "{}".into());
            let raw = if raw == "-" {
                std::io::read_to_string(std::io::stdin()).map_err(|e| e.to_string())?
            } else {
                raw
            };
            let a: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            println!("{}", client(name, &a)?);
            Ok(())
        }
        _ => Err("Use QBitEngine.exe [serve | map | mcp | agent TOOL JSON]".into()),
    }
}
fn main() {
    if let Err(e) = start() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
