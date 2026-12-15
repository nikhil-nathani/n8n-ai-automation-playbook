# 06 WhatsApp front desk (RAG + lead capture)

File: [`workflows/06-whatsapp-faq-rag-bot.json`](../workflows/06-whatsapp-faq-rag-bot.json)

```mermaid
flowchart TB
    subgraph Reindex["Re-index FAQ (manual)"]
        direction LR
        R0["Manual trigger"] --> R0C["Re-index Config"] --> R1["Truncate faq_vectors"] --> R2["Read FAQ sheet"] --> R3["One document per Q&A row"] --> R4[("PGVector insert<br/>OpenAI embeddings")]
    end
    subgraph Live["Live chat"]
        direction LR
        W["WhatsApp Trigger<br/>status updates off"] --> CF["Config + Settings<br/>region preset"] --> IM{"Is message?"}
        IM -- no --> IG["Ignore"]
        IM -- yes --> CM[("Claim message ID<br/>dedupe")] --> FD{"First delivery?"}
        FD -- yes --> TX{"Text?"}
        TX -- no --> UM["'Text only' reply"]
        TX -- yes --> EX["Extract message"] --> AG["AI Agent v3.1"]
        AG -. tool .-> KB["faq_knowledge_base<br/>PGVector top 4"]
        AG -. tool .-> LD["capture_lead<br/>Postgres leads"]
        AG -. tool .-> HO["handoff_to_staff<br/>Telegram"]
        AG --> RP["Reply on WhatsApp"]
        AG -- error --> FB["Fallback reply"] --> RP
        UM --> RP
    end
```

## The problem

For many small businesses, in Indonesia and across Southeast Asia, the Middle East and Latin America, the WhatsApp Business number *is* the front desk. One or two admins answer the same questions about prices, delivery areas and payment methods all day. Real buying intent ("can you quote 500 pcs to Makassar?") gets buried, and evenings and weekends go unanswered.

## How it works

The FAQ lives in a Google Sheet (`question`, `answer`, `language`, `topic`), because that is what the admins already edit. The re-index flow truncates `faq_vectors`, reads the sheet, turns each row into one `Q: ... A: ...` document and embeds it with `text-embedding-3-small` into PGVector. Truncating first means deleted rows actually disappear from answers. The sheet ID is in *Re-index Config*.

The WhatsApp Cloud API sends sent/delivered/read status events on the same `messages` subscription, two or three for every reply. The trigger's *messageStatusUpdates* option is set to none, so those events never start an execution; *Is Message?* stays as a second guard. Meta also retries deliveries it thinks failed. *Claim Message ID* inserts the message ID with `ON CONFLICT DO NOTHING` for every message type, and only the first delivery continues, so a retried image gets one "text only" reply and a retried question gets one answer.

The AI Agent (v3.1, OpenAI chat model, Postgres memory keyed per number as `wa:<number>`) has three tools. The OpenAI model is a cost choice: FAQ answers grounded in retrieved text don't need a large model.

- `faq_knowledge_base`: vector search over the FAQ, top 4 matches. The prompt says to answer facts only from it, and if it has no answer, to say so and offer a human.
- `capture_lead`: writes into the same `leads` table as workflow 01 (`source = 'whatsapp'`, `tier = 'needs_review'`). The phone number comes from the webhook (`'+' + wa_id`), not from the model, because it is the row's identity key and one mistyped digit would create a second lead. The model only supplies name, company and the request. Because `contact_key` falls back to the phone number, a returning WhatsApp customer updates their existing row, with the new request appended to `message`.
- `handoff_to_staff`: Telegram message to the sales/CS group with the number and context, so a person takes over in the WhatsApp Business app.

The agent replies in the customer's language and falls back to `customer_language` from the region preset when it can't tell. The fixed replies (text-only notice, agent unavailable) come from the preset's `reply_texts`: bilingual Indonesian/English for ID, English for the others.

The agent can't give discounts, confirm orders or take payments; those always go to a person. It never asks for OTP codes, passwords or card numbers, which matters on a channel where scams are common.

Every reply answers an inbound message, so it falls inside WhatsApp's customer service window and needs no template. Proactive follow-ups (a day later, a quote reminder) would need approved templates and are not part of this workflow.

## Failure handling

| Failure | What happens |
|---|---|
| Status event (sent, delivered, read) | Filtered by the trigger; *Is Message?* catches any that get through |
| Duplicate webhook delivery | Dropped at *First Delivery?*, for text and media alike |
| Image, voice note, sticker | Polite bilingual "text only for now" reply |
| Agent or model error after retries | Bilingual holding reply; the global error handler is not triggered because the branch handles it |
| WhatsApp send fails | 3 retries, then the execution fails and the global error handler alerts ops |

## Nodes used

Manual Trigger, Postgres, Google Sheets, Code, PGVector Vector Store (insert and retrieve-as-tool), Default Data Loader, Recursive Character Text Splitter, OpenAI Embeddings, WhatsApp Trigger, If, Edit Fields (Set), AI Agent, OpenAI Chat Model, Postgres Chat Memory, Postgres Tool, Telegram Tool, WhatsApp Business Cloud.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| WhatsApp app (trigger) | WhatsApp OAuth API | Meta app ID and secret; n8n registers and verifies the webhook |
| WhatsApp Business Cloud | WhatsApp API | Permanent system-user access token and business account ID |
| OpenAI account | OpenAI API | Chat model and embeddings |
| Automation DB (Postgres) | Postgres | User `automation_app`, database `automation` (has the `vector` extension) |
| Google Sheets account | Google Sheets OAuth2 | FAQ sheet; set its ID in *Re-index Config* |
| Telegram bot | Telegram API | Sales/CS chat ID goes in **Config** |

## Setup

1. Meta side: create a Meta app with the WhatsApp product, add a phone number, and create a system user with a permanent token. n8n needs a public HTTPS URL (see `docs/self-hosting.md`) for the webhook.
2. Import, attach credentials, set the FAQ sheet ID in *Re-index Config*, and `region` and the sales chat ID in **Config**.
3. Fill the FAQ sheet (both languages are fine as separate rows), then run **Run Re-index** once.
4. Activate and message the business number from another phone.

## Limitations

- Voice notes are common on WhatsApp and are not transcribed yet. Adding a transcription step (download media via the Graph API, then a speech-to-text model) before the agent is the obvious next step.
- Re-indexing is manual. A Google Sheets trigger on edit would automate it, but full rebuilds on every keystroke are wasteful. A nightly schedule is a reasonable middle ground.
- There is no automatic way to pause the bot while a human is chatting with the same customer. A simple fix is a `paused_until` column keyed by number, checked before the agent runs.

## Estimated time saved

An **estimate from assumptions**, not a measured result.

- Assume 120 inbound WhatsApp conversations per week, and that about half are FAQ-type questions the knowledge base covers.
- An admin spends about 4 minutes per FAQ conversation (read, find the answer, type it).
- 60 x 4 min = about **4 hours per week**, plus answers outside office hours. Leads captured by `capture_lead` are an upside that depends entirely on your traffic.
