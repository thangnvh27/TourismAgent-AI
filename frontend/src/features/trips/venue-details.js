import catalog from '../../data/venue-details.json' with { type: 'json' };

function normalized(value) {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function activityVenue(destination, activity) {
  const venues = Object.hasOwn(catalog, destination) ? catalog[destination] : [];
  const compatible = venues.filter(venue =>
    venue.category === activity.category || activity.category === 'transport' && venue.category === 'activities');
  const stored = compatible.find(venue => venue.id === activity.venue?.id);
  if (stored) return { ...stored, suggested: activity.venue.suggested === true };
  const fetched = activity.venue;
  if (activity.category === 'food' && fetched?.priceType === 'delivery' && /^grab-[a-zA-Z0-9-]+$/.test(fetched.id)
      && /^https:\/\/food\.grab\.com\/vn\/(vi|en)\/restaurant\//.test(fetched.sourceUrl)) {
    const prices = Array.isArray(fetched.prices) ? fetched.prices.filter(price => price?.sourceUrl === fetched.sourceUrl) : [];
    return { ...fetched, prices, mapUrl: null, coordinateSourceUrl: null };
  }
  for (const field of [activity.location, activity.name]) {
    const text = ' ' + normalized(field) + ' ';
    const matches = compatible.map(venue => {
      const names = [venue.name, ...(venue.aliases || [])].map(normalized);
      return { venue, score: Math.max(0, ...names.filter(name => text.includes(' ' + name + ' ')).map(name => name.length)) };
    }).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
    if (matches.length) return matches[0].venue;
  }
  return null;
}

export function hasCoordinates(venue) {
  return Number.isFinite(venue?.latitude) && Number.isFinite(venue?.longitude)
    && Math.abs(venue.latitude) <= 90 && Math.abs(venue.longitude) <= 180;
}

export function mapsUrl(venue, fallback) {
  if (venue?.mapUrl) return venue.mapUrl;
  const query = hasCoordinates(venue) ? venue.latitude + ',' + venue.longitude : venue?.address
    ? venue.name + ', ' + venue.address : fallback;
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
}
