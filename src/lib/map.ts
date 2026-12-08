// The map: MapLibre GL draws vector tiles on the phone (smooth zoom, real rotation and tilt).
// MapLibre only runs in the browser, so it is loaded on demand.
//
// WHERE THE MAP COMES FROM: one setting. By default OpenFreeMap's free public tiles (OpenStreetMap
// data, no key). To move (another host, or your own Nigeria-only PMTiles file on cheap storage),
// set NEXT_PUBLIC_MAP_STYLE / NEXT_PUBLIC_MAP_STYLE_DARK to the new style URLs. Nothing else changes.
import type * as ML from 'maplibre-gl';
import type { Mark } from './types';
import { TURN } from './geo';
import { isDark, onThemeChange } from './theme';

export type GL = typeof ML;
export type GLMap = ML.Map;
export type LngLat = [number, number];   // MapLibre order: [longitude, latitude]

export const MAP_STYLE = {
  light: process.env.NEXT_PUBLIC_MAP_STYLE || 'https://tiles.openfreemap.org/styles/positron',
  dark: process.env.NEXT_PUBLIC_MAP_STYLE_DARK || 'https://tiles.openfreemap.org/styles/dark',
};

// Our colours, laid over the host's style (layers it doesn't have are simply skipped).
const PALETTE = {
  light: { land: '#eef0f2', resid: '#eaedf0', park: '#d6ebcf', water: '#bcd6f2', building: '#e1e5ea', buildingLine: '#d6dbe2', minor: '#ffffff', path: '#f7f8fa', road: '#ffffff', casing: '#d8dde5', label: '#2b3140', roadLabel: '#5b6472', waterLabel: '#3d6aa8', halo: '#ffffff', route: '#0a5cff', routeHalo: '#ffffff' },
  dark: { land: '#121826', resid: '#141b29', park: '#16301f', water: '#0e2340', building: '#1a2234', buildingLine: '#212b40', minor: '#232d43', path: '#1b2335', road: '#2d3853', casing: '#0c111c', label: '#aab3c5', roadLabel: '#8a94a8', waterLabel: '#6f9bd8', halo: '#121826', route: '#4c8dff', routeHalo: '#0b1020' },
};
export const routeColor = () => PALETTE[isDark() ? 'dark' : 'light'].route;

let loading: Promise<GL> | null = null;
export function loadGL(): Promise<GL> {
  return (loading ??= import('maplibre-gl').then(m => {
    const gl = ((m as unknown as { default?: GL }).default ?? m) as GL;
    gl.setWorkerUrl('/maplibre-gl-worker.mjs');   // served from our own site, see scripts/copy-maplibre-worker.mjs
    return gl;
  }));
}

