// Geometry, turn detection, GPS smoothing and route following (ported from the original app.js).
import type { Mark, MarkType, Point, Trail } from './types';

export interface LatLng { lat: number; lng: number; t?: number }
interface XY { x: number; y: number }

export const WALK = 1.3; // metres per second
const R = 6371000;
const rad = (x: number) => (x * Math.PI) / 180;
const deg = (x: number) => (x * 180) / Math.PI;

export const dist = (a: LatLng, b: LatLng) => {
  const dLa = rad(b.lat - a.lat), dLo = rad(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};
export const bearing = (a: LatLng, b: LatLng) => {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
};
export const pathLen = (pts: LatLng[]) => { let d = 0; for (let i = 1; i < pts.length; i++) d += dist(pts[i - 1], pts[i]); return d; };
export const toLatLngs = (points: Point[]): LatLng[] => points.map(p => ({ lat: p[0], lng: p[1], t: p[2] }));

// local flat projection (metres) around a reference point
const projector = (ref: LatLng) => {
  const kx = Math.cos(rad(ref.lat)) * 111320, ky = 110540;
  return (p: LatLng): XY => ({ x: (p.lng - ref.lng) * kx, y: (p.lat - ref.lat) * ky });
};

function simplify(pts: LatLng[], tol: number): number[] { // Ramer–Douglas–Peucker, returns indices
  if (pts.length < 3) return pts.map((_, i) => i);
  const P = projector(pts[0]), xy = pts.map(P), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let md = 0, mi = -1;
    const ax = xy[s].x, ay = xy[s].y, dx = xy[e].x - ax, dy = xy[e].y - ay, L = dx * dx + dy * dy;
    for (let i = s + 1; i < e; i++) {
      let t = L ? ((xy[i].x - ax) * dx + (xy[i].y - ay) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(xy[i].x - (ax + t * dx), xy[i].y - (ay + t * dy));
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
  }
  const out: number[] = [];
  keep.forEach((k, i) => { if (k) out.push(i); });
  return out;
}

export const TURN: Record<MarkType, { t: string; ic: string; cls?: string }> = {
  start: { t: 'Start here', ic: 'i-flag', cls: 'start' },
  left: { t: 'Turn left', ic: 'i-left' },
  right: { t: 'Turn right', ic: 'i-right' },
  straight: { t: 'Go straight', ic: 'i-up' },
  landmark: { t: 'Landmark', ic: 'i-eye' },
  dest: { t: 'Destination', ic: 'i-flag', cls: 'dest' },
};
export const markTitle = (m: Mark) => m.label || TURN[m.type]?.t || 'Mark';

export const TRAIL_V = 2; // bump when turn detection improves: older trails are re-processed when opened

function legPoint(xy: XY[], cum: number[], d: number): XY { // point on the walked path at a distance along it
  d = Math.max(0, Math.min(cum[cum.length - 1], d));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const seg = cum[i] - cum[i - 1] || 1, t = (d - cum[i - 1]) / seg;
  return { x: xy[i - 1].x + t * (xy[i].x - xy[i - 1].x), y: xy[i - 1].y + t * (xy[i].y - xy[i - 1].y) };
}
function intersect(p1: XY, p2: XY, p3: XY, p4: XY): XY | null {
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(d) < 1e-6) return null;
  const a = p1.x * p2.y - p1.y * p2.x, b = p3.x * p4.y - p3.y * p4.x;
  return { x: (a * (p3.x - p4.x) - (p1.x - p2.x) * b) / d, y: (a * (p3.y - p4.y) - (p1.y - p2.y) * b) / d };
}

// Finds turns from the walked path, places them on the corner, merges hand-made marks.
export function autoTurns(points: LatLng[], marks: Mark[]): Mark[] {
  type M = Mark & { _along?: number; _used?: boolean };
  const manual: M[] = marks.filter(m => !m.auto).map(m => ({ ...m }));
  const out: M[] = [...manual];
  if (points.length >= 3) {
    const ref = points[0], P = projector(ref), xy = points.map(P), cum = [0];
    for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
    const unP = (q: XY): LatLng => ({ lat: ref.lat + q.y / 110540, lng: ref.lng + q.x / (Math.cos(rad(ref.lat)) * 111320) });
    const route = makeRoute(points);
    manual.forEach(m => { m._along = route.project(m).along; });
    const idx = simplify(points, 7);
    for (let k = 1; k < idx.length - 1; k++) {
      const a = points[idx[k - 1]], b = points[idx[k]], c = points[idx[k + 1]];
      if (dist(a, b) < 10 || dist(b, c) < 10) continue;
      let ang = bearing(b, c) - bearing(a, b);
      ang = ((ang + 540) % 360) - 180;
      const A = Math.abs(ang);
      if (A < 40) continue;
      const dir: MarkType = ang < 0 ? 'left' : 'right';
      const label = A > 150 ? 'Make a U-turn' : (A < 60 ? 'Bear ' : A > 120 ? 'Sharp ' : 'Turn ') + dir;
      // the real corner is where the straight stretch before the turn meets the one after it
      const at = cum[idx[k]], here = xy[idx[k]];
      const corner = intersect(legPoint(xy, cum, at - 30), legPoint(xy, cum, at - 8), legPoint(xy, cum, at + 8), legPoint(xy, cum, at + 30));
      const cxy = corner && Math.hypot(corner.x - here.x, corner.y - here.y) < 20 ? corner : here;
      const cp = unP(cxy), cAlong = route.project(cp).along;
      // a turn you marked yourself just before (or after) this corner belongs to it: move it onto the corner
      const mine = manual.find(m => !m._used && (m.type === 'left' || m.type === 'right') && m._along! > cAlong - 40 && m._along! < cAlong + 15);
      if (mine) { mine._used = true; mine.lat = cp.lat; mine.lng = cp.lng; if (mine.type === dir && !mine.label) mine.label = label; continue; }
      const lm = manual.find(m => !m._used && m.type === 'landmark' && !m.label && dist(m, cp) < 18);
      if (lm) { lm._used = true; lm.type = dir; lm.label = label; continue; }
      out.push({ lat: cp.lat, lng: cp.lng, t: b.t || 0, type: dir, label, auto: true });
    }
  }
  out.forEach(m => { delete m._along; delete m._used; });
  const s = points[0], e = points[points.length - 1];
  if (!out.some(m => m.type === 'start')) out.push({ lat: s.lat, lng: s.lng, t: s.t || 0, type: 'start', auto: true });
  if (!out.some(m => m.type === 'dest')) out.push({ lat: e.lat, lng: e.lng, t: e.t || 0, type: 'dest', auto: true });
  return out;
}

export interface Fix { lat: number; lng: number; acc: number; alt: number | null; speed: number | null; heading: number | null; t: number }

// GPS smoothing: a small Kalman filter that trusts accurate fixes more than poor ones.
// `q` is how far you can plausibly move between readings. Walking that's small, so wobble is smoothed
// away; in a car it must grow with the speed, or the line trails tens of metres behind and cuts every
// corner. The speed is the phone's own (from the satellites), or worked out from the last readings.
export function makeKalman(q = 2.5) {
  let lat = 0, lng = 0, v = -1, ts = 0, spd = 0;
  const recent: Fix[] = [];   // the last ~5 s of readings, to work out a speed when the phone gives none
  return (f: Fix): Fix & { rawAcc: number } => {
    const acc = Math.max(f.acc || 10, 1);
    recent.push(f); while (recent.length > 2 && f.t - recent[1].t >= 5000) recent.shift();
    const o = recent[0], span = (f.t - o.t) / 1000;
    // without the phone's speed: how far you got in ~5 s, minus the wobble (accuracy), so standing still is 0
    const seen = f.speed != null && f.speed >= 0 ? f.speed
      : span >= 2 ? Math.min(60, Math.max(0, dist(o, f) - acc - (o.acc || 10)) / span) : 0;
    spd = spd * 0.6 + seen * 0.4;
    if (v < 0) { lat = f.lat; lng = f.lng; v = acc * acc; ts = f.t; }
    else {
      const dt = Math.max(0, (f.t - ts) / 1000), qq = Math.max(q, spd);
      ts = f.t; v += dt * qq * qq;
      const k = v / (v + acc * acc);
      lat += k * (f.lat - lat); lng += k * (f.lng - lng); v = (1 - k) * v;
    }
    // speed: the phone's, or the one worked out above when it gives none
    return { ...f, lat, lng, acc: Math.sqrt(v), rawAcc: f.acc, speed: f.speed != null && f.speed >= 0 ? f.speed : spd };
  };
}
// Should this reading be added to the recording? `f` is the smoothed reading, `raw` what the phone said.
// GPS wanders 5-15 m even when you stand still, so a new point needs a real move:
// - at least 6 m, or 80% of the reported accuracy if that's bigger (±15 m -> 12 m);
// - when the phone reports it isn't moving (speed under 0.5 m/s), a "move" within twice the
//   accuracy is drift;
// - no jump faster than you're actually moving (a GPS glitch). The limit follows the phone's speed,
//   so a car at 80 km/h records fine while a walker's position can't leap 40 m in a second. Phones
//   that don't report speed get a car-friendly 60 m/s limit; the line cleaning removes any spike left.
export function acceptStep(last: Point | undefined, f: Fix, raw: Fix): boolean {
  if (!last) return true;
  const d = dist({ lat: last[0], lng: last[1] }, f), dt = Math.max(1, (f.t - last[2]) / 1000);
  if (raw.speed != null && raw.speed < 0.5 && d < 2 * raw.acc) return false;
  if (d < Math.max(6, raw.acc * 0.8)) return false;
  const limit = raw.speed != null && raw.speed >= 0 ? Math.max(12, raw.speed * 1.5 + 8) : 60;
  if (d / dt > limit) return false;
  return true;
}
// How fast the recorder moved (m/s): used for the time left when following. Walking pace when unknown.
export const trailSpeed = (t: { distance: number; duration: number }) =>
  t.duration > 30 && t.distance > 50 ? Math.min(35, Math.max(0.8, t.distance / t.duration)) : WALK;

// Indoors. A phone can't tell it's in a building, but it can tell the effect: inside, GPS loses the
// satellites and falls back to Wi-Fi and cell towers, so accuracy drops from ±5-10 m to ±20-60 m and
// the position wanders. Outside it also drops for a while in narrow streets between tall buildings,
// covered markets, under trees or a flyover: exactly the confusing places worth recording. So:
// - readings worse than ±20 m aren't recorded;
// - only about 12 seconds of them in a row means you're probably inside: recording pauses (a short
//   covered stretch or alley doesn't pause anything);
// - it resumes by itself after 3 good readings in a row (±15 m or better);
// - you can overrule it: keepRecording() records readings up to ±50 m (rougher, but the street is
//   kept instead of a straight jump across the block) until the signal is good again.
export const RECORD_MAX_ACC = 20;
const KEEP_MAX_ACC = 50, RESUME_ACC = 15, PAUSE_AFTER = 12, RESUME_AFTER = 3;
export function makeSignalGuard() {
  let bad = 0, good = 0, inside = false, keep = false;
  const check = (acc: number) => {
    let resumed = false;
    if (acc > RECORD_MAX_ACC) {
      bad++; good = 0;
      if (bad >= PAUSE_AFTER && !keep) inside = true;
    } else {
      bad = 0;
      if (inside || keep) {
        good = acc <= RESUME_ACC ? good + 1 : 0;
        if (good >= RESUME_AFTER) { resumed = inside; inside = false; keep = false; good = 0; }   // good signal: back to normal
      }
    }
    const record = keep ? acc <= KEEP_MAX_ACC : !inside && acc <= RECORD_MAX_ACC;
    return { record, inside, keep, resumed };
  };
  // "Keep recording": you know you're outside, the phone is only guessing
  const keepRecording = () => { keep = true; inside = false; bad = 0; good = 0; };
  return Object.assign(check, { keepRecording });
}

// which way you're walking: compass from GPS when moving, else from your last few metres.
// Smoothed (each new direction counts for 35%), so one noisy reading doesn't swing the arrow.
export function makeHeading() {
  let last: LatLng | null = null, head: number | null = null;
  const blend = (h: number) => {
    if (head == null) return h;
    const d = ((((h - head) % 360) + 540) % 360) - 180;
    return (head + 0.35 * d + 360) % 360;
  };
  return (f: Fix) => {
    if (f.heading != null && !isNaN(f.heading) && (f.speed || 0) > 0.7) head = blend(f.heading);
    else if (last && dist(last, f) >= 4) head = blend(bearing(last, f));
    if (!last || dist(last, f) >= 4) last = { lat: f.lat, lng: f.lng };
    return head;
  };
}

// The line drawn for a trail: the recorded points cleaned up, so GPS noise doesn't make it zig-zag
// or cut across buildings. The recorded points themselves are kept as they are (GPX, server).
// 1. Drop spikes: a point that jumps out and straight back (GPS bouncing off a wall).
// 2. Smooth out the wobble between neighbouring points.
// 3. Straighten: keep only the points needed to stay within 5 m of that shape.
// 4. Corners: GPS rounds corners off, cutting across the block. Where the line turns sharply (45° or
//    more within about 20 m: a street corner, not a curving road), put the corner where the straight stretch before it meets the straight stretch after it
//    (the same way turns are placed on the corner).
export function cleanLine(points: LatLng[]): LatLng[] {
  if (points.length < 3) return points.map(p => ({ lat: p.lat, lng: p.lng }));
  // 1. spikes
  let pts = points.map(p => ({ lat: p.lat, lng: p.lng }));
  for (let pass = 0; pass < 2; pass++) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
      const ab = dist(a, b), bc = dist(b, c), ac = dist(a, c);
      const back = ab > 3 && bc > 3 && ab < 30 && bc < 30 && ac < 0.4 * Math.min(ab, bc);
      if (!back) out.push(b);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  if (pts.length < 3) return pts;
  // 2. smooth: each point averaged with its neighbours (weights 1-2-3-2-1), ends kept as recorded.
  //    This rounds corners a little, which step 4 puts right.
  if (pts.length >= 5) {
    const W = [1, 2, 3, 2, 1], src = pts;
    pts = src.map((p, i) => {
      if (i === 0 || i === src.length - 1) return p;
      let lat = 0, lng = 0, w = 0;
      for (let k = -2; k <= 2; k++) {
        const q = src[i + k];
        if (!q) continue;
        lat += q.lat * W[k + 2]; lng += q.lng * W[k + 2]; w += W[k + 2];
      }
      return { lat: lat / w, lng: lng / w };
    });
  }
  // 3. straighten
  const idx = simplify(pts, 5);
  // 4. corners, worked out on the smoothed path around each kept bend
  const ref = pts[0], P = projector(ref), xy = pts.map(P), cum = [0];
  for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
  const unP = (q: XY): LatLng => ({ lat: ref.lat + q.y / 110540, lng: ref.lng + q.x / (Math.cos(rad(ref.lat)) * 111320) });
  const line: LatLng[] = [pts[idx[0]]];
  for (let k = 1; k < idx.length - 1; k++) {
    const a = pts[idx[k - 1]], b = pts[idx[k]], c = pts[idx[k + 1]];
    const at = cum[idx[k]], here = xy[idx[k]];
    // a corner turns sharply over a short distance (a street corner: 70-90° within 20 m);
    // a curving road turns gently, so it keeps its shape instead of becoming an L
    const p1 = legPoint(xy, cum, at - 20), p2 = legPoint(xy, cum, at - 4), p3 = legPoint(xy, cum, at + 4), p4 = legPoint(xy, cum, at + 20);
    let local = Math.atan2(p4.x - p3.x, p4.y - p3.y) - Math.atan2(p2.x - p1.x, p2.y - p1.y);
    local = Math.abs(((local * 180 / Math.PI + 540) % 360) - 180);
    if (local >= 45 && dist(a, b) >= 10 && dist(b, c) >= 10) {
      const before = Math.min(30, (at - cum[idx[k - 1]]) * 0.9), after = Math.min(30, (cum[idx[k + 1]] - at) * 0.9);
      const corner = intersect(legPoint(xy, cum, at - before), legPoint(xy, cum, at - Math.min(8, before / 2)),
                               legPoint(xy, cum, at + Math.min(8, after / 2)), legPoint(xy, cum, at + after));
      line.push(corner && Math.hypot(corner.x - here.x, corner.y - here.y) < 20 ? unP(corner) : b);
    } else line.push(b);
  }
  line.push(pts[idx[idx.length - 1]]);
  return line;
}

// cumulative distances + projection of any point onto the route
export function makeRoute(points: LatLng[]) {
  const P = projector(points[0]), xy = points.map(P), cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y));
  const total = cum[cum.length - 1];
  function project(p: LatLng, near?: number | null) {
    const q = P(p);
    let best = { d: Infinity, along: 0 }, bestScore = Infinity;
    const scan = (lo: number, hi: number) => {
      for (let i = 0; i < xy.length - 1; i++) {
        if (cum[i + 1] < lo || cum[i] > hi) continue;
        const a = xy[i], b = xy[i + 1], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
        let t = L ? ((q.x - a.x) * dx + (q.y - a.y) * dy) / L : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy)), along = cum[i] + t * (cum[i + 1] - cum[i]);
        // where the trail runs both ways along one street, two stretches are equally close: keep to
        // the one you're on (a metre per 40 m along the trail, so it only decides near-ties)
        const score = d + (near != null ? Math.abs(along - near) / 40 : 0);
        if (score < bestScore) { bestScore = score; best = { d, along }; }
      }
    };
    if (near != null) { scan(near - 60, near + 400); if (best.d < 40) return best; best = { d: Infinity, along: 0 }; bestScore = Infinity; near = null; }
    scan(-1, Infinity);
    return best;
  }
  // the route from `along` metres to the end (what's still to walk)
  function rest(along: number): LatLng[] {
    if (along <= 0) return points;
    if (along >= total) return [points[points.length - 1]];
    let i = 1;
    while (i < cum.length - 1 && cum[i] <= along) i++;
    const t = (along - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), a = points[i - 1], b = points[i];
    return [{ lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) }, ...points.slice(i)];
  }
  // the point `along` metres in
  const pointAt = (along: number): LatLng => rest(Math.max(0, Math.min(total, along)))[0];
  // which way the trail goes at `along` (degrees from north), over about 20 m so a wobble doesn't count
  function dirAt(along: number): number | null {
    const a = pointAt(along - 10), b = pointAt(along + 10);
    return dist(a, b) < 2 ? null : bearing(a, b);
  }
  // Each separate stretch of the trail within `maxD` of p, nearest point of each, in trail order.
  // A trail that goes up a street and comes back down it passes you twice: two entries, going
  // opposite ways.
  function passes(p: LatLng, maxD: number): { d: number; along: number }[] {
    const q = P(p), hits: { d: number; along: number; dir: number }[] = [];
    for (let i = 0; i < xy.length - 1; i++) {
      const a = xy[i], b = xy[i + 1], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      if (!L) continue;
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L));
      const d = Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
      if (d <= maxD) hits.push({ d, along: cum[i] + t * (cum[i + 1] - cum[i]), dir: deg(Math.atan2(dx, dy)) });
    }
    hits.sort((x, y) => x.along - y.along);
    const out: { d: number; along: number }[] = [];
    let group: { d: number; along: number } | null = null, last: { along: number; dir: number } | null = null;
    for (const h of hits) {
      // the same stretch carries on while the hits follow each other along the trail, the same way
      // (a U-turn at the top of the street starts a new stretch even though it's right next to it)
      const turned = last != null && Math.abs(turnAngle(last.dir, h.dir)) > 120;
      if (!group || !last || h.along - last.along > Math.max(3 * maxD, 60) || turned) { group = { d: h.d, along: h.along }; out.push(group); }
      else if (h.d < group.d) { group.d = h.d; group.along = h.along; }
      last = h;
    }
    return out;
  }
  return { total, project, rest, dirAt, passes };
}

