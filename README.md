# Backroom: an n8n + LLM back office for small businesses

[![validate](https://github.com/nikhil-nathani/n8n-ai-automation-playbook/actions/workflows/validate.yml/badge.svg)](https://github.com/nikhil-nathani/n8n-ai-automation-playbook/actions/workflows/validate.yml)

Backroom is seven importable n8n workflows and the Docker stack to run them. They cover the admin work that fills a small company's day: WhatsApp and web inquiries, supplier invoices, social posts, support chats and the morning numbers.

- Inquiries arriving on WhatsApp or a web form are answered from your FAQ, scored as leads and handed to sales.
- Supplier PDFs from a mailbox become checked rows in a payables register, with duplicates caught.
- Supplier payments, public posts and refund promises wait for a named person to approve them in Telegram.
- Region presets cover the EU, Singapore, the UAE, Australia and Indonesia, on top of a neutral default (English, USD, UTC). A preset sets currency and money format, time zone, default phone country, staff and customer languages, and tax rules (VAT/GST rate and tax ID format). Switching is one field, `region`, in each workflow's Config node. See [docs/region-presets.md](docs/region-presets.md).

The "ERP" is Google Sheets plus a Postgres database, and staff coordinate in Telegram groups. LLMs read documents and write text; code does the arithmetic and the routing.

**Status:** written for n8n 3.6.4 (self-hosted, queue mode), the version pinned in `.env.example`. Node types, versions and parameters were checked against the n8n 3.6.4 source. CI validates every export and runs the region logic in each Code node against every preset. The workflows have not yet been run end to end against live Telegram, Meta or Google accounts.

## Workflows

| # | Workflow | What the LLM does | Where a person decides |
|---|---|---|---|
| 00 | [Global error handler](docs/00-global-error-handler.md) · [`json`](workflows/00-global-error-handler.json) | nothing | Ops sees every unhandled failure |
| 01 | [Lead intake and qualification](docs/01-lead-qualification.md) · [`json`](workflows/01-lead-qualification.json) | Scores web leads against a schema | Sales follows up hot leads |
| 02 | [Content repurposing](docs/02-content-repurposing.md) · [`json`](workflows/02-content-repurposing.json) | Drafts Instagram, LinkedIn and WhatsApp posts | Approve before anything is posted |
| 03 | [Supplier invoice extraction](docs/03-invoice-extraction.md) · [`json`](workflows/03-invoice-extraction.json) | Reads PDF invoices: tax ID, tax, totals | Named approvers sign off above a threshold |
| 04 | [Order support agent](docs/04-support-triage-agent.md) · [`json`](workflows/04-support-triage-agent.json) | Agent with order lookup and ticket tools | Refunds and complaints go to staff |
| 05 | [Daily back-office digest](docs/05-daily-kpi-digest.md) · [`json`](workflows/05-daily-kpi-digest.json) | Writes the summary; SQL computes the numbers | Read by the owner at 07:00 |
| 06 | [WhatsApp front desk](docs/06-whatsapp-faq-rag-bot.md) · [`json`](workflows/06-whatsapp-faq-rag-bot.json) | Answers from a PGVector FAQ, captures leads | Discounts, orders and payments go to staff |

In n8n the workflows are named *Backroom 00 - Global Error Handler*, *Backroom 01 - Lead Intake & AI Qualification*, and so on. Each workflow has a doc page with a diagram, setup steps, known limits and a time-saved estimate whose assumptions you can swap for your own.

## Architecture

```mermaid
flowchart LR
    subgraph Inbound
        WA["WhatsApp Cloud API"]
        WEB["Website form / chat"]
        MAIL["Invoices mailbox"]
        FORM["Internal n8n form"]
    end
    subgraph Stack["docker compose"]
        CADDY["Caddy<br/>TLS + basic auth"]
        MAIN["n8n main<br/>UI, webhooks, schedules"]
        REDIS[("Redis queue")]
        WORK["n8n workers<br/>scale horizontally"]
        PG[("Postgres 16 + pgvector<br/>n8n DB, automation DB")]
    end
    subgraph Outbound
        LLM["Claude / OpenAI"]
        TG["Telegram staff groups"]
        GS["Google Sheets"]
        SOC["LinkedIn, Instagram"]
    end
    WA --> CADDY
    WEB --> CADDY
    FORM --> CADDY
    CADDY --> MAIN
    MAIL --> MAIN
    MAIN --> REDIS --> WORK
    MAIN --> PG
    WORK --> PG
    WORK --> LLM
    WORK --> TG
    WORK --> GS
    WORK --> SOC
```

Postgres holds two databases. `n8n` is n8n's own state. `automation` is the business data: `leads`, `orders`, `support_tickets`, `ap_invoices`, chat memory and the FAQ vectors. Google Sheets mirrors the parts that non-technical staff work in every day.

## Quick start

Requirements: Docker with Compose v2, and API keys for whichever services you connect.

```bash
git clone https://github.com/nikhil-nathani/n8n-ai-automation-playbook.git
cd n8n-ai-automation-playbook
cp .env.example .env          # replace every CHANGE_ME (openssl rand -hex 32)
docker compose up -d          # postgres, redis, n8n main, one worker
```

1. Open http://localhost:5678 and create the owner account.
2. **Credentials first.** Nodes refer to credentials by name only, and the import links them by name and type when they already exist. Create these in *Credentials > Add credential*:
   - *Automation DB (Postgres)*: host `postgres`, database `automation`, user `automation_app`
   - *Automation DB read-only (Postgres)*: same host and database, user `automation_reader`
   - the others listed on each workflow's doc page (Telegram bot, Anthropic account, OpenAI account, ...)
3. **Import.** Use *Workflows > Import from File* to add them one at a time, or import all of them at once (the compose file mounts `workflows/` read-only at `/workflows`):
   ```bash
   docker compose exec n8n n8n import:workflow --separate --input=/workflows
   ```
   If a node still shows a credential warning, open it and pick the credential.
4. **Config.** Each workflow (except 00, where it is *Build Alert*) has a **Config** node with `region` (INTL by default, or EU, SG, AE, AU, ID), optional overrides for that region's defaults, and the chat IDs, sheet IDs and thresholds. The *Settings* node right after it resolves the preset. 06 has a second one, *Re-index Config*, for the FAQ sheet. The stack sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, so workflows don't read env vars. Set `GENERIC_TIMEZONE` in `.env` to the preset's time zone so schedules match.
5. Select *Backroom 00 - Global Error Handler* as the error workflow in each workflow's settings, then activate.

For a public deployment (HTTPS, basic auth on the editor, database roles, backups, upgrades, scaling workers) see [docs/self-hosting.md](docs/self-hosting.md).

## How the workflows are built

- The model extracts fields, classifies, drafts and summarises. Sums, tax checks, thresholds, dates and routing happen in SQL or Code nodes, where they can be tested.
- Regional rules are data, not prompts. Tax rates, tax ID formats, currency, number notation and phone prefixes come from the preset, and the same validation code runs for every region. The tests run each Code node against every preset.
- Every LLM step that feeds another node returns JSON checked against a schema (Structured Output Parser or Information Extractor).
- Expected failures go to an error branch that stores the item for review and tells someone: a `needs_review` lead, a row in the *Needs Review* sheet, a holding reply to the customer. Anything else reaches the global error handler.
- Public posts, supplier payments and refund promises wait for a person to approve them in Telegram (*Send and Wait*). Waiting executions are stored in Postgres, so a restart doesn't lose them. Send and Wait handles one item, so the invoice workflow loops over invoices one at a time.
- Leads upsert on a contact key, invoices dedupe on the supplier's tax ID plus invoice number, and WhatsApp messages are claimed by ID before they are answered, so a retry never double-counts.
- Credentials are referenced by name only, and CI fails if a key, a token or an instance-specific credential ID appears in a workflow file.
- Model choice follows the job. Lead scoring and the digest use Claude Haiku 5.5 (short, schema-bound outputs). The support agent uses Claude Opus 5.5 because it picks tools and has to hold refund rules across a conversation. Drafting, invoice extraction and the WhatsApp agent use an OpenAI chat model. Model IDs are set in each chat model node; check they are current for your account.

## Validation and CI

```bash
npm run validate   # static checks on every workflow in workflows/
npm test           # validator, region presets and locale parsing, embedded-code drift, docs coverage
npm run sync:region   # after editing lib/region.mjs: copy presets and helpers into the Code nodes
```

`scripts/validate-workflows.mjs` has no dependencies. For each export it checks:

- required top-level keys, node shape and unique names and IDs,
- that every connection points at an existing node with a matching connection type,
- that every expression parses when split the way n8n splits it. n8n ends an expression at the first `}}`, even inside a string, and the first version of workflow 01 had exactly that bug: its scoring prompt never ran,
- that every `$('Node Name')` reference points at a node that still exists, which catches renames n8n would only report at runtime,
- for embedded secrets (API keys, bot tokens, JWTs, passwords in URLs), literal values in secret-like fields, and credential IDs that aren't placeholders,
- for empty `pinData` and `active: false`, so no customer data or auto-activation gets committed,
- for a trigger, at least one sticky note, and some form of error handling.

`lib/region.mjs` holds the presets and the locale helpers (amount parsing such as `12k`, `S$5,000` or `5.000,00 €`, phone normalisation, money formatting). n8n Code nodes can't import repo files, so `npm run sync:region` copies them into the Code nodes between marker comments, and a test fails if any copy is stale.

GitHub Actions (`.github/workflows/validate.yml`) runs `npm run validate`, `npm test` and `docker compose config` on every push and pull request.

## Repository layout

```
workflows/            n8n exports, importable as-is
lib/region.mjs        region presets and locale helpers (source for the Code nodes)
docs/                 one page per workflow, region presets, self-hosting runbook
db/init/              schema, fictional demo rows, least-privilege roles
deploy/Caddyfile      reverse proxy with basic auth on the editor
scripts/              validator, region-code sync and backup script
test/                 node:test suites
docker-compose.yml    queue-mode n8n stack (compose project name: backroom)
```

## About

Built by **Nikhil Nathani** ([@nikhil-nathani](https://github.com/nikhil-nathani)) as a side project. I run self-hosted n8n for my own experiments, and this repo is where I worked out patterns for the kind of admin work small businesses still do by hand. It contains no client or employer code or data. The time-saved figures in the docs are estimates under stated assumptions, not measurements.

## License

[MIT](LICENSE)
