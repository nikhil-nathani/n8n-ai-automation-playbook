# Region presets

Every workflow except 00 starts with two nodes:

- **Config** (Edit Fields): what you edit. `region` picks a preset. The other region fields (`staff_language`, `currency`, `tax_rates`, ...) are empty, which means "use the preset". Fill one in to override it. Chat IDs, sheet IDs and other workflow settings live here too.
- **Settings** (Code): resolves the preset, applies your overrides and merges the result into the item. Every later node reads `$('Settings').first().json.<key>`.

The workflows ship with `region = INTL`, a neutral preset: English, USD, UTC, no default phone country, and no tax rate until you set one. The five country presets fill in those gaps for one market each.

## Presets

| | INTL (default) | EU | SG | AE | AU | ID |
|---|---|---|---|---|---|---|
| Currency | USD, `USD 1,234.50` | EUR, `1.234,50 €` | SGD, `SGD 1,234.50` | AED, `AED 1,234.50` | AUD, `$1,234.50` | IDR, `Rp 1.234.500` |
| Locale | `en-US` | `de-DE` | `en-SG` | `en-AE` | `en-AU` | `id-ID` |
| Time zone | UTC | Europe/Brussels | Asia/Singapore | Asia/Dubai | Australia/Sydney | Asia/Jakarta |
| Phone default | none (set `phone_country_code`) | none (set `phone_country_code`) | +65, no trunk | +971, trunk `0` | +61, trunk `0` | +62, trunk `0` |
| Tax | VAT/GST, rate set in Config | VAT, standard rates 17-27% | GST 9% | VAT 5% | GST 10% | PPN 11% / 12% |
| Tax ID check | none | VAT ID with country prefix | GST reg. no. / UEN | TRN, 15 digits | ABN, 11 digits | NPWP, 15 or 16 digits |
| Amount shorthand | `k`, `m`/`mn`, `bn` | same | same | same | same | `rb`, `jt`/`juta`, `M`/`miliar` (10^9) |
| Approval threshold (03) | USD 2,000 | EUR 5,000 | SGD 5,000 | AED 20,000 | AUD 5,000 | IDR 10,000,000 |
| Customer language | English | English | English | English | English | Bahasa Indonesia |
| Staff language | English | English | English | English | English | English |

Each preset also carries `invoice_hints`, the local invoice conventions added to the extraction prompt in workflow 03:
- EU: reverse charge and comma decimals
- AE: bilingual Arabic/English invoices and the TRN
- AU: "inc. GST" totals and the ABN
- ID: `1.250.000,00` notation, DPP, Faktur Pajak and quotations titled *Penawaran Harga*

The full definitions are in [`lib/region.mjs`](../lib/region.mjs).

## Languages

`staff_language` and `customer_language` are free text, and the prompts pass them to the model as written, so any language the model handles works (`Spanish`, `Arabic`, `Bahasa Indonesia`, ...).

The fixed replies, which are the "text messages only" notice and the "agent unavailable" message, are looked up in `REPLY_TEXTS` by `customer_language`. That map has English, Bahasa Indonesia and Arabic. Any other language falls back to English until you add an entry.

The agents in 04 and 06 always answer in the customer's language. `customer_language` is only the fallback when the language isn't clear.

## What each preset changes

| Workflow | Uses |
|---|---|
| 01 Lead intake | phone normalisation, budget parsing and conversion to the base currency, customer and staff languages in the scoring prompt |
| 02 Content | customer language for the Instagram caption and WhatsApp broadcast, time zone for publish slots |
| 03 Invoices | extraction hints, tax rates, tax ID format, base currency and exchange rates, approval threshold, money formatting |
| 04 Support agent | customer language fallback, time zone for order dates, holding reply |
| 05 Digest | time zone for day buckets, base currency and money formatting, staff language |
| 06 WhatsApp | customer language fallback, fixed replies |

## Overrides

Set any of these in a workflow's **Config** node:

| Field | Example | Notes |
|---|---|---|
| `region` | `SG` | INTL, EU, SG, AE, AU or ID |
| `staff_language` | `German` | lead reasons, digest |
| `customer_language` | `Spanish` | drafts, fallback replies |
| `currency` | `GBP` | also set `fx_rates`, since preset rates are relative to the preset currency |
| `timezone` | `Europe/London` | IANA name |
| `phone_country_code` | `44` | digits only, no `+` |
| `tax_rates` | `20, 5` or `0.2, 0.05` | comma-separated; values of 1 or more are read as percentages |
| `fx_rates` | `EUR:1.16, GBP:1.35` | units of base currency per 1 unit of foreign currency; merged into the preset's rates |
| `approval_threshold` | `5000` | workflow 03, in base currency |
| `amount_tolerance` | `0.05` | workflow 03, rounding tolerance in base currency |

Only the fields that matter for a workflow appear in its Config node. Settings ignores the rest.

A typical setup for a UK business on the default preset is `currency = GBP`, `fx_rates = USD:0.74, EUR:0.86`, `timezone = Europe/London`, `phone_country_code = 44`, `tax_rates = 20`.

## Things a preset can't do for you

- **Schedules.** The Schedule Trigger in workflow 05 uses the instance time zone (`GENERIC_TIMEZONE` in `.env`), not the preset. Set both to the same zone.
- **Exchange rates.** The preset rates are rough planning numbers for budgets and approval thresholds. They are not for bookkeeping. Put current rates in `fx_rates`.
- **Tax rates on the default preset.** INTL has no rate, so workflow 03 skips the rate check until you set `tax_rates`. The EU preset accepts any EU standard rate, which is loose. Set your country's rates there too (for example `19, 7` for Germany). Reverse-charge invoices with 0% tax always pass, because the rate check only runs when tax is charged.
- **Store policy and FAQ content.** These are business text, not regional rules. They live in workflow 04's Config (`store_policy`) and in the FAQ sheet for workflow 06.
- **Demo data.** `db/init/02-demo-data.sql` uses USD. On another region, change the `currency` column of the demo orders, or the digest will report zero revenue.

## Adding a region or a language

1. Add an entry to `PRESETS` (or `REPLY_TEXTS`) in `lib/region.mjs`, copying the shape of an existing one.
2. Run `npm run sync:region`. Code nodes can't import repo files, so this copies the presets and helpers into every Code node that uses them, between `// <region-lib: ...>` markers.
3. Run `npm test`. The preset checks validate the new entry (currency code, locale, time zone, tax ID pattern, rates), and a drift test fails if any workflow still has an old copy.
4. Re-import the changed workflows, or paste the updated *Settings* code into your running instance.
