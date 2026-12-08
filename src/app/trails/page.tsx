'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { TrailThumb } from '@/components/TrailThumb';
import { useUI } from '@/components/ui';
import { getAllTrails, newId, putTrail } from '@/lib/db';
import { fmtDist, fmtMin } from '@/lib/format';
import { trailSpeed } from '@/lib/geo';
import { fingerprint, parseGpx } from '@/lib/gpx';
import { CHANGED } from '@/lib/sync';
import type { Trail } from '@/lib/types';

// where this trail lives, in a few words
function trailStatus(t: Trail): { t: string; i: string; c: string } {
  if (t.sharedFrom) return { t: 'Sent to you', i: 'i-inbox', c: 'blue' };
  if (t.remote?.error) return { t: 'Upload failed', i: 'i-cloud', c: 'bad' };
  if (t.upload || t.remote?.dirty) return { t: 'Uploads when online', i: 'i-clock', c: '' };
  if (t.remote) return { t: 'Shared', i: 'i-cloud', c: 'ok' };
  return { t: 'On this phone', i: 'i-phone', c: '' };
}

export default function Trails() {
  const router = useRouter();
  const { toast, info } = useUI();
  const [list, setList] = useState<Trail[] | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => {
    getAllTrails().then(all => setList(all.sort((a, b) => b.created - a.created))).catch(e => { setList([]); toast(e.message); });
  }, [toast]);
  useEffect(() => {
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);

  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';   // so picking the same file again still works
    if (!f) return;
    if (f.size > 40e6) return info("Couldn't import", 'That file is too big (over 40 MB).');
    setImporting(true);
    try {
      const parsed = parseGpx(await f.text(), f.name);
      // already here? (imported before, or recorded on this phone and exported)
      const existing = (await getAllTrails()).find(t => t.points.length > 1 && fingerprint(t.points) === parsed.fingerprint);
      if (existing) { toast('Already in your trails'); router.push(`/trail?id=${existing.id}`); return; }
      const trail: Trail = { ...parsed, id: newId() };
      await putTrail(trail);
      toast('Trail imported');
      router.push(`/trail?id=${trail.id}`);
    } catch (er) {
      info("Couldn't import", (er as Error).message || 'Unknown error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="page"><div className="wrap">
      <h1>Your trails</h1>
      <p className="lead">Record the walk from the bus stop to the door once, then follow it turn by turn next time, or send someone a link.</p>
      <div className="row">
        <Link className="btn primary pill" href="/record"><span className="recdot" />Record a trail</Link>
        <label className="btn pill" htmlFor="importFile"><svg><use href="#i-import" /></svg>{importing ? 'Importing…' : 'Import GPX'}</label>
        <input type="file" id="importFile" hidden onChange={onImport} />
      </div>
      <div className="list">
        {list && !list.length && (
          <div className="empty"><svg><use href="#i-trail" /></svg><b className="et">No trails yet</b>
            Tap <b>Record a trail</b> at your starting point, or open a link or GPX file someone sent you.</div>
        )}
        {list?.map(t => {
          const st = trailStatus(t), sp = trailSpeed(t);
          return (
            <Link key={t.id} className="trail" href={`/trail?id=${t.id}`}>
              <TrailThumb points={t.points} w={92} h={72} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{t.name}</b>
                <small>{fmtDist(t.distance)}, {fmtMin(t.distance / sp)} {sp > 4 ? 'drive' : 'walk'}</small>
                <em className={'st ' + st.c}><svg><use href={'#' + st.i} /></svg>{st.t}, {new Date(t.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</em>
              </span>
              <svg className="chev"><use href="#i-chev" /></svg>
            </Link>
          );
        })}
      </div>
    </div></section>
  );
}
