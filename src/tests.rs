//! All tests here use generated bars, with no Desktop CSV or market data.
use crate::{agent::*, data::*, engine::*};
use serde_json::{Value, json};

fn b(o: i32, h: i32, l: i32, c: i32) -> Option<Bar> {
    Some(Bar { o, h, l, c, v: 10 })
}
fn day() -> Day {
    let mut d = Day {
        date: "2021-06-01".into(),
        contract: "SYNTH".into(),
        flagged: false,
        utc: 810,
        bars: vec![b(404, 408, 400, 404); 390],
    };
    d.bars[30] = b(404, 452, 390, 410);
    d.bars[31] = b(412, 425, 410, 420);
    d
}
fn sim(d: &Day, c: &Config) -> Result<Trade, &'static str> {
    simulate(d, c, &c.check(false).unwrap())
}
#[test]
fn default_next_open_and_costs() {
    let t = sim(&day(), &Config::default()).unwrap();
    assert_eq!(
        (
            t.signal.as_str(),
            t.entry_time.as_str(),
            t.exit_time.as_str()
        ),
        ("10:00", "10:01", "10:01")
    );
    assert_eq!(
        (t.entry, t.stop, t.target, t.gross, t.costs, t.net),
        (103., 100., Some(106.), 60., 15., 45.)
    );
    assert_eq!((t.range_high, t.range_low), (102., 100.))
}
#[test]
fn short_target() {
    let mut d = day();
    d.bars[30] = b(404, 406, 392, 399);
    d.bars[31] = b(398, 398, 388, 389);
    let t = sim(&d, &Config::default()).unwrap();
    assert_eq!(t.side, "Short");
    assert_eq!((t.stop, t.target, t.net), (102., Some(97.), 35.))
}
#[test]
fn strict_break_and_noon_entry_rejected() {
    let mut d = day();
    d.bars[30] = b(404, 412, 400, 408);
    d.bars[31] = b(404, 408, 396, 400);
    d.bars[149] = b(404, 412, 400, 409);
    assert_eq!(sim(&d, &Config::default()).unwrap_err(), "No breakout");
    d.bars[148] = d.bars[149];
    assert_eq!(sim(&d, &Config::default()).unwrap().entry_time, "11:59")
}
#[test]
fn stop_first_when_ambiguous() {
    let mut d = day();
    d.bars[31] = b(412, 432, 393, 413);
    let t = sim(&d, &Config::default()).unwrap();
    assert!(t.ambiguous);
    assert_eq!(t.net, -75.);
}
#[test]
fn gap_through_stop_uses_worse_open() {
    let mut d = day();
    d.bars[31] = b(412, 415, 407, 410);
    d.bars[32] = b(389, 442, 388, 440);
    let t = sim(&d, &Config::default()).unwrap();
    assert_eq!(t.exit, 97.25);
    assert_eq!(t.reason, "Stop")
}
#[test]
fn unknowns_recorded_and_future_ignored() {
    let mut d = day();
    let c = Config::default();
    let t = sim(&d, &c).unwrap();
    d.bars[32..].fill(None);
    assert_eq!(t.net, sim(&d, &c).unwrap().net);
    d.bars[31] = b(412, 416, 410, 413);
    assert_eq!(sim(&d, &c).unwrap_err(), "Unresolved position gap");
    d.bars[4] = None;
    assert_eq!(sim(&d, &c).unwrap_err(), "Incomplete opening range");
    d.flagged = true;
    assert_eq!(sim(&d, &c).unwrap_err(), "Source flagged")
}
#[test]
fn flatten_uses_open_not_later_extremes() {
    let mut d = day();
    d.bars[31..].fill(b(412, 413, 407, 410));
    d.bars[385] = b(410, 435, 385, 390);
    let t = sim(&d, &Config::default()).unwrap();
    assert_eq!(t.exit, 102.5);
    assert_eq!(t.exit_time, "15:55");
    assert_eq!(t.reason, "Time")
}
#[test]
fn touch_entry_ambiguous_direction() {
    let c = Config {
        entry: "touch".into(),
        ..Config::default()
    };
    assert_eq!(sim(&day(), &c).unwrap_err(), "Indeterminate first break");
    let mut d = day();
    d.bars[30] = b(410, 424, 409, 414);
    let t = sim(&d, &c).unwrap();
    assert_eq!(t.entry_time, "10:00");
    assert_eq!(t.entry, 102.5)
}
#[test]
fn direction_fixed_stop_and_multiplier() {
    let c = Config {
        direction: "long".into(),
        contracts: 2,
        stop: "fixed".into(),
        stop_points: 1.,
        ..Config::default()
    };
    let t = sim(&day(), &c).unwrap();
    assert_eq!((t.stop, t.net), (102., 10.))
}
#[test]
fn session_clock_both_dst_changes() {
    for (d, t) in [
        ("2022-03-11", 870),
        ("2022-03-14", 810),
        ("2022-11-04", 810),
        ("2022-11-07", 870),
    ] {
        assert_eq!(open_utc(date(d).unwrap()), t)
    }
    assert!(time("12:60").is_err());
    assert!(date("2020-04-31").is_err())
}
#[test]
fn validation_math_and_repeatability() {
    let mut days = vec![day(); 36];
    for (i, d) in days.iter_mut().enumerate() {
        d.date = (date("2019-12-30").unwrap() + chrono::Duration::days(i as i64)).to_string()
    }
    days[1].bars[31] = b(412, 416, 400, 403);
    let ds = Dataset {
        sha256: SHA.to_string(),
        days,
        rows: 0,
        visible: 0,
    };
    let c = Config::default();
    let a = run(&ds, &c, &c.check(false).unwrap());
    assert_eq!(a, run(&ds, &c, &c.check(false).unwrap()));
    assert_eq!(a["discovery"]["dd"], 75.);
    assert_eq!(a["discovery"]["net"], -30.);
    assert_eq!(a["validation"]["n"], 34);
    assert_eq!(a["interval"], json!([45., 45.]));
    assert_eq!(a["validation"]["double_cost_net"], 1020.);
    assert!(stats(&[])["pf"].is_null())
}
fn mock() -> App {
    let path = std::env::temp_dir().join(format!(
        "qbit-synthetic-{}-{:?}",
        std::process::id(),
        std::thread::current().id()
    ));
    App {
        data: Dataset {
            sha256: SHA.to_string(),
            days: vec![day()],
            rows: 390,
            visible: 390,
        },
        folder: path,
        source: Default::default(),
        allow: false,
        reserve: false,
        exposed: false,
        rev: 0,
        event: Value::Null,
        ui: Value::Null,
    }
}
#[test]
fn agent_gate_and_bounds() {
    let mut a = mock();
    let req = json!({"config":{},"show":true});
    assert!(a.invoke("run_orb", &req, false).is_err());
    assert!(
        a.invoke("permissions", &json!({"allow":true,"reserve":true}), false)
            .is_err()
    );
    assert!(
        a.invoke(
            "prepare_orb",
            &json!({"config":{"end":"2025-01-01"}}),
            false
        )
        .is_err()
    );
    assert!(
        a.invoke("prepare_orb", &json!({"config":{"random_field":1}}), false)
            .is_err()
    );
    assert!(
        a.invoke(
            "preview_bars",
            &json!({"date":"2021-06-01","limit":391}),
            false
        )
        .is_err()
    );
    assert!(
        a.invoke("raw_bars", &json!({"date":"2026-01-01"}), false)
            .is_err()
    );
    assert!(
        a.invoke(
            "prepare_orb",
            &json!({"config":{"range_minutes":160}}),
            false
        )
        .is_err()
    );
    assert_eq!(
        a.invoke("prepare_orb", &req, false).unwrap()["executed"],
        false
    );
    assert_eq!(a.event["view"], "strategy");
    assert!(!a.folder.exists())
}
#[test]
fn agent_synthetic_report_round_trip() {
    let mut a = mock();
    std::fs::create_dir(&a.folder).unwrap();
    a.invoke("permissions", &json!({"allow":true,"reserve":false}), true)
        .unwrap();
    let v = a
        .invoke("run_orb", &json!({"config":{},"show":true}), false)
        .unwrap();
    assert_eq!(v["overall"]["n"], 1);
    assert!(v.get("trades").is_none());
    let id = &v["trial"]["id"];
    let full = a.invoke("read_run", &json!({"id":id}), false).unwrap();
    assert_eq!(full["trades"][0]["net"], 45.);
    let history = a.invoke("list_runs", &json!({}), false).unwrap();
    assert_eq!(history["trials"][0]["id"], *id);
    assert!(a.invoke("read_run", &json!({"id":"../x"}), false).is_err());
    for ext in ["trial", "summary", "report"] {
        std::fs::remove_file(
            a.folder
                .join(format!("{}.{ext}.json", id.as_str().unwrap())),
        )
        .unwrap()
    }
    std::fs::remove_dir(a.folder).unwrap();
}
#[test]
fn preview_preserves_missing_bars() {
    let mut a = mock();
    a.data.days[0].bars[2] = None;
    let v: Value = a
        .invoke(
            "preview_bars",
            &json!({"date":"2021-06-01","limit":4}),
            false,
        )
        .unwrap();
    assert_eq!(v["missing"], json!(["09:32"]));
    assert_eq!(v["bars"][2][0], "09:33")
}

