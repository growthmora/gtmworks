'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { movedCode } from '@/lib/holding.mjs';

// The live stream of an Agent's Screen in its large view (#713, ADR 0060): one WebSocket to gtmworks's own
// /api/display/ws (lib/screen-stream.mjs), open while the view is open on an awake Screen. Its binary frames are the
// Screen's RFB stream, drawn by noVNC into `target`; its text frames say who controls the Screen. Taking control and
// giving it back are asked on the same socket, and closing it (the view closed, the page left) gives control back.
// The picture is shown live only while a stream is open: when another person holds control there is none, since it may
// show what they type. A socket that drops is opened again after a moment while the view stays open; one refused for a
// session that needs refreshing first reads the Screen's state, which refreshes it. Control held when a socket drops is
// the person's still when the server has not yet found the old socket dead, which hands it to the new one (#752): the
// page says control went back only once the new socket says someone else has it, or as the stream ends (`lost`). `lost`
// says whether it went back because the person closed the view or for any other cause (#1288): the view calls
// `closedByPerson` as the person closes it, before it is removed and its stream ends. While control is being regained
// nothing the person does arrives, and `reconnecting` says so (#4709); a move to another process of gtmworks's server, which
// reconnects at once, does not. `press` sends one key to the Screen, for a phone's keyboard (app/screen-typing.ts), and
// `typing` says that keyboard is open: a tap on the Screen, or a stream that comes back, then leaves the focus in its field.
// The person who takes control has the keyboard on the Screen at once and keeps it (#5401): it goes there again as the Screen
// is drawn again after a drop, unless they moved it to a button. `paste` puts their text in the Screen's own clipboard and
// presses its paste keys. Nothing copied on the Screen comes back: the Engine's Xvnc runs with -SendCutText=0, so a person
// who only watches never gets it (measured, #5401).
export type Control = 'agent' | 'mine' | 'other';
type Rfb = { viewOnly: boolean, background: string, scaleViewport: boolean, resizeSession: boolean, focusOnClick: boolean, disconnect: () => void, focus: () => void, clipboardPasteFrom: (text: string) => void, sendKey: (keysym: number, code: string | null, down?: boolean) => void, addEventListener: (type: string, listener: () => void) => void };
type Events = { taken: () => void, given: () => void, refused: (reason: 'held' | 'notAllowed' | 'failed') => void, lost: (cause: 'closed' | 'other') => void };

// The channel noVNC reads one RFB stream from (core/websock.js attach: send, close, binaryType, the on* handlers,
// protocol and readyState): the binary frames of the gtmworks socket between one {stream:'open'} and the next close.
class StreamChannel {
  binaryType = 'arraybuffer'; protocol = ''; readyState = 'connecting';
  onopen: (() => void) | null = null; onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number, reason: string, wasClean: boolean }) => void) | null = null; onerror: ((event: unknown) => void) | null = null;
  constructor(private socket: WebSocket) {}
  send(data: ArrayBuffer | Uint8Array) { if (this.readyState === 'open' && this.socket.readyState === WebSocket.OPEN) this.socket.send(data); }
  close() { if (this.readyState === 'closed') return; this.readyState = 'closed'; this.onclose?.({ code: 1000, reason: '', wasClean: true }); }
  // Frames that arrive while noVNC is still loading wait for it: the first is the server's RFB version.
  private early: ArrayBuffer[] = [];
  opened() { this.readyState = 'open'; this.onopen?.(); for (const data of this.early.splice(0)) this.onmessage?.({ data }); }
  deliver(data: ArrayBuffer) { if (this.readyState === 'open') this.onmessage?.({ data }); else if (this.readyState === 'connecting') this.early.push(data); }
}

