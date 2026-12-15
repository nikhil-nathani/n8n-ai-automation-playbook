# 03 Supplier invoice extraction and approval

File: [`workflows/03-invoice-extraction.json`](../workflows/03-invoice-extraction.json)

```mermaid
flowchart LR
    M["IMAP: unread mail<br/>invoices@ mailbox"] --> C["Config + Settings<br/>region preset"] --> S["Split PDF Attachments"] --> H{"Has PDF?"}
    H -- no --> N["Ignore"]
    H -- yes --> T["Extract PDF Text"] --> X["Information Extractor<br/>GPT + JSON schema"] --> V["Validate Invoice<br/>sums, tax rate, tax ID, FX to base"]
    V --> OK{"Valid?"}
    OK -- yes --> R[("Postgres ap_invoices<br/>dedupe")] --> NEW{"New?"}
    NEW -- no --> DUP["Telegram: duplicate"]
    NEW -- yes --> LP["One Invoice at a Time<br/>loop"] --> TH{"total_base >= threshold?"}
    TH -- yes --> AP["Telegram: Approve / Reject<br/>named approvers, 72 h"] --> D{"Approved?"}
    D -- yes --> SA["approved_for_payment"]
    D -- no --> SR["rejected"]
    TH -- no --> AA["auto-approved"]
    SA --> U["Update Status"]
    SR --> U
    AA --> U
    U --> REG["Sheets: AP Register"] -- next invoice --> LP
    OK -- no --> RV["Review row"]
    T -. error .-> RE["Review row: extraction error"]
    X -. error .-> RE
    RV --> NR["Sheets: Needs Review"] --> TN["Telegram: needs review"]
    RE --> NR
```

## The problem

Suppliers email PDF invoices to a shared mailbox. An admin opens each one, types vendor, invoice number, dates, tax and total into the payables spreadsheet, checks that it hasn't already been entered, and asks the finance head before anything large is paid. Typing errors and duplicate payments are the expensive mistakes.

## How it works

1. The IMAP trigger reads unread mail and marks it read. Each PDF attachment becomes its own item, so one email with three invoices gives three rows.
2. *Extract from File* takes the PDF text layer. The **Information Extractor** fills a JSON schema with vendor, tax ID, invoice number, separate tax invoice number, dates, currency, subtotal, tax, total, bank account and line items. The system prompt is generic, and the region preset adds its local conventions (`invoice_hints`): reverse charge and comma decimals for the EU, bilingual Arabic/English documents and the TRN for the UAE, "inc. GST" totals and the ABN for Australia, and local terms and notation for Indonesia. Missing fields must be `null`, never guessed.
3. *Validate Invoice* does all the arithmetic and rules in code:
   - required fields present, dates real and in `YYYY-MM-DD`,
   - line items add up to the subtotal and subtotal + tax = total, within `amount_tolerance` (compared in the base currency),
   - the tax rate matches one of the preset's `tax_rates`: the rate you set in Config on the default preset (for example `20` for UK VAT), your country's rates on the EU preset, GST 9% (SG), VAT 5% (AE), GST 10% (AU) or PPN 11%/12% (ID). With no rate configured the check is skipped. This is a warning, not a block, and it only runs for domestic-currency invoices that charge tax,
   - the tax ID matches the preset's format: an EU VAT ID with country prefix, a Singapore GST registration number, a 15-digit UAE TRN, an 11-digit ABN or a 15/16-digit NPWP (a warning; the default preset has no format check),
   - the total is converted to the base currency with the preset's `fx_rates` (overridable in Config), and a currency with no rate blocks the invoice.
4. Dedupe: `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING`, where the key is the tax ID (or the normalised vendor name) plus the normalised invoice number. The query always returns exactly one row with `inserted` true or false, so a duplicate produces a Telegram note instead of silently vanishing.
5. New invoices go through *One Invoice at a Time* (Loop Over Items, batch size 1). Telegram *Send and Wait* sends one message and pauses the whole execution, so without the loop only the first invoice of a batch would get an approval message and the rest would stay `pending_approval` with no alert. One IMAP poll can return several emails, and one email can carry several PDFs, so this happens in normal use. With the loop, approvals arrive one after another.
6. At or above `approval_threshold` (USD 2,000 on the default preset, EUR 5,000 on the EU preset, and so on), the finance group gets a message with vendor, amount in the original currency and in the base currency, due date, bank account and any warnings, plus Approve and Reject buttons inside the chat. Only the Telegram user IDs in *approverIds* can use the buttons; anyone else gets a "not authorized" popup. The execution pauses up to 72 hours, and no answer counts as a rejection. Below the threshold the invoice is auto-approved, and that is recorded as such.
7. Postgres `ap_invoices` holds the status and `decided_by`, which records the approver's Telegram name (or "no answer within 72 h", or "auto (below threshold)"). The Google Sheet *AP Register* is what finance works from day to day.

