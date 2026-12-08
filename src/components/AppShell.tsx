'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { GpsProvider } from './gps';
import { Icon, Sprite } from './Sprite';
import { InstallBanner, InstallProvider } from './install';
import { UIProvider, useUI } from './ui';
import { clearDraft, getDraft } from '@/lib/db';
import { fmtDist } from '@/lib/format';
import { pathLen, toLatLngs } from '@/lib/geo';
import { syncPending } from '@/lib/sync';

// the three main screens, as tabs along the bottom (in reach of your thumb)
const TABS = [{ href: '/', label: 'Map', icon: 'i-map' }, { href: '/trails', label: 'Trails', icon: 'i-trail' }, { href: '/guide', label: 'Guide', icon: 'i-book' }, { href: '/settings', label: 'Settings', icon: 'i-gear' }];
export const hasTabs = (path: string) => TABS.some(t => t.href === path);

function TabBar() {
  const path = usePathname();
  if (!hasTabs(path)) return null;
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(t => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? 'page' : undefined}>
          <svg><use href={'#' + t.icon} /></svg>{t.label}
        </Link>
      ))}
    </nav>
  );
}

// Things that happen once when the app opens.
function Startup() {
  const { ask, sheet } = useUI();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    // installable as an app; in development the worker saves nothing (see public/sw.js)
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?dev=1', { updateViaCache: 'none' }).catch(() => {});

    // upload anything waiting (finished while offline, or changed since)
    syncPending();
    const online = () => syncPending();
    window.addEventListener('online', online);

    if (path !== '/record' && !path.startsWith('/t/')) {
      getDraft().then(async d => {
        if (!d || !d.points || d.points.length < 2) return;
        const dist = fmtDist(pathLen(toLatLngs(d.points)));
        if (await ask('Continue your unfinished trail?', `You were recording a trail (${dist}, ${d.marks.length} marks) when the app closed.`, 'Continue')) router.push('/record');
        else clearDraft();
      });
    }
    try {
      if (!path.startsWith('/t/') && !localStorage.getItem('seenTrails')) {
        localStorage.setItem('seenTrails', '1');
        setTimeout(() => sheet(close => (
          <>
            <h3>New: share trails with a link</h3>
            <p>Record your walk from the bus stop to the door, mark the tricky turns with notes and photos, then follow it next time or send someone a link.</p>
            <div className="row"><button onClick={close}>Later</button><button className="primary" onClick={() => { close(); router.push('/guide'); }}>Show me how</button></div>
          </>
        )), 1200);
      }
    } catch { /* private mode */ }
    return () => window.removeEventListener('online', online);
    // run once, on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const immersive = path === '/record' || path === '/follow';
  useEffect(() => {
    document.body.classList.toggle('immersive', immersive);
    document.body.classList.toggle('tabs', hasTabs(path));
  }, [immersive, path]);
  return (
    <UIProvider>
      <GpsProvider>
        <InstallProvider>
          <Sprite />
          {children}
          <TabBar />
          <InstallBanner />
          <Startup />
        </InstallProvider>
      </GpsProvider>
    </UIProvider>
  );
}

export { Icon };
