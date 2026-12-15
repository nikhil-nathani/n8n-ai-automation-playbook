import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, REPLY_TEXTS, convertToBase, formatMoney, normalisePhone, parseAmount, resolveSettings } from '../lib/region.mjs';
import { syncCode } from '../scripts/sync-region-code.mjs';
import { listWorkflowFiles } from '../scripts/validate-workflows.mjs';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const workflows = Object.fromEntries(
  listWorkflowFiles(join(root, 'workflows')).map((f) => [basename(f, '.json'), JSON.parse(readFileSync(f, 'utf8'))]),
);
const REGIONS = Object.keys(PRESETS);
const settingsFor = (region, overrides = {}) => resolveSettings({ region, ...overrides });
const plain = (s) => s.replace(/\s/g, ' ');

/** Runs a Code node's jsCode with stubbed $input and $('Node') accessors. */
function runCode(code, { input = [], nodes = {} }) {
  const $input = { all: () => input, first: () => input[0] };
  const $ = (name) => {
    const items = nodes[name];
    if (!items) throw new Error(`test stub has no node "${name}"`);
    return { all: () => items, first: () => items[0], itemMatching: (i) => items[i] ?? items[0] };
  };
  return new Function('$input', '$', code)($input, $);
}
const codeOf = (wf, name) => workflows[wf].nodes.find((n) => n.name === name).parameters.jsCode;

// ---------------------------------------------------------------- presets

test('ships a neutral default and five country presets', () => {
  assert.deepEqual(REGIONS, ['INTL', 'EU', 'SG', 'AE', 'AU', 'ID']);
});

for (const region of REGIONS) {
  test(`preset ${region} is complete and internally consistent`, () => {
    const p = PRESETS[region];
    for (const key of ['region_name', 'currency', 'locale', 'timezone', 'tax_name', 'tax_id_name', 'invoice_hints', 'staff_language', 'customer_language']) {
      assert.equal(typeof p[key], 'string', `${key} must be a string`);
      assert.ok(p[key].length > 0, `${key} must not be empty`);
    }
    assert.match(p.currency, /^[A-Z]{3}$/);
    assert.ok(['symbol', 'code'].includes(p.currency_display));
    assert.ok(['.', ','].includes(p.decimal_separator));
    assert.equal(p.fx_rates[p.currency], 1, 'fx_rates must map the base currency to 1');
    assert.ok(Object.values(p.fx_rates).every((r) => r > 0));
    assert.ok(p.tax_rates.every((r) => r > 0 && r < 1), 'tax rates are fractions');
    if (region !== 'INTL') assert.ok(p.tax_rates.length > 0, 'country presets carry their tax rates');
    if (p.tax_id_pattern) assert.doesNotThrow(() => new RegExp(p.tax_id_pattern));
    assert.doesNotThrow(() => new Intl.DateTimeFormat('en', { timeZone: p.timezone }));
    assert.equal(Intl.NumberFormat.supportedLocalesOf([p.locale]).length, 1, `locale ${p.locale} not supported`);
    assert.ok(p.approval_threshold > 0 && p.amount_tolerance > 0);
    assert.ok(Object.values(p.amount_units).every((m) => m >= 1000));
  });
}

test('the default preset is neutral: English, USD, UTC, no country, tax rate left to Config', () => {
  const p = PRESETS.INTL;
  assert.equal(p.currency, 'USD');
  assert.equal(p.timezone, 'UTC');
  assert.equal(p.phone_country_code, '');
  assert.equal(p.staff_language, 'English');
  assert.equal(p.customer_language, 'English');
  assert.deepEqual(p.tax_rates, []);
  assert.equal(p.tax_id_pattern, '');
  assert.deepEqual(p.amount_units, PRESETS.SG.amount_units, 'no Indonesian shorthand outside the ID preset');
});

test('presets carry the expected tax rules', () => {
  assert.deepEqual(PRESETS.ID.tax_rates, [0.11, 0.12]);
  assert.deepEqual(PRESETS.SG.tax_rates, [0.09]);
  assert.deepEqual(PRESETS.AE.tax_rates, [0.05]);
  assert.deepEqual(PRESETS.AU.tax_rates, [0.1]);
  assert.equal(PRESETS.EU.currency, 'EUR');
  assert.ok(PRESETS.EU.tax_rates.includes(0.19) && PRESETS.EU.tax_rates.includes(0.21));
});

