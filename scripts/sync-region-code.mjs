#!/usr/bin/env node
// n8n Code nodes can't import files from this repo, so the presets and helpers from
// lib/region.mjs are copied into each Code node that needs them, between marker comments:
//
//   // <region-lib: PRESETS resolveSettings>
//   ...generated...
//   // </region-lib>
//
// After editing lib/region.mjs, run `npm run sync:region` to rewrite those blocks.
// `npm run sync:region -- --check` exits 1 if any workflow is out of date (the tests do the same).
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as region from '../lib/region.mjs';
import { listWorkflowFiles } from './validate-workflows.mjs';

const BLOCK = /\/\/ <region-lib: ([\w ]+)>\n[\s\S]*?\/\/ <\/region-lib>/g;

export function regionBlock(names) {
  const parts = names.map((name) => {
    const value = region[name];
    if (value === undefined) throw new Error(`lib/region.mjs has no export "${name}"`);
    return typeof value === 'function' ? value.toString() : `const ${name} = ${JSON.stringify(value, null, 2)};`;
  });
  return [
    `// <region-lib: ${names.join(' ')}>`,
    '// Copied from lib/region.mjs by `npm run sync:region`. Edit the lib, not this block.',
    parts.join('\n\n'),
    '// </region-lib>',
  ].join('\n');
}

export function syncCode(code) {
  return code.replace(BLOCK, (_, names) => regionBlock(names.trim().split(/\s+/)));
}

/** @returns {string[]} names of nodes whose code changed */
export function syncWorkflow(wf) {
  const changed = [];
  for (const node of wf.nodes) {
    const code = node.parameters?.jsCode;
    if (typeof code !== 'string') continue;
    const next = syncCode(code);
    if (next !== code) {
      node.parameters.jsCode = next;
      changed.push(node.name);
    }
  }
  return changed;
}

function main(args) {
  const check = args.includes('--check');
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  let stale = 0;
  for (const file of listWorkflowFiles(join(root, 'workflows'))) {
    const wf = JSON.parse(readFileSync(file, 'utf8'));
    const changed = syncWorkflow(wf);
    if (!changed.length) continue;
    stale++;
    console.log(`${check ? 'stale' : 'updated'} ${basename(file)}: ${changed.join(', ')}`);
    if (!check) writeFileSync(file, JSON.stringify(wf, null, 2) + '\n');
  }
  if (!stale) console.log('all region-lib blocks are up to date');
  return check && stale ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
