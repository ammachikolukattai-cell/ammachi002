export function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance between two coordinates using the Haversine formula.
 * Returns raw distance in km (2 decimal places) and billed distance rounded up to next integer km (minimum 1 km).
 */
export function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371; // Earth's mean radius in km
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const rawKm = R * c;
  const roundedKm = Math.round(rawKm * 100) / 100;
  const billedKm = Math.max(1, Math.ceil(rawKm));
  return { rawKm: roundedKm, billedKm, method: 'haversine' };
}

/**
 * Calculates delivery distance using Google Maps Distance Matrix when an API key is configured,
 * otherwise falls back cleanly to Haversine formula.
 */
export async function calculateDeliveryDistance({ shopLat, shopLng, destLat, destLng, googleMapsApiKey }) {
  const sLat = Number(shopLat);
  const sLng = Number(shopLng);
  const dLat = Number(destLat);
  const dLng = Number(destLng);

  if (![sLat, sLng, dLat, dLng].every(Number.isFinite)) {
    throw new Error('Invalid coordinates provided for delivery distance calculation.');
  }

  if (googleMapsApiKey) {
    try {
      const origin = encodeURIComponent(`${sLat},${sLng}`);
      const destination = encodeURIComponent(`${dLat},${dLng}`);
      const key = encodeURIComponent(googleMapsApiKey);
      const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${origin}&destinations=${destination}&mode=driving&units=metric&key=${key}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (response.ok) {
        const data = await response.json();
        const elem = data?.rows?.[0]?.elements?.[0];
        if (elem?.status === 'OK' && typeof elem?.distance?.value === 'number') {
          const rawKm = Math.round((elem.distance.value / 1000) * 100) / 100;
          return {
            rawKm,
            billedKm: Math.max(1, Math.ceil(elem.distance.value / 1000)),
            method: 'google_maps',
          };
        }
      }
    } catch {
      // Fall back to Haversine if external Distance Matrix request fails
    }
  }

  return haversineDistanceKm(sLat, sLng, dLat, dLng);
}

/**
 * Curated Madurai locality coordinates for fast offline geocoding fallback when users type a neighborhood or pincode.
 */
const MADURAI_LOCALITIES = [
  { keywords: ['west masi', 'meenakshi', 'town hall', 'south masi', 'east masi', 'north masi', '625001'], lat: 9.9195, lng: 78.1193, label: 'Near Meenakshi Temple, Madurai' },
  { keywords: ['anna nagar', '625020'], lat: 9.9212, lng: 78.1485, label: 'Anna Nagar, Madurai' },
  { keywords: ['kk nagar', 'k.k. nagar', '625020'], lat: 9.9325, lng: 78.1462, label: 'KK Nagar, Madurai' },
  { keywords: ['tallakulam', 'goripalayam', 'bibikulam', '625002'], lat: 9.9389, lng: 78.1338, label: 'Tallakulam, Madurai' },
  { keywords: ['ss colony', 's.s. colony', 'bypass', '625016'], lat: 9.9261, lng: 78.0959, label: 'SS Colony, Madurai' },
  { keywords: ['arapalayam', '625016'], lat: 9.9317, lng: 78.1014, label: 'Arapalayam, Madurai' },
  { keywords: ['mattuthavani', 'uthandi', '625007'], lat: 9.9519, lng: 78.1558, label: 'Mattuthavani, Madurai' },
  { keywords: ['thirunagar', '625006'], lat: 9.8825, lng: 78.0598, label: 'Thirunagar, Madurai' },
  { keywords: ['simmakkal', 'madurai north', '625001'], lat: 9.9255, lng: 78.1204, label: 'Simmakkal, Madurai' },
  { keywords: ['koodal nagar', '625018'], lat: 9.9522, lng: 78.1036, label: 'Koodal Nagar, Madurai' },
  { keywords: ['pasumalai', '625004'], lat: 9.8981, lng: 78.0754, label: 'Pasumalai, Madurai' },
  { keywords: ['villapuram', '625012'], lat: 9.8942, lng: 78.1281, label: 'Villapuram, Madurai' },
  { keywords: ['tepakkulam', 'mariamman', '625009'], lat: 9.9142, lng: 78.1465, label: 'Teppakulam, Madurai' },
  { keywords: ['surya nagar', '625007'], lat: 9.9531, lng: 78.1381, label: 'Surya Nagar, Madurai' },
  { keywords: ['sellur', '625002'], lat: 9.9384, lng: 78.1172, label: 'Sellur, Madurai' },
  { keywords: ['narimedu', '625002'], lat: 9.9412, lng: 78.1292, label: 'Narimedu, Madurai' },
  { keywords: ['palanganatham', '625003'], lat: 9.9038, lng: 78.1052, label: 'Palanganatham, Madurai' },
  { keywords: ['alagar', '625002'], lat: 9.9565, lng: 78.1268, label: 'Alagar Kovil Road, Madurai' },
  { keywords: ['chokkikulam', '625002'], lat: 9.9348, lng: 78.1355, label: 'Chokkikulam, Madurai' },
  { keywords: ['mahaboopalayam', '625016'], lat: 9.9278, lng: 78.1072, label: 'Mahaboopalayam, Madurai' },
];

export async function geocodeAddress({ address, pincode, shopLat, shopLng, googleMapsApiKey }) {
  const combined = `${address || ''} ${pincode || ''}`.toLowerCase();

  // Check curated Madurai locality matches first for instant accuracy
  const matched = MADURAI_LOCALITIES.find((loc) =>
    loc.keywords.some((kw) => combined.includes(kw))
  );
  if (matched) {
    return { lat: matched.lat, lng: matched.lng, label: matched.label, method: 'locality_lookup' };
  }

  // Optional Google Maps Geocoding if key is supplied
  if (googleMapsApiKey && combined.trim().length >= 5) {
    try {
      const q = encodeURIComponent(`${address || ''} ${pincode || ''}, Madurai, Tamil Nadu, India`);
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${q}&key=${encodeURIComponent(googleMapsApiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const data = await res.json();
        const loc = data?.results?.[0]?.geometry?.location;
        if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
          return {
            lat: Number(loc.lat),
            lng: Number(loc.lng),
            label: data.results[0].formatted_address || address,
            method: 'google_geocode',
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback to deterministic pincode-offset near Madurai center so delivery quote always works
  const pinDigits = String(pincode || '').replace(/\D/g, '');
  if (pinDigits.length >= 6) {
    const suffix = Number.parseInt(pinDigits.slice(-2), 10) || 5;
    const latOffset = ((suffix % 9) - 4) * 0.008;
    const lngOffset = ((Math.floor(suffix / 9) % 9) - 4) * 0.008;
    return {
      lat: Number((Number(shopLat) + latOffset).toFixed(5)),
      lng: Number((Number(shopLng) + lngOffset).toFixed(5)),
      label: `Estimated area for ${pinDigits}`,
      method: 'pincode_estimate',
    };
  }

  return {
    lat: Number((Number(shopLat) + 0.018).toFixed(5)),
    lng: Number((Number(shopLng) - 0.012).toFixed(5)),
    label: 'Madurai delivery zone (estimated)',
    method: 'default_estimate',
  };
}
