import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { makeDemo, validTrip } from '../frontend/src/features/trips/trip-utils.js';
import { balanceTrip, guidePrompt, jsonBytes, compactItinerary, parseGuide, MAX_REQUEST_BYTES, finalizeTrip, normalizeRequest } from '../frontend/src/features/trips/tour-engine.js';
const request = normalizeRequest({ destination: 'Đà Nẵng', days: 3, people: 2, budget: 8000000, transport: 'Ô tô', interests: ['Thiên nhiên'] });
const wf = JSON.parse(await readFile(new URL('../workflows/AI Tourism v3.json', import.meta.url), 'utf8'));
const get = prefix => wf.nodes.find(n => n.name.startsWith(prefix));
const run = (prefix, data, state = {}) => new Function('$json', '$', '$input', get(prefix).parameters.jsCode)(data, name => ({first: () => ({json: state[name]})}), {})[0].json;

test('14-day Vietnamese tours exceeding the old byte limit fit compact guide context', () => {
  const trip = makeDemo({...request, days: 14});
  trip.itinerary.days.forEach(d => d.activities.forEach(a => a.description = 'đ'.repeat(500)));
  const body = {mode: 'edit', question: 'Thêm thời gian nghỉ', request: trip.request, itinerary: trip.itinerary};
  assert.ok(jsonBytes(body) > 64000); assert.ok(jsonBytes(body) < MAX_REQUEST_BYTES);
  assert.equal(jsonBytes(body), Buffer.byteLength(JSON.stringify(body)));
  const base = guidePrompt(body);
  assert.ok(Buffer.byteLength(base.prompt) < 128 * 1024);
  const reply = parseGuide(JSON.stringify({answer: 'Giữ hoạt động', itinerary: compactItinerary(trip.itinerary)}), base);
  assert.equal(reply.proposal.itinerary.days[0].activities[0].description, 'đ'.repeat(500));
  assert.throws(() => guidePrompt({...body, unused: 'đ'.repeat(MAX_REQUEST_BYTES)}), /512 KiB/);
});

test('balancing removes costly experiences without inventing cheaper prices or mutating original', () => {
  const trip = makeDemo(request);
  trip.itinerary.days[0].activities[0].cost = 6000000;
  const snapshot = JSON.stringify(trip), result = balanceTrip(trip);
  assert.equal(result.status, 'proposal'); assert.ok(validTrip(result.proposal));
  assert.equal(result.proposal.budgetAudit.overBudget, false);
  assert.deepEqual(result.proposal.request, trip.request);
  assert.equal(result.proposal.emailSent, false); assert.equal(result.proposal.revision, 1);
  assert.equal(JSON.stringify(trip), snapshot);
  assert.ok(result.changes.some(c => c.originalName === trip.itinerary.days[0].activities[0].name));
  for (const c of result.changes) assert.equal(result.proposal.itinerary.days[c.day - 1].activities[c.index].cost, 0);
  assert.equal(result.proposal.budgetAudit.total, finalizeTrip(normalizeRequest(request), trip.itinerary).budgetAudit.total - result.saved);
});

test('fixed-cost shortfalls are explained without silently changing rates or reserve', () => {
  const trip = makeDemo({...request, budget: 500000});
  const result = balanceTrip(trip);
  assert.equal(result.status, 'not_feasible'); assert.ok(result.shortfall > 0); assert.equal(result.proposal, undefined);
  assert.equal(balanceTrip(makeDemo({...request, budget: 50000000})).status, 'within_budget');
});

test('v3 rejects legacy email actions before calling the model', () => {
  const data = run('02', { body: { ...request, action: 'email', email: 'test@example.com', sendEmail: true } });
  assert.equal(data.request.email, '');
  const validation = run('03', data);
  assert.equal(validation.valid, false);
  assert.equal(validation.code, 'EMAIL_HANDLED_BY_BACKEND');
  assert.equal(wf.nodes.some(node => node.type.includes('gmail')), false);
});
