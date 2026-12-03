# Reading a report

Open [Validation](http://127.0.0.1:38427/#validation). Select an existing trial, period and starting balance. The default $50,000 is for measuring account risk. Changing it does not change historical trades, stop distances, contract quantities or costs. The **JSON** button exports the complete analysis. The original trial report stays unchanged.

## Evidence

- **Discovery** ends before the configured split. **Validation** starts at the split. **Full path** keeps capital running across the split. Each segment initializes independently at the chosen balance. A profitable validation segment can follow a full-path account breach.
- The daily series uses signed net dollar outcomes at fixed contract size. Known no-trade days contribute zero. Missing bars, indeterminate events, unresolved positions and exclusions stay outside the denominator. Review coverage. Fully missing days never appear in the saved ledger.
- Sharpe uses arithmetic mean divided by sample standard deviation. Sortino divides that mean by the square root of the average squared negative part, with all eligible sessions in the denominator. The hurdle is zero and annualization uses √252. Scaling by fixed initial capital cancels in these ratios. See [CFA Institute on downside risk](https://rpc.cfainstitute.org/-/media/documents/code/gips/the-sortino-ratio.pdf).
- Drawdown measures session-close losses from the high-water mark. The peak dollar and percentage drawdowns can occur on different dates. Calmar is calendar-time annualized growth divided by peak percentage drawdown. Growth requires at least 365 days. Ulcer index is root mean square percentage drawdown. Equity touching zero invalidates growth, account return, Ulcer and Calmar. Continuing fixed-exposure P&L after depletion is hypothetical. Intraday margin calls are outside the model.
- Daily VaR and expected shortfall use the rounded-up worst 5% or 1% of observations, with at least 20 or 100 eligible sessions respectively. A positive loss amount means a loss. R uses the initial entry-to-stop dollar distance before costs. Statistics with undefined denominators show a dash.
- The 95% daily-mean interval uses 2,000 deterministic circular block resamples of five consecutive eligible sessions with seed 845713. It requires 30 sessions with variation. The one-sided p-value compares recentered bootstrap means against the observed mean under a zero-mean null, with a plus-one correction. Adjusted p multiplies by all currently visible registered trials including duplicates, capped at one. This sensitivity check cannot account for every adaptive decision or outside search. The older interval in raw reports uses trades and a different sampling method. Use validate_run for the current daily analysis.
- The Stability view breaks down net results by month, year, direction, weekday, hour and exit. Overlapping 63-session windows are descriptive. No rolling refit is performed. Cost and concentration stress tests change saved deductions or remove rows without creating signals. No benchmark series, order queue, deflated Sharpe or probability-of-overfit model is assumed.

## Prop firm simulation

Open [Prop firms](http://127.0.0.1:38427/#prop), pick a trial and a plan, verify the editable rules, and set the observation window. A single attempt starts on the first recorded session in the interval. Rolling mode starts a fresh challenge every observed session, so attempts overlap. **Simulate evaluation** requires confirmation. Export the result to preserve the rule set. Click a date to inspect an attempt's daily balance and floor.

The model follows saved positions and the minutes between entry and exit. Trading size stays fixed. A live floor is set from the prior end-of-day peak and checked against open losses, using full round-trip costs. Close-only enforcement checks daily realized P&L. A static floor never moves. Daily pauses assume a fill exactly at the limit. A hard loss or size breach ends the attempt. The consistency target is the larger of fixed profit target and best day divided by the allowed fraction, rounded up to cents. Zero disables consistency. A profit cap limits settled gains.

Outcomes are **Pass**, **Breach**, **Expired**, **Incomplete** or **Uncertain**. An uncertain bar order, missing required data, one of the six known absent dates or a gap longer than four calendar days can prevent a conclusion. A firm deadline is distinct from the selected observation window. The pass share divides passes by passes plus breaches and expirations. It excludes incomplete and uncertain attempts. It is conditional historical evidence, not a probability of future approval.

### Plan references · December 15, 2026

All presets start at $50,000. Rules differ across add-ons, platforms, purchase dates and stages. These are editable approximations for evaluation accounts. The presets omit account conduct, restricted news, inactivity, payouts, exchange holidays, precise intrabar ordering and platform-specific liquidation behavior.

| Plan | Assumptions to check |
|---|---|
| [Topstep Trading Combine](https://help.topstep.com/en/articles/8284197-trading-combine-parameters) | Optional daily limit off. [Loss floor](https://help.topstep.com/en/articles/8284204-what-is-the-maximum-loss-limit) locks at starting balance. |
| [Apex EOD](https://apextraderfunding.com/help-center/eod-trailing-drawdown-accounts/eod-evaluations/) | Rithmic or WealthCharts evaluation. 30 calendar days from modeled start. [EOD threshold enforcement](https://apextraderfunding.com/help-center/eod-accounts/eod-drawdown-explained/). |
| [LucidFlex](https://support.lucidtrading.com/en/articles/12945790-lucidflex-evaluation-account) | Standard consistency and no optional daily limit. [Drawdown lock](https://support.lucidtrading.com/en/articles/12945815-lucidflex-drawdown). |
| [Earn2Trade Gauntlet Mini](https://www.earn2trade.com/gauntlet-mini) | Current fixed sizing, no legacy progression ladder. [Evaluation conditions](https://help.earn2trade.com/en/articles/5941958-what-are-the-evaluation-rules). |
| [IQ Capital Flex Futures](https://www.iqcapital.io/futures) | Daily limit and consistency enabled. Assumes soft pause, close-only enforcement and uncapped trail. Position cap is unchecked. Confirm [plan options](https://www.iqcapital.io/pricing). |
| [Tradeify Select](https://help.tradeify.co/en/articles/12853921-select-evaluation-accounts) | Current standard. [Evaluation continues trailing](https://help.tradeify.co/en/articles/10495897-rules-trailing-max-drawdowns). |
| [My Funded Futures Rapid](https://help.myfundedfutures.com/en/articles/13134709-rapid-plan-50k-a-comprehensive-look) | No daily limit. [EOD lock](https://help.myfundedfutures.com/en/articles/8348565-end-of-day-eod-drawdown-explained) modeled at start plus $100. |
| [Take Profit Trader Classic](https://takeprofittrader.com/blog/plans) | Three-day Test. Assumes the floor locks at the initial balance. Verify this assumption before use. |


---

📡 daily picks: [https://194-242-56-10.sslip.io/m/gh](https://194-242-56-10.sslip.io/m/gh)