// The map needs WebGL 2 (phones from roughly the last 6-7 years). Without it the screens still work, minus the map.
export function mapSupported(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

type Style = ML.StyleSpecification;
type Layer = Style['layers'][number] & { paint?: Record<string, unknown> };

function themed(style: Style, dark: boolean): Style {
  const P = PALETTE[dark ? 'dark' : 'light'];
  const set = (l: Layer, k: string, v: unknown) => { l.paint = { ...(l.paint || {}), [k]: v }; };
  for (const l of style.layers as Layer[]) {
    const id = l.id;
    if (l.type === 'background') set(l, 'background-color', P.land);
    else if (l.type === 'fill' && id === 'water') set(l, 'fill-color', P.water);
    else if (l.type === 'line' && id === 'waterway') set(l, 'line-color', P.water);
    else if (l.type === 'fill' && /park|wood|grass/.test(id)) { set(l, 'fill-color', P.park); delete l.paint!['fill-pattern']; }   // flat green, not a texture image
    else if (l.type === 'fill' && id === 'landuse_residential') set(l, 'fill-color', P.resid);
    else if (l.type === 'fill' && id === 'building') { set(l, 'fill-color', P.building); set(l, 'fill-outline-color', P.buildingLine); }
    else if (l.type === 'line' && /^(tunnel_)?highway_(major|motorway).*casing/.test(id)) set(l, 'line-color', P.casing);
    else if (l.type === 'line' && /^(tunnel_)?highway_(major|motorway).*inner/.test(id)) set(l, 'line-color', P.road);
    else if (l.type === 'line' && id === 'highway_minor') set(l, 'line-color', P.minor);
    else if (l.type === 'line' && id === 'highway_path') set(l, 'line-color', P.path);
    else if (l.type === 'symbol' && l.paint && 'text-color' in l.paint) {
      set(l, 'text-color', /highway|road/.test(id) ? P.roadLabel : /water/.test(id) ? P.waterLabel : P.label);
      set(l, 'text-halo-color', P.halo);
    }
  }
  return style;
}

// With no connection and nothing saved yet: a plain background, so your route and pins still show.
const blankStyle = (dark: boolean): Style => ({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': PALETTE[dark ? 'dark' : 'light'].land } }] });

async function getStyle(dark: boolean): Promise<{ style: Style; blank: boolean }> {
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 7000);
    const res = await fetch(dark ? MAP_STYLE.dark : MAP_STYLE.light, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(String(res.status));
    return { style: themed(await res.json(), dark), blank: false };
  } catch {
    return { style: blankStyle(dark), blank: true };
  }
}

// The map credit (OpenFreeMap, OpenMapTiles, OpenStreetMap) must be shown, but OpenStreetMap's
// attribution guidelines let it fold away after 5 seconds or the first interaction, as long as it
// was fully visible first. It folds into the ⓘ button, which shows it again when tapped.
function creditFolds(map: GLMap, el: HTMLElement) {
  const box = () => el.querySelector('.maplibregl-ctrl-attrib');
  box()?.classList.add('maplibregl-compact', 'maplibregl-compact-show');   // fully visible to start with
  const fold = () => { box()?.classList.remove('maplibregl-compact-show'); map.off('dragstart', fold); };
  const t = setTimeout(fold, 5000);
  map.on('dragstart', fold);
  map.once('remove', () => clearTimeout(t));
}

// Our own layers and sources start with "wa-", so they survive a style swap.
const OURS = 'wa-';

export async function createMap(el: HTMLElement): Promise<{ gl: GL; map: GLMap }> {
  const gl = await loadGL();
  const dark = isDark();
  const { style, blank } = await getStyle(dark);
  const map = new gl.Map({
    container: el, style, center: [3.3792, 6.5244], zoom: 16, maxZoom: 20, maxPitch: 60,
    attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 0,
  });
  map.touchZoomRotate.disableRotation();   // rotation is the compass button's job, not an accidental twist
  (el as HTMLElement & { glmap?: GLMap }).glmap = map;   // for automated tests and debugging in the browser console
  await new Promise<void>(r => (map.loaded() ? r() : map.once('load', () => r())));
  creditFolds(map, el);
  // swap in another style (dark/light, or the real map after starting offline), keeping our route, pins and lines
  let shown = { dark, blank };
  const swap = async () => {
    const want = isDark();
    if (want === shown.dark && !shown.blank) return;
    const got = await getStyle(want);
    if (got.blank && !shown.blank && want === shown.dark) return;
    const from = PALETTE[shown.dark ? 'dark' : 'light'], to = PALETTE[want ? 'dark' : 'light'];
    shown = { dark: want, blank: got.blank };
    map.setStyle(got.style, {
      transformStyle: (prev, next) => ({
        ...next,
        sources: { ...next.sources, ...Object.fromEntries(Object.entries(prev?.sources || {}).filter(([k]) => k.startsWith(OURS))) },
        layers: [...next.layers, ...(prev?.layers || []).filter(l => l.id.startsWith(OURS)).map(l => {
          const paint: Record<string, unknown> = { ...(l as Layer).paint };   // our lines take the new theme's colours
          if (paint['line-color'] === from.route) paint['line-color'] = to.route;
          if (paint['line-color'] === from.routeHalo) paint['line-color'] = to.routeHalo;
          return { ...l, paint } as typeof l;
        })],
      }),
    });
  };
  const offTheme = onThemeChange(swap);
  const online = () => { if (shown.blank) swap(); };
  window.addEventListener('online', online);
  map.once('remove', () => { offTheme(); window.removeEventListener('online', online); });
  return { gl, map };
}

// ---- drawing ----

const lineWidth = (w: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, w * 0.4, 16, w, 19, w * 1.9] as unknown as number;

// A route line with a light edge (a glow at night). `dash`: the dotted "head this way" line.
export function setLine(map: GLMap, name: string, coords: LngLat[], o: { width?: number; color?: string; dash?: boolean; opacity?: number; halo?: boolean } = {}) {
  const id = OURS + name, dark = isDark(), P = PALETTE[dark ? 'dark' : 'light'];
  // fewer than 2 points isn't a line yet: draw nothing
  // The type comes from MapLibre: the GeoJSON namespace isn't visible under pnpm's strict installs.
  const data: Parameters<ML.GeoJSONSource['setData']>[0] = coords.length >= 2
    ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }
    : { type: 'FeatureCollection', features: [] };
  const src = map.getSource(id) as ML.GeoJSONSource | undefined;
  if (src) { src.setData(data); return; }
  const w = o.width ?? 7, color = o.color ?? P.route, op = o.opacity ?? 1;
  map.addSource(id, { type: 'geojson', data });
  const layout = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
  if (o.halo !== false && !o.dash) {
    if (dark) map.addLayer({ id: id + '-glow', type: 'line', source: id, layout, paint: { 'line-color': color, 'line-width': lineWidth(w + 12), 'line-opacity': 0.22 * op, 'line-blur': 6 } });
    map.addLayer({ id: id + '-halo', type: 'line', source: id, layout, paint: { 'line-color': P.routeHalo, 'line-width': lineWidth(w + 5), 'line-opacity': 0.95 * op } });
  }
  map.addLayer({ id, type: 'line', source: id, layout, paint: { 'line-color': color, 'line-width': lineWidth(w), 'line-opacity': op, ...(o.dash ? { 'line-dasharray': [0.6, 1.8] } : {}) } });
}
export function removeLine(map: GLMap, name: string) {
  const id = OURS + name;
  for (const l of [id, id + '-halo', id + '-glow']) if (map.getLayer(l)) map.removeLayer(l);
  if (map.getSource(id)) map.removeSource(id);
}

// A pin for a mark: S for the start, ★ for the destination, a number for each turn or landmark.
export function markEl(m: Mark, n: number): HTMLElement {
  const c = TURN[m.type]?.cls || (m.auto ? 'auto' : '');
  // MapLibre moves the outer box around (with its own CSS transform); the teardrop inside keeps its tilt
  const el = document.createElement('div');
  el.className = 'pin';
  el.innerHTML = `<div class="mk ${c}"><span>${m.type === 'start' ? 'S' : m.type === 'dest' ? '★' : String(n)}</span></div>`;
  return el;
}
export const addPin = (gl: GL, map: GLMap, at: { lat: number; lng: number }, el: HTMLElement) =>
  new gl.Marker({ element: el, anchor: 'bottom' }).setLngLat([at.lng, at.lat]).addTo(map);

// "You are here": a blue dot with a soft cone for the way you're facing. Glides between readings
// instead of jumping, and turns with the map (the cone stays true to the compass).
export class MeDot {
  private mk: ML.Marker;
  private el: HTMLElement;
  private from: LngLat | null = null;
  private to: LngLat | null = null;
  private start = 0;
  private raf = 0;
  private shown = false;
  constructor(gl: GL, private map: GLMap) {
    this.el = document.createElement('div');
    this.el.className = 'me2 nohead';
    this.el.innerHTML = '<i class="cone"></i><i class="pulse"></i><div class="me"></div>';
    this.mk = new gl.Marker({ element: this.el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([0, 0]);
  }
  set(p: { lat: number; lng: number }, head: number | null, glide = true) {
    const next: LngLat = [p.lng, p.lat];
    if (!this.shown) { this.mk.setLngLat(next).addTo(this.map); this.shown = true; this.to = next; }
    else if (!glide) { cancelAnimationFrame(this.raf); this.mk.setLngLat(next); this.to = next; }
    else {
      this.from = this.mk.getLngLat().toArray() as LngLat; this.to = next; this.start = performance.now();
      cancelAnimationFrame(this.raf);
      const step = (now: number) => {
        const k = Math.min(1, (now - this.start) / 900);
        this.mk.setLngLat([this.from![0] + (this.to![0] - this.from![0]) * k, this.from![1] + (this.to![1] - this.from![1]) * k]);
        if (k < 1) this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
    this.el.classList.toggle('nohead', head == null);
    if (head != null) this.mk.setRotation(head);
  }
  remove() { cancelAnimationFrame(this.raf); this.mk.remove(); }
}

// Follow the person: centre on them, and (with "turn map with me") point the way they face up the
// screen, tilted like sat-nav. Only real changes of direction turn the map; jitter would look shaky.
export function track(map: GLMap, o: { center?: LngLat; head: number | null; up: boolean; tilt?: number }) {
  const cur = map.getBearing(), want = o.up && o.head != null ? o.head : 0;
  const diff = Math.abs(((((want - cur) % 360) + 540) % 360) - 180);
  const bearing = diff > 20 || (!o.up && cur !== 0) ? want : cur;
  map.easeTo({ center: o.center ?? map.getCenter(), bearing, pitch: o.up ? (o.tilt ?? 0) : 0, duration: 900, easing: t => t, essential: true });
}

export function fitTo(gl: GL, map: GLMap, coords: LngLat[], pad: { top: number; bottom: number; left?: number; right?: number }, maxZoom = 18) {
  if (!coords.length) return;
  const b = coords.reduce((acc, c) => acc.extend(c), new gl.LngLatBounds(coords[0], coords[0]));
  map.fitBounds(b, { padding: { left: 40, right: 40, ...pad }, maxZoom, duration: 0 });
}

// keeps a compass button's needle pointing north as the map turns
export function compassFollows(map: GLMap, btn: HTMLElement | null) {
  const turn = () => { const s = btn?.querySelector<SVGElement>('svg'); if (s) s.style.transform = `rotate(${-map.getBearing()}deg)`; };
  map.on('rotate', turn); turn();
  return () => { map.off('rotate', turn); };
}

export const ll = (p: { lat: number; lng: number }): LngLat => [p.lng, p.lat];