fn mock_report(values: &[f64]) -> Value {
    let mut trades = vec![];
    for (i, x) in values.iter().enumerate() {
        let mut t = sim(&day(), &Config::default()).unwrap();
        t.date = (date("2021-06-01").unwrap() + chrono::Duration::days(i as i64)).to_string();
        t.net = *x;
        t.gross = *x + t.costs;
        trades.push(t)
    }
    json!({"trial":{"id":"0000000000000","dataset":SHA,"config":Config::default()},"trades":trades,"skipped":[]})
}
#[test]
fn validation_ratios_and_no_trade_days() {
    let mut report = mock_report(&[200., -100., 100.]);
    report["skipped"] = json!([
        ["2021-06-04", "No breakout"],
        ["2021-06-07", "Missing entry open"]
    ]);
    let v = crate::validation::review(&report, 50000., 1, true).unwrap();
    let s = &v["validation"];
    assert_eq!(s["days"], 4);
    assert_eq!(s["invalid"], 1);
    assert_eq!(s["daily"], 50.);
    let sh = 50. * 252_f64.sqrt() / (50000_f64 / 3.).sqrt();
    assert!((s["sharpe"].as_f64().unwrap() - sh).abs() < 1e-10);
    assert!((s["sortino"].as_f64().unwrap() - 252_f64.sqrt()).abs() < 1e-10);
    assert!((s["dd_pct"].as_f64().unwrap() - 10000. / 50200.).abs() < 1e-10);
    assert_eq!(s["dd"], 100.);
    assert_eq!(s["account_return"], 0.4);
    assert_eq!(s["recovery"], 2.);
    assert_eq!(s["median"], 100.);
    assert!(s["cagr"].is_null());
    assert!(v["discovery"]["sharpe"].is_null());
}
#[test]
fn account_survival_and_tail_bounds() {
    let mut x = vec![10.; 100];
    x[2] = -60000.;
    x[5] = -2000.;
    let r = mock_report(&x);
    let v = crate::validation::review(&r, 50000., 3, false).unwrap();
    let s = &v["all"];
    assert_eq!(s["zero"], "2021-06-03");
    assert_eq!(s["es99"], 60000.);
    assert!(s["account_return"].is_null());
    assert!(s["calmar"].is_null());
    assert!(s["ulcer"].is_null());
    assert!(s["block"]["adjusted"].as_f64().unwrap() >= s["block"]["p"].as_f64().unwrap());
    assert_eq!(v, crate::validation::review(&r, 50000., 3, false).unwrap());
    assert!(crate::validation::review(&r, 0., 1, false).is_err());
}
#[test]
fn duplicates_and_missing_denominators() {
    let r = mock_report(&[20.; 60]);
    let v = crate::validation::review(&r, 50000., 1, true).unwrap();
    for k in ["sharpe", "sortino", "calmar", "block", "pf", "payoff"] {
        assert!(v["all"][k].is_null())
    }
    let mut dup = r;
    dup["skipped"] = json!([["2021-06-01", "No breakout"]]);
    assert!(crate::validation::review(&dup, 50000., 1, true).is_err())
}
#[test]
fn prop_overlay_on_synthetic_fills_only() {
    let mut a = mock();
    let mut d = day();
    d.date = "2021-06-02".into();
    a.data.days.push(d);
    let plan = crate::prop::plans();
    let mut rules = plan[0]["rules"].clone();
    rules["target"] = json!(90);
    let req = json!({"rules":rules,"id":"0000000000000","horizon":90,"start":"2021-06-01","end":"2021-06-02","rolling":true});
    let v = crate::prop::simulate(&a.data, &mock_report(&[45., 45.]), &req).unwrap();
    assert_eq!(v["counts"]["Pass"], 1);
    assert_eq!(v["counts"]["Incomplete"], 1);
    assert_eq!(v["rate"], 100.);
    assert_eq!(v["outcomes"][0]["trace"].as_array().unwrap().len(), 2);
}

