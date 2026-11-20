import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { hasCoordinates, mapsUrl } from './venue-details.js';

const tileUrl = import.meta.env.VITE_TRIP_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function DayMap({ day, venues }) {
  const viewport = useRef(null);
  const markers = useRef([]);
  const points = venues.filter(point => hasCoordinates(point.venue));

  useEffect(() => {
    if (!viewport.current) return;
    const map = L.map(viewport.current, { scrollWheelZoom: false });
    L.tileLayer(tileUrl, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    const groups = new Map();
    for (const point of points) {
      const { venue } = point;
      const key = venue.latitude + ',' + venue.longitude;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(point);
    }
    markers.current = [];
    const bounds = [];
    for (const group of groups.values()) {
      const { venue } = group[0];
      const coordinate = [venue.latitude, venue.longitude];
      const label = group.map(point => point.number).join(', ');
      const marker = L.marker(coordinate, {
        title: venue.name,
        alt: venue.name,
        icon: L.divIcon({ className: 'trip-map-marker', html: label, iconSize: [30, 30], iconAnchor: [15, 15] }),
      }).addTo(map);
      const content = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = venue.name;
      content.append(name, document.createElement('br'), document.createTextNode(venue.address));
      marker.bindPopup(content);
      group.forEach(point => { markers.current[point.number] = marker; });
      bounds.push(coordinate);
    }
    if (bounds.length === 1) map.setView(bounds[0], 16);
    else map.fitBounds(bounds, { padding: [25, 25], maxZoom: 16 });

    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(viewport.current);
    return () => {
      resize.disconnect();
      markers.current = [];
      map.remove();
    };
  }, [venues]);

  if (!points.length) {
    return <div className="trip-map-empty">Chưa có điểm dừng đối chiếu được tọa độ trong ngày này.</div>;
  }

  return (
    <section className="trip-map" aria-label={'Bản đồ ngày ' + day}>
      <header>
        <h4>Bản đồ ngày {day}</h4>
        <p>{points.length}/{venues.length} hoạt động có tọa độ</p>
      </header>
      <div ref={viewport} className="trip-map-viewport" aria-label={'Vị trí các điểm dừng ngày ' + day} />
      <ol className="trip-map-stops">
        {points.map(({ number, venue }) => (
          <li key={number}>
            <button type="button" onClick={() => markers.current[number]?.openPopup()}>
              <span>{number}</span> {venue.name}{venue.suggested && ' (gợi ý)'}
            </button>
            <a href={mapsUrl(venue)} target="_blank" rel="noopener noreferrer" aria-label={'Mở ' + venue.name + ' trong Google Maps'}>↗</a>
          </li>
        ))}
      </ol>
    </section>
  );
}
