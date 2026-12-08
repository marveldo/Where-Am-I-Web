// Getting trails to and from the server.
//
// Nothing is sent while you walk: the recording stays on the phone. When you tap "Finish & save" the
// trail is marked for upload and sent once (POST), then each photo goes straight to Cloudinary and the
// marks are updated with the photo ids (one PUT). After that the server only hears from this phone when
// you change something yourself (rename, delete, stop sharing). If there's no signal, it's tried again
// when the phone is back online or the app is next opened.
import { api, ApiError, fromRemote } from './api';
import { deleteTrail, getAllTrails, getTrail, newId, putTrail } from './db';
import { blobToDataUrl, dataUrlToBlob } from './photos';
import type { Trail } from './types';

export const CHANGED = 'wai:trails-changed';
const changed = (id?: string) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHANGED, { detail: id })); };

export const shareUrl = (remoteId: string) => `${window.location.origin}/t/${remoteId}`;

// Read the newest copy, change it, save it: so an upload finishing never overwrites a rename made meanwhile.
async function patch(id: string, fn: (t: Trail) => void): Promise<Trail> {
  const t = await getTrail(id);
  if (!t) throw new Error('This trail no longer exists on this phone.');
  fn(t);
  await putTrail(t);
  changed(id);
  return t;
}

// A change the server should hear about (rename, new marks…).
export async function markChanged(id: string, fn: (t: Trail) => void) {
  const t = await patch(id, x => { fn(x); x.rev = (x.rev || 0) + 1; if (x.remote) x.remote.dirty = true; });
  if (t.remote) syncTrail(id).catch(() => {});
  return t;
}

const running = new Map<string, Promise<Trail>>();
export function syncTrail(id: string): Promise<Trail> {
  const busy = running.get(id);
  if (busy) return busy;
  const job = doSync(id).finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

async function doSync(id: string, retried = false): Promise<Trail> {
  let t = await getTrail(id);
  if (!t) throw new Error('This trail no longer exists on this phone.');
  if (t.sharedFrom) return t;   // someone else's: nothing to upload
  const startRev = t.rev || 0;
  try {
    if (!t.remote) {
      const created = await api.createTrail(t);
      t = await patch(id, x => {
        x.remote = { id: created.trail.id, token: created.edit_token, dirty: x.marks.some(m => m.photo) || (x.rev || 0) !== startRev };
        x.upload = false;
        x.marks.forEach(m => { delete m.photoId; });
      });
    }
    // photos: one at a time, saving each id as it's done so a retry doesn't upload it again
    for (let i = 0; i < t.marks.length; i++) {
      const m = t.marks[i];
      if (!m.photo || m.photoId) continue;
      const sig = await api.photoSignature(t.remote!.id, t.remote!.token);
      await api.uploadPhoto(sig, dataUrlToBlob(m.photo));
      t = await patch(id, x => {
        const same = x.marks.find(k => k.photo === m.photo && !k.photoId);
        if (same) same.photoId = sig.photo_id;
        x.remote!.dirty = true;
      });
    }
    if (t.remote!.dirty) {
      const sentRev = t.rev || 0;
      await api.updateTrail(t.remote!.id, t.remote!.token, t);
      t = await patch(id, x => {
        if ((x.rev || 0) === sentRev && x.marks.every(m => !m.photo || m.photoId)) x.remote!.dirty = false;
      });
    }
    return await patch(id, x => { x.remote!.syncedAt = Date.now(); delete x.remote!.error; });
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 404 && t.remote && !retried) {
      // the server copy is gone (deleted elsewhere): start again with a new one
      await patch(id, x => { delete x.remote; x.upload = true; x.marks.forEach(m => { delete m.photoId; }); });
      return doSync(id, true);
    }
    await patch(id, x => { if (x.remote) x.remote.error = err.message; }).catch(() => {});
    throw e;
  }
}

// Everything waiting: recordings not uploaded yet, and changes not sent yet.
let pendingRun: Promise<void> | null = null;
export function syncPending() {
  if (pendingRun) return pendingRun;
  pendingRun = (async () => {
    const trails = await getAllTrails().catch(() => [] as Trail[]);
    for (const t of trails) {
      if (t.sharedFrom || !(t.upload || t.remote?.dirty)) continue;
      try { await syncTrail(t.id); } catch { /* tried again later */ }
    }
  })().finally(() => { pendingRun = null; });
  return pendingRun;
}

// Share: make sure the server has the latest version, then give its link.
export async function linkFor(id: string) {
  const t = await getTrail(id);
  if (!t) throw new Error('This trail no longer exists on this phone.');
  if (t.sharedFrom) return shareUrl(t.sharedFrom);   // pass on the link you were sent
  const synced = t.remote && !t.remote.dirty && !t.upload ? t : await syncTrail(id);
  return shareUrl(synced.remote!.id);
}

export async function stopSharing(id: string) {
  const t = await getTrail(id);
  if (!t?.remote) return;
  try { await api.deleteTrail(t.remote.id, t.remote.token); }
  catch (e) { if ((e as ApiError).status !== 404) throw e; }
  await patch(id, x => { delete x.remote; x.upload = false; x.marks.forEach(m => { delete m.photoId; }); });
}

// Delete from the phone, and the shared copy too (best effort: it may already be gone).
export async function deleteEverywhere(id: string) {
  const t = await getTrail(id);
  if (t?.remote) await api.deleteTrail(t.remote.id, t.remote.token).catch(() => {});
  await deleteTrail(id);
  changed();
}

// Someone opened a /t/<id> link: save the trail on this phone (with its photos, for offline use).
// Always asks the API for the latest version; `fallback` (what the page was rendered with, which can
// be a minute old) is only used if the API can't be reached from the phone.
export async function receiveTrail(remoteId: string, fallback?: import('./api').RemoteTrail): Promise<string> {
  const all = await getAllTrails();
  const mine = all.find(t => t.remote?.id === remoteId);
  if (mine) return mine.id;
  const have = all.find(t => t.sharedFrom === remoteId);

  let remote: import('./api').RemoteTrail;
  try { remote = await api.getTrail(remoteId, { cache: 'no-store' }); }
  catch (e) {
    if (have) return have.id;   // offline, or no longer shared: you keep your copy
    if (fallback && (e as ApiError).status !== 404) remote = fallback;
    else throw e;
  }
  if (have && have.sharedUpdatedAt === remote.updated_at) return have.id;

  const trail: Trail = { ...fromRemote(remote), id: have ? have.id : newId() };
  await Promise.all(trail.marks.map(async m => {
    if (!m.photoUrl) return;
    try {
      const res = await fetch(m.photoUrl);
      if (res.ok) m.photo = await blobToDataUrl(await res.blob());
    } catch { /* shown from the web instead */ }
  }));
  await putTrail(trail);
  changed(trail.id);
  return trail.id;
}