test('tax ID patterns accept real formats and reject junk', () => {
  const ok = { ID: '012345678901000', SG: '200312345A', AE: '100123456700003', AU: '51824753556', EU: 'DE123456789' };
  for (const [region, id] of Object.entries(ok)) {
    const re = new RegExp(PRESETS[region].tax_id_pattern);
    assert.ok(re.test(id), `${region} should accept ${id}`);
    assert.ok(!re.test('12AB'), `${region} should reject 12AB`);
  }
});

// ---------------------------------------------------------------- resolveSettings

test('resolveSettings defaults to the neutral preset and rejects unknown regions', () => {
  assert.equal(resolveSettings({}).region, 'INTL');
  assert.equal(resolveSettings({ region: '' }).currency, 'USD');
  assert.equal(resolveSettings({ region: ' sg ' }).currency, 'SGD');
  assert.throws(() => resolveSettings({ region: 'XX' }), /Unknown region "XX"/);
});

test('empty Config fields fall back to the preset; filled ones override it', () => {
  const s = resolveSettings({ region: 'AE', staff_language: '', customer_language: 'Arabic', timezone: '' });
  assert.equal(s.staff_language, 'English');
  assert.equal(s.customer_language, 'Arabic');
  assert.equal(s.timezone, 'Asia/Dubai');
});

test('tax_rates override accepts fractions or percentages', () => {
  assert.deepEqual(resolveSettings({ region: 'EU', tax_rates: '19, 7' }).tax_rates, [0.19, 0.07]);
  assert.deepEqual(resolveSettings({ region: 'EU', tax_rates: '0.21' }).tax_rates, [0.21]);
});

test('fx_rates override merges with the preset and keeps the base at 1', () => {
  const s = resolveSettings({ region: 'ID', fx_rates: 'USD: 15000, JPY:105' });
  assert.equal(s.fx_rates.USD, 15000);
  assert.equal(s.fx_rates.JPY, 105);
  assert.equal(s.fx_rates.SGD, PRESETS.ID.fx_rates.SGD);
  assert.equal(s.fx_rates.IDR, 1);
  assert.equal(PRESETS.ID.fx_rates.USD, 16300, 'override must not mutate the preset');
});

test('reply texts follow customer_language, with English as the fallback', () => {
  assert.equal(resolveSettings({}).reply_texts, REPLY_TEXTS.English);
  assert.equal(resolveSettings({ region: 'ID' }).reply_texts, REPLY_TEXTS['Bahasa Indonesia']);
  assert.equal(resolveSettings({ region: 'INTL', customer_language: 'Bahasa Indonesia' }).reply_texts, REPLY_TEXTS['Bahasa Indonesia']);
  assert.equal(resolveSettings({ region: 'AE', customer_language: 'Arabic' }).reply_texts, REPLY_TEXTS.Arabic);
  assert.equal(resolveSettings({ region: 'EU', customer_language: 'Dutch' }).reply_texts, REPLY_TEXTS.English);
  for (const texts of Object.values(REPLY_TEXTS)) assert.ok(texts.text_only && texts.agent_unavailable);
});

test('languages default to English when neither Config nor preset sets them', () => {
  const s = resolveSettings({ region: 'SG' });
  assert.equal(s.staff_language, 'English');
  assert.equal(s.customer_language, 'English');
  assert.equal(resolveSettings({ region: 'ID' }).customer_language, 'Bahasa Indonesia');
});

// ---------------------------------------------------------------- locale parsing

