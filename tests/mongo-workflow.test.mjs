import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeDemo } from '../frontend/src/features/trips/trip-utils.js';
import { normalizeRequest } from '../frontend/src/features/trips/tour-engine.js';

const workflow = JSON.parse(await readFile(new URL('../workflows/Vietjourney MongoDB - nang cap.json', import.meta.url), 'utf8'));
const node = prefix => workflow.nodes.find(node => node.name.startsWith(prefix));
const run = (prefix, data, lookup = {}) => new Function('$json', '$', node(prefix).parameters.jsCode)
  (data, name => ({ first: () => ({ json: lookup[name] }) }))[0].json;
const request = normalizeRequest({ destination: 'Khánh Hòa', days: 2, people: 2, budget: 8000000, transport: 'Ô tô' });

test('keeps two webhook entry points and all published nodes are connected', () => {
  const edges = new Map(workflow.nodes.map(node => [node.name, new Set()]));
  for (const [from, outputs] of Object.entries(workflow.connections)) {
    assert(edges.has(from));
    for (const group of Object.values(outputs)) for (const branch of group) for (const edge of branch || []) {
      assert(edges.has(edge.node), edge.node);
      edges.get(from).add(edge.node);
      edges.get(edge.node).add(from);
    }
  }
  assert([...edges].every(([, peers]) => peers.size > 0));
  assert.equal(node('01 ·').parameters.path, 'generate-trip-v3');
  assert.equal(node('24 ·').parameters.path, 'virtual-guide-v3');
  assert.equal(workflow.settings.executionTimeout, 105);
  assert(workflow.nodes.every(node => !node.credentials));
});

test('rejects inadequate budgets and old email actions before calling the model', () => {
  const validate = body => run('03 ·', run('02 ·', { body }));
  assert.equal(validate({}).code, 'INVALID_INPUT');
  assert.equal(validate({ ...request, budget: 500000 }).code, 'BUDGET_INSUFFICIENT');
  assert.equal(validate({ ...request, budget: 500000 }).status, 422);
  assert.equal(validate({ action: 'email' }).code, 'EMAIL_HANDLED_BY_BACKEND');
  assert.equal(validate(request).valid, true);
});

test('tries another AI response once and validates the repaired itinerary', () => {
  let data = run('03 ·', run('02 ·', { body: request }));
  data = run('08 ·', run('06 ·', data));
  const state = { [node('08 ·').name]: data };
  const failed = run('11 ·', { text: '{"title":' }, state);
  assert.equal(failed.retry, true);
  assert.equal(failed.code, 'AI_OUTPUT_TRUNCATED');
  assert.equal(run('11 ·', { error: { message: 'internal error' } }, state).code, 'AI_PROVIDER_ERROR');
  assert.equal(run('11 ·', { error: 'internal error' }, state).retry, undefined);
  assert.equal(run('11 ·', { text: '{' }, { [node('08 ·').name]: { ...data, startedAt: 0 } }).retry, undefined);
  assert.match(run('37 ·', {}, state).prompt, /Mỗi ngày chỉ cần 3 hoạt động/);
  assert.equal(run('39 ·', { text: 'bad-json' }, state).retry, undefined);
  const candidate = run('39 ·', { text: JSON.stringify(makeDemo(request).itinerary) }, state);
  assert(candidate.valid);
  const response = run('22 ·', run('16 ·', run('15 ·', run('14 ·', candidate))));
  assert.equal(response.itinerary.days.length, 2);
  assert.equal(response.request.destination, 'Khánh Hòa');
  assert.equal(response.request.email, undefined);
});

test('guide keeps structured answers and edit proposals and hides upstream errors', () => {
  const itinerary = makeDemo(request).itinerary;
  const guide = mode => run('25 ·', { body: { mode, request, itinerary, question: 'Thay đổi ngân sách' } });
  const state = mode => ({ [node('25 ·').name]: guide(mode) });
  assert.equal(run('31 ·', { text: '{"answer":"Chào bạn."}' }, state('ask')).answer, 'Chào bạn.');
  const failure = run('31 ·', { error: 'private upstream response' }, state('ask'));
  assert.equal(failure.code, 'AI_PROVIDER_ERROR');
  assert(!JSON.stringify(failure).includes('private upstream response'));
  const result = run('31 ·', { text: JSON.stringify({ answer: 'Đã tính lại', itinerary, requestPatch: { budget: 8500000 } }) }, state('edit'));
  assert.equal(result.proposal.request.budget, 8500000);
});
