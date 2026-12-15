// Region presets and the locale helpers the workflows use.
//
// n8n Code nodes can't import files from this repo, so scripts/sync-region-code.mjs copies
// PRESETS, REPLY_TEXTS and the functions below into the Code nodes verbatim, and
// test/region.test.mjs fails if a workflow's copy differs from this file.
// Each function must therefore be self-contained (no imports, no shared helpers).

const EN_UNITS = { k: 1e3, m: 1e6, mn: 1e6, mil: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

// fx_rates: units of the preset currency per 1 unit of the foreign currency.
// They are rough planning rates for budgets and approval thresholds, not for bookkeeping;
// set current rates in each workflow's Config (fx_rates) before relying on them.
export const PRESETS = {
  INTL: {
    region_name: 'international (no specific country)',
    currency: 'USD',
    currency_display: 'code',
    currency_decimals: 2,
    locale: 'en-US',
    decimal_separator: '.',
    timezone: 'UTC',
    phone_country_code: '',
    trunk_prefix: '0',
    staff_language: 'English',
    customer_language: 'English',
    tax_name: 'VAT/GST',
    tax_rates: [],
    tax_id_name: 'tax ID',
    tax_id_pattern: '',
    approval_threshold: 2000,
    amount_tolerance: 1,
    amount_units: EN_UNITS,
    fx_rates: { USD: 1, EUR: 1.16, GBP: 1.35, SGD: 0.77, AUD: 0.65, AED: 0.2723, IDR: 0.000061 },
    invoice_hints: 'Documents may be in any language. Read the supplier tax registration number (VAT ID, GST number or similar) if one is printed.',
  },
  EU: {
    region_name: 'European Union',
    currency: 'EUR',
    currency_display: 'symbol',
    currency_decimals: 2,
    locale: 'de-DE',
    decimal_separator: ',',
    timezone: 'Europe/Brussels',
    phone_country_code: '',
    trunk_prefix: '0',
    staff_language: 'English',
    customer_language: 'English',
    tax_name: 'VAT',
    tax_rates: [0.17, 0.19, 0.2, 0.21, 0.22, 0.23, 0.24, 0.25, 0.255, 0.27],
    tax_id_name: 'VAT ID',
    tax_id_pattern: '^[A-Z]{2}[0-9A-Z]{2,13}$',
    approval_threshold: 5000,
    amount_tolerance: 1,
    amount_units: EN_UNITS,
    fx_rates: { EUR: 1, USD: 0.86, GBP: 1.16, CHF: 1.07, PLN: 0.235, SEK: 0.09, DKK: 0.134 },
    invoice_hints: 'Documents may be in any EU language. VAT rates differ by country; a reverse-charge invoice shows 0% VAT and a note such as "reverse charge". The supplier VAT ID starts with a two-letter country code. Many countries write "1.234,56" ("." for thousands, "," for decimals).',
  },
  SG: {
    region_name: 'Singapore',
    currency: 'SGD',
    currency_display: 'code',
    currency_decimals: 2,
    locale: 'en-SG',
    decimal_separator: '.',
    timezone: 'Asia/Singapore',
    phone_country_code: '65',
    trunk_prefix: '',
    staff_language: 'English',
    customer_language: 'English',
    tax_name: 'GST',
    tax_rates: [0.09],
    tax_id_name: 'GST registration number',
    tax_id_pattern: '^(\\d{8,9}[A-Z]|[TSR]\\d{2}[A-Z]{2}\\d{4}[A-Z]|M[0-9A-Z]\\d{7}[A-Z])$',
    approval_threshold: 5000,
    amount_tolerance: 1,
    amount_units: EN_UNITS,
    fx_rates: { SGD: 1, USD: 1.3, EUR: 1.5, MYR: 0.29, AUD: 0.85, AED: 0.35, IDR: 0.00008 },
    invoice_hints: 'Documents are usually in English. GST is 9% for most supplies; a tax invoice from a GST-registered supplier shows its GST registration number, which is often the UEN. Amounts use "," for thousands and "." for decimals.',
  },
  AE: {
    region_name: 'United Arab Emirates',
    currency: 'AED',
    currency_display: 'code',
    currency_decimals: 2,
    locale: 'en-AE',
    decimal_separator: '.',
    timezone: 'Asia/Dubai',
    phone_country_code: '971',
    trunk_prefix: '0',
    staff_language: 'English',
    customer_language: 'English',
    tax_name: 'VAT',
    tax_rates: [0.05],
    tax_id_name: 'TRN',
    tax_id_pattern: '^\\d{15}$',
    approval_threshold: 20000,
    amount_tolerance: 1,
    amount_units: EN_UNITS,
    fx_rates: { AED: 1, USD: 3.6725, EUR: 4.3, SAR: 0.98, INR: 0.042, SGD: 2.85, AUD: 2.4 },
    invoice_hints: 'Documents are often bilingual English and Arabic; read the English text where both exist. VAT is 5%; a tax invoice shows the supplier TRN (15 digits). Amounts use "," for thousands and "." for decimals.',
  },
  AU: {
    region_name: 'Australia',
    currency: 'AUD',
    currency_display: 'symbol',
    currency_decimals: 2,
    locale: 'en-AU',
    decimal_separator: '.',
    timezone: 'Australia/Sydney',
    phone_country_code: '61',
    trunk_prefix: '0',
    staff_language: 'English',
    customer_language: 'English',
    tax_name: 'GST',
    tax_rates: [0.1],
    tax_id_name: 'ABN',
    tax_id_pattern: '^\\d{11}$',
    approval_threshold: 5000,
    amount_tolerance: 1,
    amount_units: EN_UNITS,
    fx_rates: { AUD: 1, USD: 1.53, EUR: 1.78, NZD: 0.91, SGD: 1.18, GBP: 2.05 },
    invoice_hints: 'Documents are in English. GST is 10%; a tax invoice shows the supplier ABN (11 digits). Totals marked "inc. GST" already include it, and the GST is then one eleventh of the total. Amounts use "," for thousands and "." for decimals.',
  },
  ID: {
    region_name: 'Indonesia',
    currency: 'IDR',
    currency_display: 'symbol',
    currency_decimals: 0,
    locale: 'id-ID',
    decimal_separator: ',',
    timezone: 'Asia/Jakarta',
    phone_country_code: '62',
    trunk_prefix: '0',
    staff_language: 'English',
    customer_language: 'Bahasa Indonesia',
    tax_name: 'PPN',
    tax_rates: [0.11, 0.12],
    tax_id_name: 'NPWP',
    tax_id_pattern: '^(\\d{15}|\\d{16})$',
    approval_threshold: 10000000,
    amount_tolerance: 1000,
    amount_units: { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6, m: 1e9, miliar: 1e9, milyar: 1e9 },
    fx_rates: { IDR: 1, USD: 16300, SGD: 12600, MYR: 3700, AUD: 10700, AED: 4440, EUR: 18900 },
    invoice_hints: 'Documents are in Bahasa Indonesia or English. "Rp 1.250.000,00" means one million two hundred fifty thousand: "." groups thousands and "," marks decimals. PPN is VAT, DPP is the taxable base (subtotal), "Jumlah"/"Total"/"Grand Total" is the total, "Jatuh tempo" is the due date. The tax ID is the NPWP; the Faktur Pajak serial is the tax invoice number. "Penawaran Harga" is a quotation, not a bill.',
  },
};

// Fixed replies used when the agent can't answer, keyed by customer_language.
// Languages without an entry fall back to English.
export const REPLY_TEXTS = {
  English: {
    text_only: 'Thanks! I can only read text messages for now, please type your question.',
    agent_unavailable: 'Sorry, something went wrong on our side. Our team will reply to you shortly.',
  },
  'Bahasa Indonesia': {
    text_only: 'Terima kasih! Saat ini saya hanya bisa membaca pesan teks. Silakan ketik pertanyaan Anda.',
    agent_unavailable: 'Maaf, ada kendala di sistem kami. Tim kami akan segera membalas pesan Anda.',
  },
  Arabic: {
    text_only: 'شكراً لك! يمكنني قراءة الرسائل النصية فقط حالياً، يرجى كتابة سؤالك.',
    agent_unavailable: 'عذراً، حدث خطأ لدينا. سيرد عليك فريقنا قريباً.',
  },
};

export function resolveSettings(config) {
  const region = String(config.region || 'INTL').trim().toUpperCase();
  const preset = PRESETS[region];
  if (!preset) throw new Error('Unknown region "' + region + '". Use one of: ' + Object.keys(PRESETS).join(', '));
  const given = (key) => config[key] !== undefined && config[key] !== null && String(config[key]).trim() !== '';
  const settings = { ...preset, region, fx_rates: { ...preset.fx_rates } };
  for (const key of ['currency', 'locale', 'decimal_separator', 'timezone', 'phone_country_code', 'staff_language', 'customer_language']) {
    if (given(key)) settings[key] = String(config[key]).trim();
  }
  for (const key of ['currency_decimals', 'approval_threshold', 'amount_tolerance']) {
    if (given(key)) settings[key] = Number(config[key]);
  }
  if (given('tax_rates')) {
    settings.tax_rates = String(config.tax_rates)
      .split(',')
      .map((r) => Number(r.trim()))
      .filter((r) => Number.isFinite(r) && r >= 0)
      .map((r) => (r >= 1 ? r / 100 : r));
  }
  if (given('fx_rates')) {
    for (const pair of String(config.fx_rates).split(',')) {
      const [code, rate] = pair.split(':').map((s) => s.trim());
      if (code && Number(rate) > 0) settings.fx_rates[code.toUpperCase()] = Number(rate);
    }
  }
  settings.currency = settings.currency.toUpperCase();
  settings.fx_rates[settings.currency] = 1;
  settings.staff_language = settings.staff_language || 'English';
  settings.customer_language = settings.customer_language || 'English';
  settings.reply_texts = REPLY_TEXTS[settings.customer_language] ?? REPLY_TEXTS.English;
  return settings;
}

// Parses free-text amounts such as "Rp 5.000.000", "5jt", "1,5 M", "SGD 5,000", "5.000,00 EUR",
// "AED 12k" or "15-20jt" (ranges resolve to the lower bound). Returns { value, currency } or null.
export function parseAmount(raw, settings) {
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return null;
  const hints = [
    ['IDR', /\brp\.?|\bidr\b/],
    ['SGD', /s\$|\bsgd\b/],
    ['AUD', /a\$|\baud\b/],
    ['AED', /\baed\b|\bdhs?\b|\bdirhams?\b/],
    ['EUR', /€|\beur\b|\beuros?\b/],
    ['USD', /us\$|\busd\b|\$|\bdollars?\b/],
  ];
  const currency = (hints.find(([, re]) => re.test(text)) ?? [settings.currency])[0];
  const stripped = text.replace(/us\$|s\$|a\$|\$|€|\brp\.?|\b(idr|sgd|aud|aed|eur|euros?|usd|dollars?|dhs?|dirhams?)\b/g, ' ');
  const m = stripped.match(/(\d[\d.,]*)(?:\s*-\s*\d[\d.,]*)?\s*([a-z]+)?/);
  if (!m) return null;

  let num = m[1].replace(/[.,]$/, '');
  const hasDot = num.includes('.');
  const hasComma = num.includes(',');
  if (hasDot && hasComma) {
    const decimal = num.lastIndexOf('.') > num.lastIndexOf(',') ? '.' : ',';
    num = num.split(decimal === '.' ? ',' : '.').join('').replace(',', '.');
  } else if (hasDot || hasComma) {
    const sep = hasDot ? '.' : ',';
    const parts = num.split(sep);
    const isDecimal = parts.length === 2 && (sep === settings.decimal_separator || parts[1].length !== 3);
    num = isDecimal ? parts.join('.') : parts.join('');
  }
  let value = Number(num);
  if (!Number.isFinite(value)) return null;
  const unit = m[2] && settings.amount_units[m[2]];
  if (unit) value *= unit;
  return { value, currency };
}

export function convertToBase(value, currency, settings) {
  const rate = settings.fx_rates[String(currency || '').toUpperCase()];
  if (typeof value !== 'number' || !Number.isFinite(value) || !rate) return null;
  return Math.round(value * rate * 100) / 100;
}

// Returns E.164 (+<country><number>) when the country is known, otherwise the digits as given.
export function normalisePhone(raw, settings) {
  let p = String(raw ?? '').replace(/[^\d+]/g, '');
  if (!p) return null;
  if (p.startsWith('00')) p = '+' + p.slice(2);
  if (p.startsWith('+')) return p;
  const cc = String(settings.phone_country_code || '');
  if (!cc) return p;
  if (p.startsWith(cc) && p.length >= cc.length + 7) return '+' + p;
  if (settings.trunk_prefix && p.startsWith(settings.trunk_prefix)) p = p.slice(settings.trunk_prefix.length);
  return '+' + cc + p;
}

export function formatMoney(value, settings, currency) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'n/a';
  const code = String(currency || settings.currency).toUpperCase();
  const decimals = code === settings.currency ? settings.currency_decimals : 2;
  return new Intl.NumberFormat(settings.locale, {
    style: 'currency',
    currency: code,
    currencyDisplay: settings.currency_display || 'symbol',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value));
}
