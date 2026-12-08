// Which way the phone is pointing (degrees clockwise from north), for the first "turn right" when
// you join a trail standing still. Once you're moving, the direction you move is used instead: it's
// more reliable than a compass next to cars and metal gates.
//
// Android Chrome gives it as `deviceorientationabsolute`; iPhones give `webkitCompassHeading` after
// asking permission, which must come from a tap (see askCompass on the Start trail button).

type Sample = { h: number; t: number };
type IOSOrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };
type PermissionAPI = { requestPermission?: () => Promise<'granted' | 'denied'> };

let samples: Sample[] = [];
let users = 0;
let stop: (() => void) | null = null;

const screenAngle = () => (typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : 0) || 0;

function onReading(e: Event) {
  const o = e as IOSOrientationEvent;
  let h: number | null = null;
  if (typeof o.webkitCompassHeading === 'number' && !isNaN(o.webkitCompassHeading)) {
    // iPhone: already clockwise from north; ignore readings it says are very rough
    if (o.webkitCompassAccuracy == null || o.webkitCompassAccuracy < 0 || o.webkitCompassAccuracy <= 30) h = o.webkitCompassHeading;
  } else if (o.alpha != null && (o.absolute || e.type === 'deviceorientationabsolute')) {
    h = 360 - o.alpha;   // alpha turns anticlockwise
  }
  if (h == null) return;
  const t = Date.now();
  samples.push({ h: (h + screenAngle() + 360) % 360, t });
  samples = samples.filter(s => t - s.t < 2000);
}

// Call from a tap (Start trail): on iPhones that's the only time the permission can be asked.
// Elsewhere it does nothing.
export async function askCompass(): Promise<void> {
  const API = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : null) as unknown as PermissionAPI | null;
  if (!API?.requestPermission) return;
  try { await API.requestPermission(); } catch { /* no compass: the app waits for you to move instead */ }
}

// Start listening; returns a function that stops. Safe to call where there's no compass.
export function listenCompass(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (users++ === 0) {
    const absolute = 'ondeviceorientationabsolute' in window;
    const type = absolute ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(type, onReading);
    stop = () => { window.removeEventListener(type, onReading); samples = []; };
  }
  return () => { if (--users === 0 && stop) { stop(); stop = null; } };
}

// The heading now, if there's a recent, steady reading (the phone held still enough to trust it).
export function compassNow(): number | null {
  const t = Date.now(), recent = samples.filter(s => t - s.t < 1500);
  if (recent.length < 3) return null;
  // average as unit vectors (so 359° and 1° average to 0°, not 180°)
  let x = 0, y = 0;
  for (const s of recent) { x += Math.sin(s.h * Math.PI / 180); y += Math.cos(s.h * Math.PI / 180); }
  const mean = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
  const spread = Math.max(...recent.map(s => Math.abs(((((s.h - mean) % 360) + 540) % 360) - 180)));
  return spread <= 20 ? mean : null;
}
