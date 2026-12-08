'use client';
import { fmtDist } from '@/lib/format';
import { markTitle, TURN, type Step } from '@/lib/geo';
import { useUI } from './ui';

export const photoOf = (m: { photo?: string; photoUrl?: string }) => m.photo || m.photoUrl || '';

export function Steps({ steps }: { steps: Step[] }) {
  const { showPhoto } = useUI();
  let n = 0;
  return (
    <ol className="steps">
      {steps.map((s, i) => {
        const c = TURN[s.type]?.cls || (s.auto ? 'auto' : '');
        const lab = s.type === 'start' ? 'S' : s.type === 'dest' ? '★' : ++n;
        const src = photoOf(s);
        return (
          <li key={i}>
            <span className={'num ' + c}>{lab}</span>
            <span className="tx">
              <b>{markTitle(s)}</b>
              <small>{fmtDist(s.along)} from start{s.auto && s.type !== 'start' && s.type !== 'dest' ? ', found automatically' : ''}</small>
              {s.note && <small style={{ display: 'block', color: 'var(--ink)' }}>{s.note}</small>}
            </span>
            {src && (
              <button className="thumb" aria-label="View photo" onClick={() => showPhoto(src)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="thumb" src={src} alt="" />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
