import test from 'node:test';
import assert from 'node:assert/strict';
import { activityVenue, hasCoordinates, mapsUrl } from '../frontend/src/features/trips/venue-details.js';

test('opens the exact map position for a checked activity and uses name search otherwise', () => {
  const venue = activityVenue('Huế', { category: 'activities', name: 'Tham quan Hoàng Cung Huế', location: 'Ngọ Môn, Huế' });
  assert.equal(venue.id, 'hue-1');
  assert(hasCoordinates(venue));
  assert.equal(new URL(mapsUrl(venue)).searchParams.get('query'), '16.468,107.576');
  assert.equal(venue.prices[0].amount, 200000);
  const unknown = activityVenue('Huế', { category: 'food', name: 'Quán chưa đối chiếu', location: 'Huế' });
  assert.equal(unknown, null);
  assert.equal(new URL(mapsUrl(unknown, 'Quán chưa đối chiếu, Huế')).searchParams.get('query'), 'Quán chưa đối chiếu, Huế');
});
