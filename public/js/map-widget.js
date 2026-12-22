/* ==========================================================================
   Reusable Interactive Madurai Delivery Map & Route Visualizer (Offline-Safe)
   Maps lat/lng strictly around Ammachi Kitchen (9.94717, 78.12956)
   ========================================================================== */

export const MAP_BOUNDS = {
  minLat: 9.875,
  maxLat: 9.972,
  minLng: 78.055,
  maxLng: 78.175,
};

const LANDMARKS = [
  { name: 'Meenakshi Temple', lat: 9.9195, lng: 78.1193 },
  { name: 'Anna Nagar', lat: 9.9212, lng: 78.1485 },
  { name: 'KK Nagar', lat: 9.9325, lng: 78.1462 },
  { name: 'Tallakulam', lat: 9.9389, lng: 78.1338 },
  { name: 'Mattuthavani', lat: 9.9519, lng: 78.1558 },
  { name: 'SS Colony', lat: 9.9261, lng: 78.0959 },
  { name: 'Koodal Nagar', lat: 9.9522, lng: 78.1036 },
  { name: 'Teppakulam', lat: 9.9142, lng: 78.1465 },
  { name: 'Thirunagar', lat: 9.8825, lng: 78.0598 },
  { name: 'Villapuram', lat: 9.8942, lng: 78.1281 },
];

const W = 640;
const H = 400;

export function latLngToXY(lat, lng) {
  const x = ((Number(lng) - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * W;
  const y = ((MAP_BOUNDS.maxLat - Number(lat)) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * H;
  return {
    x: Math.max(18, Math.min(W - 18, x)),
    y: Math.max(18, Math.min(H - 18, y)),
  };
}

export function xyToLatLng(x, y) {
  const clampedX = Math.max(0, Math.min(W, x));
  const clampedY = Math.max(0, Math.min(H, y));
  const lng = MAP_BOUNDS.minLng + (clampedX / W) * (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng);
  const lat = MAP_BOUNDS.maxLat - (clampedY / H) * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat);
  return {
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
  };
}

function buildGridSvg() {
  const lines = [];
  for (let gx = 80; gx < W; gx += 80) {
    lines.push(`<line x1="${gx}" y1="0" x2="${gx}" y2="${H}" stroke="#e4ddd2" stroke-width="1" />`);
  }
  for (let gy = 80; gy < H; gy += 80) {
    lines.push(`<line x1="0" y1="${gy}" x2="${W}" y2="${gy}" stroke="#e4ddd2" stroke-width="1" />`);
  }
  // Subtle stylized Vaigai river curve across Madurai
  lines.push(
    `<path d="M 0 182 Q 160 155, 310 198 T 640 232" fill="none" stroke="#c8dce6" stroke-width="14" stroke-linecap="round" opacity="0.85" />`
  );
  // Subtle arterial ring roads
  lines.push(
    `<path d="M 110 400 Q 250 220, 420 110 T 640 80" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.85" />`,
    `<path d="M 0 265 Q 240 250, 480 265 T 640 290" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.85" />`
  );
  return lines.join('');
}

export function renderMaduraiMapSvg({ shopLat = 9.94717, shopLng = 78.12956, destLat = null, destLng = null, riderLat = null, riderLng = null, interactive = false }) {
  const shop = latLngToXY(shopLat, shopLng);
  const dest = destLat !== null && destLng !== null && Number.isFinite(Number(destLat)) && Number.isFinite(Number(destLng))
    ? latLngToXY(destLat, destLng)
    : null;
  const rider = riderLat !== null && riderLng !== null && Number.isFinite(Number(riderLat)) && Number.isFinite(Number(riderLng))
    ? latLngToXY(riderLat, riderLng)
    : null;

  const landmarksHtml = LANDMARKS.map((lm) => {
    const pt = latLngToXY(lm.lat, lm.lng);
    return `
      <g pointer-events="none">
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="2.6" fill="#9c9186" />
        <text x="${(pt.x + 6).toFixed(1)}" y="${(pt.y + 3).toFixed(1)}" font-size="10.5" fill="#6b6158" font-family="Plus Jakarta Sans, sans-serif">${lm.name}</text>
      </g>`;
  }).join('');

  const routeLine = dest
    ? `<line x1="${shop.x.toFixed(1)}" y1="${shop.y.toFixed(1)}" x2="${dest.x.toFixed(1)}" y2="${dest.y.toFixed(1)}" stroke="#4a141d" stroke-width="2.5" stroke-dasharray="6 5" opacity="0.78" />`
    : '';

  const riderPin = rider
    ? `<g>
         <circle cx="${rider.x.toFixed(1)}" cy="${rider.y.toFixed(1)}" r="12" fill="#1b6b42" opacity="0.18" />
         <circle cx="${rider.x.toFixed(1)}" cy="${rider.y.toFixed(1)}" r="7.5" fill="#1b6b42" stroke="#fff" stroke-width="2" />
         <rect x="${(rider.x - 24).toFixed(1)}" y="${(rider.y - 28).toFixed(1)}" width="48" height="17" rx="4" fill="#1b6b42" />
         <text x="${rider.x.toFixed(1)}" y="${(rider.y - 16).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" font-family="Plus Jakarta Sans, sans-serif">Rider</text>
       </g>`
    : '';

  const destPin = dest
    ? `<g>
         <circle cx="${dest.x.toFixed(1)}" cy="${dest.y.toFixed(1)}" r="9" fill="#4a141d" stroke="#fff" stroke-width="2.5" />
         <rect x="${(dest.x - 32).toFixed(1)}" y="${(dest.y - 30).toFixed(1)}" width="64" height="18" rx="4" fill="#4a141d" />
         <text x="${dest.x.toFixed(1)}" y="${(dest.y - 17).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff" font-family="Plus Jakarta Sans, sans-serif">Delivery</text>
       </g>`
    : '';

  const shopPin = `
    <g>
      <circle cx="${shop.x.toFixed(1)}" cy="${shop.y.toFixed(1)}" r="8" fill="#8c6522" stroke="#fff" stroke-width="2.5" />
      <rect x="${(shop.x - 38).toFixed(1)}" y="${(shop.y + 11).toFixed(1)}" width="76" height="18" rx="4" fill="#1e1b1a" />
      <text x="${shop.x.toFixed(1)}" y="${(shop.y + 23.5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#fff" font-family="Plus Jakarta Sans, sans-serif">Our Kitchen</text>
    </g>`;

  return `
    <svg class="map-picker-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${interactive ? 'Click map to place delivery pin' : 'Madurai delivery route map'}">
      <rect width="${W}" height="${H}" fill="#f4f0e8" />
      ${buildGridSvg()}
      ${landmarksHtml}
      ${routeLine}
      ${shopPin}
      ${destPin}
      ${riderPin}
    </svg>`;
}

export function bindMapClick(container, onPick) {
  container.addEventListener('click', (e) => {
    const svg = container.querySelector('svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    onPick(xyToLatLng(x, y));
  });
}
