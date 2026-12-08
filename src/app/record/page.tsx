'use client';
// Recording a trail. Everything stays on the phone while you walk (saved every few points in case
// the app closes); the server only hears about it once, after "Finish & save".
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGpsApi, useWakeLock, vibrate } from '@/components/gps';
import { useMap } from '@/components/useMap';
import { useUI } from '@/components/ui';
import { clearDraft, getDraft, newId, putTrail, saveDraft } from '@/lib/db';
import { fmtDist, fmtDur } from '@/lib/format';
import { acceptStep, autoTurns, cleanLine, makeHeading, makeSignalGuard, RECORD_MAX_ACC, makeKalman, pathLen, toLatLngs, TRAIL_V, TURN, type Fix } from '@/lib/geo';
import { addPin, compassFollows, ll, markEl, MeDot, removeLine, setLine, track, type GLMap } from '@/lib/map';
import { suggestTrailName } from '@/lib/geocode';
import { resizePhoto } from '@/lib/photos';
import { syncTrail } from '@/lib/sync';
import type { Draft, Mark, MarkType } from '@/lib/types';

type Rec = Omit<Draft, 'id'>;
const MARK_TYPES: MarkType[] = ['left', 'right', 'straight', 'landmark', 'dest'];

function MarkSheet({ close, onSave }: { close: () => void; onSave: (type: MarkType, note: string, photo: string | null) => void }) {
  const { toast } = useUI();
  const [type, setType] = useState<MarkType>('landmark');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  return (
    <>
      <h3>Mark this spot</h3>
      <div className="types">
        {MARK_TYPES.map(k => (
          <button key={k} aria-pressed={k === type} onClick={() => setType(k)}><svg><use href={'#' + TURN[k].ic} /></svg>{TURN[k].t}</button>
        ))}
      </div>
      <label className="flabel" htmlFor="mNote">Note (what to look for)</label>
      <textarea id="mNote" maxLength={200} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Third street after the mosque, blue gate on the corner" />
      <div className="photo">
        <label className="btn" htmlFor="mPhoto"><svg><use href="#i-camera" /></svg>{photo ? 'Change photo' : 'Add photo'}</label>
        <input type="file" id="mPhoto" accept="image/*" capture="environment" hidden onChange={async e => {
          const f = e.target.files?.[0];
          if (!f) return;
          try { setPhoto(await resizePhoto(f)); } catch { toast("Couldn't read that photo"); }
        }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img id="mPrev" src={photo} alt="Photo preview" />}
      </div>
      <div className="row">
        <button onClick={close}>Cancel</button>
        <button className="primary" data-y onClick={() => { onSave(type, note.trim(), photo); close(); }}>Save mark</button>
      </div>
    </>
  );
}

