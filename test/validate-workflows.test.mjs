import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listWorkflowFiles, validateFile, validateWorkflow } from '../scripts/validate-workflows.mjs';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const workflowFiles = listWorkflowFiles(join(root, 'workflows'));

function minimalWorkflow() {
  return {
    name: 'fixture',
    active: false,
    pinData: {},
    nodes: [
      { id: 'a', name: 'Hook', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], parameters: { path: 'x' } },
      {
        id: 'b', name: 'Notify', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [200, 0],
        parameters: { text: "={{ $('Hook').item.json.body.msg }}" },
        credentials: { telegramApi: { name: 'Telegram bot' } },
        onError: 'continueErrorOutput',
      },
      { id: 'c', name: 'Note', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [0, -200], parameters: { content: '## doc' } },
    ],
    connections: { Hook: { main: [[{ node: 'Notify', type: 'main', index: 0 }]] } },
    settings: {},
  };
}

const expectError = (wf, pattern) => {
  const errors = validateWorkflow(wf);
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errors.join('\n')}`);
};

test('repository has workflows to validate', () => {
  assert.ok(workflowFiles.length >= 6, `found only ${workflowFiles.length} workflow files`);
});

for (const file of workflowFiles) {
  test(`${basename(file)} passes all checks`, () => {
    const { errors } = validateFile(file);
    assert.deepEqual(errors, []);
  });

  test(`${basename(file)} has a doc page with a Mermaid diagram`, () => {
    const doc = join(root, 'docs', basename(file, '.json') + '.md');
    assert.ok(existsSync(doc), `missing ${doc}`);
    assert.match(readFileSync(doc, 'utf8'), /```mermaid/);
  });
}

test('README links every workflow file', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  for (const file of workflowFiles) assert.ok(readme.includes(`workflows/${basename(file)}`), `README does not link ${basename(file)}`);
});

test('README links the region presets doc', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  assert.ok(readme.includes('docs/region-presets.md'));
  assert.ok(existsSync(join(root, 'docs', 'region-presets.md')));
});

test('minimal fixture is valid', () => {
  assert.deepEqual(validateWorkflow(minimalWorkflow()), []);
});

test('rejects missing top-level keys', () => {
  for (const key of ['name', 'nodes', 'connections']) {
    const wf = minimalWorkflow();
    delete wf[key];
    expectError(wf, new RegExp(`"${key}"`));
  }
});

test('rejects connections to a node that does not exist', () => {
  const wf = minimalWorkflow();
  wf.connections.Hook.main[0].push({ node: 'Ghost', type: 'main', index: 0 });
  expectError(wf, /"Ghost": target node does not exist/);
});

test('rejects connections from a node that does not exist', () => {
  const wf = minimalWorkflow();
  wf.connections.Renamed = { main: [[{ node: 'Notify', type: 'main', index: 0 }]] };
  expectError(wf, /source "Renamed" is not a node/);
});

test('rejects mismatched connection types', () => {
  const wf = minimalWorkflow();
  wf.connections.Hook.main[0][0].type = 'ai_tool';
  expectError(wf, /does not match "main"/);
});

test('rejects expressions that reference a missing node', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.text = "={{ $('Old Name').item.json.x }}";
  expectError(wf, /references missing node "Old Name"/);
});

test('rejects a literal "{{X}}" inside an expression (n8n closes the expression at the first "}}")', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.text = '={{ "a {{X}} b".replace("{{X}}", "y") }}';
  expectError(wf, /expression does not parse/);
});

test('flags the system-prompt bug from the first version of workflow 01', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.text =
    "={{ \"Write reasons in {{STAFF_LANGUAGE}}, at most 3.\".replace('{{STAFF_LANGUAGE}}', $('Hook').first().json.lang) }}";
  expectError(wf, /expression does not parse/);
});

test('accepts template-mode strings and object literals inside expressions', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.text = "=Write in {{ $('Hook').first().json.lang }}, max {{ 3 }} reasons.";
  wf.nodes[1].parameters.body = '={{ { "ok": false, "errors": $json.errors } }}';
  assert.deepEqual(validateWorkflow(wf), []);
});

test('rejects an unclosed expression', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.text = '={{ $json.a ';
  expectError(wf, /unclosed/);
});

test('rejects duplicate node names', () => {
  const wf = minimalWorkflow();
  wf.nodes.push({ id: 'd', name: 'Notify', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [400, 0], parameters: {} });
  expectError(wf, /duplicate node name/);
});

test('rejects nodes that are not connected', () => {
  const wf = minimalWorkflow();
  wf.nodes.push({ id: 'd', name: 'Orphan', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [400, 0], parameters: {} });
  expectError(wf, /"Orphan" is not connected/);
});

test('rejects embedded secrets', () => {
  const samples = {
    'Anthropic API key': 'sk-ant-' + 'api03-' + 'x'.repeat(40),
    'OpenAI API key': 'sk-' + 'proj-' + 'A1b2'.repeat(10),
    'Telegram bot token': '1234567890' + ':AA' + 'h'.repeat(33),
    'AWS access key ID': 'AKIA' + 'ABCDEFGHIJKLMNOP',
    'URL with embedded password': 'postgres://admin:' + 'hunter2' + '@db.internal:5432/app',
    'literal bearer token': 'Bearer ' + 'abcDEF123'.repeat(4),
  };
  for (const [label, value] of Object.entries(samples)) {
    const wf = minimalWorkflow();
    wf.nodes[1].parameters.headerValue = value;
    expectError(wf, new RegExp(label));
  }
});

test('rejects literal values in secret-like fields but allows expressions and placeholders', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].parameters.apiKey = 'not-a-placeholder-value';
  expectError(wf, /secret-like field/);

  for (const ok of ['={{ $json.key }}', 'REPLACE_WITH_API_KEY', '']) {
    const clean = minimalWorkflow();
    clean.nodes[1].parameters.apiKey = ok;
    assert.deepEqual(validateWorkflow(clean), [], `should accept ${JSON.stringify(ok)}`);
  }
});

test('rejects instance-specific credential ids', () => {
  const wf = minimalWorkflow();
  wf.nodes[1].credentials.telegramApi.id = 'Xk3pQ9vT2LmN8aBc';
  expectError(wf, /instance-specific id/);

  const placeholder = minimalWorkflow();
  placeholder.nodes[1].credentials.telegramApi.id = 'REPLACE_ME';
  assert.deepEqual(validateWorkflow(placeholder), []);
});

test('rejects pinned data and active exports', () => {
  const wf = minimalWorkflow();
  wf.pinData = { Hook: [{ json: { email: 'someone@example.com' } }] };
  wf.active = true;
  expectError(wf, /pinData/);
  expectError(wf, /"active"/);
});

test('requires a trigger, sticky notes and some error handling', () => {
  const wf = minimalWorkflow();
  wf.nodes[0].type = 'n8n-nodes-base.noOp';
  wf.nodes = wf.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote');
  delete wf.nodes[1].onError;
  expectError(wf, /no trigger node/);
  expectError(wf, /no sticky notes/);
  expectError(wf, /no error handling/);
});

test('reports invalid JSON instead of throwing', () => {
  const { errors } = validateFile(join(root, 'LICENSE'));
  assert.match(errors[0], /invalid JSON/);
});