const AMOUNTS = [
  ['INTL', '12k', 12000, 'USD'],
  ['INTL', 'USD 20,000', 20000, 'USD'],
  ['INTL', 'EUR 5.000,50', 5000.5, 'EUR'],
  ['ID', 'Rp 5.000.000', 5000000, 'IDR'],
  ['ID', '5jt', 5000000, 'IDR'],
  ['ID', '10 juta', 10000000, 'IDR'],
  ['ID', '750rb', 750000, 'IDR'],
  ['ID', '1,5 M', 1500000000, 'IDR'],
  ['ID', '1.5jt', 1500000, 'IDR'],
  ['ID', '15-20jt', 15000000, 'IDR'],
  ['ID', 'Rp15.000.000,00', 15000000, 'IDR'],
  ['ID', 'USD 2000', 2000, 'USD'],
  ['SG', '5,000', 5000, 'SGD'],
  ['SG', 'S$5,000.50', 5000.5, 'SGD'],
  ['SG', '12k', 12000, 'SGD'],
  ['SG', '1.2m', 1200000, 'SGD'],
  ['AE', 'AED 12,500', 12500, 'AED'],
  ['AE', '25k dirhams', 25000, 'AED'],
  ['AU', 'A$3,000', 3000, 'AUD'],
  ['AU', '$3,000', 3000, 'USD'],
  ['EU', '5.000,00 €', 5000, 'EUR'],
  ['EU', '1.500', 1500, 'EUR'],
  ['EU', '1,5', 1.5, 'EUR'],
  ['EU', 'EUR 2,500.75', 2500.75, 'EUR'],
];

for (const [region, text, value, currency] of AMOUNTS) {
  test(`parseAmount(${JSON.stringify(text)}) in ${region}`, () => {
    assert.deepEqual(parseAmount(text, settingsFor(region)), { value, currency });
  });
}

test('parseAmount returns null when there is no number', () => {
  for (const text of ['', null, 'nego', 'to be discussed']) assert.equal(parseAmount(text, settingsFor('ID')), null);
});

test('Indonesian shorthand only applies with the ID preset', () => {
  assert.equal(parseAmount('5jt', settingsFor('ID')).value, 5e6);
  assert.equal(parseAmount('5jt', settingsFor('INTL')).value, 5);
  assert.equal(parseAmount('750rb', settingsFor('EU')).value, 750);
});

test('"m" means miliar in Indonesia and million elsewhere', () => {
  assert.equal(parseAmount('2m', settingsFor('ID')).value, 2e9);
  assert.equal(parseAmount('2m', settingsFor('AU')).value, 2e6);
});

test('convertToBase uses the preset rates and refuses unknown currencies', () => {
  assert.equal(convertToBase(2000, 'USD', settingsFor('ID')), 32600000);
  assert.equal(convertToBase(100, 'SGD', settingsFor('SG')), 100);
  assert.equal(convertToBase(100, 'JPY', settingsFor('SG')), null);
  assert.equal(convertToBase(null, 'SGD', settingsFor('SG')), null);
});

const PHONES = [
  ['INTL', '+44 7700 900123', '+447700900123'],
  ['INTL', '07700 900123', '07700900123'],
  ['ID', '0812-3456-7890', '+6281234567890'],
  ['ID', '6281234567890', '+6281234567890'],
  ['ID', '0062 812 3456 7890', '+6281234567890'],
  ['SG', '9123 4567', '+6591234567'],
  ['SG', '6512 3456', '+6565123456'],
  ['AE', '050 123 4567', '+971501234567'],
  ['AU', '0412 345 678', '+61412345678'],
  ['EU', '+49 171 1234567', '+491711234567'],
  ['EU', '0171 1234567', '01711234567'],
];

for (const [region, raw, expected] of PHONES) {
  test(`normalisePhone(${JSON.stringify(raw)}) in ${region}`, () => {
    assert.equal(normalisePhone(raw, settingsFor(region)), expected);
  });
}

test('the default preset needs phone_country_code for local numbers', () => {
  assert.equal(normalisePhone('07700 900123', settingsFor('INTL', { phone_country_code: '44' })), '+447700900123');
});

test('normalisePhone uses a phone_country_code override', () => {
  assert.equal(normalisePhone('0171 1234567', settingsFor('EU', { phone_country_code: '49' })), '+491711234567');
});

test('formatMoney follows the preset locale and currency display', () => {
  assert.equal(plain(formatMoney(1234.5, settingsFor('INTL'))), 'USD 1,234.50');
  assert.equal(plain(formatMoney(12500000, settingsFor('ID'))), 'Rp 12.500.000');
  assert.equal(plain(formatMoney(1234.5, settingsFor('SG'))), 'SGD 1,234.50');
  assert.equal(plain(formatMoney(1234.5, settingsFor('AE'))), 'AED 1,234.50');
  assert.equal(plain(formatMoney(1234.5, settingsFor('AU'))), '$1,234.50');
  assert.equal(plain(formatMoney(1234.5, settingsFor('EU'))), '1.234,50 €');
  assert.equal(formatMoney(null, settingsFor('ID')), 'n/a');
});

