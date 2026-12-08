'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { RemoteTrail } from '@/lib/api';
import { fmtDist } from '@/lib/format';
import { receiveTrail } from '@/lib/sync';

export default function Receive({ id, trail, missing }: { id: string; trail: RemoteTrail | null; missing: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<{ gone: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    // trail is null when the server couldn't be reached from here: the phone may still have it, or fetch it itself
    receiveTrail(id, trail ?? undefined)
      .then(localId => { if (alive) router.replace(`/trail?id=${localId}`); })
      .catch(e => {
        if (!alive) return;
        setError({ gone: missing || (e as { status?: number }).status === 404 });
      });
    return () => { alive = false; };
  }, [id, trail, missing, router]);

  return (
    <section className="page"><div className="wrap center">
      {error ? (
        <><h1>{error.gone ? 'Link not working' : 'Couldn’t open the trail'}</h1>
          <p className="lead">{error.gone
            ? 'The person who shared it may have stopped sharing. Ask them to send it again.'
            : 'Check your internet connection, then tap the link again.'}</p>
          <button className="primary" onClick={() => router.push('/trails')}>Go to my trails</button></>
      ) : (
        <><h1>{trail?.name || 'Opening shared trail…'}</h1>
          <p className="lead">{trail ? `${fmtDist(trail.distance_m)}. Saving it on your phone…` : 'Saving it on your phone…'}</p></>
      )}
    </div></section>
  );
}
