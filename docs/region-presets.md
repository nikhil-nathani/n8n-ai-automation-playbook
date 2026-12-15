# Region presets

Every workflow except 00 starts with two nodes:

- **Config** (Edit Fields): what you edit. `region` picks a preset. The other region fields (`staff_language`, `currency`, `tax_rates`, ...) are empty, which means "use the preset". Fill one in to override it. Chat IDs, sheet IDs and other workflow settings live here too.
- **Settings** (Code): resolves the preset, applies your overrides and merges the result into the item. Every later node reads `$('Settings').first().json.<key>`.

The workflows ship with `region = ID`, so a fresh import behaves exactly as described in the per-workflow docs, which use Indonesia as the worked example.

## Presets

| | ID (default) | SG | AE | AU | EU |
|---|---|---|---|---|---|
| Currency | IDR, `Rp 12.500.000` | SGD, `SGD 1,234.50` | AED, `AED 1,234.50` | AUD, `$1,234.50` | EUR, `1.234,50 €` |
| Locale | `id-ID` | `en-SG` | `en-AE` | `en-AU` | `de-DE` |
| Time zone | Asia/Jakarta | Asia/Singapore | Asia/Dubai | Australia/Sydney | Europe/Brussels |
| Phone default | +62, trunk `0` | +65, no trunk | +971, trunk `0` | +61, trunk `0` | none (set `phone_country_code`) |
| Tax | PPN 11% / 12% | GST 9% | VAT 5% | GST 10% | VAT, standard rates 17-27% |
| Tax ID check | NPWP, 15 or 16 digits | GST reg. no. / UEN | TRN, 15 digits | ABN, 11 digits | VAT ID with country prefix |
| Amount shorthand | `rb`, `jt`/`juta`, `M`/`miliar` (10^9) | `k`, `m`/`mn`, `bn` | same as SG | same as SG | same as SG |
| Approval threshold (03) | Rp 10.000.000 | SGD 5,000 | AED 20,000 | AUD 5,000 | EUR 5,000 |
| Customer language | Bahasa Indonesia | English | English | English | English |
| Staff language | English | English | English | English | English |

Each preset also carries `invoice_hints`, the local invoice conventions added to the extraction prompt in workflow 03. For Indonesia that covers `Rp 1.250.000,00` notation, DPP, Jatuh tempo, Faktur Pajak and *Penawaran Harga*. It also carries `reply_texts`, the fixed WhatsApp and chat replies used when the agent can't answer. For Indonesia these are bilingual.

The full definitions are in [`lib/region.mjs`](../lib/region.mjs).

## What each preset changes

| Workflow | Uses |
|---|---|
| 01 Lead intake | phone normalisation, budget parsing and conversion to the base currency, customer and staff languages in the scoring prompt |
| 02 Content | customer language for the Instagram caption and WhatsApp broadcast, time zone for publish slots |
| 03 Invoices | extraction hints, tax rates, tax ID format, base currency and exchange rates, approval threshold, money formatting |
| 04 Support agent | customer language fallback, time zone for order dates, holding reply |
| 05 Digest | time zone for day buckets, base currency and money formatting, staff language |
| 06 WhatsApp | customer language fallback, fixed replies |

The agents in 04 and 06 always answer in the customer's language. `customer_language` is only the fallback when the language isn't clear.

## Overrides

Set any of these in a workflow's **Config** node:

| Field | Example | Notes |
|---|---|---|
| `region` | `SG` | ID, SG, AE, AU or EU |
| `staff_language` | `German` | lead reasons, digest |
| `customer_language` | `Arabic` | drafts and fallback replies |
| `currency` | `MYR` | also set `fx_rates`, since preset rates are relative to the preset currency |
| `timezone` | `Europe/Berlin` | IANA name |
| `phone_country_code` | `49` | digits only, no `+` |
| `tax_rates` | `19, 7` or `0.19, 0.07` | comma-separated; values of 1 or more are read as percentages |
| `fx_rates` | `USD:16250, EUR:18800` | units of base currency per 1 unit of foreign currency; merged into the preset's rates |
| `approval_threshold` | `15000000` | workflow 03, in base currency |
| `amount_tolerance` | `0.05` | workflow 03, rounding tolerance in base currency |

Only the fields that matter for a workflow appear in its Config node. Settings ignores the rest.

## Things a preset can't do for you

- **Schedules.** The Schedule Trigger in workflow 05 uses the instance time zone (`GENERIC_TIMEZONE` in `.env`), not the preset. Set both to the same zone.
- **Exchange rates.** The preset rates are rough planning numbers for budgets and approval thresholds. They are not for bookkeeping. Put current rates in `fx_rates`.
- **EU VAT.** The EU preset accepts any EU standard rate, which is loose. Set `tax_rates` to your country's rates (for example `19, 7` for Germany) so the check means something. Reverse-charge invoices with 0% VAT pass because the rate check only runs when tax is charged.
- **Store policy and FAQ content.** These are business text, not regional rules. They live in workflow 04's Config (`store_policy`) and in the FAQ sheet for workflow 06.

## Adding a region

1. Add an entry to `PRESETS` in `lib/region.mjs`, copying the shape of an existing one.
2. Run `npm run sync:region`. Code nodes can't import repo files, so this copies the presets and helpers into every Code node that uses them, between `// <region-lib: ...>` markers.
3. Run `npm test`. The preset checks validate the new entry (currency code, locale, time zone, tax ID pattern, rates), and a drift test fails if any workflow still has an old copy.
4. Re-import the changed workflows, or paste the updated *Settings* code into your running instance.