// ---------------------------------------------------------------- workflows

test('no Code node has a stale copy of lib/region.mjs', () => {
  for (const [name, wf] of Object.entries(workflows)) {
    for (const node of wf.nodes) {
      const code = node.parameters?.jsCode;
      if (typeof code === 'string') assert.equal(syncCode(code), code, `${name} / ${node.name}: run npm run sync:region`);
    }
  }
});

for (const [name, wf] of Object.entries(workflows)) {
  if (name.startsWith('00-')) continue;
  test(`${name} resolves its region in Config -> Settings`, () => {
    const config = wf.nodes.find((n) => n.name === 'Config');
    const settings = wf.nodes.find((n) => n.name === 'Settings');
    assert.ok(config && settings, 'needs a Config (Set) node and a Settings (Code) node');
    const fields = Object.fromEntries(config.parameters.assignments.assignments.map((a) => [a.name, a.value]));
    assert.equal(fields.region, 'INTL', 'ships with the neutral default preset');
    const next = wf.connections.Config?.main?.[0]?.map((c) => c.node);
    assert.deepEqual(next, ['Settings'], 'Config must feed Settings');

    for (const region of REGIONS) {
      const [out] = runCode(settings.parameters.jsCode, {
        input: [{ json: { trigger_field: 1 }, binary: { data: { fileName: 'a.pdf' } } }],
        nodes: { Config: [{ json: { ...fields, region } }] },
      });
      assert.equal(out.json.currency, PRESETS[region].currency);
      assert.equal(out.json.trigger_field, 1, 'trigger data passes through');
      assert.deepEqual(out.binary, { data: { fileName: 'a.pdf' } }, 'binary data passes through');
      assert.deepEqual(out.pairedItem, { item: 0 });
    }
  });
}

test('workflow 01 normalises a Singapore lead with the SG preset', () => {
  const settings = settingsFor('SG');
  const [out] = runCode(codeOf('01-lead-qualification', 'Normalize & Validate'), {
    input: [{ json: { body: { email: 'Lee@Example.sg', phone: '9123 4567', budget: 'S$8,000', message: 'Need a quote for automating invoices' } } }],
    nodes: { Settings: [{ json: settings }] },
  });
  assert.equal(out.json.valid, true);
  assert.equal(out.json.lead.email, 'lee@example.sg');
  assert.equal(out.json.lead.phone, '+6591234567');
  assert.equal(out.json.lead.budget, 8000);
  assert.equal(out.json.lead.budget_currency, 'SGD');
});

test('workflow 01 handles a lead with the default preset', () => {
  const [out] = runCode(codeOf('01-lead-qualification', 'Normalize & Validate'), {
    input: [{ json: { body: { email: 'sofia@harborpine.example', phone: '+31 6 1234 5678', budget: '12k', message: 'Looking to automate supplier invoices' } } }],
    nodes: { Settings: [{ json: settingsFor('INTL') }] },
  });
  assert.equal(out.json.lead.phone, '+31612345678');
  assert.equal(out.json.lead.budget, 12000);
  assert.equal(out.json.lead.budget_currency, 'USD');
});

test('workflow 01 converts an Indonesian budget quoted in USD to IDR', () => {
  const [out] = runCode(codeOf('01-lead-qualification', 'Normalize & Validate'), {
    input: [{ json: { body: { phone: '0812 3456 7890', budget: 'USD 2000', message: 'Butuh demo minggu depan' } } }],
    nodes: { Settings: [{ json: settingsFor('ID') }] },
  });
  assert.equal(out.json.lead.phone, '+6281234567890');
  assert.equal(out.json.lead.budget, 32600000);
  assert.equal(out.json.lead.budget_currency, 'IDR');
});

function validateInvoice(region, invoice) {
  const [out] = runCode(codeOf('03-invoice-extraction', 'Validate Invoice'), {
    input: [{ json: { output: invoice } }],
    nodes: {
      Settings: [{ json: settingsFor(region) }],
      'Split PDF Attachments': [{ json: { file_name: 'inv.pdf', from: 'ap@supplier.example' } }],
    },
  });
  return out.json;
}
const invoice = (over) => ({
  document_type: 'invoice', vendor_name: 'Supplier', invoice_number: 'INV-1', invoice_date: '2026-12-01',
  line_items: [{ description: 'Service', amount: 1000 }], subtotal: 1000, ...over,
});

