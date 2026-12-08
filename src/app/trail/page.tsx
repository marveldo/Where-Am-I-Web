'use client';
// One trail: map, steps, follow, share link, GPX, rename, delete.
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Steps } from '@/components/Steps';
import { useMap } from '@/components/useMap';
import { useUI } from '@/components/ui';
import { getTrail, putTrail } from '@/lib/db';
import { fmtDist, fmtMin } from '@/lib/format';
import { buildSteps, refreshTurns, trailSpeed, turnCount } from '@/lib/geo';
import { gpxFile } from '@/lib/gpx';
import { addPin, fitTo, ll, markEl, setLine } from '@/lib/map';
import { CHANGED, deleteEverywhere, linkFor, markChanged, stopSharing, syncTrail } from '@/lib/sync';
import type { Trail } from '@/lib/types';
import { askCompass } from '@/lib/compass';
import { unlockVoice } from '@/lib/voice';

function download(file: File) {
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// the route on the map, framed in the part the panel doesn't cover
function TrailMap({ trail, padBottom }: { trail: Trail; padBottom: number }) {
  const { ref, m, failed } = useMap();
  useEffect(() => {
    if (!m) return;
    const { gl, map } = m;
    const { pts, steps } = buildSteps(trail, false);   // the cleaned line, and the steps along it
    const coords = pts.map(ll);
    setLine(map, 'trail', coords);
    let n = 0;
    const pins = steps.map(st => addPin(gl, map, st, markEl(st, st.type === 'start' || st.type === 'dest' ? 0 : ++n)));
    return () => { pins.forEach(p => p.remove()); };
  }, [m, trail]);
  useEffect(() => {
    if (!m) return;
    fitTo(m.gl, m.map, buildSteps(trail, false).pts.map(ll), { top: 90, bottom: padBottom + 30 });
  }, [m, trail, padBottom]);
  return <>
    <div ref={ref} className="map" />
    {failed && <div className="nomap">This phone can&apos;t draw the map. The steps below still guide you.</div>}
  </>;
}

function SyncPanel({ trail, onShare }: { trail: Trail; onShare: () => void }) {
  const { toast, ask } = useUI();
  const [busy, setBusy] = useState(false);
  if (trail.sharedFrom) {
    return <div className="sync ok"><span className="dot" /><div className="grow"><b>Sent to you</b><small>Saved on this phone, so you can follow it offline.</small></div></div>;
  }
  const r = trail.remote;
  if (!r && !trail.upload) return null;   // imported and never shared: stays on the phone
  const state = r?.error ? 'err' : !r || r.dirty || trail.upload ? 'wait' : 'ok';
  const retry = async () => {
    setBusy(true);
    try { await syncTrail(trail.id); toast('Uploaded'); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className={'sync ' + state}>
      <span className="dot" />
      <div className="grow">
        {state === 'ok' && <><b>Uploaded</b><small>Anyone with the link can follow it.</small></>}
        {state === 'wait' && <><b>Waiting to upload</b><small>It&apos;s saved on this phone. It uploads by itself when you&apos;re online.</small></>}
        {state === 'err' && <><b>Upload didn&apos;t finish</b><small>{r?.error}</small></>}
      </div>
      {state === 'ok' ? (
        <button className="danger" disabled={busy} onClick={async () => {
          if (!(await ask('Stop sharing?', 'The link will stop working. People who already opened it keep their saved copy.', 'Stop sharing', true))) return;
          setBusy(true);
          try { await stopSharing(trail.id); toast('Link turned off'); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
        }}>Stop sharing</button>
      ) : (
        <button disabled={busy} onClick={retry}>{busy ? 'Uploading…' : 'Try now'}</button>
      )}
      {state === 'ok' && <button onClick={onShare}>Share</button>}
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const router = useRouter();
  const { toast, ask, askText, sheet } = useUI();
  const [trail, setTrail] = useState<Trail | null | undefined>(undefined);
  const [sharing, setSharing] = useState(false);
  const [open, setOpen] = useState(false);
  const [padBottom, setPadBottom] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {   // frame the route above the panel, and keep the map credit visible
    const el = sheetRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setPadBottom(p => p || el.offsetHeight);   // frame once for the half-open panel, not on every drag
      el.parentElement?.style.setProperty('--mapb', el.offsetHeight + 'px');
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [trail]);

  const load = useCallback(async () => {
    const t = await getTrail(id).catch(() => undefined);
    if (t && refreshTurns(t)) await putTrail(t).catch(() => {});
    setTrail(t || null);
  }, [id]);
  useEffect(() => {
    load();
    const onChange = (e: Event) => { const d = (e as CustomEvent).detail; if (!d || d === id) load(); };
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [id, load]);

  const steps = useMemo(() => (trail ? buildSteps(trail, false).steps : []), [trail]);

  if (trail === undefined) return <div className="page center">Loading…</div>;
  if (trail === null) return <div className="page"><div className="wrap center"><h1>Trail not found</h1><button onClick={() => router.push('/trails')}><svg><use href="#i-back" /></svg>All trails</button></div></div>;

  const shareFile = async () => {
    const f = gpxFile(trail);
    const tryShare = async (file: File) => {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: trail.name, text: `Directions: ${trail.name}. Open in Where Am I → Trails → Import GPX.` }); return true; }
      return false;
    };
    try { if (await tryShare(f) || await tryShare(new File([f], f.name, { type: 'text/plain' }))) return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
    download(f); toast('Saved to Downloads. Attach it on WhatsApp.');
  };

  const share = async () => {
    setSharing(true);
    let url: string;
    try { url = await linkFor(trail.id); }
    catch (e) {
      setSharing(false);
      sheet(close => (
        <>
          <h3>Couldn&apos;t make a link</h3>
          <p>{(e as Error).message} You can send the trail as a GPX file instead.</p>
          <div className="row"><button onClick={close}>Cancel</button><button className="primary" onClick={() => { close(); shareFile(); }}>Send file</button></div>
        </>
      ));
      return;
    }
    setSharing(false);
    const sp = trailSpeed(trail);
    const text = `Directions: ${trail.name} (${fmtDist(trail.distance)}, about ${fmtMin(trail.distance / sp)} ${sp > 4 ? 'drive' : 'walk'}). Tap to follow it step by step:`;
    if (navigator.share) { try { await navigator.share({ title: trail.name, text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    sheet(close => (
      <>
        <h3>Link ready</h3>
        <p>Send this link to anyone. Tapping it opens the trail in Where Am I.</p>
        <div className="linkbox">{url}</div>
        <div className="row">
          <a className="btn" target="_blank" rel="noopener" href={'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url)}>WhatsApp</a>
          <button className="primary" data-c onClick={async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); close(); } catch { toast('Press and hold the link to copy it'); } }}>Copy link</button>
        </div>
      </>
    ));
  };

  const sp = trailSpeed(trail), photos = trail.marks.filter(m => m.photo || m.photoUrl).length;
  const when = new Date(trail.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const exportGpx = () => { download(gpxFile(trail)); toast('Saved to Downloads'); };
  return (
    <section className="mview tview">
      <TrailMap trail={trail} padBottom={padBottom} />
      <button className="rbtn glass xbtn" aria-label="Back to my trails" onClick={() => router.push('/trails')}><svg><use href="#i-back" /></svg></button>
      <button className="rbtn glass" style={{ position: 'absolute', zIndex: 5, right: 12, top: 'calc(env(safe-area-inset-top) + 12px)' }} aria-label="Share this trail" onClick={share} disabled={sharing}><svg><use href="#i-share" /></svg></button>
      {/* the panel's background sits on a box that doesn't scroll; only the see-through layer inside scrolls.
          (A scrolling box with a solid background over the map made Chrome skip drawing parts of the map.) */}
      <div className={'tsheet sheetbase' + (open ? ' open' : '')} ref={sheetRef}><div className="tscroll">
        <button className="grab" aria-label={open ? 'Show more map' : 'Show more details'} aria-expanded={open} onClick={() => setOpen(o => !o)}><span className="handle" /></button>
        <div className="inner">
          <div className="kicker">{trail.sharedFrom ? 'Sent to you' : trail.imported ? 'Imported' : 'Recorded'} {when}</div>
          <h1>{trail.name}</h1>
          <div className="chips">
            <span><svg><use href={sp > 4 ? '#i-car' : '#i-walk'} /></svg>{fmtMin(trail.distance / sp)}</span>
            <span><svg><use href="#i-trail" /></svg>{fmtDist(trail.distance)}</span>
            <span><svg><use href="#i-turns" /></svg>{turnCount(steps)} {turnCount(steps) === 1 ? 'turn' : 'turns'}</span>
            {photos > 0 && <span><svg><use href="#i-camera" /></svg>{photos} {photos === 1 ? 'photo' : 'photos'}</span>}
          </div>
          <div className="cta">
            <button className="primary" onClick={() => { unlockVoice(); void askCompass(); router.push(`/follow?id=${trail.id}`); }}><svg><use href="#i-right" /></svg>Start trail</button>
            <button className="ibtn" aria-label="Follow it back to the start" onClick={() => { unlockVoice(); void askCompass(); router.push(`/follow?id=${trail.id}&back=1`); }}><svg><use href="#i-swap" /></svg></button>
            <button className="ibtn" aria-label="See all steps" onClick={() => { setOpen(true); setTimeout(() => document.getElementById('steps')?.scrollIntoView({ behavior: 'smooth' }), 320); }}><svg><use href="#i-list" /></svg></button>
          </div>
          <SyncPanel trail={trail} onShare={share} />
          <h2 id="steps">Steps</h2>
          <Steps steps={steps} />
          <h2>More</h2>
          <div className="actlist">
            <button onClick={share} disabled={sharing}><svg><use href="#i-share" /></svg>{sharing ? 'Uploading…' : 'Share link'}</button>
            <button onClick={exportGpx}><svg><use href="#i-export" /></svg>Export GPX file</button>
            <button onClick={async () => {
              const n = await askText('Rename trail', trail.name);
              if (!n || n === trail.name) return;
              await markChanged(trail.id, t => { t.name = n; });
              toast('Renamed');
            }}><svg><use href="#i-flag" /></svg>Rename trail</button>
            <button className="danger" onClick={async () => {
              const shared = !!trail.remote;
              if (!(await ask('Delete this trail?', `“${trail.name}” will be removed from this phone.${shared ? ' Its share link will stop working too.' : ' Export it first if you might need it.'}`, 'Delete', true))) return;
              await deleteEverywhere(trail.id);
              toast('Trail deleted');
              router.push('/trails');
            }}><svg><use href="#i-x" /></svg>Delete trail</button>
          </div>
        </div>
      </div></div>
    </section>
  );
}

function WithId() {
  const id = useSearchParams().get('id') || '';
  return <Detail key={id} id={id} />;
}

export default function TrailPage() {
  return <Suspense fallback={<div className="page center">Loading…</div>}><WithId /></Suspense>;
}
