// Street address for a position (OpenStreetMap Nominatim, BigDataCloud as a backup).

export interface Place { spot?: string; street?: string; area?: string; lga?: string; city?: string; state?: string; post?: string; country?: string }

async function osm(lat: number, lng: number, signal?: AbortSignal): Promise<Place> {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=en`, { signal });
  if (!r.ok) throw new Error('osm');
  const d = await r.json();
  if (!d.address) throw new Error('osm');
  const a = d.address;
  return {
    spot: d.name && d.name !== a.road ? d.name : '', street: [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(' '),
    area: a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.village, lga: a.city_district || a.county || a.municipality,
    city: a.city || a.town || a.village || a.state_district, state: a.state, post: a.postcode, country: a.country,
  };
}

async function bdc(lat: number, lng: number, signal?: AbortSignal): Promise<Place> {
  const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`, { signal });
  const d = await r.json();
  const adm: { description?: string; name?: string }[] = d.localityInfo?.administrative || [];
  return { area: d.locality, lga: adm.find(x => /local government|lga/i.test(x.description || x.name || ''))?.name, city: d.city, state: d.principalSubdivision, post: d.postcode, country: d.countryName };
}

export async function lookupPlace(lat: number, lng: number, signal?: AbortSignal): Promise<Place | null> {
  try { return await osm(lat, lng, signal); } catch {
    if (signal?.aborted) return null;
    try { return await bdc(lat, lng, signal); } catch { return null; }
  }
}

// The short name of a place: "Ojota Bus Stop", "12 Adeola Street"…
export const placeTitle = (p: Place) => p.spot || p.street || p.area || p.city || '';

// A suggested trail name: where it ends, and the date. Gives up on the address after `wait` ms
// (no signal), so the name box never waits long.
export async function suggestTrailName(lat: number, lng: number, when: number, wait = 3000) {
  const date = new Date(when).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), wait);
  const place = await lookupPlace(lat, lng, ctrl.signal).catch(() => null);
  clearTimeout(timer);
  const title = place ? placeTitle(place) : '';
  return (title ? `To ${title} · ${date}` : `Trail · ${date}`).slice(0, 80);
}
