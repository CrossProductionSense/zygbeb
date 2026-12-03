//! Read-only analytics on an existing ledger. No order generation or signal replay.
use crate::{
    data::{Res, time},
    engine::{Trade, stats},
};
use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Clone)]
pub struct Record {
    pub date: String,
    pub trade: Option<Trade>,
    pub skip: String,
}
impl Record {
    fn net(&self) -> f64 {
        self.trade.as_ref().map_or(0., |t| t.net)
    }
    pub fn known(&self) -> bool {
        self.trade.is_some()
            || matches!(
                self.skip.as_str(),
                "No breakout" | "Flat opening range" | "Entry beyond stop"
            )
    }
}
pub fn records(r: &Value) -> Res<Vec<Record>> {
    let mut days = Vec::new();
    for v in r["trades"].as_array().ok_or("No ledger")? {
        let trade: Trade = serde_json::from_value(v.clone()).map_err(|e| e.to_string())?;
        days.push(Record {
            date: trade.date.clone(),
            trade: Some(trade),
            skip: String::new(),
        });
    }
    for skip in r["skipped"].as_array().ok_or("Missing exclusions")? {
        days.push(Record {
            date: skip[0].as_str().ok_or("Invalid exclusion")?.into(),
            trade: None,
            skip: skip[1].as_str().ok_or("Missing reason")?.into(),
        });
    }
    days.sort_by(|a, b| a.date.cmp(&b.date));
    if days.windows(2).any(|p| p[0].date == p[1].date)
        || days.iter().any(|d| crate::data::date(&d.date).is_err())
    {
        return Err("Report requires one documented result per date".into());
    }
    Ok(days)
}
fn ratio(a: f64, b: f64) -> Option<f64> {
    (b > 1e-10).then(|| a / b).filter(|v| v.is_finite())
}
fn avg(x: &[f64]) -> Option<f64> {
    ratio(x.iter().sum(), x.len() as f64)
}
fn median(x: &[f64]) -> Option<f64> {
    if x.is_empty() {
        return None;
    }
    let mut a = x.to_vec();
    a.sort_by(f64::total_cmp);
    Some((a[(a.len() - 1) / 2] + a[a.len() / 2]) / 2.)
}
fn sd(x: &[f64]) -> Option<f64> {
    let m = avg(x)?;
    ratio(x.iter().map(|a| (a - m).powi(2)).sum(), x.len() as f64 - 1.).map(f64::sqrt)
}
fn tail(x: &[f64], pct: usize) -> (Option<f64>, Option<f64>) {
    if x.len() < 100 / pct {
        return (None, None);
    }
    let mut a = x.to_vec();
    a.sort_by(f64::total_cmp);
    let count = (a.len() * pct).div_ceil(100);
    (Some(-a[count - 1]), avg(&a[..count]).map(|v| -v))
}
fn streak(ts: &[Trade], sign: f64) -> usize {
    let (mut now, mut longest) = (0, 0);
    for t in ts {
        if t.net * sign > 0. {
            now += 1;
            longest = longest.max(now)
        } else {
            now = 0
        }
    }
    longest
}
// Seeded circular block resampling of eligible sessions. The one-sided test recenters under H0.
fn bootstrap(x: &[f64], trials: usize) -> Value {
    let n = x.len();
    if n < 30 || sd(x).unwrap_or_default() < 1e-10 {
        return Value::Null;
    }
    let m = avg(x).unwrap();
    let mut state = 845713_u64;
    let mut means = Vec::with_capacity(2000);
    for _ in 0..2000 {
        let mut total = 0.;
        for i in (0..n).step_by(5) {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let start = ((state >> 32) as usize) % n;
            for j in 0..(n - i).min(5) {
                total += x[(start + j) % n]
            }
        }
        means.push(total / n as f64)
    }
    means.sort_by(f64::total_cmp);
    let p = (1 + means.iter().filter(|v| **v - m >= m).count()) as f64 / 2001.;
    json!({"low":means[49],"high":means[1949],"p":p,"adjusted":(p*trials.max(1) as f64).min(1.),"draws":2000,"block":5})
}
fn breakdown(trades: &[Trade], by: impl Fn(&Trade) -> String) -> Value {
    let mut groups: BTreeMap<String, Vec<Trade>> = BTreeMap::new();
    for t in trades {
        groups.entry(by(t)).or_default().push(t.clone())
    }
    Value::Array(
        groups
            .into_iter()
            .map(|(label, ts)| json!({"key":label,"s":stats(&ts)}))
            .collect(),
    )
}
fn analyze(days: &[Record], capital: f64, contracts: f64, trials: usize, detail: bool) -> Value {
    let ts: Vec<Trade> = days.iter().filter_map(|d| d.trade.clone()).collect();
    let tnet: Vec<f64> = ts.iter().map(|t| t.net).collect();
    let sample: Vec<_> = days.iter().filter(|d| d.known()).collect();
    let x: Vec<_> = sample.iter().map(|d| d.net()).collect();
    let (n, k) = (x.len(), ts.len());
    let m = avg(&x);
    let sig = sd(&x);
    let ann = 252_f64.sqrt();
    let downside = ratio(x.iter().map(|a| a.min(0.).powi(2)).sum(), n as f64).map(f64::sqrt);
    let sharpe = m.and_then(|v| ratio(v * ann, sig?));
    let sortino = m.and_then(|v| ratio(v * ann, downside?));
    let mut high = capital;
    let mut balance = capital;
    let mut max_pct = 0_f64;
    let mut min_bal = capital;
    let mut zero = None;
    let mut pain = 0.;
    let mut underwater = 0;
    let mut longest = 0;
    let mut duration = 0;
    let mut path = vec![];
    let mut peak = None;
    let mut trough = None;
    let mut latest_peak = None;
    let mut deepest = 0.;
    let mut months = BTreeMap::<String, f64>::new();
    for (i, d) in sample.iter().enumerate() {
        let v = x[i];
        balance += v;
        min_bal = min_bal.min(balance);
        if balance <= 0. && zero.is_none() {
            zero = Some(&d.date)
        }
        if balance >= high {
            high = balance;
            latest_peak = Some(&d.date);
            duration = 0
        } else {
            underwater += 1;
            duration += 1;
            longest = longest.max(duration)
        }
        let dd = high - balance;
        if dd > deepest {
            peak = latest_peak;
            trough = Some(&d.date);
            deepest = dd
        }
        let pct = 100. * dd / high;
        max_pct = max_pct.max(pct);
        pain += pct * pct;
        *months.entry(d.date[..7].to_string()).or_default() += v;
        if detail {
            path.push(json!([d.date, balance - capital, -dd, v]))
        }
    }
    let viable = zero.is_none() && n > 0;
    let elapsed = sample
        .first()
        .zip(sample.last())
        .map(|(first, last)| {
            let parse = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
            ((parse(&last.date) - parse(&first.date)).num_days() + 1) as f64
        })
        .unwrap_or_default();
    let cagr = if viable && elapsed >= 365. {
        Some(((balance / capital).powf(365.2425 / elapsed) - 1.) * 100.)
    } else {
        None
    };
    let rr: Vec<f64> = ts
        .iter()
        .filter_map(|t| ratio(t.net, (t.entry - t.stop).abs() * 20. * contracts))
        .collect();
    let holds: Vec<f64> = ts
        .iter()
        .filter_map(|t| Some((time(&t.exit_time).ok()? - time(&t.entry_time).ok()?) as f64))
        .collect();
    let wins: Vec<_> = tnet.iter().copied().filter(|x| *x > 0.).collect();
    let losses: Vec<_> = tnet.iter().copied().filter(|x| *x < 0.).collect();
    let mut sorted = tnet.clone();
    sorted.sort_by(|a, b| b.total_cmp(a));
    let net = tnet.iter().sum::<f64>();
    let gross = ts.iter().map(|t| t.gross).sum::<f64>();
    let cost = gross - net;
    let (var, es) = tail(&x, 5);
    let (var99, es99) = tail(&x, 1);
    let mut why = BTreeMap::new();
    for d in days.iter().filter(|d| !d.known()) {
        *why.entry(&d.skip).or_insert(0) += 1;
    }
    let missing = days.len() - n;
    let centered = |p: i32| {
        avg(&x
            .iter()
            .map(|v| (v - m.unwrap_or_default()).powi(p))
            .collect::<Vec<_>>())
        .unwrap_or_default()
    };
    let v = centered(2);
    let positive_months = months.values().filter(|&&v| v > 0.).count();
    let windows: Vec<f64> = x.windows(63).map(|g| g.iter().sum()).collect();
    let mut r = stats(&ts);
    let fields = json!({
    "observed":days.len(),"days":n,"flat_days":n-k,"invalid":missing,"exclusions":why,
    "first":sample.first().map(|d|&d.date),"last":sample.last().map(|d|&d.date),
    "daily":m,"day_sigma":sig,"annual_sigma":sig.map(|s|s*ann),"downside":downside.map(|v|v*ann),
    "sharpe":sharpe,"sortino":sortino,"vol_pct":sig.map(|s|s*ann*100./capital),
    "skew":ratio(centered(3),v.powf(1.5)),"excess":ratio(centered(4),v*v).map(|k|k-3.),
    "ending":balance,"min_balance":min_bal,"zero":zero,"account_return":viable.then(||net/capital*100.),
    "cagr":cagr,"calmar":cagr.and_then(|r|ratio(r,max_pct)),"dd_pct":(n>0).then_some(max_pct),
    "ulcer":viable.then(||(pain/n as f64).sqrt()),"recovery":ratio(net,deepest),
    "peak":peak,"trough":trough,"underwater":ratio(100.*underwater as f64,n as f64),
    "longest_dd":longest,"current_dd":high-balance,"current_duration":duration,
    "var95":var,"es95":es,"var99":var99,"es99":es99,
    "wins":wins.len(),"losses":losses.len(),"scratch":k-wins.len()-losses.len(),
    "avg_win":avg(&wins),"avg_loss":avg(&losses),"payoff":avg(&wins).and_then(|w|ratio(w,-avg(&losses)?)),
    "median":median(&tnet),"avg_r":avg(&rr),"median_r":median(&rr),"hold":avg(&holds),
    "win_streak":streak(&ts,1.),"loss_streak":streak(&ts,-1.),"best":sorted.first(),"worst":sorted.last(),
    "positive_months":positive_months,"months":months.len(),"green":ratio(positive_months as f64*100.,months.len() as f64),
    "positive_63":ratio(windows.iter().filter(|v|**v>0.).count()as f64*100.,windows.len()as f64),
    "worst_63":windows.iter().copied().reduce(f64::min),"best_63":windows.iter().copied().reduce(f64::max),
    "cost_per_trade":ratio(cost,k as f64),"breakeven_cost":ratio(gross,k as f64),
    "no_best5":(k>5).then(||sorted.iter().skip(5).sum::<f64>()),
    "no_best_month":months.values().copied().reduce(f64::max).map(|v|net-v),
    "no_ambiguous":ts.iter().filter(|t|!t.ambiguous).map(|t|t.net).sum::<f64>(),
    "extra_tick":net-10.*contracts*k as f64,
    "block":bootstrap(&x,trials)
    });
    r.as_object_mut()
        .unwrap()
        .extend(fields.as_object().unwrap().clone());
    if detail {
        r["path"] = Value::Array(path);
        r["calendar"] = json!(months);
        r["directions"] = breakdown(&ts, |t| t.side.clone());
        r["exits"] = breakdown(&ts, |t| t.reason.clone());
        r["weekday"] = breakdown(&ts, |t| {
            let d = NaiveDate::parse_from_str(&t.date, "%Y-%m-%d")
                .unwrap()
                .weekday();
            format!("{} {d}", d.number_from_monday())
        });
        r["hours"] = breakdown(&ts, |t| format!("{}:00 ET", &t.entry_time[..2]));
        r["years"] = breakdown(&ts, |t| t.date[..4].to_string());
    }
    r
}
pub fn review(r: &Value, capital: f64, trials: usize, detail: bool) -> Res<Value> {
    if !(1.0..=1e10).contains(&capital) {
        return Err("Starting capital must be between $1 and $10 billion".into());
    }
    let days = records(r)?;
    let cfg = &r["trial"]["config"];
    let split = cfg["split"].as_str().ok_or("No split date")?;
    let n = cfg["contracts"].as_f64().ok_or("No size")?;
    let k = days.partition_point(|d| d.date.as_str() < split);
    let f = |ds: &[Record]| analyze(ds, capital, n, trials, detail);
    Ok(
        json!({"capital":capital,"registered":trials,"id":r["trial"]["id"],"version":crate::agent::VER,"split":split,"all":f(&days),"discovery":f(&days[..k]),"validation":f(&days[k..]),"annual_sessions":252,"basis":"Fixed exposure. Eligible session P&L in USD. Zero hurdle. Each segment restarts at entered capital."}),
    )
}
