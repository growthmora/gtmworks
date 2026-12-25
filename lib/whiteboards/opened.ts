import { isUuid } from '../uuid.mjs';

// The whiteboards a person opened lately in a Company (#5147), kept in this browser under that person's and that Company's own
// key, as the chat tabs are (app/chat-tabs-store.ts), so another person signed in here finds none of them. What is kept is ids and
// when, never a name: who lists them asks the server which of them the person may still see (GET /api/whiteboards).
export type Opened = { id: string, at: number };
/** More than a list shows, for some of them may be archived or closed to the person by then. */
const most = 20;
const nameOf = (person: string, company: string) => `gtmworks.whiteboards-opened.${person}.${company}`;

/** The latest first; none where the browser keeps nothing. */
export function whiteboardsOpened(person: string, company: string): Opened[] {
 try {
  const kept: unknown = JSON.parse(localStorage.getItem(nameOf(person, company)) ?? '[]');
  return Array.isArray(kept) ? kept.filter((one): one is Opened => isUuid(one?.id) && Number.isFinite(one.at)).slice(0, most) : [];
 } catch { return []; }
}
export function whiteboardOpened(person: string, company: string, id: string) {
 const next = [{ id, at: Date.now() }, ...whiteboardsOpened(person, company).filter(one => one.id !== id)].slice(0, most);
 try { localStorage.setItem(nameOf(person, company), JSON.stringify(next)); } catch { /* the browser's to refuse: the list goes without it */ }
}