The workflow **never pays anything**. `approved_for_payment` is a status for the person who runs the bank transfer.

## Failure handling

| Failure | What happens |
|---|---|
| Email without a PDF | Ignored (No-Op). Still marked read. |
| Scanned PDF with no text layer | Empty text fails validation and goes to *Needs Review*, with a Telegram alert. |
| LLM error after 3 retries | Error output goes to *Needs Review* with the reason. |
| Totals don't reconcile, missing fields | *Needs Review* with the list of issues. |
| Duplicate invoice | Telegram note (silent) with the existing status. |
| Several invoices in one poll | Looped; each one above the threshold gets its own approval message, in sequence. |
| Sheets down | AP register append continues on error; Postgres still has the record. |

## Nodes used

Email Trigger (IMAP), Edit Fields (Set), Code, If, Extract from File, Information Extractor, OpenAI Chat Model, Postgres, Loop Over Items, Telegram (message and Send and Wait), Google Sheets, No Operation.

## Credentials

| Credential (placeholder name) | Type | Notes |
|---|---|---|
| Invoices mailbox (IMAP) | IMAP | For Google Workspace use an app password; for Microsoft 365 use OAuth via a dedicated node instead |
| OpenAI account | OpenAI API | `gpt-4.1-mini` at `temperature: 0`: extraction into a fixed schema doesn't need a large model, and the arithmetic is checked in code anyway. Check the model is still offered |
| Automation DB (Postgres) | Postgres | User `automation_app`; needs the `ap_invoices` table from `db/init` |
| Telegram bot | Telegram API | Finance group. The bot must be able to receive callbacks, which needs n8n on public HTTPS |
| Google Sheets account | Google Sheets OAuth2 | Tabs `AP Register` and `Needs Review` |

## Setup

1. Import, then set **Config**: `region`, finance chat ID and Sheet ID. Leave `approval_threshold`, `amount_tolerance`, `tax_rates`, `fx_rates` and `currency` empty to use the preset, or fill them in. EU users should set `tax_rates` to their country's rates.
2. In *Ask Finance Approval*, replace `REPLACE_WITH_FINANCE_APPROVER_TELEGRAM_USER_IDS` with the numeric Telegram user IDs of the people allowed to approve, comma-separated. Ask each approver to message `@userinfobot` to get their ID.
3. In-chat approval needs n8n reachable over public HTTPS (`N8N_WEBHOOK_URL`). Without it, n8n falls back to link buttons, which anyone who sees the message can open.
4. Create the two sheet tabs. *AP Register* headers match the columns in the *Append to AP Register* node; *Needs Review* uses `stage, reason, vendor_name, invoice_number, total_amount, currency, file_name, email_from`.
5. Attach credentials and activate. Test with one email carrying two PDFs above the threshold: you should get two approval messages, the second after you answer the first.

## Limitations

- No OCR. To handle scans, send the PDF page images to a vision-capable model (or an OCR API) when the text layer is empty, then feed that text into the same extractor.
- FX rates are static preset or Config values. They are fine for the approval threshold, not for bookkeeping; your accounting system should use the transaction-date rate.
- Dedupe relies on the vendor printing the same invoice number each time. A vendor that reissues with a new number is a different invoice.
- No checks against government registries (the EU VIES VAT check, the Australian ABN lookup and similar). The tax ID check is a format check only.
- Approvals are sequential. While one invoice waits for an answer, the ones behind it in the same batch wait too.

## Estimated time saved

An **estimate from assumptions**, not a measured result.

- Assume 150 supplier invoices per month (about 35 per week).
- Manual entry plus duplicate check: about 5 minutes per invoice. Approval chasing for large ones: about 10 minutes each for 20 % of them.
- Manual: 35 x 5 + 7 x 10 = 245 min per week. With the workflow, a person still handles *Needs Review* items (assume 15 %, 5 min each) and taps the approval buttons: about 35 min.
- Net estimate: roughly **3.5 hours per week**, plus fewer duplicate payments, which is hard to put a number on.
