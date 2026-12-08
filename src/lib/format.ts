import type { Trail } from './types';

export const fmtDist = (m: number) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km');
export const fmtDur = (s: number) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
export const fmtMin = (s: number) => {
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
};

export function trailSummary(t: Trail) { // e.g. "2 turns · 1 mark · shared"
  const turns = t.marks.filter(m => m.type === 'left' || m.type === 'right').length;
  const notes = t.marks.filter(m => !m.auto && (m.note || m.photo || m.photoUrl || m.type === 'landmark')).length;
  const parts = [turns ? `${turns} turn${turns > 1 ? 's' : ''}` : 'no turns'];
  if (notes) parts.push(`${notes} mark${notes > 1 ? 's' : ''}`);
  if (t.sharedFrom) parts.push('sent to you');
  else if (t.remote && !t.remote.dirty) parts.push('uploaded');
  else if (t.upload || t.remote?.dirty) parts.push('waiting to upload');
  return parts.join(' · ');
}
