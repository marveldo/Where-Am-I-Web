// A GPS reading as recorded: [lat, lng, time_ms, accuracy_m]
export type Point = [number, number, number, number];

export type MarkType = 'start' | 'left' | 'right' | 'straight' | 'landmark' | 'dest';

export interface Mark {
  lat: number;
  lng: number;
  t: number;               // ms since 1970, 0 when unknown
  type: MarkType;
  label?: string;          // e.g. "Sharp left"
  note?: string;           // e.g. "Blue gate after the mosque"
  auto?: boolean;          // found by the app, not marked by hand
  photo?: string;          // the picture itself (data: URL), kept on the phone so it works offline
  photoId?: string;        // its id on the server once uploaded
  photoUrl?: string;       // where the server keeps it (trails sent to you)
}

// The server copy of a trail you recorded.
export interface Remote {
  id: string;
  token: string;           // the edit token: only this phone can change or delete the shared copy
  syncedAt?: number;
  dirty?: boolean;         // changed here since the last upload
  error?: string;          // last upload problem, shown on the trail
}

export interface Trail {
  id: string;              // local id
  name: string;
  created: number;         // when it was recorded (ms)
  duration: number;        // seconds
  distance: number;        // metres
  points: Point[];
  marks: Mark[];
  v?: number;              // turn-detection version the marks were made with
  imported?: boolean;      // came from a GPX file
  fingerprint?: string;    // to spot the same GPX imported twice
  upload?: boolean;        // waiting to be uploaded (set when a recording is finished)
  rev?: number;            // goes up on every change you make, so an upload knows if it's out of date
  remote?: Remote;         // yours, on the server
  sharedFrom?: string;     // someone else's: the server id it came from
  sharedUpdatedAt?: string;
}

export interface Draft {
  id: 'cur';
  points: Point[];
  marks: Mark[];
  start: number;
  elapsed: number;
  paused: boolean;
  since: number;
}
