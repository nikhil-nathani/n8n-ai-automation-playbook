# 04 Order support agent

File: [`workflows/04-support-triage-agent.json`](../workflows/04-support-triage-agent.json)

```mermaid
flowchart LR
    U["Customer<br/>website chat widget"] --> CT["Chat Trigger"] --> CF["Config + Settings<br/>region preset"] --> AG["AI Agent v3.1<br/>Claude Opus"]
    MEM[("Postgres chat memory<br/>10 exchanges per session")] -.-> AG
    AG -. tool .-> LO["lookup_order<br/>order no. + email"]
    AG -. tool .-> TK["create_ticket<br/>support_tickets"]
    AG -. tool .-> NS["notify_staff<br/>Telegram CS group"]
    LO -- read-only role --> DB[("Postgres orders, tickets")]
    TK --> DB
    AG -- reply --> U
    AG -- error after retries --> AL["Alert CS group"] --> HR["Holding reply"] --> U
```

## The problem

Most support chats for a small online store are "where is my order?" questions that a person answers by searching the admin panel. The rest (refunds, wrong items, angry customers) need a person, but they arrive mixed in with the simple ones and wait in the same queue.

## How it works

- The n8n Chat Trigger provides a hosted chat page and an embeddable widget (`@n8n/chat`). The same agent could sit behind any channel; workflow 06 shows WhatsApp.
- The AI Agent node (v3.1) runs Claude Opus 5.5 with a system prompt written for this store and three tools. Opus is used here and nowhere else in the repo because this is the one step where the model chooses tools and has to keep the refund and verification rules across a whole conversation. The tools:
  - `lookup_order`: a parameterised SQL query that needs **both** the order number and the checkout email, run as the read-only `automation_reader` role. The model can't list orders or look one up by number alone, so the chat can't be used to enumerate other customers' orders.
  - `create_ticket`: inserts into `support_tickets` with category, priority and an English summary for staff, and returns the ticket reference for the customer. Category and priority are lower-cased in SQL, so "Refund" from the model doesn't break the `CHECK` constraint.
  - `notify_staff`: posts a handoff note to the customer service Telegram group.
- Postgres chat memory is keyed by the chat session ID and keeps the last 10 exchanges. Unlike the in-process window buffer, it survives restarts and works when queue-mode workers handle different messages of the same conversation.
- Replies follow the customer's language. When it isn't clear, the agent uses `customer_language` from the region preset (English unless the preset or Config says otherwise). Order dates are shown in the preset's time zone, and the holding reply comes from the preset's `reply_texts`.

## Where the human stays in the loop

The agent can't approve refunds, cancellations, address changes or compensation. The system prompt makes it open a high-priority ticket, alert staff and tell the customer that a person will confirm within one working day, without promising an outcome. Legal threats, suspected fraud and very angry customers become urgent tickets. Store policy (return window, refund timing, delivery times) is the `store_policy` field in Config and is inserted into the prompt, so answers stay consistent and each business writes its own. The shipped text is a generic example; move it into a RAG tool like workflow 06 once it outgrows a paragraph.

## Failure handling

The agent retries 3 times. If it still fails, its error output alerts the CS group with the session ID and the customer's last message, and the customer gets a bilingual holding reply instead of a timeout.

## Nodes used

Chat Trigger, Edit Fields (Set), AI Agent, Anthropic Chat Model, Postgres Chat Memory, Postgres Tool (x2), Telegram Tool, Telegram.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| Anthropic account | Anthropic API | Opus is the most expensive model in the repo; see Limitations on rate limiting |
| Automation DB (Postgres) | Postgres | User `automation_app`; chat memory and `create_ticket` |
| Automation DB read-only (Postgres) | Postgres | User `automation_reader`; `lookup_order` |
| Telegram bot | Telegram API | CS group chat ID goes in **Config** |

## Setup

1. Import, attach credentials and set `region`, `cs_chat_id` and `store_policy` in **Config**. The chat widget's greeting and subtitle are set on the Chat Trigger node, in English, because a trigger can't read Config. Translate them there if your customers use another language.
2. Activate, open the Chat Trigger's public URL and try: *"Hi, where is my order ORD-10022? My email is daniel@example.com"* (demo data from `db/init/02-demo-data.sql`).
3. Try the guardrails: ask for a refund on ORD-10024, then ask about an order with the wrong email.
4. To embed on a website, follow the `@n8n/chat` instructions on the Chat Trigger node and restrict *Allowed Origins (CORS)* to your domain.

## Limitations

- The hosted chat has no customer authentication. That is why order details require number + email, but it is still knowledge-based verification, not login. Behind a logged-in account page, pass the customer ID from the session instead.
- Nothing limits how often the public widget can be called, and every message costs an Opus call. Put it behind the reverse proxy with per-IP rate limiting and basic bot protection, or switch the agent to Claude Sonnet if the cost matters more than the extra rule-following.
- There is no evaluation set yet. Before changing the prompt or model, replay 30 to 50 real (anonymised) conversations and compare the answers.

## Estimated time saved

An **estimate from assumptions**, not a measured result.

- Assume 60 chats per day, of which about 60 % are order-status questions the agent can answer alone.
- Manual handling of a status question (look up order, reply): about 3 minutes.
- 36 x 3 min = about 1.8 hours per day, roughly **9 hours per week**, less the time staff spend reviewing tickets the agent creates and the per-message model cost.
