'use client';
// Home: the map, with where you are on top and your trails underneath.
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGps } from '@/components/gps';
import { useInstall } from '@/components/install';
import { TrailThumb } from '@/components/TrailThumb';
import { useMap } from '@/components/useMap';
import { useUI } from '@/components/ui';
import { getAllTrails } from '@/lib/db';
import { fmtDist, fmtMin } from '@/lib/format';
import { dist, makeHeading, trailSpeed, type Fix } from '@/lib/geo';
import { lookupPlace, placeTitle, type Place } from '@/lib/geocode';
import { compassFollows, ll, MeDot, track } from '@/lib/map';
import { CHANGED } from '@/lib/sync';
import type { Trail } from '@/lib/types';

const howLong = (t: Trail) => { const sp = trailSpeed(t); return `${fmtDist(t.distance)}, ${fmtMin(t.distance / sp)} ${sp > 4 ? 'drive' : 'walk'}`; };

export default function Home() {
  const { fix, error, perm, restart } = useGps();
  const { toast, sheet } = useUI();
  const app = useInstall();
  const { ref: mapRef, m, failed } = useMap();
  const [place, setPlace] = useState<Place | null>(null);
  const [failedLookup, setFailedLookup] = useState(false);
  const [trails, setTrails] = useState<Trail[] | null>(null);
  const lookedUp = useRef<Fix | null>(null);
  const busy = useRef(false);
  const followMe = useRef(true), up = useRef(false);
  const me = useRef<MeDot | null>(null);
  const hd = useRef(makeHeading());
  const head = useRef<number | null>(null);
  const rotBtn = useRef<HTMLButtonElement>(null);
  const sheetEl = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLElement>(null);

  // the address for where you are (looked up again after you move 25 m)
  const lookup = useCallback(async (p: Fix) => {
    if (busy.current) return;
    busy.current = true; lookedUp.current = p;
    const g = await lookupPlace(p.lat, p.lng);
    busy.current = false;
    setFailedLookup(!g);
    if (g) setPlace(g);
  }, []);
  useEffect(() => { if (fix && (!lookedUp.current || dist(lookedUp.current, fix) > 25)) lookup(fix); }, [fix, lookup]);

  // your trails, newest first
  useEffect(() => {
    const load = () => getAllTrails().then(all => setTrails(all.sort((a, b) => b.created - a.created))).catch(() => setTrails([]));
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, []);

  // the map: keep your dot in the visible part (above the panel), follow you until you drag the map
  useEffect(() => {
    if (!m) return;
    const { gl, map } = m;
    me.current = new MeDot(gl, map);
    const pad = () => {
      const h = sheetEl.current?.offsetHeight || 0;
      view.current?.style.setProperty('--mapb', h + 'px');
      map.setPadding({ top: 80, bottom: h, left: 0, right: 0 });
    };
    pad();
    const ro = new ResizeObserver(pad);
    if (sheetEl.current) ro.observe(sheetEl.current);
    const onDrag = () => { followMe.current = false; };
    map.on('dragstart', onDrag);
    const offCompass = compassFollows(map, rotBtn.current);
    return () => { ro.disconnect(); map.off('dragstart', onDrag); offCompass(); me.current?.remove(); me.current = null; };
  }, [m]);
  const first = useRef(true);
  useEffect(() => {
    if (!m || !fix) return;
    head.current = hd.current(fix);
    me.current?.set(fix, head.current, !first.current);
    if (first.current) { m.map.jumpTo({ center: ll(fix), zoom: 17 }); first.current = false; }
    else if (followMe.current) track(m.map, { center: ll(fix), head: head.current, up: up.current });
  }, [m, fix]);

  const title = place ? placeTitle(place) || 'Unknown place' : '';
  const rest = place ? [place.spot && place.street, place.area, place.lga, [place.city, place.post].filter(Boolean).join(' '), place.state, place.country]
    .filter((v, i, a): v is string => !!v && v !== title && a.indexOf(v) === i).join(', ') : '';
  const full = [title, rest].filter(Boolean).join(', ');
  const mapsUrl = fix ? `https://www.google.com/maps/search/?api=1&query=${fix.lat},${fix.lng}` : '';
  const shareText = () => fix ? `${full || 'My location'}\n${fix.lat.toFixed(6)}, ${fix.lng.toFixed(6)}\n${mapsUrl}` : '';
  const copy = async () => {
    if (!fix) return toast('No location yet');
    try { await navigator.clipboard.writeText(shareText()); toast('Address copied'); } catch { toast("Couldn't copy"); }
  };
  const share = async () => {
    if (!fix) return toast('No location yet');
    if (navigator.share) { try { await navigator.share({ title: 'My location', text: shareText() }); } catch { /* cancelled */ } }
    else copy();
  };

  const a = fix ? Math.round(fix.acc) : 0;
  const [col, word] = a <= 10 ? ['var(--ok)', 'excellent'] : a <= 50 ? ['var(--amber)', 'good'] : ['var(--bad)', 'rough'];
  // no location yet: say why, and make the bar the way to fix it
  const blocked = !fix && (perm === 'denied' || error === 'Location is blocked for this site.');
  const toAsk = !fix && !error && perm === 'prompt';
  const heading = blocked ? 'Location is blocked' : toAsk ? 'Allow location' : error && !fix ? "Can't find you" : place ? title : fix ? `${fix.lat.toFixed(5)}, ${fix.lng.toFixed(5)}` : 'Finding you…';
  const sub = blocked ? 'Tap to see how to allow it' : toAsk ? 'Tap, then choose Allow' : error && !fix ? error : fix ? `Live, accurate to ${a} m` : 'Waiting for GPS';

  const howToAllow = () => sheet(close => (
    <>
      <h3>Allow location</h3>
      <p>Your browser is set to block location for this app, so it can&apos;t ask you again. Turn it back on:</p>
      <ol className="howto">
        <li><b>Chrome on Android:</b> tap the icon to the left of the web address, then Permissions, Location, Allow.</li>
        <li><b>Installed app:</b> press and hold the app icon, then App info, Permissions, Location, Allow.</li>
        <li><b>iPhone:</b> Settings, Privacy &amp; Security, Location Services, Safari Websites, While Using the App. Then in Safari tap aA, Website Settings, Location, Allow.</li>
        <li><b>Computer:</b> click the icon to the left of the web address and set Location to Allow.</li>
      </ol>
      <p>Also check that Location (GPS) is switched on for the phone itself.</p>
      <div className="row"><button onClick={close}>Close</button><button className="primary" onClick={() => { close(); restart(); }}>Try again</button></div>
    </>
  ));

  const details = () => sheet(close => (
    <>
      <h3>{heading}</h3>
      {rest && <p>{rest}</p>}
      {!place && failedLookup && fix && (
        <div className="offnote"><svg><use href="#i-wifi" /></svg><span><b>Street and area show when you&apos;re online.</b> Your coordinates work offline and can be shared now.</span></div>
      )}
      <dl className="dl">
        <div><dt>Latitude</dt><dd>{fix?.lat.toFixed(6) ?? '…'}</dd></div>
        <div><dt>Longitude</dt><dd>{fix?.lng.toFixed(6) ?? '…'}</dd></div>
        <div><dt>Accuracy</dt><dd>{fix ? <span className="acc"><i style={{ background: col }} />{a} m, {word}</span> : '…'}</dd></div>
        <div><dt>Speed</dt><dd>{fix ? Math.round((fix.speed || 0) * 3.6) + ' km/h' : '…'}</dd></div>
      </dl>
      <div className="actlist" style={{ marginTop: 14 }}>
        <button onClick={() => { close(); copy(); }}><svg><use href="#i-copy" /></svg>Copy address</button>
        <a className="btn" href={mapsUrl || '#'} target="_blank" rel="noopener"><svg><use href="#i-map" /></svg>Open in Google Maps</a>
        <button onClick={() => { close(); lookedUp.current = null; restart(); toast('Updating your location'); }}><svg><use href="#i-refresh" /></svg>Update location</button>
      </div>
      <p className="note">Address data © OpenStreetMap contributors. Only your coordinates are sent, to look up the address.</p>
      <div className="row"><button onClick={close}>Close</button></div>
    </>
  ));

  return (
    <section className="mview" ref={view}>
      <div ref={mapRef} className="map" />
      {failed && <div className="nomap">This phone can&apos;t draw the map, but your location, trails and sharing all still work.</div>}
      <div className={'addrpill glass' + (blocked || toAsk ? ' ask' : '')}>
        <span className="pi"><svg><use href="#i-pin" /></svg></span>
        <button className="tx" onClick={blocked ? howToAllow : toAsk ? restart : details} aria-label={blocked ? 'Location is blocked. Show how to allow it' : toAsk ? 'Allow location' : `${heading}. Show location details`}>
          {heading === 'Finding you…' ? <b><span className="sk" style={{ width: '70%', height: '1em', marginTop: 3 }} /></b> : <b>{heading}</b>}
          <small><i className={fix && !error ? 'live' : blocked || (error && !fix) ? 'off' : ''} />{sub}</small>
        </button>
        <button className="share" aria-label="Share where I am" onClick={share}><svg><use href="#i-share" /></svg></button>
      </div>
      <div className="mbtns" style={{ top: 'calc(env(safe-area-inset-top) + 84px)' }}>
        <button ref={rotBtn} className="rbtn glass" aria-label="Turn the map with me, or north up" onClick={() => {
          up.current = !up.current; followMe.current = true;
          if (m) track(m.map, { center: fix ? ll(fix) : undefined, head: head.current, up: up.current });
          toast(up.current ? 'Map turns with you' : 'North up');
        }}><svg><use href="#i-compass" /></svg></button>
        <button className="rbtn glass" aria-label="Centre on me" onClick={() => {
          followMe.current = true;
          if (m && fix) m.map.easeTo({ center: ll(fix), zoom: Math.max(m.map.getZoom(), 17), duration: 600 });
        }}><svg style={{ color: 'var(--blue)' }}><use href="#i-nav" /></svg></button>
        {!app.installed && <button className="rbtn glass" aria-label="Install the app" onClick={app.install}><svg style={{ color: 'var(--blue)' }}><use href="#i-import" /></svg></button>}
      </div>
      <div className="hsheet sheetbase" ref={sheetEl}>
        <span className="handle" />
        <div className="hd"><h2>Your trails</h2>{!!trails?.length && <Link href="/trails">See all</Link>}</div>
        <div className="tcards">
          {trails && !trails.length && <div className="tcard first">Record the way from the bus stop to the door once. Follow it, or send it, any time.</div>}
          {trails?.slice(0, 8).map(t => (
            <Link key={t.id} className="tcard" href={`/trail?id=${t.id}`}>
              <TrailThumb points={t.points} />
              <span><b>{t.name}</b><small>{howLong(t)}</small></span>
            </Link>
          ))}
          {!trails && [0, 1].map(i => <div key={i} className="tcard"><span className="sk" style={{ height: 84 }} /><span className="sk" style={{ width: '80%' }} /></div>)}
        </div>
        <Link className="btn primary bigbtn" href="/record"><span className="recdot" />Record a trail</Link>
      </div>
    </section>
  );
}
