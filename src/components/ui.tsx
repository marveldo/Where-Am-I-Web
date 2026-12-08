'use client';
// Toasts and bottom sheets (dialogs), shared by every screen.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type SheetRender = (close: () => void) => ReactNode;
interface UI {
  toast: (msg: string) => void;
  sheet: (render: SheetRender) => () => void;
  ask: (title: string, text: string, yes?: string, danger?: boolean) => Promise<boolean>;
  askText: (title: string, value: string, ok?: string) => Promise<string | null>;
  info: (title: string, text: string) => Promise<void>;
  showPhoto: (src: string) => void;
}
const Ctx = createContext<UI | null>(null);
export const useUI = () => useContext(Ctx)!;

function TextSheet({ title, value, ok, done }: { title: string; value: string; ok: string; done: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { setTimeout(() => ref.current?.focus(), 50); }, []);
  return (
    <>
      <h3>{title}</h3>
      <input ref={ref} maxLength={80} value={v} onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') done(v.trim() || value); }} />
      <div className="row">
        <button onClick={() => done(null)}>Cancel</button>
        <button className="primary" data-y onClick={() => done(v.trim() || value)}>{ok}</button>
      </div>
    </>
  );
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('');
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [sheets, setSheets] = useState<{ id: number; render: SheetRender }[]>([]);
  const nextId = useRef(1);

  const toast = useCallback((m: string) => {
    setMsg(m); setOn(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), 2400);
  }, []);

  const sheet = useCallback((render: SheetRender) => {
    const id = nextId.current++;
    setSheets(s => [...s, { id, render }]);
    return () => setSheets(s => s.filter(x => x.id !== id));
  }, []);

  const ask = useCallback((title: string, text: string, yes = 'Yes', danger = false) => new Promise<boolean>(res => {
    sheet(close => (
      <>
        <h3>{title}</h3><p>{text}</p>
        <div className="row">
          <button onClick={() => { close(); res(false); }}>Cancel</button>
          <button className={danger ? 'primary dangerbtn' : 'primary'} data-y onClick={() => { close(); res(true); }}>{yes}</button>
        </div>
      </>
    ));
  }), [sheet]);

  const askText = useCallback((title: string, value: string, ok = 'Save') => new Promise<string | null>(res => {
    sheet(close => <TextSheet title={title} value={value} ok={ok} done={v => { close(); res(v); }} />);
  }), [sheet]);

  const info = useCallback((title: string, text: string) => new Promise<void>(res => {
    sheet(close => (<><h3>{title}</h3><p>{text}</p><div className="row"><button className="primary" data-c onClick={() => { close(); res(); }}>OK</button></div></>));
  }), [sheet]);

  const showPhoto = useCallback((src: string) => {
    sheet(close => (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bigphoto" src={src} alt="Photo of this spot" />
        <div className="row"><button onClick={close}>Close</button></div>
      </>
    ));
  }, [sheet]);

  return (
    <Ctx.Provider value={{ toast, sheet, ask, askText, info, showPhoto }}>
      {children}
      {sheets.map(({ id, render }) => {
        const close = () => setSheets(s => s.filter(x => x.id !== id));
        return (
          <div key={id} className="scrim" onClick={e => { if (e.target === e.currentTarget) close(); }}>
            <div className="sheet" role="dialog" aria-modal="true"><div className="sheetin">{render(close)}</div></div>
          </div>
        );
      })}
      <div className={'toast' + (on ? ' on' : '')} role="status">{msg}</div>
    </Ctx.Provider>
  );
}