test('workflow 03 checks GST against the SG preset rate', () => {
  const ok = validateInvoice('SG', invoice({ currency: 'SGD', tax_amount: 90, total_amount: 1090, vendor_tax_id: '200312345A' }));
  assert.equal(ok.valid, true);
  assert.equal(ok.warnings, '');
  assert.equal(plain(ok.total_display), 'SGD 1,090.00');

  const wrong = validateInvoice('SG', invoice({ currency: 'SGD', tax_amount: 100, total_amount: 1100 }));
  assert.equal(wrong.valid, true);
  assert.match(wrong.warnings, /GST rate is 10\.0%, expected 9%/);
});

test('workflow 03 skips the rate check until tax_rates is set for the default preset', () => {
  const unset = validateInvoice('INTL', invoice({ currency: 'USD', tax_amount: 100, total_amount: 1100 }));
  assert.equal(unset.valid, true);
  assert.equal(unset.warnings, '');

  const [out] = runCode(codeOf('03-invoice-extraction', 'Validate Invoice'), {
    input: [{ json: { output: invoice({ currency: 'USD', tax_amount: 100, total_amount: 1100 }) } }],
    nodes: { Settings: [{ json: settingsFor('INTL', { tax_rates: '20' }) }], 'Split PDF Attachments': [{ json: {} }] },
  });
  assert.match(out.json.warnings, /VAT\/GST rate is 10\.0%, expected 20%/);
});

test('workflow 03 checks VAT for the UAE and the tax ID format per region', () => {
  const ae = validateInvoice('AE', invoice({ currency: 'AED', tax_amount: 50, total_amount: 1050, vendor_tax_id: '123' }));
  assert.equal(ae.warnings, 'TRN "123" does not look valid');

  const au = validateInvoice('AU', invoice({ currency: 'AUD', tax_amount: 100, total_amount: 1100, vendor_tax_id: '51 824 753 556' }));
  assert.equal(au.warnings, '');
  assert.equal(au.vendor_tax_id, '51824753556');

  const id = validateInvoice('ID', invoice({ currency: 'IDR', subtotal: 1000, tax_amount: 110, total_amount: 1110, vendor_tax_id: '01.234.567.8-901.000' }));
  assert.equal(id.warnings, '');
  assert.equal(id.base_currency, 'IDR');
});

test('workflow 03 skips the local tax check for foreign-currency invoices and converts to base', () => {
  const out = validateInvoice('AU', invoice({ currency: 'USD', tax_amount: 0, total_amount: 1000 }));
  assert.equal(out.valid, true);
  assert.equal(out.total_base, 1530);
  assert.equal(out.base_currency, 'AUD');
});

test('workflow 03 blocks totals that do not reconcile, whatever the region', () => {
  for (const region of REGIONS) {
    const currency = PRESETS[region].currency;
    const out = validateInvoice(region, invoice({ currency, subtotal: 1000, tax_amount: 0, total_amount: 5000 }));
    assert.equal(out.valid, false, region);
    assert.match(out.issues, /does not equal total/);
  }
});

test('workflow 05 formats money in the preset currency', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ json: { day: `2026-12-0${i + 1}`, orders: 10, revenue: i === 7 ? 4000 : 2000, refunds: 0, leads: 3, hot_leads: 1, tickets_opened: 2 } }));
  const [out] = runCode(codeOf('05-daily-kpi-digest', 'Compute KPIs'), {
    nodes: {
      Settings: [{ json: settingsFor('AE') }],
      'Daily Metrics (8 days)': rows,
      'Backlog Snapshot': [{ json: { open_tickets: 3, open_over_24h: 1, invoices_awaiting_approval: 2, payables_due_7d: 12500 } }],
    },
  });
  const revenue = out.json.metrics.find((m) => m.key === 'revenue');
  assert.equal(plain(revenue.yesterday_display), 'AED 4,000.00');
  assert.equal(revenue.delta_pct, 100);
  assert.equal(revenue.notable, true);
  assert.match(plain(out.json.plain_text), /payables due in 7 days: AED 12,500\.00/);
});