// How far `to` is clockwise from `from`, -180..180: positive means it's to your right.
export const turnAngle = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

// What to say to face the way the trail goes, from the way you're facing.
export function faceTheTrail(facing: number, trailDir: number): 'Go straight' | 'Turn right' | 'Turn left' | 'Turn around' {
  const a = turnAngle(facing, trailDir);
  if (Math.abs(a) < 30) return 'Go straight';
  if (Math.abs(a) > 150) return 'Turn around';
  return a > 0 ? 'Turn right' : 'Turn left';
}

export type Step = Mark & { along: number; reverseNote?: boolean };

export function buildSteps(trail: Trail, reversed: boolean) {
  let pts = cleanLine(toLatLngs(trail.points));
  let marks: (Mark & { reverseNote?: boolean })[] = trail.marks.map(m => ({ ...m }));
  if (reversed) {
    pts = pts.reverse();
    const swap: Partial<Record<MarkType, MarkType>> = { left: 'right', right: 'left', start: 'dest', dest: 'start' };
    marks = marks.map(m => {
      const n = { ...m, type: swap[m.type] || m.type };
      if (m.label) n.label = m.label.replace(/\b(left|right)\b/g, w => (w === 'left' ? 'right' : 'left'));
      if (m.note && (m.type === 'left' || m.type === 'right' || m.type === 'straight')) n.reverseNote = true;
      return n;
    });
  }
  const route = makeRoute(pts);
  const steps: Step[] = marks
    .map(m => ({ ...m, along: route.project(m).along }))
    .sort((a, b) => a.along - b.along || (a.type === 'start' ? -1 : 1));
  return { pts, route, steps };
}

// re-run turn detection on trails made with an older version
export function refreshTurns(trail: Trail): boolean {
  if (trail.v === TRAIL_V) return false;
  trail.marks = autoTurns(toLatLngs(trail.points), trail.marks);
  trail.v = TRAIL_V;
  return true;
}

export const turnCount = (marks: Mark[]) => marks.filter(m => m.type === 'left' || m.type === 'right').length;
