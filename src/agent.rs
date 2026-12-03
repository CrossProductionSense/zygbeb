// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
use crate::{data::*, engine::*};
use serde_json::{Value, json};
use std::{
    fs::{self, OpenOptions},
    io::{BufRead, Read, Write},
    net::TcpStream,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
pub const HOST: &str = "127.0.0.1:38427";
pub const VER: &str = env!("CARGO_PKG_VERSION");
pub fn millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
}
pub fn tools() -> Value {
    let s = json!({"type":"string"});
    let n = json!({"type":"integer"});
    let b = json!({"type":"boolean"});
    let f = json!({"type":"number"});
    let config = json!({"type":"object","additionalProperties":false,"properties":{
    "start":s,"end":s,"split":s,"range_start":s,"range_minutes":n,"entry_cutoff":s,"flatten":s,
    "entry":{"enum":["close","touch"],"type":"string"},"direction":{"type":"string","enum":["both","long","short"]},
    "stop":{"type":"string","enum":["edge","mid","fixed"]},"stop_points":f,"target_r":f,"contracts":n,
    "fee_side":f,"slip_ticks":n,"exclude_flagged":b
    }});
    let defs = [
        (
            "validate_run",
            "Analyze saved results only. Returns risk, tails, uncertainty, trial adjustment and stability. Default capital 50000. Set detail for daily paths and group tables.",
            json!({"id":s,"capital":f,"detail":b}),
            vec!["id"],
        ),
        (
            "prop_plans",
            "Return editable futures evaluation rule presets with sources. No simulation.",
            json!({}),
            vec![],
        ),
        (
            "simulate_prop",
            "Explicitly requested simulation only, requires agent runs permission. Apply rules from prop_plans to saved fills. Dates inside trial, calendar-day horizon, optional rolling starts.",
            json!({"id":s,"rules":{"type":"object","description":"Copy the complete rules object of one prop_plans item. Review all assumptions."},"start":s,"end":s,"horizon":n,"rolling":b,"offset":n,"limit":n}),
            vec!["id", "rules", "start", "end", "horizon"],
        ),
        (
            "inspect_ui",
            "Return the last browser workspace snapshot, current setup, active report ID and session permissions.",
            json!({}),
            vec![],
        ),
        (
            "describe_engine",
            "Get bounds, access state, default ORB settings and tool map.",
            json!({}),
            vec![],
        ),
        (
            "preview_bars",
            "Read up to 390 unadjusted one-minute bars. Date YYYY-MM-DD and from HH:MM New York. Set show to display in UI.",
            json!({"date":s,"from":s,"limit":n,"show":b}),
            vec!["date"],
        ),
        (
            "raw_bars",
            "Read up to 1440 original CSV rows on one UTC date, including overnight. Optional from HH:MM UTC.",
            json!({"date":s,"from":s,"limit":n}),
            vec!["date"],
        ),
        (
            "prepare_orb",
            "Check parameters, resolve defaults and estimate costs without trading or backtesting. Set show=true to load the UI editor.",
            json!({"config":config,"show":b}),
            vec!["config"],
        ),
        (
            "run_orb",
            "Run a historical simulation only when the operator enabled agent runs. Includes chronological validation. Returns summary and saved run ID.",
            json!({"config":config,"show":b}),
            vec!["config"],
        ),
        (
            "list_runs",
            "Read the saved trial register, including unfinished attempts.",
            json!({}),
            vec![],
        ),
        (
            "read_run",
            "Read one registered trial summary and optionally a page of trades or exclusions. Set show to display the full report.",
            json!({"id":s,"offset":n,"limit":n,"show":b}),
            vec!["id"],
        ),
        (
            "show_ui",
            "Navigate the desktop UI to a workspace tab.",
            json!({"view":{"type":"string","enum":["market","live","options","strategy","validation","prop","trades","agents","history"]}}),
            vec!["view"],
        ),
        (
            "live_status",
            "Read the local Rithmic Paper live-feed bridge status: connection state, symbols, session label and last tick time. Read-only market data; no orders.",
            json!({}),
            vec![],
        ),
        (
            "live_quote",
            "Read the latest bid/ask/last quote and session stats for one live symbol (for example NQ or ES) from the Rithmic Paper feed. Read-only, no orders.",
            json!({"symbol":s}),
            vec![],
        ),
        (
            "live_bars",
            "Read recent live bars for one symbol (NQ, ES, GC, CL, 6E, ...). Optional tf 15s/1m/5m, range 60m/120m/390m/prev/1d/1w/1m. Each bar carries a delta value. Read-only, no orders.",
            json!({"symbol":s,"tf":s,"range":s,"minutes":n,"show":b}),
            vec![],
        ),
        (
            "live_trades",
            "Read large trade prints (Big Trades) from the Rithmic Paper feed, filtered by minimum/maximum size and optional standard-deviation autofilter over the session, week or month. Read-only, no orders.",
            json!({"symbol":s,"tf":s,"range":s,"min":n,"max":n,"sd":f,"sd_window":{"type":"string","enum":["session","weekly","monthly"]}}),
            vec![],
        ),
        (
            "live_book",
            "Read the top-of-book depth ladder (bids and asks) for one live symbol from the Rithmic Paper feed. Read-only, no orders.",
            json!({"symbol":s}),
            vec![],
        ),
        (
            "options_status",
            "Read the SPX options exposure feed state: live session and revision, complete-through time, session archive, available exposures and expiration buckets. Read-only.",
            json!({}),
            vec![],
        ),
        (
            "options_heatmap",
            "Read per-minute SPX options exposure by strike for a heatmap overlay on live ES. exposure: gamma, vanna, charm, delta, dex-retail, dex-pros, dex-firms, dex-brokers or dex-all. bucket: all, 0dte, next_expiry, 0_7dte, this_week, week_rest, expiry_2, expiry_3, expiry_4, opex or eom. Optional date YYYY-MM-DD (archive), rev, and since (Unix ms) for only newer frames. Read-only; no orders.",
            json!({"exposure":s,"bucket":s,"date":s,"rev":n,"since":n}),
            vec![],
        ),
    ];
    Value::Array(defs.into_iter().map(|(name,description,properties,required)|json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}})).collect())
}
pub struct App {
    pub data: Dataset,
    pub folder: PathBuf,
    pub source: Option<PathBuf>,
    pub allow: bool,
    pub reserve: bool,
    pub exposed: bool,
    pub rev: u64,
    pub event: Value,
    pub ui: Value,
}
fn put(path: PathBuf, value: &Value) -> Res<()> {
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    f.write_all(value.to_string().as_bytes())
        .and_then(|_| f.sync_all())
        .map_err(|e| e.to_string())
}
fn load(path: PathBuf) -> Res<Value> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}
pub fn bounded(a: &Value, key: &str, d: usize, max: usize) -> Res<usize> {
    match a.get(key) {
        None => Ok(d),
        Some(v) => v
            .as_u64()
            .filter(|n| *n <= max as u64)
            .map(|x| x as usize)
            .ok_or_else(|| format!("Invalid {key}")),
    }
}
impl App {
    fn check_date(&self, d: &str) -> Res<()> {
        if d >= RESERVE && !self.reserve {
            Err(
                "Dates from 2023 are reserved. Enable reserved data in the desktop UI first."
                    .into(),
            )
        } else {
            Ok(())
        }
    }
    fn register(&self) -> Res<Vec<Value>> {
        let mut result = vec![];
        for entry in fs::read_dir(&self.folder).map_err(|e| e.to_string())? {
            let p = entry.map_err(|e| e.to_string())?.path();
            if p.to_string_lossy().ends_with(".trial.json") {
                let mut v = load(p)?;
                if v["dataset"] != self.data.sha256 {
                    continue;
                }
                if v["config"]["end"].as_str().unwrap_or_default() >= RESERVE && !self.reserve {
                    continue;
                }
                let id = v["id"].as_str().ok_or("Bad trial")?;
                let summary = self.folder.join(format!("{id}.summary.json"));
                if summary.is_file() {
                    v["stats"] = load(summary)?
                }
                result.push(v)
            }
        }
        result.sort_by(|a, b| b["id"].as_str().cmp(&a["id"].as_str()));
        Ok(result)
    }
    fn push(&mut self, v: Value) {
        self.rev += 1;
        self.event = v;
    }
    fn access(&self) -> Value {
        json!({"allow":self.allow,"reserve":self.reserve,"exposed":self.exposed,"rev":self.rev})
    }
    pub fn invoke(&mut self, name: &str, a: &Value, panel: bool) -> Res<Value> {
        let show = a["show"].as_bool().unwrap_or(false);
        let d = a["date"].as_str().unwrap_or_default();
        if !a.is_object() {
            return Err("Expected an arguments object".into());
        }
        if !panel {
            let tools = tools();
            let def = tools
                .as_array()
                .unwrap()
                .iter()
                .find(|v| v["name"] == name)
                .ok_or("Unknown tool")?;
            let schema = &def["inputSchema"];
            for k in schema["required"].as_array().unwrap() {
                if a.get(k.as_str().unwrap()).is_none() {
                    return Err(format!("Missing {k}"));
                }
            }
            for (k, v) in a.as_object().unwrap() {
                let p = &schema["properties"][k];
                if p.is_null()
                    || !match p["type"].as_str() {
                        Some("boolean") => v.is_boolean(),
                        Some("integer") => v.is_u64(),
                        Some("number") => v.is_number(),
                        Some("string") => v.is_string(),
                        Some("object") => v.is_object(),
                        _ => false,
                    }
                {
                    return Err(format!("Invalid argument {k}"));
                }
            }
        }
        match name {
            "permissions" if panel => {
                let allow = a["allow"].as_bool().ok_or("Missing access switch")?;
                let reserve = a["reserve"].as_bool().ok_or("Missing access switch")?;
                if reserve && !self.exposed {
                    put(
                        self.folder.join("reserve-opened.json"),
                        &json!({"at":millis()}),
                    )?;
                    self.exposed = true
                }
                self.allow = allow;
                self.reserve = reserve;
                if !reserve {
                    self.event = Value::Null;
                    self.ui = Value::Null;
                }
                Ok(self.access())
            }
            "inspect_ui" => {
                Ok(json!({"workspace":self.ui,"access":self.access(),"now_ms":millis()}))
            }
            "poll" if panel => {
                if a["active"] == true
                    && a["date"]
                        .as_str()
                        .is_some_and(|d| self.check_date(d).is_ok())
                {
                    self.ui = json!({"view":a["view"],"date":a["date"],"config":a["config"],"run_id":a["id"],"seen_ms":millis()});
                }
                Ok(json!({"state":self.access(),"event":self.event}))
            }
            "describe_engine" => Ok(
                json!({"version":VER,"dataset":self.data.info(),"access":self.access(),"defaults":self.data.defaults(),"tools":tools(),"live":crate::live::hint_message(),"ui":format!("http://{HOST}/"),"rules":"ET minute-start. Entry before cutoff. No open positions overnight. See docs/ENGINE-TOOLS.md for semantics."}),
            ),
            "preview_bars" => {
                self.check_date(d)?;
                let bars = self.data.preview(
                    d,
                    a["from"].as_str().unwrap_or("09:30"),
                    bounded(a, "limit", 60, 390)?,
                )?;
                if show {
                    self.push(json!({"view":"market","date":d,"from":a["from"],"limit":a["limit"]}))
                }
                Ok(bars)
            }
            "raw_bars" => {
                self.check_date(d)?;
                raw(
                    self.source.as_deref(),
                    d,
                    a["from"].as_str().unwrap_or("00:00"),
                    bounded(a, "limit", 60, 1440)?,
                )
            }
            "prepare_orb" | "run_orb" => {
                let execute = name == "run_orb";
                if execute && !panel && !self.allow {
                    return Err("Agent runs disabled. Enable them in Agent access for this desktop session.".into());
                }
                let mut supplied = a["config"]
                    .as_object()
                    .ok_or("Expected a configuration object")?
                    .clone();
                let defaults = self.data.defaults();
                for (k, v) in [
                    ("start", defaults.start),
                    ("split", defaults.split),
                    ("end", defaults.end),
                ] {
                    supplied.entry(k).or_insert(Value::String(v));
                }
                let c: Config =
                    serde_json::from_value(Value::Object(supplied)).map_err(|e| e.to_string())?;
                let s = c.check(self.reserve)?;
                let days = self
                    .data
                    .days
                    .iter()
                    .filter(|d| d.date >= c.start && d.date <= c.end)
                    .count();
                if days == 0 {
                    return Err("No daytime data in this date interval".into());
                }
                if !execute {
                    if show {
                        self.push(json!({"view":"strategy","config":c}))
                    }
                    return Ok(
                        json!({"config":c,"round_trip_usd":c.cost(),"observed_days":days,"round_trip_assumption":"USD. Two sides with commissions and tick slippage.","executed":false}),
                    );
                }
                let id = millis().to_string();
                let trial = json!({"id":id,"config":c,"engine":VER,"dataset":self.data.sha256,"synthetic":self.data.sha256==DEMO_SHA,"origin":if panel{"UI"}else{"Agent"}});
                put(self.folder.join(format!("{id}.trial.json")), &trial)?;
                let mut report = run(&self.data, &c, &s);
                report["trial"] = trial;
                put(self.folder.join(format!("{id}.report.json")), &report)?;
                put(
                    self.folder.join(format!("{id}.summary.json")),
                    &report["overall"],
                )?;
                if show {
                    self.push(json!({"view":"validation","id":id}))
                }
                if !panel {
                    report.as_object_mut().unwrap().remove("trades");
                    report.as_object_mut().unwrap().remove("skipped");
                }
                Ok(report)
            }
            "list_runs" => Ok(json!({"trials":self.register()?})),
            "prop_plans" => Ok(crate::prop::plans()),
            "read_run" | "validate_run" | "simulate_prop" => {
                let id = a["id"].as_str().ok_or("Trial ID required")?;
                if id.len() != 13 || !id.bytes().all(|b| b.is_ascii_digit()) {
                    return Err("Invalid trial ID".into());
                }
                let mut r = load(self.folder.join(format!("{id}.report.json")))?;
                self.check_date(
                    r["trial"]["config"]["end"]
                        .as_str()
                        .ok_or("Missing period")?,
                )?;
                if r["trial"]["dataset"] != self.data.sha256 {
                    return Err("Saved run data mismatch".into());
                }
                if name == "validate_run" {
                    let capital = a
                        .get("capital")
                        .map_or(Ok(50000.), |v| v.as_f64().ok_or("Invalid capital"))?;
                    let registered = self.register()?;
                    let mut result = crate::validation::review(
                        &r,
                        capital,
                        registered.len(),
                        panel || a["detail"] == true,
                    )?;
                    result["distinct"] = json!(
                        registered
                            .iter()
                            .map(|t| t["config"].to_string())
                            .collect::<std::collections::HashSet<_>>()
                            .len()
                    );
                    result["reserve_opened"] = json!(self.exposed);
                    return Ok(result);
                }
                if name == "simulate_prop" {
                    if !panel && !self.allow {
                        return Err("Agent simulations are disabled".into());
                    }
                    return crate::prop::simulate(&self.data, &r, a);
                }
                if !panel {
                    let ofs = bounded(a, "offset", 0, 10000)?;
                    let n = bounded(a, "limit", 25, 100)?;
                    for key in ["trades", "skipped"] {
                        r[key] = Value::Array(
                            r[key]
                                .as_array()
                                .ok_or("Bad report")?
                                .iter()
                                .skip(ofs)
                                .take(n)
                                .cloned()
                                .collect(),
                        )
                    }
                }
                if show {
                    self.push(json!({"view":"validation","id":id}))
                }
                Ok(r)
            }
            "live_status" => Ok(crate::live::status()),
            "live_quote" => crate::live::quote(a),
            "live_bars" => {
                let r = crate::live::bars(a)?;
                if show {
                    self.push(json!({"view":"live"}));
                }
                Ok(r)
            }
            "live_trades" => crate::live::trades(a),
            "live_book" => crate::live::book(a),
            "options_status" => Ok(crate::live::options_status()),
            "options_heatmap" => crate::live::options_heatmap(a),
            "live_connect" if panel => crate::live::connect(a),
            "live_disconnect" if panel => crate::live::disconnect(),
            "show_ui"
                if matches!(
                    a["view"].as_str(),
                    Some(
                        "market"
                            | "live"
                            | "options"
                            | "strategy"
                            | "validation"
                            | "prop"
                            | "trades"
                            | "agents"
                            | "history"
                    )
                ) =>
            {
                self.push(json!({"view":a["view"]}));
                Ok(json!({"view":a["view"],"rev":self.rev}))
            }
            _ => Err("Unknown engine tool".into()),
        }
    }
}
// Binary-search the immutable source by byte offsets, then stream just the requested UTC day.
fn raw(path: Option<&std::path::Path>, d: &str, from: &str, limit: usize) -> Res<Value> {
    use std::io::{BufReader, Seek, SeekFrom};
    if d != "2010-06-06" {
        date(d)?;
    }
    time(from)?;
    if limit == 0 {
        return Err("Provide a positive limit".into());
    }
    let target = format!("{d}T{from}:00Z");
    let read = || -> std::io::Result<Value> {
        trait Reader: Read + Seek {}
        impl<T: Read + Seek> Reader for T {}
        let mut f: Box<dyn Reader> = match path {
            Some(path) => Box::new(fs::File::open(path)?),
            None => Box::new(std::io::Cursor::new(DEMO)),
        };
        let mut hi = f.seek(SeekFrom::End(0))?;
        let mut lo = 0;
        let mut r = BufReader::new(f);
        let mut line = String::new();
        while hi - lo > 65536 {
            let mid = (lo + hi) / 2;
            r.seek(SeekFrom::Start(mid))?;
            r.skip_until(b'\n')?;
            line.clear();
            r.read_line(&mut line)?;
            if line.as_str() < target.as_str() {
                lo = mid
            } else {
                hi = mid
            }
        }
        r.seek(SeekFrom::Start(lo))?;
        r.skip_until(b'\n')?;
        let mut rows = vec![];
        for line in r.lines() {
            let s = line?;
            if s < target {
                continue;
            }
            if !s.starts_with(d) {
                break;
            }
            rows.push(s);
            if rows.len() == limit {
                break;
            }
        }
        Ok(json!({"header":HEADER,"csv_rows":rows,"time":"UTC"}))
    };
    read().map_err(|e| e.to_string())
}
pub fn client(name: &str, args: &Value) -> Res<Value> {
    let payload = json!({"name":name,"arguments":args}).to_string();
    let mut stream =
        TcpStream::connect(HOST).map_err(|_| "Open QBitEngine.exe on the local PC first.")?;
    stream
        .set_read_timeout(Some(Duration::from_secs(60)))
        .map_err(|e| e.to_string())?;
    write!(stream,"POST /tools HTTP/1.1\r\nHost: {HOST}\r\nX-Qbit: local\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",payload.len()).map_err(|e|e.to_string())?;
    let mut response = String::new();
    stream
        .take(16_000_000)
        .read_to_string(&mut response)
        .map_err(|e| e.to_string())?;
    let msg = response.split_once("\r\n\r\n").ok_or("Bad response")?.1;
    let obj: Value = serde_json::from_str(msg).map_err(|e| e.to_string())?;
    if let Some(err) = obj["error"].as_str() {
        return Err(err.into());
    }
    Ok(obj["result"].clone())
}
pub fn mcp() {
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Ok(q) = serde_json::from_str::<Value>(&line) else {
            println!(
                "{}",
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}})
            );
            continue;
        };
        let Some(id) = q.get("id") else { continue };
        let p = &q["params"];
        let result = match q["method"].as_str().unwrap_or_default() {
            "initialize" => {
                let v = p["protocolVersion"]
                    .as_str()
                    .filter(|v| matches!(*v, "2024-11-05" | "2025-03-26" | "2025-06-18"))
                    .unwrap_or("2025-11-25");
                json!({"protocolVersion":v,"capabilities":{"tools":{}},"serverInfo":{"name":"qbitengine","version":VER}})
            }
            "ping" => json!({}),
            "tools/list" => json!({"tools":tools()}),
            "tools/call" => {
                let args = p.get("arguments").cloned().unwrap_or_else(|| json!({}));
                let output = client(p["name"].as_str().unwrap_or_default(), &args);
                let err = output.is_err();
                let text = match output {
                    Ok(v) => v.to_string(),
                    Err(s) => s,
                };
                json!({"content":[{"type":"text","text":text}],"isError":err})
            }
            _ => {
                println!(
                    "{}",
                    json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}})
                );
                continue;
            }
        };
        println!("{}", json!({"jsonrpc":"2.0","id":id,"result":result}));
    }
}
