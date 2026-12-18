import { locale } from './i18n.mjs';
/** Format agent events consistently on server and client. */
export function agentDate(value) {
 const date = new Date(value);
 return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(locale, { day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone:'UTC' });
}