#[test]
fn embedded_demo_has_ten_complete_sessions() {
    let data = Dataset::load(None, None).unwrap();
    assert_eq!(data.sha256, DEMO_SHA);
    assert_eq!((data.days.len(), data.rows, data.visible), (10, 3900, 3900));
    assert!(
        data.days
            .iter()
            .all(|d| !d.flagged && d.bars.iter().all(Option::is_some))
    );
    let mut app = mock();
    app.data = data;
    let info = app.invoke("describe_engine", &json!({}), false).unwrap();
    assert_eq!(info["dataset"]["synthetic"], true);
    let prep = app
        .invoke("prepare_orb", &json!({"config":{}}), false)
        .unwrap();
    assert_eq!(prep["config"], info["defaults"]);
    assert_eq!(prep["config"]["split"], "2022-12-23");
    assert_eq!(prep["observed_days"], 10);
    assert_eq!(prep["executed"], false);
    for day in ["2022-12-16", "2022-12-23", "2022-12-30"] {
        let rows = app
            .invoke("raw_bars", &json!({"date":day,"limit":1440}), false)
            .unwrap();
        assert_eq!(rows["csv_rows"].as_array().unwrap().len(), 390);
        let preview = app
            .invoke("preview_bars", &json!({"date":day,"limit":390}), false)
            .unwrap();
        assert_eq!(preview["bars"].as_array().unwrap().len(), 390);
    }
}

