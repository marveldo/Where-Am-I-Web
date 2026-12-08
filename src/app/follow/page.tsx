'use client';
// Following a trail turn by turn (or backwards with ?back=1).
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useGpsApi, useWakeLock, vibrate } from '@/components/gps';
import { photoOf, Steps } from '@/components/Steps';
import { useMap } from '@/components/useMap';
import { useUI } from '@/components/ui';
import { getTrail } from '@/lib/db';
import { fmtDist, fmtMin } from '@/lib/format';
import { compassNow, listenCompass } from '@/lib/compass';
import { bearing, buildSteps, dist, faceTheTrail, makeHeading, makeKalman, markTitle, trailSpeed, turnAngle, TURN, type Fix, type LatLng, type Step } from '@/lib/geo';
import { addPin, compassFollows, fitTo, ll, markEl, MeDot, removeLine, setLine, track } from '@/lib/map';
import type { Trail } from '@/lib/types';
import { say, setVoiceOn, spokenDist, voiceOn, voiceSupported } from '@/lib/voice';

interface State {
  progress: number | null; first: number; off: number; offAlert: boolean; arrived: boolean; spokeStart: boolean;
  alerted: Set<Step>; nowAlerted: Set<Step>;
  // joining: near the trail but not on it yet (where you were when that started), and what's been said
  near: { at: LatLng; along: number } | null; spokeNear: boolean; nearWrong: boolean;
  // after joining: furthest point reached (and where), readings in a row going backwards, the warning,
  // and whether we joined without knowing which way you faced (then the stretch may be re-picked)
  maxAlong: number; maxAt: LatLng | null; back: number; wrongAlert: boolean; blind: boolean;
}
interface View {
  next: Step | null; then: Step | null; distTo: number | null; offText: string | null;
  left: number | null; eta: string; arrive: string; stepText: string; arrived: boolean; toStart: number | null;
  near: { d: number; t: string } | null; wrong: boolean;
}

