// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
//! Evaluation overlay. Reads historical fills without generating any new trades.
use crate::{data::*, validation::records};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

const ABSENT: [&str; 6] = [
    "2014-06-12",
    "2014-06-13",
    "2014-09-23",
    "2014-09-24",
    "2014-09-25",
    "2014-12-31",
];
pub fn plans() -> Value {
    serde_json::from_str(include_str!("../plans.json")).expect("embedded plans")
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Rules {
    balance: i64,
    target: i64,
    drawdown: i64,
    lock: i64,
    daily: i64,
    daily_mode: String,
    consistency: i64,
    min_days: i64,
    max_contracts: i64,
    deadline: i64,
    cap: i64,
    mode: String,
}
impl Rules {
    fn valid(&self) -> bool {
        (1..=10_000_000).contains(&self.balance)
            && (1..=self.balance).contains(&self.drawdown)
            && (1..=10_000_000).contains(&self.target)
            && (-1..=10_000_000).contains(&self.lock)
            && (0..=10_000_000).contains(&self.daily)
            && (0..=10_000_000).contains(&self.cap)
            && (0..=100).contains(&self.consistency)
            && (1..=1000).contains(&self.min_days)
            && (0..=1000).contains(&self.max_contracts)
            && (0..=3650).contains(&self.deadline)
            && matches!(self.mode.as_str(), "live" | "close" | "static")
            && matches!(self.daily_mode.as_str(), "off" | "hard" | "pause")
            && ((self.daily_mode == "off") == (self.daily == 0))
    }
}
#[derive(Clone)]
struct Step {
    date: NaiveDate,
    trade: bool,
    net: i64,
    known_low: i64,
    possible_low: i64,
    uncertain: bool,
}
fn cents(v: f64) -> i64 {
    (v * 100.).round() as i64
}
fn money(v: i64) -> f64 {
    v as f64 / 100.
}
fn steps(ds: &Dataset, r: &Value, first: &str, last: &str, size: i64) -> Res<Vec<Step>> {
    let mut steps = vec![];
    for day in records(r)? {
        if day.date.as_str() < first || day.date.as_str() > last {
            continue;
        }
        let mut s = Step {
            date: date(&day.date)?,
            trade: day.trade.is_some(),
            net: 0,
            known_low: 0,
            possible_low: 0,
            uncertain: !day.known(),
        };
        if let Some(t) = day.trade {
            let idx = ds
                .days
                .binary_search_by(|d| d.date.cmp(&day.date))
                .map_err(|_| "Missing market session")?;
            let bars = &ds.days[idx].bars;
            let a = time(&t.entry_time)? - 570;
            let b = time(&t.exit_time)? - 570;
            if !(0..390).contains(&a) || !(a..390).contains(&b) {
                return Err("Invalid fill time".into());
            }
            s.net = cents(t.net);
            s.known_low = s.net.min(-cents(t.costs));
            s.possible_low = s.known_low;
            let long = t.side == "Long";
            for j in a..=b {
                let Some(bar) = bars[j as usize] else {
                    s.uncertain = true;
                    break;
                };
                let pnl = |p: i32| {
                    cents(
                        (usd(p) - t.entry) * if long { 20. } else { -20. } * size as f64 - t.costs,
                    )
                };
                if j > a {
                    s.known_low = s.known_low.min(pnl(bar.o))
                }
                let touched =
                    j == a && r["trial"]["config"]["entry"] == "touch" && usd(bar.o) != t.entry;
                if j == b && t.reason == "Time" {
                    continue;
                }
                let at_open = j == b
                    && j > a
                    && (if long {
                        usd(bar.o) <= t.stop || t.target.is_some_and(|v| usd(bar.o) >= v)
                    } else {
                        usd(bar.o) >= t.stop || t.target.is_some_and(|v| usd(bar.o) <= v)
                    });
                if at_open {
                    continue;
                }
                let adverse = pnl(if long { bar.l } else { bar.h });
                if j < b && !touched {
                    s.known_low = s.known_low.min(adverse)
                } else if t.reason != "Stop" || j != b {
                    // Before a target fill the protective stop bounds any plausible adverse excursion.
                    s.possible_low = s.possible_low.min(adverse.max(cents(
                        -(t.stop - t.entry).abs() * 20. * size as f64 - t.costs,
                    )))
                }
            }
            s.possible_low = s.possible_low.min(s.known_low);
            s.uncertain |= t.ambiguous;
        }
        steps.push(s)
    }
    // These six dates have no rows in this exact dataset. Do not award a pass across a known gap.
    for missing in ABSENT {
        if (first..=last).contains(&missing) {
            steps.push(Step {
                date: date(missing)?,
                trade: false,
                net: 0,
                known_low: 0,
                possible_low: 0,
                uncertain: true,
            })
        }
    }
    steps.sort_by_key(|s| s.date);
    Ok(steps)
}
#[derive(Serialize)]
struct Outcome {
    start: String,
    end: String,
    status: String,
    reason: String,
    net: f64,
    trading_days: i64,
    elapsed: i64,
    pauses: i64,
    needed: f64,
    trace: Vec<Value>,
}
fn attempt(steps: &[Step], p: &Rules, qty: i64, horizon: i64, detail: bool) -> Outcome {
    let start = steps[0].date;
    let mut out = Outcome {
        start: start.to_string(),
        end: start.to_string(),
        status: "Incomplete".into(),
        reason: "End of sample".into(),
        net: 0.,
        trading_days: 0,
        elapsed: 1,
        pauses: 0,
        needed: p.target as f64,
        trace: vec![],
    };
    let (mut pnl, mut peak, mut best) = (0_i64, 0_i64, 0_i64);
    let floor = |peak: i64| {
        let trail = peak - p.drawdown * 100;
        if p.mode == "static" {
            -p.drawdown * 100
        } else if p.lock < 0 {
            trail
        } else {
            trail.min(p.lock * 100)
        }
    };
    let mut prior = start;
    for s in steps {
        let elapsed = (s.date - start).num_days() + 1;
        if p.deadline > 0 && elapsed > p.deadline && p.deadline <= horizon {
            out.status = "Expired".into();
            out.reason = "Calendar limit".into();
            out.elapsed = p.deadline;
            out.end = (start + chrono::Duration::days(p.deadline - 1)).to_string();
            break;
        }
        if elapsed > horizon {
            out.reason = "Observation window".into();
            break;
        }
        out.elapsed = elapsed;
        out.end = s.date.to_string();
        if s.uncertain || (s.date - prior).num_days() > 4 {
            out.status = "Uncertain".into();
            out.reason = "Missing data or ambiguous bar".into();
            break;
        }
        prior = s.date;
        if !s.trade {
            continue;
        }
        if p.max_contracts > 0 && qty > p.max_contracts {
            out.status = "Breach".into();
            out.reason = "Position size".into();
            break;
        }
        let limit = floor(peak);
        let distance = limit - pnl;
        let daily = -100 * p.daily;
        let stop_daily = p.daily > 0 && (p.mode == "close" || daily > distance);
        let trigger = if stop_daily { daily } else { distance };
        let live = stop_daily || p.mode != "close";
        if live && s.possible_low <= trigger && s.known_low > trigger {
            out.status = "Uncertain".into();
            out.reason = "Intrabar sequence".into();
            break;
        }
        let mut v = s.net;
        let mut action = "Trade";
        if live && s.known_low <= trigger {
            v = trigger;
            if stop_daily && p.daily_mode == "pause" {
                out.pauses += 1;
                action = "Daily pause"
            } else {
                out.status = "Breach".into();
                out.reason = if stop_daily {
                    "Daily loss"
                } else {
                    "Drawdown floor"
                }
                .into();
                action = "Breach"
            }
        }
        if p.cap > 0 && v > p.cap * 100 {
            v = p.cap * 100;
            action = "Profit cap"
        }
        pnl += v;
        peak = peak.max(pnl);
        best = best.max(v);
        out.trading_days += 1;
        if pnl <= limit {
            out.status = "Breach".into();
            out.reason = "Drawdown floor".into();
            action = "Breach"
        }
        let needed = (p.target * 100).max(if p.consistency > 0 {
            (best * 100 + p.consistency - 1) / p.consistency
        } else {
            0
        });
        out.needed = money(needed);
        out.net = money(pnl);
        if detail {
            out.trace.push(json!([
                s.date.to_string(),
                money(v),
                p.balance as f64 + money(pnl),
                p.balance as f64 + money(limit),
                p.balance as f64 + money(floor(peak)),
                money(needed),
                action
            ]))
        }
        if out.status == "Breach" {
            break;
        }
        if pnl >= needed && out.trading_days >= p.min_days {
            out.status = "Pass".into();
            out.reason = "Modeled objectives met".into();
            break;
        }
    }
    if out.status == "Incomplete" && p.deadline > 0 && out.elapsed >= p.deadline {
        out.status = "Expired".into();
        out.reason = "Calendar limit".into()
    }
    out
}
pub fn simulate(ds: &Dataset, r: &Value, a: &Value) -> Res<Value> {
    let rules: Rules = serde_json::from_value(a["rules"].clone()).map_err(|e| e.to_string())?;
    if !rules.valid() {
        return Err("Check evaluation parameters. A daily stop needs a positive limit and an off limit must be zero.".into());
    }
    let cfg = &r["trial"]["config"];
    let qty = cfg["contracts"].as_i64().ok_or("Missing position size")?;
    let first = a["start"].as_str().ok_or("Provide a start date")?;
    let last = a["end"].as_str().ok_or("Provide an end date")?;
    date(first)?;
    date(last)?;
    if first > last
        || first < cfg["start"].as_str().unwrap_or("")
        || last > cfg["end"].as_str().unwrap_or("")
    {
        return Err("Choose dates inside this saved trial".into());
    }
    let horizon = a["horizon"]
        .as_i64()
        .filter(|v| (1..=3650).contains(v))
        .ok_or("Choose 1–3650 calendar days")?;
    let rolling = a["rolling"].as_bool().unwrap_or(false);
    let steps = steps(ds, r, first, last, qty)?;
    if steps.is_empty() {
        return Err("No observed sessions in this period".into());
    }
    let mut counts = BTreeMap::new();
    let mut outcomes = vec![];
    let mut pass_days = vec![];
    for i in 0..steps.len() {
        if !rolling && i > 0 {
            break;
        }
        if rolling
            && !steps[i].trade
            && steps[i].uncertain
            && ABSENT.contains(&steps[i].date.to_string().as_str())
        {
            continue;
        }
        let trial = attempt(&steps[i..], &rules, qty, horizon, outcomes.is_empty());
        *counts.entry(trial.status.clone()).or_insert(0_usize) += 1;
        if trial.status == "Pass" {
            pass_days.push(trial.elapsed)
        }
        outcomes.push(trial)
    }
    pass_days.sort();
    let median = if pass_days.is_empty() {
        None
    } else {
        Some((pass_days[(pass_days.len() - 1) / 2] + pass_days[pass_days.len() / 2]) as f64 / 2.)
    };
    let decided = pass_days.len()
        + counts.get("Breach").copied().unwrap_or(0)
        + counts.get("Expired").copied().unwrap_or(0);
    let pct = (decided != 0).then(|| 100. * pass_days.len() as f64 / decided as f64);
    let total = outcomes.len();
    if total == 0 {
        return Err("No observed session starts in the selected period".into());
    }
    let offset = super::agent::bounded(a, "offset", 0, total)?;
    let limit = super::agent::bounded(a, "limit", 100, 6000)?;
    Ok(
        json!({"counts":counts,"total":total,"decided":decided,"rate":pct,"median_days":median,"rules":rules,"horizon":horizon,"rolling":rolling,"id":r["trial"]["id"],"contracts":qty,"outcomes":outcomes.into_iter().skip(offset).take(limit).collect::<Vec<_>>(),"basis":"Saved fills with minute-bar checks. Starts overlap. Pass percentage excludes uncertain and incomplete attempts. No probability or certification."}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn preset(i: usize) -> Rules {
        serde_json::from_value(plans()[i]["rules"].clone()).unwrap()
    }
    fn path(net: &[i64]) -> Vec<Step> {
        net.iter()
            .enumerate()
            .map(|(i, &v)| Step {
                date: date("2021-06-01").unwrap() + chrono::Duration::days(i as i64),
                net: v * 100,
                known_low: (v * 100).min(0),
                possible_low: (v * 100).min(0),
                trade: true,
                uncertain: false,
            })
            .collect()
    }
    #[test]
    fn eight_rule_sets() {
        assert_eq!(plans().as_array().unwrap().len(), 8);
        for i in 0..8 {
            assert!(preset(i).valid())
        }
    }
    #[test]
    fn consistency_extends_target() {
        let a = attempt(&path(&[1800, 1200]), &preset(0), 1, 90, true);
        assert_eq!(a.status, "Incomplete");
        assert_eq!(a.needed, 3272.73);
        let b = attempt(&path(&[1800, 1200, 273]), &preset(0), 1, 90, true);
        assert_eq!(b.status, "Pass");
        assert_eq!(b.trading_days, 3)
    }
    #[test]
    fn topstep_floor_locks_and_touches_fail() {
        let r = attempt(&path(&[2300, -2100, -200]), &preset(0), 1, 90, true);
        assert_eq!(r.status, "Breach");
        assert_eq!(r.trading_days, 3);
        assert_eq!(r.trace[0][4], 50000.0)
    }
    #[test]
    fn apex_limit_is_pause_and_deadline_is_calendar() {
        let r = attempt(&path(&[-2000, 4000]), &preset(1), 1, 90, true);
        assert_eq!(r.status, "Pass");
        assert_eq!(r.pauses, 1);
        assert_eq!(r.net, 3000.);
        let p = attempt(&path(&[1; 31]), &preset(1), 1, 90, false);
        assert_eq!(p.status, "Expired");
        assert_eq!(p.elapsed, 30)
    }
    #[test]
    fn earn2trade_hard_daily_loss_and_size() {
        assert_eq!(
            attempt(&path(&[-1100]), &preset(3), 1, 90, false).reason,
            "Daily loss"
        );
        assert_eq!(
            attempt(&path(&[3000]), &preset(3), 5, 90, false).reason,
            "Position size"
        )
    }
    #[test]
    fn intrabar_contingency_does_not_become_pass() {
        let mut p = path(&[1500, 1500]);
        p[0].possible_low = -200000;
        assert_eq!(attempt(&p, &preset(0), 1, 90, false).status, "Uncertain");
        p[0].known_low = -200000;
        assert_eq!(attempt(&p, &preset(0), 1, 90, false).status, "Breach");
        p[0].uncertain = true;
        assert_eq!(attempt(&p, &preset(0), 1, 90, false).status, "Uncertain");
    }
    #[test]
    fn no_overlap_across_time_limit() {
        let r = attempt(&path(&[1500, 1500]), &preset(0), 1, 1, true);
        assert_eq!(r.status, "Incomplete");
        assert_eq!(r.trading_days, 1)
    }
}
