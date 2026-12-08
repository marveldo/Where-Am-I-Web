'use client';
// Installing the app. Browsers only offer their install dialog once they've checked the app can be
// installed; until then (and always on iPhone) the button explains how to add it from the browser menu.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useUI } from './ui';

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
interface Install { installed: boolean; ready: boolean; ios: boolean; install: () => Promise<void> }
const Ctx = createContext<Install>({ installed: true, ready: false, ios: false, install: async () => {} });
export const useInstall = () => useContext(Ctx);

// The browser can announce "installable" before the app has loaded, so layout.tsx keeps that
// announcement on window.__bip until we're ready for it.
type W = Window & { __bip?: InstallEvent | null };

function HowToInstall({ ios, close }: { ios: boolean; close: () => void }) {
  return (
    <>
      <h3>Install Where Am I</h3>
      <p>It then opens from your home screen like any app, full screen, and works offline.</p>
      <ol className="howto">
        {ios ? (
          <li><b>iPhone (Safari):</b> tap Share (the square with an arrow), then Add to Home Screen, then Add.</li>
        ) : (<>
          <li><b>Chrome on Android:</b> tap ⋮ at the top right, then Install app (or Add to home screen), then Install.</li>
          <li><b>Not in the menu yet?</b> Leave the app open for a few seconds, then reload the page and try again.</li>
        </>)}
      </ol>
      <div className="row"><button className="primary" onClick={close}>OK</button></div>
    </>
  );
}

export function InstallProvider({ children }: { children: ReactNode }) {
  const { toast, sheet } = useUI();
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(true);   // until we know: no install button on an installed app
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const w = window as W;
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    queueMicrotask(() => { setInstalled(!!standalone); setIos(/iphone|ipad/i.test(navigator.userAgent)); if (w.__bip) setDeferred(w.__bip); });
    const onPrompt = (e: Event) => { e.preventDefault(); w.__bip = e as InstallEvent; setDeferred(e as InstallEvent); };
    const onInstalled = () => { setInstalled(true); setDeferred(null); w.__bip = null; toast('Installed. Find it on your home screen.'); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, [toast]);
  const install = useCallback(async () => {
    if (!deferred) { sheet(close => <HowToInstall ios={ios} close={close} />); return; }
    await deferred.prompt();
    if ((await deferred.userChoice).outcome === 'accepted') toast('Installing…');
    setDeferred(null); (window as W).__bip = null;
  }, [deferred, ios, sheet, toast]);
  const value = useMemo(() => ({ installed, ready: !!deferred, ios, install }), [installed, deferred, ios, install]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// The one-time banner at the top (snoozed for 3 days when closed); the map's install button is always there.
export function InstallBanner() {
  const { installed, ready, ios, install } = useInstall();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let snoozed = false;
    try { snoozed = Date.now() < +(localStorage.getItem('installSnooze') || 0); } catch { /* private mode */ }
    const t = setTimeout(() => setHidden(snoozed), ios ? 1500 : 0);
    return () => clearTimeout(t);
  }, [ios]);
  const show = !hidden && !installed && (ready || ios);
  const close = () => { setHidden(true); try { localStorage.setItem('installSnooze', String(Date.now() + 3 * 864e5)); } catch { /* private mode */ } };
  return (
    <div className={'install' + (show ? ' on' : '')} role="dialog" aria-label="Install app">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" />
      <div><b>Install Where Am I</b><small>{ios ? 'Tap Share, then “Add to Home Screen”' : 'Opens like a normal app, works offline'}</small></div>
      <button className="primary" onClick={() => { setHidden(true); if (!ios) install(); }}>{ios ? 'OK' : 'Install'}</button>
      <button className="x" aria-label="Not now" onClick={close}>×</button>
    </div>
  );
}