#[test]
fn external_data_requires_matching_digest() {
    let sample = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("sample/nq-demo.csv");
    assert!(Dataset::load(Some(&sample), None).is_err());
    assert!(Dataset::load(Some(&sample), Some("wrong")).is_err());
    let data = Dataset::load(Some(&sample), Some(DEMO_SHA)).unwrap();
    assert_eq!(data.sha256, DEMO_SHA);
}

#[test]
fn demo_trials_are_labeled_and_isolated_by_digest() {
    let mut a = mock();
    a.data = Dataset::load(None, None).unwrap();
    std::fs::create_dir(&a.folder).unwrap();
    let report = a.invoke("run_orb", &json!({"config":{}}), true).unwrap();
    let trial = &report["trial"];
    assert_eq!(trial["synthetic"], true);
    assert_eq!(trial["dataset"], DEMO_SHA);
    assert_eq!(trial["config"]["start"], "2022-12-16");
    let id = trial["id"].as_str().unwrap();
    assert!(a.invoke("validate_run", &json!({"id":id}), false).is_ok());
    a.data.sha256 = SHA.into();
    assert_eq!(
        a.invoke("list_runs", &json!({}), false).unwrap()["trials"],
        json!([])
    );
    assert!(a.invoke("read_run", &json!({"id":id}), false).is_err());
    for ext in ["trial", "report", "summary"] {
        std::fs::remove_file(a.folder.join(format!("{id}.{ext}.json"))).unwrap();
    }
    std::fs::remove_dir(a.folder).unwrap();
}