// `movedCode`: another process of gtmworks's server carries the Screen from here on (#4494), and its socket is opened at once.
const retryMs = 2000;
// The Engine ends the stream of a page that sends it more (bots/desktop/rfb_filter.py: 256 KiB, the message's own bytes in it).
const pasteLimit = 250_000;
export function useScreenLive({ company, agent, on, label, target, onStale }: { company: string, agent: string, on: boolean, label: string, target: React.RefObject<HTMLDivElement | null>, onStale: () => void }, events: Events) {
  const [control, setControl] = useState<Control>('agent');
  const [by, setBy] = useState('');
  const [live, setLive] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const handlers = useRef(events);
  // The Screen's name for a screen reader; a renamed Agent changes no stream.
  const named = useRef(label);
  useEffect(() => { handlers.current = events; named.current = label; });
  const mine = useRef(false);
  // Control this page held when its socket dropped, until the next socket says who has it now.
  const regaining = useRef(false);
  // The person closed the view: control that goes back as its stream ends goes back for that.
  const closed = useRef(false);
  const rfb = useRef<Rfb | null>(null);
  // The phone's keyboard is open on the view's own field.
  const typed = useRef(false);
  // The socket that listens to the person: one that said who controls the Screen, which the server says once it takes what
  // the page asks.
  const listening = useRef<WebSocket | null>(null);
  // What the person asked last and was not answered: asked once the next socket listens, pressed while none did or on one that
  // closed because another process carries the Screen now (#4494), so a press at that moment is not lost.
  const unanswered = useRef<string | null>(null);

  useEffect(() => {
    if (!on) return;
    closed.current = false;
    let ended = false; let retry: ReturnType<typeof setTimeout> | undefined; let channel: StreamChannel | null = null;
    // noVNC is told first, while it is still connected; it then closes its channel itself.
    const stopStream = () => { const client = rfb.current; rfb.current = null; try { client?.disconnect(); } catch { /* already disconnected */ } channel?.close(); channel = null; setLive(false); };
    const startStream = async (open: WebSocket) => {
      stopStream();
      const here = new StreamChannel(open); channel = here;
      const { default: RFB } = await import('@novnc/novnc') as unknown as { default: new (target: HTMLElement, channel: unknown, options?: object) => Rfb };
      // The element it draws in may be put on the page by the same message that opened the stream.
      for (let frame = 0; frame < 10 && !target.current && !ended && channel === here; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
      if (ended || channel !== here || !target.current) return;
      const client = new RFB(target.current, here, { shared: true });
      // The frame's own background shows around the Screen, in either theme, in place of noVNC's dark grey.
      client.background = 'transparent'; client.scaleViewport = true; client.resizeSession = false; client.focusOnClick = !typed.current; client.viewOnly = !mine.current;
      // What the keyboard is on while the Screen has it, for a screen reader.
      const drawn = target.current.querySelector('canvas'); drawn?.setAttribute('role', 'application'); drawn?.setAttribute('aria-label', named.current);
      client.addEventListener('connect', () => {
        if (channel !== here) return;
        setLive(true);
        if (mine.current && !typed.current && document.activeElement === document.body) client.focus();
      });
      client.addEventListener('disconnect', () => { if (rfb.current === client) rfb.current = null; if (channel === here) setLive(false); });
      rfb.current = client;
      here.opened();
    };
    const connect = () => {
      // A page that held control as its last socket dropped asks for it back (#752).
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/display/ws?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}${regaining.current ? '&resume=1' : ''}`;
      const open = new WebSocket(url); open.binaryType = 'arraybuffer'; socket.current = open;
      open.addEventListener('message', event => {
        if (typeof event.data !== 'string') { channel?.deliver(event.data as ArrayBuffer); return; }
        let message: { control?: Control, by?: string, stream?: string, refused?: 'held' | 'notAllowed' | 'failed', given?: boolean } | null = null;
        try { message = JSON.parse(event.data); } catch { return; }
        if (!message) return;
        if (message.given || message.refused || (message.control && listening.current === open)) unanswered.current = null;
        if (message.stream === 'open') void startStream(open);
        else if (message.stream === 'closed') stopStream();
        if (message.control) {
          const was = mine.current, regained = regaining.current; mine.current = message.control === 'mine'; regaining.current = false; setReconnecting(false);
          if (regained && !mine.current) handlers.current.lost('other');
          setControl(message.control); setBy(message.by ?? '');
          if (rfb.current) rfb.current.viewOnly = !mine.current;
          if (mine.current && !was) { if (!regained) handlers.current.taken(); if (!typed.current) rfb.current?.focus(); }
          if (listening.current !== open) { listening.current = open; if (unanswered.current) open.send(unanswered.current); }
        }
        if (message.given) handlers.current.given();
        if (message.refused) handlers.current.refused(message.refused);
      });
      open.addEventListener('close', event => {
        if (socket.current === open) socket.current = null;
        stopStream();
        if (listening.current === open) { listening.current = null; if (event.code !== movedCode) unanswered.current = null; }
        if (ended) return;
        const held = mine.current || regaining.current; mine.current = false; regaining.current = false;
        // A socket that dropped on its own while in control: the view still reads as theirs until the next socket says
        // whether it is (#752).
        if (held && event.code !== 4001 && event.code !== 4404 && event.code !== 4401) { regaining.current = true; if (event.code !== movedCode) setReconnecting(true); retry = setTimeout(connect, event.code === movedCode ? 0 : retryMs); return; }
        setControl('agent'); setBy(''); setReconnecting(false);
        if (held) handlers.current.lost('other');
        if (event.code === 4001 || event.code === 4404) { onStale(); return; }
        if (event.code === 4401) onStale();
        retry = setTimeout(connect, event.code === movedCode ? 0 : retryMs);
      });
    };
    connect();
    // The stream ends with the view, when the Screen sleeps or goes, or as the page leaves: control this page held, or was
    // regaining after a drop, goes back with it and is said here, the one place that knows (#1184).
    return () => {
      ended = true; clearTimeout(retry); stopStream();
      const open = socket.current; socket.current = null;
      const held = mine.current || regaining.current; mine.current = false; regaining.current = false;
      open?.close(1000);
      setControl('agent'); setBy(''); setReconnecting(false); listening.current = null; unanswered.current = null;
      if (held) handlers.current.lost(closed.current ? 'closed' : 'other');
    };
  }, [on, company, agent, target, onStale]);

  const ask = useCallback((message: object) => {
    const text = JSON.stringify(message);
    unanswered.current = text;
    if (listening.current?.readyState === WebSocket.OPEN) listening.current.send(text);
  }, []);
  const press = useCallback((keysym: number) => rfb.current?.sendKey(keysym, null), []);
  const focus = useCallback(() => rfb.current?.focus(), []);
  // `held` is what the person holds down to paste, which the Screen has too: Cmd reaches it as Alt and is let go first, and
  // Ctrl stays down until they let it go. Pasted from the browser's menu, nothing is held.
  const paste = useCallback((text: string, held: 'ctrl' | 'meta' | null) => {
    if (new TextEncoder().encode(text).length > pasteLimit) return false;
    const client = rfb.current;
    if (!client || !mine.current) return true;
    client.clipboardPasteFrom(text);
    if (held === 'meta') { client.sendKey(0xffe9, 'MetaLeft', false); client.sendKey(0xffeb, 'MetaRight', false); }
    client.sendKey(0xffe3, 'ControlLeft', true); client.sendKey(0x76, 'KeyV', true); client.sendKey(0x76, 'KeyV', false);
    if (held !== 'ctrl') client.sendKey(0xffe3, 'ControlLeft', false);
    return true;
  }, []);
  const typing = useCallback((open: boolean) => { typed.current = open; if (rfb.current) rfb.current.focusOnClick = !open; }, []);
  return { control, by, live, reconnecting, press, focus, paste, typing, mine: control === 'mine', closedByPerson: useCallback(() => { closed.current = true; }, []), take: useCallback(() => ask({ take: true }), [ask]), giveBack: useCallback(() => ask({ giveBack: true }), [ask]) };
}
