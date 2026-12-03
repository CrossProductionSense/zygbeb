use chrono::{Datelike, NaiveDate, TimeZone, Timelike};
use chrono_tz::America::New_York;
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{BufRead, BufReader},
    path::Path,
};

pub type Res<T> = Result<T, String>;
pub const SHA: &str = "c4bacf22de0458445272431adee5b902f966af4be20ca81cd3f3a94abee2840c";
pub const DEMO: &[u8] = include_bytes!("../sample/nq-demo.csv");
pub const DEMO_SHA: &str = "4bf9cfebc031b55d157bb907de6eeed2fbbf9da1151d15ae19c2df50fae1be6c";
pub const FIRST: &str = "2010-06-07";
pub const VALID: &str = "2020-01-01";
pub const LAST: &str = "2026-04-29";
pub const RESERVE: &str = "2023-01-01";
pub const EXAMPLE: &str = "2022-12-30";
pub const HEADER: &str = "ts_utc,open,high,low,close,volume,contract,expiry_month,instrument_id,roll,offset_points,source_degraded";
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Bar {
    pub o: i32,
    pub h: i32,
    pub l: i32,
    pub c: i32,
    pub v: u64,
}
#[derive(Clone)]
pub struct Day {
    pub date: String,
    pub contract: String,
    pub flagged: bool,
    pub utc: i32,
    pub bars: Vec<Option<Bar>>,
}
pub struct Dataset {
    pub sha256: String,
    pub days: Vec<Day>,
    pub rows: usize,
    pub visible: usize,
}
pub fn date(s: &str) -> Res<NaiveDate> {
    let d = NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| "Use YYYY-MM-DD")?;
    if d.to_string() != s || !(FIRST..=LAST).contains(&s) {
        return Err(format!(
            "Available research dates are {FIRST} through {LAST}."
        ));
    }
    Ok(d)
}
pub fn open_utc(d: NaiveDate) -> i32 {
    let n = New_York
        .from_local_datetime(&d.and_hms_opt(9, 30, 0).unwrap())
        .single()
        .unwrap()
        .to_utc();
    (60 * n.hour() + n.minute()) as i32
}
pub fn clock(min: i32) -> String {
    format!("{:02}:{:02}", min / 60, min % 60)
}
pub fn time(s: &str) -> Res<i32> {
    if s.len() != 5
        || s.as_bytes()[2] != b':'
        || !s
            .bytes()
            .enumerate()
            .all(|(i, c)| i == 2 || c.is_ascii_digit())
    {
        return Err("Use 24-hour HH:MM in New York time".into());
    }
    let h: i32 = s[..2].parse().unwrap();
    let m: i32 = s[3..].parse().unwrap();
    if h >= 24 || m >= 60 {
        return Err("Invalid clock time".into());
    }
    Ok(60 * h + m)
}
fn ticks(s: &str) -> Res<i32> {
    let (n, tail) = s.split_once('.').ok_or("Missing price decimals")?;
    let q = match tail {
        "00" => 0,
        "25" => 1,
        "50" => 2,
        "75" => 3,
        _ => return Err("Off-tick price".into()),
    };
    let p = n.parse::<i32>().map_err(|_| "Invalid price")?;
    if !(1..1_000_000).contains(&p) {
        return Err("Invalid price".into());
    }
    Ok(p * 4 + q)
}
pub fn usd(t: i32) -> f64 {
    t as f64 / 4.0
}
impl Dataset {
    pub fn load(path: Option<&Path>, expected: Option<&str>) -> Res<Self> {
        let mut input: Box<dyn BufRead> = match path {
            Some(p) => Box::new(BufReader::with_capacity(
                1 << 20,
                File::open(p).map_err(|e| format!("{} • {e}", p.display()))?,
            )),
            None => Box::new(DEMO),
        };
        let mut sha = Sha256::new();
        let mut line = String::new();
        let mut rows = 0;
        let mut visible = 0;
        let mut days: Vec<Day> = vec![];
        let mut prev = String::new();
        let mut key = String::new();
        let mut open = 0;
        let mut weekday = false;
        while {
            line.clear();
            input.read_line(&mut line).map_err(|e| e.to_string())? > 0
        } {
            sha.update(line.as_bytes());
            if rows == 0 && prev.is_empty() {
                if line.trim_end() != HEADER {
                    return Err("Unexpected CSV schema".into());
                }
                prev.push('0');
                continue;
            }
            rows += 1;
            let ts = line.get(..20).ok_or("Invalid timestamp")?;
            if !ts.is_ascii()
                || ts <= prev.as_str()
                || !ts.ends_with(":00Z")
                || ts.as_bytes()[10] != b'T'
                || line.as_bytes().get(20) != Some(&b',')
            {
                return Err(format!("Invalid timestamp or sort order at row {rows}"));
            }
            prev.clear();
            prev.push_str(ts);
            let d = &ts[..10];
            if !(FIRST..=LAST).contains(&d) {
                continue;
            }
            if d != key {
                let date = date(d)?;
                weekday = date.weekday().number_from_monday() <= 5;
                open = open_utc(date);
                key.clear();
                key.push_str(d)
            }
            if !weekday {
                continue;
            }
            let min = time(&ts[11..16])? - open;
            if !(0..390).contains(&min) {
                continue;
            }
            let mut f = line.trim_end().split(',').skip(1);
            let mut get = || {
                f.next()
                    .ok_or_else(|| format!("Missing CSV field at row {rows}"))
            };
            let b = Bar {
                o: ticks(get()?)?,
                h: ticks(get()?)?,
                l: ticks(get()?)?,
                c: ticks(get()?)?,
                v: get()?.parse().map_err(|_| "Invalid volume")?,
            };
            if b.v == 0 || b.h < b.o.max(b.c) || b.l > b.o.min(b.c) {
                return Err(format!("Invalid OHLCV row {rows}"));
            }
            let sym = get()?;
            let expiry = get()?;
            get()?;
            get()?;
            get()?;
            let flag = match get()? {
                "0" => false,
                "1" => true,
                _ => return Err(format!("Invalid quality flag at row {rows}")),
            };
            if f.next().is_some()
                || !sym.starts_with("NQ")
                || !sym.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
                || expiry.is_empty()
                || !expiry.bytes().all(|c| c.is_ascii_digit() || c == b'-')
            {
                return Err(format!("Expected NQ contract and expiry at row {rows}"));
            }
            if days.last().is_none_or(|a| a.date != d) {
                days.push(Day {
                    date: d.into(),
                    contract: format!("{sym} {expiry}"),
                    flagged: flag,
                    utc: open,
                    bars: vec![None; 390],
                })
            }
            let day = days.last_mut().unwrap();
            if day.contract.split_once(' ') != Some((sym, expiry))
                || day.flagged != flag
                || day.bars[min as usize].replace(b).is_some()
            {
                return Err(format!("Inconsistent contract or flags on {d}"));
            }
            visible += 1;
        }
        let sha256 = format!("{:x}", sha.finalize());
        let required = if path.is_none() {
            DEMO_SHA
        } else {
            expected.unwrap_or(SHA)
        };
        if !sha256.eq_ignore_ascii_case(required)
            || (sha256 == SHA && rows != 5380058)
            || (sha256 == DEMO_SHA && rows != 3900)
        {
            return Err("CSV checksum mismatch. Verify your file and QBIT_CSV_SHA256. Unset QBIT_CSV to use the built-in demo.".into());
        }
        if !days.iter().any(|d| d.date.as_str() < RESERVE) {
            return Err("Include at least one daytime session before the reserve date.".into());
        }
        Ok(Self {
            sha256,
            days,
            rows,
            visible,
        })
    }
    pub fn preview(&self, d: &str, from: &str, limit: usize) -> Res<Value> {
        date(d)?;
        let start = time(from)? - 570;
        if !(0..390).contains(&start) || !(1..=390).contains(&limit) {
            return Err("Use 09:30–15:59 ET and 1–390 minutes".into());
        }
        let ix = self.days.binary_search_by(|s| s.date.as_str().cmp(d));
        let i = match ix {
            Ok(i) => i,
            Err(i) => {
                return Err(format!(
                    "No daytime bars on {d}. Try {}.",
                    self.days[i.min(self.days.len() - 1)].date
                ));
            }
        };
        let day = &self.days[i];
        let mut bars = vec![];
        let mut missing = vec![];
        for (j, item) in day.bars.iter().enumerate().skip(start as usize).take(limit) {
            let t = clock(570 + j as i32);
            if let Some(b) = item {
                bars.push(json!([t, usd(b.o), usd(b.h), usd(b.l), usd(b.c), b.v]))
            } else {
                missing.push(t)
            }
        }
        Ok(
            json!({"date":d,"contract":day.contract,"flagged":day.flagged,"open_utc":clock(day.utc),"timezone":"America/New_York","columns":["time_et","open","high","low","close","volume"],"bars":bars,"missing":missing,"previous":i.checked_sub(1).map(|j|&self.days[j].date),"next":self.days.get(i+1).map(|d|&d.date)}),
        )
    }
    pub fn defaults(&self) -> crate::engine::Config {
        let mut cfg = crate::engine::Config::default();
        if self.sha256 != SHA {
            let n = self.days.partition_point(|d| d.date.as_str() < RESERVE);
            cfg.start = self.days[0].date.clone();
            cfg.split = self.days[n / 2].date.clone();
            cfg.end = self.days[n - 1].date.clone();
        }
        cfg
    }
    pub fn info(&self) -> Value {
        json!({"instrument":"NQ","rows":self.rows,"sha256":self.sha256,"synthetic":self.sha256==DEMO_SHA,"research_bars":self.visible,"observed_days":self.days.len(),"flagged_days":self.days.iter().filter(|d|d.flagged).count(),"first":self.days[0].date,"validation_start":self.defaults().split,"last":self.days.last().unwrap().date,"reserved":"2023-01-01 through 2026-04-29","hours":"09:30–16:00 America/New_York","tick_size":0.25,"dollars_per_tick":5,"price_basis":"unadjusted"})
    }
}
