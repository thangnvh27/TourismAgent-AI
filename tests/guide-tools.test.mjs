import test from 'node:test';import assert from 'node:assert/strict';
import {guideQuestions,tripChanges,voicePreferences} from '../frontend/src/features/guide/guide-tools.js';
import {makeDemo} from '../frontend/src/features/trips/trip-utils.js';
const request={destination:'Đà Nẵng',days:3,people:2,budget:8000000,interests:['Ẩm thực'],transport:'Ô tô'};
test('guide questions adapt to day/mode and preview lists only actual changes',()=>{
  const t=makeDemo(request),p=structuredClone(t);p.request.people=4;p.itinerary.days[1].activities[0].name='Điểm khác';
  assert(guideQuestions(t,2).some(q=>q.question.includes('ngày 2')));
  assert(guideQuestions(t,2,true).some(q=>q.question.includes('Thay điểm ngày 2')));
  const changes=tripChanges(t,p);assert(changes.some(c=>c.includes('Số người: 2 → 4')));assert(changes.some(c=>c.includes('Điểm khác')));assert(!changes.some(c=>c.startsWith('Ngày 1')));
  assert.deepEqual(voicePreferences('null'),{rate:0.95,autoSpeak:true,voiceURI:''});assert.equal(voicePreferences('{"rate":100}').rate,0.95);
});
