// A small picture of a trail's own shape: the thing you recognise a route by.
import { useMemo } from 'react';
import type { Point } from '@/lib/types';

export function TrailThumb({ points, w = 148, h = 84, className }: { points: Point[]; w?: number; h?: number; className?: string }) {
  const shape = useMemo(() => {
    if (points.length < 2) return null;
    const step = Math.ceil(points.length / 80), lat0 = points[0][0] * Math.PI / 180;
    const xy = points.filter((_, i) => i % step === 0 || i === points.length - 1)
      .map(p => [p[1] * Math.cos(lat0), -p[0]] as const);
    const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = 12, s = Math.min((w - 2 * pad) / Math.max(x1 - x0, 1e-9), (h - 2 * pad) / Math.max(y1 - y0, 1e-9));
    const ox = (w - (x1 - x0) * s) / 2, oy = (h - (y1 - y0) * s) / 2;
    const P = xy.map(([x, y]) => [ox + (x - x0) * s, oy + (y - y0) * s]);
    return { d: 'M' + P.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L'), a: P[0], b: P[P.length - 1] };
  }, [points, w, h]);
  return (
    <svg className={'thumbmap ' + (className || '')} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={`M0 ${h * 0.64} L${w} ${h * 0.5}M${w * 0.3} 0 L${w * 0.36} ${h}M${w * 0.76} 0 L${w * 0.7} ${h}`} className="st" />
      {shape && <>
        <path d={shape.d} className="halo" /><path d={shape.d} className="ln" />
        <circle cx={shape.a[0]} cy={shape.a[1]} r="4.5" className="a" /><circle cx={shape.b[0]} cy={shape.b[1]} r="4.5" className="b" />
      </>}
    </svg>
  );
}
