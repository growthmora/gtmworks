'use client';
import { i18n } from './i18n.mjs';
// The interface's words, English only (ADR 0070): the same catalogue on the server and in the browser.
const words=i18n();
export function useI18n() {
 return words;
}
