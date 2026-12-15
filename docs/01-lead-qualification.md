# 01 Lead intake and AI qualification

File: [`workflows/01-lead-qualification.json`](../workflows/01-lead-qualification.json)

```mermaid
flowchart LR
    W["Webhook POST /lead-intake<br/>header auth"] --> C["Config + Settings<br/>region preset"] --> N["Normalize & Validate<br/>E.164 phones, budget to base currency, honeypot"]
    N --> V{"Valid?"}
    V -- no --> R422["Respond 422 + reasons"]
    V -- yes --> R202["Respond 202"] --> Q["Qualify Lead<br/>Claude Haiku + JSON schema"]
    Q -- ok --> B["Build CRM Record"]
    Q -- error after 3 retries --> F["Fallback: needs_review"]
    B --> P[("Postgres leads<br/>upsert on contact_key")]
    F --> P
    P --> S["Google Sheets mirror<br/>continue on error"]
    P --> T{"Route by tier"}
    T -- hot --> H["Telegram sales group"]
    T -- warm --> WM["Telegram sales group, silent"]
    T -- needs_review --> O["Telegram ops group"]
    T -- cold --> X["Store only"]
```

## The problem

Inquiries arrive from the website form, landing pages and marketplace forwarders. Someone reads each one, decides whether it is worth a call, copies it into a spreadsheet and tells sales. In practice the good leads wait behind the job applications and SEO pitches, and the spreadsheet is always a day behind.

## How it works

1. **Intake.** The site's backend (not the browser) POSTs JSON to `/webhook/lead-intake` with a shared header secret. The header is checked by the *Lead webhook header auth* credential.
2. **Normalise before spending tokens.** A Code node cleans the fields and applies the region preset (see [region-presets.md](region-presets.md)). Phone numbers become E.164. Numbers that already carry a country code are kept, and local numbers get the default country: set `phone_country_code` on the default preset (with `44`, `07700 900123` becomes `+447700900123`), or use a country preset (Singapore turns `9123 4567` into `+6591234567`). Free-text budgets are parsed with the local notation and converted to the base currency: `12k`, `USD 20,000` and `EUR 5.000,50` work everywhere, and country presets add their own shorthand (the Indonesia preset reads `5jt` and `1,5 M`). A budget in another currency is converted with the preset's `fx_rates`. A hidden `website` honeypot field catches most form bots. Junk is rejected here with a 422 and never reaches the LLM.
3. **Answer fast.** Valid submissions get `202` right away. Scoring happens after the HTTP response, so the form never waits on an LLM call.
4. **Score.** A Basic LLM Chain with Claude Haiku 5.5 and a Structured Output Parser returns `score`, `tier`, `detected_language`, `intent`, `reasons`, `next_step`. The prompt names the region, expects leads in the customer language, English or a mix, and writes the reasons in `staff_language` (English unless Config says otherwise). The rubric is explicit (fit 0-50, intent 0-50), and job applications or vendor pitches are always cold. Haiku is enough here: the output is one short JSON object per lead, and a larger model costs more without changing the tier.
5. **Persist.** Postgres `leads` is the system of record. `contact_key` is a generated column (`COALESCE(lower(email), phone)`), so the same person submitting twice updates one row. A web lead without an email is keyed by phone, so if that person later writes on WhatsApp (workflow 06) the two merge. A web lead with an email does not merge with their WhatsApp lead, because the keys differ. Google Sheets gets a copy for the sales admin.
6. **Route.** Hot leads notify the sales group. Warm leads post with `disable_notification` so the group sees them without a buzz. Failed scoring goes to ops. Cold leads are stored with no message.

## Failure handling

| Failure | What happens |
|---|---|
| Bad payload | 422 with a list of reasons. Nothing stored. |
| LLM error or invalid JSON | 3 retries, then the error output stores the lead as `needs_review` (score `null`) and alerts ops. The lead is never dropped. |
| Google Sheets down | The node continues on error. Postgres and the Telegram alert are not affected. |
| Postgres down | 3 retries, then the execution fails and the global error handler alerts ops. The webhook caller already has its 202, so the website must log its own copy if you can't afford to lose one (see Limitations). |

## Nodes used

Webhook, Edit Fields (Set), Code, If, Respond to Webhook, Basic LLM Chain, Anthropic Chat Model, Structured Output Parser, Postgres, Google Sheets, Switch, Telegram, No Operation.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| Lead webhook header auth | Header Auth | e.g. name `X-Lead-Token`, value a long random string shared with the website backend |
| Anthropic account | Anthropic API | Model is set in the *Claude Haiku* node; any chat model node can replace it |
| Automation DB (Postgres) | Postgres | host `postgres`, database `automation`, user `automation_app` |
| Google Sheets account | Google Sheets OAuth2 | Sheet needs a `Leads` tab with a header row matching the returned columns |
| Telegram bot | Telegram API | Bot must be a member of both groups |

## Setup

1. Import the JSON, then open **Config** and set `region`, the company context (your ideal customer in two or three sentences), both Telegram chat IDs and the Sheet ID. Leave `staff_language`, `customer_language`, `currency`, `phone_country_code` and `fx_rates` empty to use the preset, or fill them in to override it.
2. Attach the credentials listed above.
3. Activate. The production URL is `https://<your-n8n>/webhook/lead-intake`.
4. Test:

```bash
curl -X POST https://n8n.example.com/webhook/lead-intake \
  -H "X-Lead-Token: $LEAD_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Sofia Lindgren","email":"sofia@harborpine.example","company":"Harbor & Pine Supplies","role":"Head of Operations",
       "city":"Rotterdam","budget":"20-30k","message":"We copy WhatsApp orders into spreadsheets by hand across 3 branches. Could we see a demo next week?",
       "source":"website","website":""}'
```

Expected: `202 {"ok":true}`, a row in `leads` with `budget = 20000` and `budget_currency = 'USD'` (default preset) and `scored_by = 'llm'`, and a Telegram message if the model rates it hot. If `scored_by` is `fallback`, open the execution and look at the error on *Qualify Lead (LLM)*.

## Limitations

- The 202 is sent before the database write. If Postgres is unavailable for longer than the retries, that lead exists only in the failed execution (which you can retry from the n8n UI). For zero-loss intake, have the website store the submission too, or move the Respond node after the upsert and accept slower responses.
- Exchange rates are static preset or Config values, which is fine for budget sizing but not for accounting.
- Phone numbers without a country code can only be normalised when the preset has a default country. The EU preset has none, so set `phone_country_code` or ask for international numbers on the form.
- The model scores from what the lead wrote; it does no enrichment (company lookup, LinkedIn). Add an HTTP Request to an enrichment API before the chain if you need it.

## Estimated time saved

This is an **estimate based on assumptions, not a measurement**. Replace the numbers with your own.

- Assume 25 inbound inquiries per working day, of which about 40 % are noise.
- Manual triage per inquiry (read, decide, copy into the sheet, message sales): about 3 minutes. Hot leads also wait until someone checks the inbox.
- 25 x 3 min = 75 min per day, roughly **6 hours per week**. Someone still reviews hot and `needs_review` leads, so the realistic saving is somewhat lower.
- Hot leads reach sales within a minute of the form submission instead of waiting for the next inbox check.
