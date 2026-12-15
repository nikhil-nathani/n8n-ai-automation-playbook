#!/usr/bin/env node
// Static checks for exported n8n workflows. Run: npm run validate [-- path/to/file.json ...]
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NODE_TYPE = /^(n8n-nodes-base|@n8n\/n8n-nodes-langchain)\.[A-Za-z0-9]+$/;
const STICKY = 'n8n-nodes-base.stickyNote';
const CONNECTION_TYPES = new Set([
  'main', 'ai_languageModel', 'ai_memory', 'ai_tool', 'ai_outputParser', 'ai_embedding',
  'ai_document', 'ai_textSplitter', 'ai_vectorStore', 'ai_retriever',
]);
const TRIGGER = /(Trigger|\.webhook|\.emailReadImap)$/;

const SECRET_PATTERNS = [
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ['Telegram bot token', /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/],
  ['AWS access key ID', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Meta access token', /\bEAA[A-Za-z0-9]{50,}/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['URL with embedded password', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/i],
  ['literal bearer token', /\bBearer\s+(?!\{\{)[A-Za-z0-9._~+/-]{20,}/],
];
const SECRET_KEYS = /^(password|passwd|secret|client_?secret|api_?key|access_?token|token|private_?key)$/i;
const PLACEHOLDER = /^(REPLACE|PLACEHOLDER|YOUR_|CHANGE_?ME)/i;
const NODE_REF = /\$\(\s*(['"])(.+?)\1\s*\)/g;

/**
 * n8n's expression splitter closes an expression at the first "}}" even inside a JS
 * string literal, so `={{ "a {{X}} b" }}` breaks at runtime. Split the same way and
 * check that each code chunk parses.
 * @returns {string[]} parse errors
 */
export function checkExpression(value) {
  if (!value.startsWith('=')) return [];
  const errors = [];
  let open = false;
  for (const part of value.slice(1).split(/(?<!\\)(\{\{|\}\})/)) {
    if (part === '{{') open = true;
    else if (part === '}}') open = false;
    else if (open) {
      try {
        new Function(`return (${part}\n)`);
      } catch (e) {
        errors.push(`expression does not parse (${e.message}) near "${part.trim().slice(0, 60)}"`);
      }
    }
  }
  if (open) errors.push('expression has an unclosed "{{"');
  return errors;
}

function walkStrings(value, path, visit) {
  if (typeof value === 'string') visit(value, path);
  else if (Array.isArray(value)) value.forEach((v, i) => walkStrings(v, `${path}[${i}]`, visit));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walkStrings(v, path ? `${path}.${k}` : k, visit);
  }
}

/**
 * Validate one parsed workflow export.
 * @returns {string[]} human-readable errors; empty means valid
 */
export function validateWorkflow(wf) {
  const errors = [];
  if (!wf || typeof wf !== 'object' || Array.isArray(wf)) return ['workflow must be a JSON object'];

  if (typeof wf.name !== 'string' || !wf.name.trim()) errors.push('missing top-level "name"');
  if (!Array.isArray(wf.nodes) || wf.nodes.length === 0) errors.push('missing or empty top-level "nodes" array');
  if (!wf.connections || typeof wf.connections !== 'object' || Array.isArray(wf.connections)) {
    errors.push('missing top-level "connections" object');
  }
  if (errors.length) return errors;

  if (wf.active === true) errors.push('"active" must be false in committed exports');
  if (wf.pinData && Object.keys(wf.pinData).length > 0) {
    errors.push('pinData is not empty (pinned data can contain real customer records)');
  }

  const byName = new Map();
  const ids = new Set();
  wf.nodes.forEach((n, i) => {
    const where = `nodes[${i}]${n?.name ? ` "${n.name}"` : ''}`;
    if (typeof n?.name !== 'string' || !n.name) return errors.push(`${where}: missing name`);
    if (byName.has(n.name)) errors.push(`${where}: duplicate node name`);
    byName.set(n.name, n);
    if (typeof n.id !== 'string' || !n.id) errors.push(`${where}: missing id`);
    else if (ids.has(n.id)) errors.push(`${where}: duplicate node id ${n.id}`);
    ids.add(n.id);
    if (!NODE_TYPE.test(n.type ?? '')) errors.push(`${where}: unexpected node type "${n.type}"`);
    if (typeof n.typeVersion !== 'number' || n.typeVersion <= 0) errors.push(`${where}: typeVersion must be a positive number`);
    if (!Array.isArray(n.position) || n.position.length !== 2 || !n.position.every(Number.isFinite)) {
      errors.push(`${where}: position must be [x, y]`);
    }
    if (!n.parameters || typeof n.parameters !== 'object') errors.push(`${where}: parameters must be an object`);

    for (const [credType, cred] of Object.entries(n.credentials ?? {})) {
      if (!cred || typeof cred.name !== 'string' || !cred.name.trim()) {
        errors.push(`${where}: credential "${credType}" needs a placeholder name`);
      }
      if (cred && cred.id !== undefined && cred.id !== '' && !PLACEHOLDER.test(String(cred.id))) {
        errors.push(`${where}: credential "${credType}" has an instance-specific id "${cred.id}"; keep only the name`);
      }
    }
  });

  const connected = new Set();
  for (const [source, outputs] of Object.entries(wf.connections)) {
    if (!byName.has(source)) {
      errors.push(`connections: source "${source}" is not a node`);
      continue;
    }
    if (byName.get(source).type === STICKY) errors.push(`connections: sticky note "${source}" cannot have connections`);
    connected.add(source);
    for (const [type, slots] of Object.entries(outputs ?? {})) {
      if (!CONNECTION_TYPES.has(type)) errors.push(`connections: "${source}" uses unknown connection type "${type}"`);
      if (!Array.isArray(slots)) {
        errors.push(`connections: "${source}".${type} must be an array of output slots`);
        continue;
      }
      slots.forEach((targets, slot) => {
        for (const t of targets ?? []) {
          const label = `connections: "${source}" ${type}[${slot}] -> "${t?.node}"`;
          if (!byName.has(t?.node)) errors.push(`${label}: target node does not exist`);
          else if (byName.get(t.node).type === STICKY) errors.push(`${label}: target is a sticky note`);
          if (t?.type !== type) errors.push(`${label}: target type "${t?.type}" does not match "${type}"`);
          if (!Number.isInteger(t?.index) || t.index < 0) errors.push(`${label}: index must be a non-negative integer`);
          connected.add(t?.node);
        }
      });
    }
  }

  const working = wf.nodes.filter((n) => n.type !== STICKY);
  if (!working.some((n) => TRIGGER.test(n.type))) errors.push('no trigger node');
  if (working.length > 1) {
    for (const n of working) if (!connected.has(n.name)) errors.push(`node "${n.name}" is not connected to anything`);
  }
  if (!wf.nodes.some((n) => n.type === STICKY)) errors.push('no sticky notes: document the workflow on the canvas');
  if (!working.some((n) => n.onError === 'continueErrorOutput' || n.onError === 'continueRegularOutput' || n.type.endsWith('.errorTrigger'))) {
    errors.push('no error handling: give at least one node an error output or use an Error Trigger');
  }

  walkStrings(wf.nodes, 'nodes', (s, path) => {
    for (const [label, re] of SECRET_PATTERNS) {
      if (re.test(s)) errors.push(`${path}: looks like a ${label}`);
    }
    const key = path.split('.').pop().replace(/\[\d+\]$/, '');
    if (SECRET_KEYS.test(key) && s && !s.startsWith('=') && !PLACEHOLDER.test(s)) {
      errors.push(`${path}: literal value in a secret-like field`);
    }
    for (const e of checkExpression(s)) errors.push(`${path}: ${e}`);
    for (const m of s.matchAll(NODE_REF)) {
      if (!byName.has(m[2])) errors.push(`${path}: expression references missing node "${m[2]}"`);
    }
  });

  return errors;
}

export function validateFile(file) {
  let wf;
  try {
    wf = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return { wf: null, errors: [`invalid JSON: ${e.message}`] };
  }
  return { wf, errors: validateWorkflow(wf) };
}

export function listWorkflowFiles(dir) {
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => join(dir, f));
}

function main(argv) {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const files = argv.length ? argv : listWorkflowFiles(join(root, 'workflows'));
  let failed = 0;
  for (const file of files) {
    const { wf, errors } = validateFile(file);
    if (errors.length) {
      failed++;
      console.log(`FAIL ${basename(file)}`);
      for (const e of errors) console.log(`     - ${e}`);
    } else {
      const creds = new Set(wf.nodes.flatMap((n) => Object.keys(n.credentials ?? {})));
      console.log(`ok   ${basename(file)}  (${wf.nodes.length} nodes, ${creds.size} credential types)`);
    }
  }
  console.log(`\n${files.length - failed}/${files.length} workflows valid`);
  return failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
