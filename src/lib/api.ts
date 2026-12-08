// The Drogon trails API (where-am-i-server). Responses are { success, data } or { success, error }.
import type { Mark, MarkType, Point, Trail } from './types';

// The API's own address, as the Next.js server reaches it (used for link previews).
export const API_URL = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:10000').replace(/\/+$/, '');
// The browser never uses that address: it calls /api/v1 on this same site, and Next.js forwards the
// request to the API (rewrites in next.config.ts). So a phone only needs to reach the site itself:
// no "127.0.0.1" pointing at the phone, no http API blocked on an https page, no CORS.
const base = () => (typeof window === 'undefined' ? API_URL : '') + '/api/v1';
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: { field: string; message: string }[]) { super(message); }
}

export interface RemoteMark {
  lat: number; lng: number; marked_at: string | null; type: MarkType; label: string | null; note: string | null;
  auto: boolean; photo_id: string | null; photo_url?: string;
}
export interface RemoteTrail {
  id: string; name: string; recorded_at: string; duration_s: number; distance_m: number; point_count: number;
  points: Point[]; marks: RemoteMark[]; created_at: string; updated_at: string;
}
export interface PhotoSignature { photo_id: string; upload_url: string; fields: Record<string, string> }

async function call<T>(method: string, path: string, body?: unknown, token?: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-edit-token'] = token;
  let res: Response;
  try {
    res = await fetch(base() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), ...init });
  } catch {
    throw new ApiError('No connection to the server. Check your internet and try again.', 0);
  }
  let json: { success?: boolean; data?: T; error?: { message: string; details?: { field: string; message: string }[] } } = {};
  try { json = await res.json(); } catch { /* empty or not JSON */ }
  if (!res.ok || json.success === false) {
    const err = json.error;
    const detail = err?.details?.[0] ? ` (${err.details[0].field} ${err.details[0].message})` : '';
    throw new ApiError((err?.message || `Server error ${res.status}`) + detail, res.status, err?.details);
  }
  return json.data as T;
}

// The server takes marks without the picture itself: a photo is referred to by its photo_id.
export const toApiMarks = (marks: Mark[], withPhotos: boolean) => marks.map(m => ({
  lat: m.lat, lng: m.lng, type: m.type,
  ...(m.t ? { t: Math.round(m.t) } : {}),
  ...(m.label ? { label: m.label.slice(0, 60) } : {}),
  ...(m.note ? { note: m.note.slice(0, 400) } : {}),
  ...(m.auto ? { auto: true } : {}),
  ...(withPhotos && m.photoId ? { photo_id: m.photoId } : {}),
}));

const trailBody = (t: Trail) => ({
  name: t.name.slice(0, 80) || 'Trail',
  recorded_at: Math.round(t.created),
  duration_s: Math.round(t.duration || 0),
  points: t.points.map(p => [p[0], p[1], Math.round(p[2] || 0), Math.round(p[3] || 0)]),
});

export const api = {
  createTrail: (t: Trail) =>
    call<{ trail: RemoteTrail; edit_token: string }>('POST', '/trails', { ...trailBody(t), marks: toApiMarks(t.marks, false) }),
  getTrail: (id: string, init?: RequestInit) => call<RemoteTrail>('GET', `/trails/${id}`, undefined, undefined, init),
  updateTrail: (id: string, token: string, t: Trail) =>
    call<RemoteTrail>('PUT', `/trails/${id}`, { ...trailBody(t), marks: toApiMarks(t.marks, true) }, token),
  deleteTrail: (id: string, token: string) => call<null>('DELETE', `/trails/${id}`, undefined, token),
  photoSignature: (id: string, token: string) => call<PhotoSignature>('POST', `/trails/${id}/photos/signature`, undefined, token),

  // Straight to Cloudinary: the picture never goes through our server.
  async uploadPhoto(sig: PhotoSignature, file: Blob) {
    const form = new FormData();
    Object.entries(sig.fields).forEach(([k, v]) => form.append(k, v));
    form.append('file', file, 'photo.jpg');
    let res: Response;
    try { res = await fetch(sig.upload_url, { method: 'POST', body: form }); }
    catch { throw new ApiError('No connection while uploading a photo.', 0); }
    if (!res.ok) throw new ApiError(`The photo upload was refused (${res.status}).`, res.status);
  },
};

// The server sends times as UTC text like "2025-12-06 05:46:40".
export const utcMs = (s: string | null | undefined) => {
  if (!s) return 0;
  const t = Date.parse(s.trim().replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));
  return isNaN(t) ? 0 : t;
};

// A shared trail as this app stores it.
export function fromRemote(r: RemoteTrail): Omit<Trail, 'id'> {
  return {
    name: r.name,
    created: utcMs(r.recorded_at) || Date.now(),
    duration: r.duration_s,
    distance: r.distance_m,
    points: r.points,
    marks: r.marks.map(m => ({
      lat: m.lat, lng: m.lng, t: utcMs(m.marked_at), type: m.type,
      ...(m.label ? { label: m.label } : {}),
      ...(m.note ? { note: m.note } : {}),
      ...(m.auto ? { auto: true } : {}),
      ...(m.photo_id ? { photoId: m.photo_id } : {}),
      ...(m.photo_url ? { photoUrl: m.photo_url } : {}),
    })),
    v: 2,
    sharedFrom: r.id,
    sharedUpdatedAt: r.updated_at,
  };
}
