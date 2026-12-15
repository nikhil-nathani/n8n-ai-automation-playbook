# 05 Daily back-office digest

File: [`workflows/05-daily-kpi-digest.json`](../workflows/05-daily-kpi-digest.json)

```mermaid
flowchart LR
    S["Schedule<br/>every day 07:00"] --> C["Config + Settings<br/>region preset"] --> Q1[("Daily metrics<br/>last 8 days")] --> Q2[("Backlog snapshot<br/>execute once")] --> K["Compute KPIs<br/>deltas vs 7-day avg"]
    K --> L["Write Digest<br/>Claude Haiku, plain text"]
    L -- ok --> T["Telegram: management group"]
    L -- error --> F["Fallback: plain numbers"] --> T
```

## The problem

The owner wants to know every morning how yesterday went: orders, revenue, refunds, new leads, support load and money owed to suppliers. Usually someone builds this by hand from three systems, or it doesn't get built at all.

## How it works

The schedule runs every day, weekends included, so Saturday and Sunday each get their own report instead of disappearing behind a Monday report that only covers Sunday.

1. One query returns a row per day for the last 8 days: orders, revenue in the preset currency, refunds, leads, hot leads and tickets opened. Days are bucketed with `AT TIME ZONE` and the preset's time zone, so "yesterday" is yesterday in the business's own time zone, not in UTC (unless UTC is what the preset uses). A second query takes a snapshot of the backlog: open tickets, tickets older than 24 hours, invoices waiting for approval (from workflow 03) and approved payables due within 7 days. Both run as the read-only `automation_reader` role.
2. The snapshot query has *Execute Once* turned on. It runs after an 8-row query and would otherwise run 8 times.
3. *Compute KPIs* compares yesterday with the previous 7-day average, computes the % change and flags a metric as `notable` when it moves 30 % or more on a base that isn't tiny. It also builds a plain-text version of the digest.
4. Claude Haiku 5.5 gets the computed JSON and writes a short summary in `staff_language` (English unless Config says otherwise). *Compute KPIs* formats money with the preset locale (`USD 12,500.00`, `12.500,00 €`, `SGD 12,500.00`), and the prompt tells the model to copy those strings as given. The prompt forbids new calculations, requires every notable metric and ends with one suggested action. Turning about 1 KB of JSON into 900 characters of prose is a small-model job.
5. If the LLM call fails, the plain-number version goes out with a short note. Messages are plain text because Telegram rejects a message with malformed Markdown or HTML, and generated text will eventually contain some.

## Why numbers never come from the model

If the owner finds one wrong figure in the digest, they will check every figure after that, and the digest stops saving time. Keeping the arithmetic in SQL and code means each number in the message traces back to a query.

## Nodes used

Schedule Trigger, Edit Fields (Set), Postgres (x2), Code, Basic LLM Chain, Anthropic Chat Model, Telegram.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| Automation DB read-only (Postgres) | Postgres | User `automation_reader` |
| Anthropic account | Anthropic API | Model set in the *Claude Haiku* node |
| Telegram bot | Telegram API | Management group |

## Setup

1. Import, set `region` and `digest_chat_id` in **Config**. Set `staff_language` if the owner wants the digest in another language (for example `Spanish` or `Bahasa Indonesia`).
2. The 07:00 schedule uses the instance time zone (`GENERIC_TIMEZONE` in `.env`). Keep it the same as the preset's time zone, or set `timezone` in Config to match the instance.
3. Run it once manually (the demo data gives non-zero numbers), then activate.

## Adapting it

Adding a metric takes two edits: a column in the daily query and its key in the `metrics` list in *Compute KPIs*. The prompt picks it up automatically because it receives the JSON. Sources outside Postgres (a Google Sheet of cash balances, a marketplace API) can be added as extra nodes before *Compute KPIs*. If the owner doesn't want weekend messages, change the cron to `0 7 * * 1-5` and sum Friday to Sunday in *Compute KPIs* on Mondays.

## Limitations

- Revenue counts only orders in the base currency with status paid, shipped or delivered. Multi-currency stores need an FX step.
- Comparing against a 7-day average flags normal weekly patterns (quiet Sundays, paydays around the 25th). A same-weekday comparison is a small change to the code if this gets noisy.

## Estimated time saved

An **estimate from assumptions**, not a measured result.

- Assume someone spends 20 minutes each working morning pulling numbers from the store admin, the lead sheet and the payables sheet.
- 20 min x 5 days = about **1.5 hours per week**. It also arrives on weekends and on days when the person who used to compile it is busy or away.
