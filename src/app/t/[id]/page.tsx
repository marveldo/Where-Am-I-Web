// A shared trail link: /t/<uuid>. The server fetches the trail so link previews (WhatsApp, SMS)
// show its name and length; the phone then saves it and opens it.
import type { Metadata } from 'next';
import { API_URL, UUID_RE, type RemoteTrail } from '@/lib/api';
import { fmtDist } from '@/lib/format';
import { WALK } from '@/lib/geo';
import Receive from './Receive';

type Props = { params: Promise<{ id: string }> };

async function fetchTrail(id: string): Promise<{ trail: RemoteTrail | null; missing: boolean }> {
  if (!UUID_RE.test(id)) return { trail: null, missing: true };
  try {
    const res = await fetch(`${API_URL}/api/v1/trails/${id}`, { next: { revalidate: 60 } });
    if (res.status === 404) return { trail: null, missing: true };
    if (!res.ok) return { trail: null, missing: false };
    const json = await res.json();
    return { trail: json.data as RemoteTrail, missing: false };
  } catch {
    return { trail: null, missing: false };   // server unreachable: the phone may still have a copy
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { trail } = await fetchTrail(id);
  if (!trail) return { title: 'A trail shared with you · Where Am I', description: 'Open to follow the route step by step.' };
  const turns = trail.marks.filter(m => m.type === 'left' || m.type === 'right').length;
  const mins = Math.max(1, Math.round(trail.distance_m / WALK / 60));
  const description = `Walking directions: ${fmtDist(trail.distance_m)}, about ${mins} min, ${turns} turn${turns === 1 ? '' : 's'}. Tap to follow it step by step.`;
  const photo = trail.marks.find(m => m.photo_url)?.photo_url;
  return {
    title: `${trail.name} · Where Am I`,
    description,
    openGraph: { title: trail.name, description, siteName: 'Where Am I', type: 'website', images: [photo || '/icon-512.png'] },
  };
}

export default async function SharedTrail({ params }: Props) {
  const { id } = await params;
  const { trail, missing } = await fetchTrail(id);
  return <Receive id={id} trail={trail} missing={missing} />;
}