function Follow({ trail, reversed }: { trail: Trail; reversed: boolean }) {
  const router = useRouter();
  const { subscribe, latest } = useGpsApi();
  const { toast, sheet, showPhoto } = useUI();
  const { ref: mapRef, m, failed } = useMap();
  const rotBtn = useRef<HTMLButtonElement>(null);

  const st = useRef<State>({
    progress: null, first: 0, off: 0, offAlert: false, arrived: false, spokeStart: false, alerted: new Set(), nowAlerted: new Set(),
    near: null, spokeNear: false, nearWrong: false, maxAlong: 0, maxAt: null, back: 0, wrongAlert: false, blind: false,
  });
  const [talk, setTalk] = useState(() => voiceSupported() && voiceOn());
  const followMe = useRef(true), up = useRef(true);
  const pos = useRef<Fix | null>(null), head = useRef<number | null>(null);
  const filters = useRef({ kf: makeKalman(4), hd: makeHeading() });
  const speed = useRef(0);   // how fast you're going now (m/s, smoothed): turn warnings come earlier in a car
  const [kmh, setKmh] = useState(0);
  const { pts, route, steps, turnSteps, pace } = useMemo(() => {
    const b = buildSteps(trail, reversed);
    return { ...b, turnSteps: b.steps.filter(x => x.type !== 'start'), pace: trailSpeed(trail) };   // time left at the recorder's pace
  }, [trail, reversed]);
  const [view, setView] = useState<View>({ next: turnSteps[0] || null, then: turnSteps[1] || null, distTo: null, offText: null, left: null, eta: '', arrive: '', stepText: '', arrived: false, toStart: null, near: null, wrong: false });
  useWakeLock(true);

  useEffect(() => {
    if (!m) return;
    const { gl, map } = m;
    // the route still to go (the part you've passed disappears), and a dotted line from you to it
    setLine(map, 'route', pts.map(ll));
    let n = 0;
    const pins = steps.map(s => ({ step: s, el: markEl(s, s.type === 'start' || s.type === 'dest' ? 0 : ++n), faded: false }));
    const markers = pins.map(p => addPin(gl, map, p.step, p.el));
    const me = new MeDot(gl, map);
    const drawRoute = (here: { lat: number; lng: number }, from: number | null, nearest: { lat: number; lng: number } | null) => {
      setLine(map, 'route', (from == null ? pts : route.rest(from)).map(ll));
      setLine(map, 'toroute', nearest && dist(here, nearest) > 8 ? [ll(here), ll(nearest)] : [], { width: 4, dash: true });
      // turns you've passed fade out
      for (const p of pins) {
        const faded = from != null && p.step.type !== 'dest' && p.step.along < from - 6;
        if (faded !== p.faded) { p.faded = faded; p.el.classList.toggle('passed', faded); }
      }
    };
    // the banner only redraws when what it shows has changed
    const show = (v: View) => setView(prev => (JSON.stringify(prev) === JSON.stringify(v) ? prev : v));
    const clock = (left: number) => new Date(Date.now() + (left / pace) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    map.setPadding({ top: 200, bottom: 120, left: 0, right: 0 });   // between the banner and the arrival bar
    fitTo(gl, map, pts.map(ll), { top: 40, bottom: 40 });
    const onDrag = () => { followMe.current = false; };
    map.on('dragstart', onDrag);
    const offCompass = compassFollows(map, rotBtn.current);
    const offReadings = listenCompass();
    // the compass needs a moment after opening; standing still, wait up to 2 s for it before
    // deciding which way you face (after that, carry on without it)
    const compassFrom = Date.now(), compassWarming = () => Date.now() - compassFrom < 2000;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const later = (raw: Fix) => { if (!retry) retry = setTimeout(() => { retry = null; if (st.current.progress == null) update(raw); }, 700); };

    const nextStep = () => {
      const s = st.current;
      if (s.progress == null) return turnSteps[0] || null;
      return steps.find(x => x.along > s.progress! - 6 && x.type !== 'start') || null;
    };
    // what the voice says for a step: "turn right", "look for the blue gate", "you'll reach the end"
    const phrase = (x: Step) => x.type === 'dest' ? 'you\'ll reach the end of the trail'
      : x.type === 'landmark' ? (x.note ? `look for ${x.note}` : 'look out for the landmark')
      : markTitle(x).toLowerCase() + (x.note ? `. ${x.note}` : '');
    // "..., then turn left" when the next step comes straight after (within 40 m)
    const thenPhrase = (x: Step) => {
      const i = steps.indexOf(x), after = steps[i + 1];
      return after && after.type !== 'dest' && after.along - x.along < 40 ? `, then ${markTitle(after).toLowerCase()}` : '';
    };
    const update = (raw: Fix) => {
      if (raw.acc > 60) return;
      const f = filters.current.kf(raw);
      speed.current = f.speed || 0;   // already smoothed by the filter
      setKmh(Math.round(speed.current * 3.6 / 2) * 2);   // in steps of 2, so it doesn't redraw on every wobble
      pos.current = f; head.current = filters.current.hd(f);
      me.set(f, head.current);
      const s = st.current;
      // zoomed in on foot; further out in a car so the next turn is on screen in time
      const fast = speed.current > 6, zoom = fast ? 16 : 18;
      if (followMe.current && s.progress != null && (map.getZoom() < zoom - 1 || (!fast && map.getZoom() < 17))) map.jumpTo({ center: ll(f), zoom });
      if (followMe.current) track(map, { center: ll(f), head: head.current, up: up.current, tilt: 45 });
      if (s.arrived) return;

      const pr = route.project(f, s.progress), d = pr.d, total = route.total;
      const near = Math.max(30, f.acc + 15), on = Math.max(15, f.acc);
      // which way you're facing: the way you're moving, or standing still on foot, a steady compass
      // (never in a car: the compass there points wherever the phone is mounted). null: don't know
      const facing = speed.current > 0.7 && head.current != null ? head.current : fast ? null : compassNow();
      // before reaching the trail: guide to the start
      if (s.progress == null && d > near) {
        s.near = null;
        drawRoute(f, null, pts[0]);
        if (!s.spokeStart) { s.spokeStart = true; say(`The start of the trail is ${spokenDist(dist(f, pts[0]))} away. Head to the green S.`); }
        show({ next: null, then: turnSteps[0] || null, distTo: null, offText: null, left: total, eta: fmtMin(total / pace), arrive: clock(total), stepText: '', arrived: false, toStart: dist(f, pts[0]), near: null, wrong: false });
        return;
      }
      let joinFacing = facing;
      // close to the trail but not on it: there may be a wall or a gutter in between, so only say
      // where it is. You join when you reach it, or when you're clearly walking along it (GPS between
      // tall buildings can sit 20 m to one side of the street you're on).
      if (s.progress == null && d > on) {
        const nearest = route.rest(pr.along)[0];
        if (!s.near) s.near = { at: { lat: f.lat, lng: f.lng }, along: pr.along };
        const moved = dist(s.near.at, f), dAlong = pr.along - s.near.along;
        let alongside = false;
        if (moved >= 25) {
          if (Math.abs(dAlong) <= 2 * moved && dAlong >= 0.6 * moved) { alongside = true; joinFacing = bearing(s.near.at, f); }
          else {
            if (Math.abs(dAlong) <= 2 * moved && dAlong <= -0.6 * moved && !s.nearWrong) { s.nearWrong = true; vibrate([300, 150, 300]); say(fast ? 'Wrong way. Turn around when you can.' : 'Wrong way. Turn around.', true); }
            s.near = { at: { lat: f.lat, lng: f.lng }, along: pr.along };
          }
        }
        if (!alongside) {
          const rel = facing == null ? null : turnAngle(facing, bearing(f, nearest));
          const side = rel == null ? null : Math.abs(rel) < 45 ? 'ahead' : Math.abs(rel) > 135 ? 'behind you' : rel > 0 ? 'right' : 'left';
          const spoken = side == null ? 'away' : side === 'right' || side === 'left' ? `to your ${side}` : side;
          const shown = side == null ? 'to the trail' : side === 'right' || side === 'left' ? `to the trail, on your ${side}` : side === 'ahead' ? 'to the trail, straight ahead' : 'to the trail, behind you';
          drawRoute(f, null, nearest);
          // (no need when it's just the start you were already told to head for)
          if (!s.spokeNear && !(s.spokeStart && pr.along < 5)) {
            if (side == null && !fast && compassWarming()) later(raw);
            else { s.spokeNear = true; say(`The trail is ${spokenDist(d)} ${spoken}.`); }
          }
          show({ next: null, then: turnSteps[0] || null, distTo: null, offText: null, left: total, eta: fmtMin(total / pace), arrive: clock(total), stepText: '', arrived: false, toStart: null, near: { d, t: shown }, wrong: false });
          return;
        }
      }
      if (s.progress == null && joinFacing == null && !fast && compassWarming()) { later(raw); return; }
      if (s.progress == null) {
        // where the trail passes you more than once (up a street and back down it), take the
        // stretch going your way; if we can't tell which way you face, the nearest, as before
        let along = pr.along, unsure = joinFacing == null;
        const dirOf = (a: number) => route.dirAt(a);
        if (joinFacing != null) {
          const ways = route.passes(f, Math.max(on, d + 5)).map(c => ({ ...c, off: Math.abs(turnAngle(joinFacing!, dirOf(c.along) ?? joinFacing!)) }));
          const best = ways.sort((a, b) => a.off - b.off)[0];
          if (ways.length > 1 && best) {
            if (best.off < 90) along = best.along;
            // coming at it from the side, both ways look the same: don't guess a turn
            unsure = best.off >= 45;
          }
        }
        s.progress = s.first = s.maxAlong = along; s.maxAt = { lat: f.lat, lng: f.lng }; s.blind = unsure; s.near = null;
        const first = steps.find(x => x.along > along - 6 && x.type !== 'start');
        const later = first && first.type !== 'dest' && first.along - along > 60 ? ` In ${spokenDist(first.along - along)}, ${phrase(first)}.` : '';
        const dir = dirOf(along), face = !unsure && joinFacing != null && dir != null ? faceTheTrail(joinFacing, dir) : null;
        if (face) { toast(face); say(`${face}.${later}`); }
        else say('Follow the blue line.' + later);   // don't know which way you face: as before
      } else s.progress = pr.along >= s.progress - 30 ? pr.along : s.progress;
      drawRoute(f, s.progress, route.rest(Math.max(0, Math.min(pr.along, route.total)))[0]);
      // going the wrong way along the trail: you've come back 25 m from the furthest point you reached,
      // really moved (not GPS wobble while standing), on two readings in a row
      if (pr.along > s.maxAlong) { s.maxAlong = pr.along; s.maxAt = { lat: f.lat, lng: f.lng }; }
      const goingBack = d <= near && f.acc <= 25 && s.maxAlong - pr.along >= 25 && !!s.maxAt && dist(f, s.maxAt) >= 20;
      if (goingBack && s.blind && s.maxAlong - s.first < 60 && head.current != null) {
        // joined without knowing which way you faced, on a street the trail uses both ways: you're on
        // the other stretch, the one going your way. Switch to it instead of warning.
        const other = route.passes(f, near).find(c => Math.abs(turnAngle(head.current!, route.dirAt(c.along) ?? head.current! + 180)) < 60);
        if (other) { s.progress = s.first = s.maxAlong = other.along; s.maxAt = { lat: f.lat, lng: f.lng }; s.blind = false; s.back = 0; }
      }
      if (s.maxAlong - pr.along < 10) { s.back = 0; if (s.wrongAlert) { s.wrongAlert = false; toast('Right way now'); } }
      else if (goingBack) s.back++;
      if (s.back >= 2 && !s.wrongAlert) { s.wrongAlert = true; vibrate([300, 150, 300, 150, 300]); say(fast ? 'Wrong way. Turn around when you can.' : 'Wrong way. Turn around.', true); }
      // off the route
      let offText: string | null = null;
      if (d > Math.max(30, f.acc + 15)) s.off++;
      else { s.off = 0; if (s.offAlert) { s.offAlert = false; toast('Back on the trail'); say('Back on the trail.', true); } }
      if (s.off >= 2) {
        offText = `About ${fmtDist(d)} away. Head back towards the blue line.`;
        if (!s.offAlert) { s.offAlert = true; vibrate([300, 150, 300, 150, 300]); say("You're off the trail. Head back to the blue line.", true); }
      }
      // arrival
      const endD = dist(f, pts[pts.length - 1]);
      if (endD < Math.max(20, f.acc) && s.progress > total * 0.7 && s.first < total - 40) {
        s.arrived = true; vibrate([500, 200, 500]); toast("You've arrived");
        say(reversed ? "You're back at the start." : "You've arrived.", true);
        setLine(map, 'route', []); setLine(map, 'toroute', []);
        setView(v => ({ ...v, arrived: true, offText: null, left: 0, eta: '', arrive: '', wrong: false }));
        return;
      }
      const left = Math.max(0, total - s.progress), nx = nextStep(), distTo = nx ? nx.along - s.progress : null;
      // warn about 8 s ahead in a car (35 m on foot), and "now" about 2 s ahead (12 m on foot)
      const warnAt = Math.max(35, speed.current * 8), nowAt = Math.max(12, speed.current * 2);
      if (nx && distTo! < warnAt && distTo! >= nowAt && !s.alerted.has(nx)) { s.alerted.add(nx); vibrate([150, 100, 150]); toast('In ' + fmtDist(Math.round(distTo! / 10) * 10) + ': ' + markTitle(nx)); say(`In ${spokenDist(distTo!)}, ${phrase(nx)}${thenPhrase(nx)}.`); }
      if (nx && distTo! < nowAt && !s.nowAlerted.has(nx) && nx.type !== 'dest') { s.nowAlerted.add(nx); s.alerted.add(nx); vibrate([400, 120, 400]); toast(markTitle(nx) + ' now' + (nx.note ? ': ' + nx.note : '')); say(nx.type === 'landmark' ? `${nx.note || 'The landmark'} is here.` : `${markTitle(nx)} now${thenPhrase(nx)}.`, true); }
      const i = nx ? turnSteps.indexOf(nx) : -1;
      show({ next: nx, then: i >= 0 ? turnSteps[i + 1] || null : null, distTo, offText, left, eta: fmtMin(left / pace), arrive: clock(left), stepText: nx ? `step ${i + 1} of ${turnSteps.length}` : '', arrived: false, toStart: null, near: null, wrong: s.wrongAlert && !offText });
    };
    const last = latest();
    if (last) update(last);
    const unsub = subscribe(update);
    return () => {
      unsub(); map.off('dragstart', onDrag); offCompass(); offReadings(); if (retry) clearTimeout(retry);
      markers.forEach(x => x.remove()); me.remove(); removeLine(map, 'route'); removeLine(map, 'toroute');
    };
    // set up once per map: the trail doesn't change while following
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, subscribe, latest]);

  const nx = view.next;
  const dTxt = view.distTo == null ? '' : view.distTo < 12 ? 'Now' : fmtDist(Math.round(view.distTo / 5) * 5);
  const src = nx ? photoOf(nx) : '';
  return (
    <section className="mview fview" style={{ ['--mapb' as string]: '100px' }}>
      <div ref={mapRef} className="map" />
      {failed && <div className="nomap">This phone can&apos;t draw the map. Follow the turn instructions above.</div>}
      <div className={'banner' + (view.arrived ? ' arrived' : view.offText || view.wrong ? ' off' : '')} role="status">
        {view.arrived ? (
          <div className="r1"><svg className="ar"><use href="#i-flag" /></svg><div><div className="d">You&apos;ve arrived</div><div className="t">{reversed ? 'Back at the start' : trail.name}</div></div></div>
        ) : view.offText ? (
          <div className="r1"><svg className="ar"><use href="#i-x" /></svg><div><div className="t" style={{ fontSize: 22, fontWeight: 900, marginTop: 0 }}>You&apos;re off the trail</div><div className="n">{view.offText}</div></div></div>
        ) : view.wrong ? (
          <div className="r1"><svg className="ar"><use href="#i-back" /></svg><div><div className="t" style={{ fontSize: 22, fontWeight: 900, marginTop: 0 }}>Wrong way</div><div className="n">Turn around. The trail goes the other way.</div></div></div>
        ) : view.toStart != null ? (
          <div className="r1"><svg className="ar"><use href="#i-nav" /></svg><div style={{ flex: 1 }}><div className="d">{fmtDist(view.toStart)}</div><div className="t">to the start, the green S</div></div>
            {view.toStart > 300 && <a className="gdir" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${pts[0].lat},${pts[0].lng}`}>Directions to the start</a>}
          </div>
        ) : view.near ? (
          <div className="r1"><svg className="ar"><use href="#i-nav" /></svg><div><div className="d">{fmtDist(view.near.d)}</div><div className="t">{view.near.t}</div></div></div>
        ) : !nx ? (
          <div className="r1"><svg className="ar"><use href="#i-up" /></svg><div><div className="t" style={{ marginTop: 0 }}>Follow the blue line</div><div className="n">{reversed ? 'Back: ' : ''}{trail.name}</div></div></div>
        ) : (
          <div className="r1">
            <svg className="ar"><use href={'#' + (TURN[nx.type]?.ic || 'i-eye')} /></svg>
            <div style={{ flex: 1 }}>
              <div className="d">{dTxt}</div>
              <div className="t">{markTitle(nx)}</div>
              {nx.note && <div className="n">{nx.note}{nx.reverseNote && <i> (written going the other way)</i>}</div>}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src && <button className="ph" aria-label="View photo of this spot" onClick={() => showPhoto(src)}><img src={src} alt="" /></button>}
          </div>
        )}
        {!view.arrived && !view.offText && !view.wrong && view.then && view.then.type !== 'dest' && (
          <div className="then"><i><svg><use href={'#' + (TURN[view.then.type]?.ic || 'i-eye')} /></svg></i><span>Then: {view.then.note || markTitle(view.then)}</span></div>
        )}
      </div>
      <div className="mbtns" style={{ top: 'auto', bottom: 'calc(112px + env(safe-area-inset-bottom))' }}>
        {voiceSupported() && <button className="rbtn glass" aria-label={talk ? 'Mute voice directions' : 'Turn on voice directions'} aria-pressed={talk} onClick={() => {
          const on = !talk; setVoiceOn(on); setTalk(on);
          if (on) say('Voice directions on.', true); else toast('Voice directions off');
        }}><svg style={{ color: talk ? 'var(--blue)' : 'var(--muted)' }}><use href={talk ? '#i-sound' : '#i-mute'} /></svg></button>}
        <button ref={rotBtn} className="rbtn glass" aria-label="Turn the map with me, or north up" onClick={() => {
          up.current = !up.current; followMe.current = true;
          const p = pos.current || latest();
          if (m) track(m.map, { center: p ? ll(p) : undefined, head: head.current, up: up.current, tilt: 45 });
          toast(up.current ? 'Map turns with you' : 'North up');
        }}><svg><use href="#i-compass" /></svg></button>
        <button className="rbtn glass" aria-label="Centre on me" onClick={() => {
          followMe.current = true;
          const p = pos.current || latest();
          if (p && m) m.map.easeTo({ center: ll(p), zoom: 18, duration: 600 });
        }}><svg style={{ color: 'var(--blue)' }}><use href="#i-nav" /></svg></button>
      </div>
      {kmh > 15 && <div className="speed glass" aria-label={`Speed ${kmh} kilometres an hour`}><div><b>{kmh}</b><small>km/h</small></div></div>}
      <div className="arrbar">
        <div>
          {view.arrived ? <div className="eta">Arrived</div> : <div className="eta">{view.eta || '…'}</div>}
          <small>{view.arrived ? trail.name : view.left == null ? 'Finding you…' : `${fmtDist(view.left)} left${view.arrive ? ', arrive ' + view.arrive : ''}${view.stepText ? ', ' + view.stepText : ''}`}</small>
        </div>
        <button className="ibtn" aria-label="All steps" onClick={() => sheet(close => <><h3>All steps</h3><Steps steps={steps} /><div className="row"><button className="primary" onClick={close}>Close</button></div></>)}><svg><use href="#i-list" /></svg></button>
        <button className="end" onClick={() => router.replace(`/trail?id=${trail.id}`)}>{view.arrived ? 'Done' : 'End'}</button>
      </div>
    </section>
  );
}

function Loader() {
  const params = useSearchParams();
  const id = params.get('id') || '', back = params.get('back') === '1';
  const [trail, setTrail] = useState<Trail | null | undefined>(undefined);
  useEffect(() => { getTrail(id).then(t => setTrail(t || null)).catch(() => setTrail(null)); }, [id]);
  if (trail === undefined) return <section className="mview fview"><div className="map" /></section>;
  if (trail === null) return <div className="page center"><h1>Trail not found</h1></div>;
  return <Follow trail={trail} reversed={back} />;
}

export default function FollowPage() {
  return <Suspense fallback={<section className="mview fview"><div className="map" /></section>}><Loader /></Suspense>;
}
