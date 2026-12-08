// GPX export and import.
//
// Fixes over the original app:
// - Tags are found by their local name, so files that write <gpx:trkpt> (a namespace prefix) import
//   instead of failing with "No route found".
// - The trail name comes only from <metadata>, <trk> or <rte>, never from a waypoint (an OsmAnd file
//   with no name used to be called after its first waypoint, e.g. "Mama Put").
// - Text before the XML declaration (a blank line, a byte-order mark) no longer breaks parsing.
// - GPS accuracy survives a round trip, and non-English letters stay in the file name.
// - A fingerprint lets the app spot a file that was already imported.
import { autoTurns, markTitle, pathLen, toLatLngs, TRAIL_V, TURN } from './geo';
import type { Mark, MarkType, Point, Trail } from './types';

const NS = 'https://whereami.app/gpx/1';
const xml = (s: unknown) => String(s ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const iso = (t?: number) => new Date(t || Date.now()).toISOString();

export function fileName(name: string) {
  const safe = name.normalize('NFC').replace(/[^\p{L}\p{N}\- ]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60);
  return (safe || 'trail') + '.gpx';
}

export function toGpx(t: Trail): string {
  const w = t.marks.map(m => {
    const ext = [m.auto ? '<wai:auto>1</wai:auto>' : '', m.label ? `<wai:label>${xml(m.label)}</wai:label>` : '', m.photo ? `<wai:photo>${m.photo}</wai:photo>` : ''].join('');
    return `  <wpt lat="${m.lat}" lon="${m.lng}"><time>${iso(m.t)}</time><name>${xml(markTitle(m))}</name>${m.note ? `<desc>${xml(m.note)}</desc>` : ''}<type>${xml(m.type)}</type>${ext ? `<extensions>${ext}</extensions>` : ''}</wpt>`;
  }).join('\n');
  const p = t.points.map(q => `   <trkpt lat="${q[0]}" lon="${q[1]}">${q[2] ? `<time>${iso(q[2])}</time>` : ''}${q[3] ? `<extensions><wai:acc>${q[3]}</wai:acc></extensions>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Where Am I" xmlns="http://www.topografix.com/GPX/1/1" xmlns:wai="${NS}">
 <metadata><name>${xml(t.name)}</name><time>${iso(t.created)}</time><extensions><wai:duration>${Math.round(t.duration || 0)}</wai:duration></extensions></metadata>
${w}
 <trk><name>${xml(t.name)}</name><trkseg>
${p}
 </trkseg></trk>
</gpx>
`;
}

export function gpxFile(t: Trail) {
  return new File([toGpx(t)], fileName(t.name), { type: 'application/gpx+xml' });
}

// ---- import -------------------------------------------------------------------

// Every element with this local name, whatever its prefix or namespace.
const all = (el: Document | Element, name: string) => Array.from(el.getElementsByTagNameNS('*', name));
// Direct children only, so a waypoint's <name> is never mistaken for the trail's.
const child = (el: Element | null | undefined, name: string) =>
  el ? Array.from(el.children).find(c => c.localName === name) || null : null;
const childText = (el: Element | null | undefined, name: string) => child(el, name)?.textContent?.trim() || '';
// Our own extensions (<wai:label> …), wherever they are inside `el`.
const ext = (el: Element, name: string) => all(el, name)[0]?.textContent?.trim() || '';

// Same number of points, same ends, same start and end times: the same recording.
export function fingerprint(points: Point[]) {
  const a = points[0], b = points[points.length - 1];
  return [points.length, a[0].toFixed(5), a[1].toFixed(5), b[0].toFixed(5), b[1].toFixed(5), Math.round((a[2] || 0) / 1000), Math.round((b[2] || 0) / 1000)].join(':');
}

export function parseGpx(text: string, fname: string): Omit<Trail, 'id'> {
  const start = text.indexOf('<');
  if (start < 0) throw new Error("This isn't a GPX file.");
  const doc = new DOMParser().parseFromString(text.slice(start), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'gpx')
    throw new Error("This isn't a valid GPX file. It may be damaged, or be another kind of file.");

  const readPoint = (p: Element): Point => {
    const t = Date.parse(childText(p, 'time'));
    const acc = parseFloat(ext(p, 'acc'));
    return [parseFloat(p.getAttribute('lat') || ''), parseFloat(p.getAttribute('lon') || ''), isNaN(t) ? 0 : t, isFinite(acc) ? Math.round(acc) : 0];
  };
  const valid = (p: Point) => isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

  let points = all(doc, 'trkpt').map(readPoint).filter(valid);
  if (points.length < 2) points = all(doc, 'rtept').map(readPoint).filter(valid);
  if (points.length < 2) throw new Error('No route found in this file. It needs a track (or route) with at least 2 points.');

  const known = Object.keys(TURN) as MarkType[];
  const marks: Mark[] = all(doc, 'wpt').map(w => {
    const type = childText(w, 'type') as MarkType, name = childText(w, 'name'), t = Date.parse(childText(w, 'time'));
    const m: Mark = {
      lat: parseFloat(w.getAttribute('lat') || ''), lng: parseFloat(w.getAttribute('lon') || ''), t: isNaN(t) ? 0 : t,
      type: known.includes(type) ? type : 'landmark',
    };
    const note = childText(w, 'desc') || childText(w, 'cmt');
    if (note) m.note = note;
    else if (!known.includes(type) && name) m.note = name;   // another app's waypoint: its name is the note
    const label = ext(w, 'label'); if (label) m.label = label;
    if (ext(w, 'auto')) m.auto = true;
    const photo = ext(w, 'photo'); if (photo.startsWith('data:image/')) m.photo = photo;
    return m;
  }).filter(m => isFinite(m.lat) && isFinite(m.lng));

  const meta = child(doc.documentElement, 'metadata');
  const trk = child(doc.documentElement, 'trk'), rte = child(doc.documentElement, 'rte');
  const name = (childText(meta, 'name') || childText(trk, 'name') || childText(rte, 'name') || fname.replace(/\.(gpx|xml|txt)$/i, '')).slice(0, 80);
  const created = Date.parse(childText(meta, 'time'));
  const duration = parseFloat(ext(meta || doc.documentElement, 'duration'));
  const firstT = points[0][2], lastT = points[points.length - 1][2];

  const latlngs = toLatLngs(points);
  return {
    name: name || 'Imported trail',
    created: !isNaN(created) ? created : firstT || Date.now(),
    duration: isFinite(duration) ? duration : firstT && lastT > firstT ? (lastT - firstT) / 1000 : 0,
    distance: pathLen(latlngs),
    points,
    // our own files carry their auto-found turns; for others, find the turns now
    marks: autoTurns(latlngs, marks),
    v: TRAIL_V,
    imported: true,
    fingerprint: fingerprint(points),
  };
}
