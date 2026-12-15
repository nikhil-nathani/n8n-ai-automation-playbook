# 00 Global error handler

File: [`workflows/00-global-error-handler.json`](../workflows/00-global-error-handler.json)

```mermaid
flowchart LR
    A["Error Trigger"] --> B["Build Alert<br/>workflow, node, error, link"] --> C["Telegram: ops group"]
```

## What it does

Every other workflow in this repo points at this one as its **Error workflow**. When an execution fails after its own retries and fallbacks, n8n starts this workflow. It sends one Telegram message to the ops group with the workflow name, the node that failed, the error message (truncated to 600 characters) and a link to the execution.

The other workflows handle the errors they expect (LLM timeouts, a bad PDF, a Sheets outage) on their own error branches. This handler is for everything else: a revoked credential, a schema change in the database, a bug.

## Design notes

- **Trigger failures have a different payload.** If a trigger fails (IMAP password changed, WhatsApp token expired), no execution exists yet. n8n sends `trigger.error` instead of `execution.error`. The alert text reads both shapes, so you still learn which workflow stopped polling.
- **One channel.** Staff in this setting already work in Telegram groups. A second alert channel that nobody watches would add noise without making failures more visible.

## Setup

1. Import the file (Workflows > Import from file).
2. In **Build Alert**, replace `REPLACE_WITH_OPS_TELEGRAM_CHAT_ID`. To get a group's chat ID, add the bot to the group, send a message and open `https://api.telegram.org/bot<token>/getUpdates`.
3. Attach the *Telegram bot* credential to **Alert Ops on Telegram**.
4. In each other workflow: *Settings > Error workflow > Backroom 00 - Global Error Handler*.

There is no need to activate it. n8n runs error workflows on demand.

## Credentials

| Credential (placeholder name) | Type | Used by |
|---|---|---|
| Telegram bot | Telegram API | Alert Ops on Telegram |

## Estimated time saved

Not a time saver. It cuts down how long failures go unnoticed. Without it, a broken scheduled workflow is usually found when someone asks why the morning report didn't arrive.
