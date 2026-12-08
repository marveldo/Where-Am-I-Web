'use client';
import { useEffect, useState } from 'react';
import { createMap, mapSupported, type GL, type GLMap } from '@/lib/map';

// A MapLibre map, created once its element is on screen. `ref` is a callback ref, so a <div> that
// appears later (after a loading placeholder) still gets its map. `failed`: this phone can't draw
// the map (no WebGL 2); the screen keeps working without it.
export function useMap() {
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [state, setState] = useState<{ gl: GL; map: GLMap } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!el) return;
    if (!mapSupported()) { queueMicrotask(() => setFailed(true)); return; }
    let alive = true, map: GLMap | null = null;
    createMap(el).then(r => {
      if (!alive) { r.map.remove(); return; }
      map = r.map; setState(r);
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; map?.remove(); setState(null); };
  }, [el]);
  return { ref, m: state, failed };
}
