'use client';
// One GPS watch for the whole app. Screens either read the latest fix or subscribe to every fix.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Fix } from '@/lib/geo';

// Two parts, so a screen only redraws for what it uses:
// - the API (subscribe / latest / restart) never changes. Record and Follow use only this and get
//   each reading through subscribe(), so they don't redraw on every reading.
// - the latest reading and error change with every reading. Only the Here screen needs them.
interface GpsApi {
  subscribe: (fn: (f: Fix) => void) => () => void;
  restart: () => void;
  latest: () => Fix | null;
}
// perm: what the browser says about location for this site ('prompt': it will ask; 'denied': blocked, it won't ask again)
export type Perm = 'granted' | 'prompt' | 'denied' | 'unknown';
interface GpsState { fix: Fix | null; error: string | null; perm: Perm }
const ApiCtx = createContext<GpsApi | null>(null);
const StateCtx = createContext<GpsState>({ fix: null, error: null, perm: 'unknown' });
export const useGpsApi = () => useContext(ApiCtx)!;
export const useGps = () => ({ ...useContext(ApiCtx)!, ...useContext(StateCtx) });

const MESSAGES: Record<number, string> = {
  1: 'Location is blocked for this site.',
  2: 'Position unavailable. Turn on Location / GPS on your phone.',
  3: 'Timed out. Move near a window or outdoors.',
};

export function GpsProvider({ children }: { children: ReactNode }) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [perm, setPerm] = useState<Perm>('unknown');
  const listeners = useRef(new Set<(f: Fix) => void>());
  const last = useRef<Fix | null>(null);
  const watch = useRef<number | null>(null);

  const start = useCallback(() => {
    const fail = (msg: string) => queueMicrotask(() => setError(msg));
    if (!('geolocation' in navigator)) return fail('This browser does not support location.');
    const h = location.hostname;
    if (location.protocol !== 'https:' && h !== 'localhost' && h !== '127.0.0.1')
      return fail('Your phone blocks location for pages that are not https://. Open the https:// link instead.');
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = navigator.geolocation.watchPosition(pos => {
      const c = pos.coords;
      const f: Fix = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, alt: c.altitude, speed: c.speed, heading: c.heading, t: pos.timestamp || Date.now() };
      last.current = f;
      setFix(f);
      setError(null);
      listeners.current.forEach(fn => { try { fn(f); } catch (e) { console.error(e); } });
    }, err => {
      if (last.current && err.code === 3) return;
      setError(MESSAGES[err.code] || 'Something went wrong.');
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  }, []);

  // follow the browser's location setting: when someone allows it in the browser's settings, start straight away
  useEffect(() => {
    let st: PermissionStatus | null = null;
    const onChange = () => { if (!st) return; setPerm(st.state as Perm); if (st.state === 'granted' && !last.current) start(); };
    navigator.permissions?.query({ name: 'geolocation' }).then(s => { st = s; onChange(); s.addEventListener('change', onChange); }).catch(() => {});
    return () => st?.removeEventListener('change', onChange);
  }, [start]);

  useEffect(() => {
    start();
    const onVisible = () => { if (!document.hidden && (watch.current == null || !last.current)) start(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
      watch.current = null;
    };
  }, [start]);

  const subscribe = useCallback((fn: (f: Fix) => void) => {
    listeners.current.add(fn);
    return () => { listeners.current.delete(fn); };
  }, []);

  // subscribe, latest and restart never change: screens that react to GPS should depend on those
  // (not on `fix`, which changes with every reading).
  const latest = useCallback(() => last.current, []);
  const api = useMemo(() => ({ subscribe, restart: start, latest }), [subscribe, start, latest]);
  const state = useMemo(() => ({ fix, error, perm }), [fix, error, perm]);
  return (
    <ApiCtx.Provider value={api}>
      <StateCtx.Provider value={state}>{children}</StateCtx.Provider>
    </ApiCtx.Provider>
  );
}

// Keep the screen on while recording or following.
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const get = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed now */ } };
    get();
    const onVisible = () => { if (!document.hidden) get(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); lock?.release().catch(() => {}); };
  }, [active]);
}

export const vibrate = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch { /* not supported */ } };
