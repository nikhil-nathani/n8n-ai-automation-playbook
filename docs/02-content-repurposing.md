# 02 Content repurposing with approval

File: [`workflows/02-content-repurposing.json`](../workflows/02-content-repurposing.json)

```mermaid
flowchart LR
    F["n8n Form<br/>URL, image, notes, slot"] --> C["Config + Settings<br/>region preset"] --> G["Fetch Page"] --> E["Extract Text<br/>article, main, body"] --> P["Prepare Source<br/>fail if under 300 chars"]
    P --> D["Draft Posts<br/>GPT + JSON schema"] --> K["Check Drafts<br/>lengths, invented prices"]
    K --> A["Telegram: Approve / Reject<br/>pauses up to 24 h"]
    A --> Q{"Approved?"}
    Q -- no or timeout --> LR["Log Rejected"]
    Q -- yes --> S["Compute Publish Time<br/>preset time zone, weekdays"] --> W["Wait Until Slot"] --> L["Post to LinkedIn"] --> I{"Image URL?"}
    I -- yes --> IG1["IG: Create Media"] --> IG2["IG: Publish"] --> LP["Log Published"]
    I -- no --> LP
    G -. error .-> X["Telegram: drafting failed"]
    P -. error .-> X
    D -. error .-> X
```

## The problem

A small marketing team publishes one article or product update and then rewrites it by hand three times: an Instagram caption in the customers' language (Bahasa Indonesia in the worked example), a LinkedIn post in English for B2B buyers, and a short WhatsApp broadcast text for the customer list. It is repetitive work, and because it happens in a rush, the drafts sometimes promise a discount that the article never mentioned.

## How it works

1. An n8n Form Trigger behind basic auth takes the article URL, an optional public image URL, brand-voice notes and a publish slot.
2. A plain HTTP GET fetches the page, and the HTML node extracts it with selector fallbacks (`article, main`, then `body`, with nav, footer and scripts skipped). Text clean-up is off in the HTML node so paragraph breaks reach the model; *Prepare Source* collapses the extra whitespace instead. If less than 300 characters come back, the page is probably rendered client-side, and *Prepare Source* fails with an explanation instead of sending a near-empty prompt.
3. A Basic LLM Chain (OpenAI) with a Structured Output Parser returns `instagram_caption`, `linkedin_post`, `whatsapp_broadcast`, `hashtags` and `image_idea`. The Instagram caption and the WhatsApp text are written in `customer_language` from the region preset (Bahasa Indonesia for ID, English for the other presets, or whatever Config sets); LinkedIn is always English. The prompt sets the language, audience and length for each channel and says not to invent prices or dates.
4. *Check Drafts* enforces platform limits and flags any price (`Rp ...`, `S$...`, `AED ...`, `€...` and so on) or percentage in a draft when the source has none. That is the most common hallucination in promotional copy. The flag shows at the top of the approval message.
5. Telegram *Send and Wait for Response* posts the preview with Approve and Reject link buttons. The execution pauses, and its state is stored in Postgres, so a restart or a queue-mode worker change doesn't lose it. No answer in 24 hours counts as a rejection. A form submission is always a single item, so the one-message-per-execution behaviour of Send and Wait is not a problem here (compare workflow 03).
6. Slots are computed in the preset's time zone (`Asia/Jakarta` for ID) with Luxon and skip weekends. The Wait node holds the execution until the slot.
7. LinkedIn posts go through the native node. Instagram through the Graph API in two calls (create a media container, then publish), only when an image URL was provided. Each publish node continues on error, so one failing network doesn't block the other or the log. A failed LinkedIn post logs the error text from the node.
8. Every outcome is appended to the *Content Calendar* sheet, including the WhatsApp broadcast text, each network's result and rejected drafts.

## Why the WhatsApp text is not sent automatically

Sending marketing messages to a customer list through the WhatsApp Cloud API requires pre-approved templates, opt-in records and per-conversation fees. Most SMEs broadcast from the WhatsApp Business app instead. The workflow prepares the text, and a person sends it.

## Nodes used

Form Trigger, Edit Fields (Set), HTTP Request, HTML, Code, Basic LLM Chain, OpenAI Chat Model, Structured Output Parser, Telegram (Send and Wait), If, Wait, LinkedIn, Google Sheets.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| Content form basic auth | Basic Auth | Protects the public form URL |
| OpenAI account | OpenAI API | Model `gpt-4.1-mini` (cheap, good at short marketing copy in Indonesian); check it is still offered and pick another from the node's list if not |
| Telegram bot | Telegram API | Approver group |
| LinkedIn account | LinkedIn OAuth2 | Needs `w_member_social`; set `linkedin_person_id` in Config |
| Meta Graph API token | Query Auth | Parameter name `access_token`; long-lived token for an Instagram professional account linked to a Facebook Page |
| Google Sheets account | Google Sheets OAuth2 | Sheet with a `Content Calendar` tab |

## Setup

1. Import, open **Config** and set `region`, the approver chat ID, Sheet ID, LinkedIn person ID and Instagram business account ID. Set `customer_language` or `timezone` only to override the preset. Keep `graph_api_version` on a version Meta still supports.
2. Create the *Content Calendar* tab with the column headers from the *Log Published* node.
3. Attach the credentials and activate. The form URL is shown on the Form Trigger node.

## Limitations

- Pages rendered with JavaScript or behind a bot wall cannot be extracted with a plain GET. The workflow fails clearly; a headless browser service would fix it but is out of scope.
- There is no X/Twitter node. API access costs more than most SMEs in this market get back from the channel.
- Instagram carousels and Reels need different Graph API calls than the single-image flow here.
- The approval is all-or-nothing. To edit a draft, reject it and resubmit with more specific brand-voice notes, or edit the post after it goes live.

## Estimated time saved

An **estimate from assumptions**, not a measured result.

- Assume 3 articles or product updates per week.
- Rewriting one source for three channels and two languages by hand: about 45 minutes, plus copying it into the calendar.
- With the workflow, a person reads and approves in about 5 to 10 minutes.
- 3 x (45 - 10) min = roughly **1.5 to 2 hours per week**.
- Every draft is checked for prices and discounts that are not in the source before anyone sees it.