export default function Record() {
  const router = useRouter();
  const { subscribe, latest } = useGpsApi();
  const { toast, ask, askText, sheet } = useUI();
  const { ref: mapRef, m, failed } = useMap();
  const rotBtn = useRef<HTMLButtonElement>(null);

  // The recording itself: GPS adds to it many times a minute, so it lives in a ref. The screen
  // draws from `snap`, refreshed every second and after each action.
  const rec = useRef<Rec | null>(null);
  const speed = useRef(0);   // m/s, for the speed shown while recording
  const [snap, setSnap] = useState({ distance: 0, elapsed: 0, marks: 0, paused: false, points: 0, speed: 0 });
  const refresh = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    setSnap({ distance: pathLen(toLatLngs(r.points)), elapsed: r.elapsed + (r.paused ? 0 : (Date.now() - r.since) / 1000), marks: r.marks.length, paused: r.paused, points: r.points.length, speed: speed.current });
  }, []);
  // 'ok'; 'weak' (bad readings, not recorded); 'inside' (paused until you're back outside);
  // 'keep' (you said keep recording: rougher points are recorded until the signal is good again)
  const [signal, setSignal] = useState<'ok' | 'weak' | 'inside' | 'keep'>('ok');
  const guard = useRef(makeSignalGuard());
  const [naming, setNaming] = useState(false);
  const [ready, setReady] = useState(false);
  const pos = useRef<Fix | null>(null);
  const head = useRef<number | null>(null);
  const followMe = useRef(true);
  const up = useRef(true);
  const layers = useRef<{ map: GLMap; pins: { remove: () => void }[]; me: MeDot } | null>(null);
  const filters = useRef({ kf: makeKalman(), hd: makeHeading() });
  useWakeLock(true);

  // start fresh, or carry on with the unfinished recording
  useEffect(() => {
    getDraft().then(d => {
      rec.current = d && d.points?.length
        ? { ...d, paused: false, since: Date.now() }
        : { points: [], marks: [], start: Date.now(), elapsed: 0, paused: false, since: Date.now() };
      setReady(true);
      refresh();
      if (!d?.points?.length) toast('Recording. Walk your route.');
    });
  }, [toast, refresh]);

  const elapsed = () => { const r = rec.current!; return r.elapsed + (r.paused ? 0 : (Date.now() - r.since) / 1000); };

  const drawMarks = useCallback(() => {
    const lay = layers.current;
    if (!m || !lay || !rec.current) return;
    lay.pins.forEach(p => p.remove());
    lay.pins = rec.current.marks.map((mk, i) => addPin(m.gl, m.map, mk, markEl(mk, i + 1)));
  }, [m]);

  // map layers: set up once per map (not on every GPS reading), and removed when the screen closes
  useEffect(() => {
    if (!m || !ready || !rec.current) return;
    const { gl, map } = m;
    setLine(map, 'rec', cleanLine(toLatLngs(rec.current.points)).map(ll));
    const lay = { map, pins: [] as { remove: () => void }[], me: new MeDot(gl, map) };
    layers.current = lay;
    drawMarks();
    const f = latest();
    if (f) map.jumpTo({ center: ll(f), zoom: 18 });
    map.setPadding({ top: 70, bottom: 260, left: 0, right: 0 });   // keep your dot above the panel
    const onDrag = () => { followMe.current = false; };
    map.on('dragstart', onDrag);
    const offCompass = compassFollows(map, rotBtn.current);
    return () => {
      map.off('dragstart', onDrag); offCompass();
      lay.pins.forEach(p => p.remove()); lay.me.remove(); removeLine(map, 'rec');
      layers.current = null;
    };
  }, [m, ready, drawMarks, latest]);

  // every GPS fix
  useEffect(() => {
    if (!m || !ready) return;
    const { map } = m;
    return subscribe(raw => {
      const r = rec.current, lay = layers.current;
      if (!r || !lay) return;
      const sig = guard.current(raw.acc);
      setSignal(sig.inside ? 'inside' : sig.keep ? 'keep' : raw.acc > RECORD_MAX_ACC ? 'weak' : 'ok');   // only redraws when it changes
      if (raw.acc > 60) return;                       // too vague to use at all
      // back outside: start the smoothing afresh, so positions from inside don't pull the first new point
      if (sig.resumed) filters.current = { kf: makeKalman(), hd: makeHeading() };
      const f = filters.current.kf(raw);
      pos.current = f; head.current = filters.current.hd(f);
      speed.current = f.speed || 0;
      lay.me.set(f, head.current);
      if (followMe.current) track(map, { center: ll(f), head: head.current, up: up.current, tilt: 35 });
      if (r.paused || !sig.record) return;            // paused, or probably inside a building
      if (!acceptStep(r.points[r.points.length - 1], f, raw)) return;   // GPS wobble or a jump, not a real step
      r.points.push([+f.lat.toFixed(7), +f.lng.toFixed(7), f.t, Math.round(raw.acc)]);
      // redraw the cleaned line (GPS zig-zags removed, corners squared): a new point only comes every few metres
      setLine(map, 'rec', cleanLine(toLatLngs(r.points)).map(ll));
      if (r.points.length % 5 === 0) saveDraft(r);
    });
  }, [m, ready, subscribe]);

  // clock, and saving when the app is hidden or closed
  useEffect(() => {
    const t = setInterval(refresh, 1000);
    const save = () => { if (rec.current) saveDraft(rec.current); };
    const onHide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); };
  }, [refresh]);

  if (!ready) return <section className="mview rview"><div className="map" /></section>;

  const addMark = () => {
    const r = rec.current;
    if (!r) return;
    const p = pos.current || latest();
    if (!p) return toast('Waiting for GPS…');
    const spot = { lat: p.lat, lng: p.lng, t: Date.now() };
    sheet(close => <MarkSheet close={close} onSave={(type, note, photo) => {
      const mk: Mark = { ...spot, type };
      if (note) mk.note = note;
      if (photo) mk.photo = photo;
      r.marks.push(mk);
      drawMarks(); saveDraft(r); vibrate(60); toast(TURN[type].t + ' marked'); refresh();
    }} />);
  };

  const finish = async () => {
    const r = rec.current;
    if (!r) return;
    if (r.points.length < 3) return toast('Walk a little further first');
    // suggest where you ended up and the date: "To Ojota Bus Stop · 6 Dec 2026"
    const end = r.points[r.points.length - 1];
    setNaming(true);
    const suggested = await suggestTrailName(end[0], end[1], r.start);
    setNaming(false);
    const name = await askText('Name this trail', suggested, 'Save trail');
    if (name == null) return;
    const pts = toLatLngs(r.points);
    const id = newId();
    try {
      await putTrail({
        id, name, created: r.start, duration: elapsed(), distance: pathLen(pts), points: r.points,
        marks: autoTurns(pts, r.marks), v: TRAIL_V, upload: true,
      });
    } catch (e) { return toast((e as Error).message || "Couldn't save"); }
    await clearDraft();
    rec.current = null;
    vibrate([80, 60, 80]);
    toast(navigator.onLine ? 'Trail saved. Uploading…' : 'Trail saved. It uploads when you’re online.');
    syncTrail(id).then(() => toast('Trail uploaded and ready to share')).catch(() => { /* retried later; the trail shows why */ });
    router.replace(`/trail?id=${id}`);
  };

  const pauseToggle = () => {
    const r = rec.current;
    if (!r) return;
    if (r.paused) { r.paused = false; r.since = Date.now(); }
    else { r.elapsed = elapsed(); r.paused = true; }
    saveDraft(r); refresh();
  };
  const discard = async () => {
    if (snap.points > 3 && !(await ask('Discard this trail?', 'Everything recorded so far will be lost.', 'Discard', true))) return;
    rec.current = null; await clearDraft(); router.replace('/');
  };
  const km = snap.speed * 3.6;
  const [dv, du] = fmtDist(snap.distance).split(' ');
  return (
    <section className={'mview rview' + (snap.paused || signal === 'inside' ? ' paused' : '')} id="v-record" style={{ ['--mapb' as string]: '250px' }}>
      <div ref={mapRef} className="map" />
      {failed && <div className="nomap">This phone can&apos;t draw the map, but your trail is still being recorded.</div>}
      <button className="rbtn glass xbtn" aria-label="Discard this recording" onClick={discard}><svg><use href="#i-x" /></svg></button>
      <div className="timepill glass" role="status">
        <span className="tag"><i />{snap.paused ? 'Paused' : signal === 'inside' ? 'Paused, indoors' : 'Recording'}</span>
        <b>{fmtDur(snap.elapsed)}</b>
      </div>
      <div className="mbtns" style={{ top: 'calc(env(safe-area-inset-top) + 76px)' }}>
        <button ref={rotBtn} className="rbtn glass" aria-label="Turn the map with me, or north up" onClick={() => {
          up.current = !up.current; followMe.current = true;
          const p = pos.current || latest();
          if (m) track(m.map, { center: p ? ll(p) : undefined, head: head.current, up: up.current, tilt: 35 });
          toast(up.current ? 'Map turns with you' : 'North up');
        }}><svg><use href="#i-compass" /></svg></button>
        <button className="rbtn glass" aria-label="Centre on me" onClick={() => {
          followMe.current = true;
          const p = pos.current || latest();
          if (p && m) m.map.easeTo({ center: ll(p), zoom: 18, duration: 600 });
        }}><svg style={{ color: 'var(--blue)' }}><use href="#i-nav" /></svg></button>
      </div>
      <div className="rpanel">
        {(signal === 'inside' || signal === 'weak') && (
          <div className="wcard">
            <span className="wic"><svg><use href="#i-sat" /></svg></span>
            <div>
              {signal === 'inside'
                ? <><b>Weak GPS, paused</b><p>You may be inside a building. Recording starts again by itself outside.</p></>
                : <><b>Weak GPS signal</b><p>These points aren&apos;t precise enough to record yet.</p></>}
              <button onClick={() => { guard.current.keepRecording(); setSignal('keep'); toast('Recording with weak GPS. The line may be rougher here.'); }}>
                {signal === 'inside' ? 'I’m outside, keep recording' : 'Keep recording'}
              </button>
            </div>
          </div>
        )}
        {signal === 'keep' && <div className="wcard slim">Recording with weak GPS, so the line may be rougher here. Back to normal when the signal is good.</div>}
        <div className="rstats">
          <div><b>{dv}<small>{du}</small></b><span>Distance</span></div>
          <div><b>{km < 1 ? 0 : km.toFixed(km < 10 ? 1 : 0)}<small>km/h</small></b><span>Speed</span></div>
          <div><b>{snap.marks}</b><span>{snap.marks === 1 ? 'Mark' : 'Marks'}</span></div>
        </div>
        <div className="rbtns">
          <div className="rb"><button className="mark" aria-label="Mark this spot" onClick={addMark}><svg><use href="#i-flag" /></svg></button>Mark</div>
          <div className="rb"><button className="finish" aria-label="Finish and save" onClick={finish} disabled={naming}><i /></button>{naming ? 'Finding address…' : 'Finish'}</div>
          <div className="rb"><button className="pause" aria-label={snap.paused ? 'Resume' : 'Pause'} onClick={pauseToggle}><svg><use href={snap.paused ? '#i-play' : '#i-pause'} /></svg></button>{snap.paused ? 'Resume' : 'Pause'}</div>
        </div>
      </div>
    </section>
  );
}
