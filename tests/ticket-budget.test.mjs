import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeRequest,planBudget} from '../frontend/src/features/trips/tour-engine.js';import {makeDemo} from '../frontend/src/features/trips/trip-utils.js';
const request={destination:'Đà Nẵng',days:3,people:2,budget:15000000,transport:'Ô tô',pace:'Cân bằng',interests:[],costSettings:{arrivalPerPerson:1500000,activitiesPerPersonDay:150000}};
test('round-trip costs scale by people and ticket envelope never double-counts itemized tickets',()=>{
  const r=normalizeRequest(request),a=planBudget(r,0),b=planBudget(r,500000),c=planBudget(r,1200000);
  assert.equal(a.breakdown.arrival,3000000);assert.equal(a.breakdown.activities,900000);assert.equal(b.breakdown.activities,900000);assert.equal(b.activityBuffer,400000);assert.equal(c.breakdown.activities,1200000);assert.equal(c.activityBuffer,0);
  const old=normalizeRequest({...request,costSettings:{arrivalPerPerson:0}});assert.equal(planBudget(old).breakdown.activities,0);
});
