// free signals: https://194-242-56-10.sslip.io/m/gh
use crate::data::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub start: String,
    pub end: String,
    pub split: String,
    pub range_start: String,
    pub range_minutes: i32,
    pub entry_cutoff: String,
    pub flatten: String,
    pub entry: String,
    pub direction: String,
    pub stop: String,
    pub stop_points: f64,
    pub target_r: f64,
    pub contracts: i32,
    pub fee_side: f64,
    pub slip_ticks: i32,
    pub exclude_flagged: bool,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            start: FIRST.into(),
            end: EXAMPLE.into(),
            split: VALID.into(),
            range_start: "09:30".into(),
            range_minutes: 30,
            entry_cutoff: "12:00".into(),
            flatten: "15:55".into(),
            entry: "close".into(),
            direction: "both".into(),
            stop: "edge".into(),
            stop_points: 20.,
            target_r: 1.,
            contracts: 1,
            fee_side: 2.5,
            slip_ticks: 1,
            exclude_flagged: true,
        }
    }
}
#[derive(Debug)]
pub struct Schedule {
    pub a: usize,
    pub b: usize,
    pub cutoff: usize,
    pub flat: usize,
}
impl Config {
    pub fn check(&self, reserve: bool) -> Res<Schedule> {
        for d in [&self.start, &self.end, &self.split] {
            date(d)?;
        }
        if !reserve && self.end.as_str() >= RESERVE {
            return Err("Reserved dates are locked. Change access in the UI.".into());
        }
        if self.start > self.end {
            return Err("Start must precede or equal end".into());
        }
        if !matches!(self.entry.as_str(), "close" | "touch")
            || !matches!(self.direction.as_str(), "both" | "long" | "short")
            || !matches!(self.stop.as_str(), "edge" | "mid" | "fixed")
        {
            return Err("Unsupported strategy setting".into());
        }
        if !(1..=180).contains(&self.range_minutes)
            || !(1..=100).contains(&self.contracts)
            || !(0..=100).contains(&self.slip_ticks)
            || !(0.0..=1000.).contains(&self.fee_side)
            || !(0.25..=5000.).contains(&self.stop_points)
            || self.stop_points * 4. % 1. != 0.
            || !(0.0..=20.).contains(&self.target_r)
            || (self.target_r > 0. && self.target_r < 0.1)
            || (self.fee_side * 100. - (self.fee_side * 100.).round()).abs() > 1e-7
        {
            return Err("Invalid range, size, costs, stop distance or target".into());
        }
        let a = time(&self.range_start)? - 570;
        let b = a + self.range_minutes;
        let cutoff = time(&self.entry_cutoff)? - 570;
        let flat = time(&self.flatten)? - 570;
        if a < 0 || b + i32::from(self.entry == "close") >= cutoff || cutoff > flat || flat >= 390 {
            return Err("Require a complete range starting at or after 09:30, room for an entry before cutoff, then flatten by 15:59 ET".into());
        }
        Ok(Schedule {
            a: a as usize,
            b: b as usize,
            cutoff: cutoff as usize,
            flat: flat as usize,
        })
    }
    pub fn cost(&self) -> f64 {
        2. * (self.fee_side + 5. * self.slip_ticks as f64) * self.contracts as f64
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Trade {
    pub date: String,
    pub contract: String,
    pub side: String,
    pub signal: String,
    pub entry_time: String,
    pub exit_time: String,
    pub range_high: f64,
    pub range_low: f64,
    pub entry: f64,
    pub stop: f64,
    pub target: Option<f64>,
    pub exit: f64,
    pub reason: String,
    pub ambiguous: bool,
    pub gross: f64,
    pub costs: f64,
    pub net: f64,
    pub validation: bool,
}
fn et(j: usize) -> String {
    clock(570 + j as i32)
}
// All fill comparisons use integer ticks. No lookahead beyond the position's lifetime.
pub fn simulate(day: &Day, c: &Config, s: &Schedule) -> Result<Trade, &'static str> {
    if day.flagged && c.exclude_flagged {
        return Err("Source flagged");
    }
    let mut hi = i32::MIN;
    let mut lo = i32::MAX;
    for b in &day.bars[s.a..s.b] {
        let b = b.ok_or("Incomplete opening range")?;
        hi = hi.max(b.h);
        lo = lo.min(b.l);
    }
    if hi <= lo {
        return Err("Flat opening range");
    }
    let touch = c.entry == "touch";
    let mut event = None;
    for i in s.b..s.cutoff - usize::from(!touch) {
        let b = day.bars[i].ok_or("Gap before signal")?;
        let up = c.direction != "short" && if touch { b.h > hi } else { b.c > hi };
        let down = c.direction != "long" && if touch { b.l < lo } else { b.c < lo };
        if !up && !down {
            continue;
        }
        if up && down && b.o <= hi && b.o >= lo {
            return Err("Indeterminate first break");
        }
        let dir = if up && (!down || b.o > hi) { 1 } else { -1 };
        let j = i + usize::from(!touch);
        let price = if !touch {
            day.bars[j].ok_or("Missing entry open")?.o
        } else if dir > 0 {
            b.o.max(hi + 1)
        } else {
            b.o.min(lo - 1)
        };
        event = Some((i, j, dir, price));
        break;
    }
    let (signal, entry_i, dir, px) = event.ok_or("No breakout")?;
    let stop = match c.stop.as_str() {
        "fixed" => px - dir * (4. * c.stop_points) as i32,
        "mid" => (lo + hi + i32::from(dir < 0)) / 2,
        _ => {
            if dir > 0 {
                lo
            } else {
                hi
            }
        }
    };
    let risk = (px - stop) * dir;
    if risk <= 0 {
        return Err("Entry beyond stop");
    }
    let target = (c.target_r > 0.).then(|| px + dir * (risk as f64 * c.target_r).ceil() as i32);
    if stop <= 0 || target.is_some_and(|x| x <= 0) {
        return Err("Invalid order price");
    }
    for j in entry_i..=s.flat {
        let b = day.bars[j].ok_or("Unresolved position gap")?;
        let adverse = if dir > 0 { b.l } else { b.h };
        let favorable = if dir > 0 { b.h } else { b.l };
        let loss = (adverse - stop) * dir <= 0;
        let gain = target.is_some_and(|p| (favorable - p) * dir >= 0);
        let (open_stop, open_goal) = (
            (b.o - stop) * dir <= 0,
            target.is_some_and(|p| (b.o - p) * dir >= 0),
        );
        let (exit, reason, ambiguous) = if j > entry_i && open_stop {
            (b.o, "Stop", false)
        } else if j > entry_i && open_goal {
            (target.unwrap(), "Target", false)
        } else if j == s.flat {
            (b.o, "Time", false)
        } else if loss {
            (stop, "Stop", gain || (touch && j == entry_i && b.o != px))
        } else if gain {
            (target.unwrap(), "Target", false)
        } else {
            continue;
        };
        let gross = ((exit - px) * dir) as f64 * 5. * c.contracts as f64;
        let costs = c.cost();
        return Ok(Trade {
            date: day.date.clone(),
            contract: day.contract.clone(),
            side: if dir > 0 { "Long" } else { "Short" }.into(),
            signal: et(signal),
            entry_time: et(entry_i),
            exit_time: et(j),
            range_high: usd(hi),
            range_low: usd(lo),
            entry: usd(px),
            stop: usd(stop),
            target: target.map(usd),
            exit: usd(exit),
            reason: reason.into(),
            ambiguous,
            gross,
            costs,
            net: ((gross - costs) * 100.).round() / 100.,
            validation: day.date >= c.split,
        });
    }
    unreachable!()
}
pub fn stats(ts: &[Trade]) -> Value {
    let (mut net, mut gross, mut win, mut pos, mut neg, mut high, mut dd, mut amb) =
        (0_f64, 0., 0, 0., 0., 0_f64, 0_f64, 0);
    for t in ts {
        net += t.net;
        gross += t.gross;
        if t.net > 0. {
            win += 1;
            pos += t.net
        } else {
            neg -= t.net
        }
        high = high.max(net);
        dd = dd.max(high - net);
        amb += usize::from(t.ambiguous);
    }
    let n = ts.len();
    let ratio = |a: f64, b: f64| if b > 0. { Some(a / b) } else { None };
    json!({"n":n,"wins":win,"net":net,"gross":gross,"cost":gross-net,"dd":dd,"mean":ratio(net,n as f64),"pf":ratio(pos,neg),"win":ratio(100.*win as f64,n as f64),"ambiguous":amb,"double_cost_net":net-(gross-net)})
}
// Deterministic moving-block resampling, preserving a week of adjacent trades.
fn interval(ts: &[Trade]) -> Option<[f64; 2]> {
    if ts.len() < 30 {
        return None;
    }
    let mut state = 42u64;
    let mut means = vec![];
    for _ in 0..1000 {
        let mut sum = 0.;
        for i in (0..ts.len()).step_by(5) {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let k = ((state >> 32) as usize) % (ts.len() - 4);
            for j in 0..5.min(ts.len() - i) {
                sum += ts[k + j].net
            }
        }
        means.push(sum / ts.len() as f64);
    }
    means.sort_by(f64::total_cmp);
    Some([means[24], means[974]])
}
pub fn run(data: &Dataset, c: &Config, s: &Schedule) -> Value {
    let mut trades = vec![];
    let mut skipped = vec![];
    let mut reasons = BTreeMap::new();
    let mut by_year: BTreeMap<String, Vec<Trade>> = BTreeMap::new();
    for d in data
        .days
        .iter()
        .filter(|d| d.date >= c.start && d.date <= c.end)
    {
        let group = by_year
            .entry(format!(
                "{} · {}",
                &d.date[..4],
                if d.date < c.split {
                    "Discovery"
                } else {
                    "Validation"
                }
            ))
            .or_default();
        match simulate(d, c, s) {
            Ok(t) => {
                group.push(t.clone());
                trades.push(t)
            }
            Err(reason) => {
                *reasons.entry(reason).or_insert(0) += 1;
                skipped.push((&d.date, reason));
            }
        }
    }
    let k = trades.partition_point(|t| !t.validation);
    let (a, b) = trades.split_at(k);
    let years: Vec<Value> = by_year
        .iter()
        .map(|(year, rows)| json!({"year":year,"stats":stats(rows)}))
        .collect();
    json!({"overall":stats(&trades),"discovery":stats(a),"validation":stats(b),"interval":interval(b),"years":years,"trades":trades,"reasons":reasons,"skipped":skipped})
}
