// @ts-check
import { net } from 'electron';
import { installPath, installSaid, originOf } from './address.mjs';

/** @typedef {{ origin: string, name: string, release: string, contract: number } | { problem: 'notHttps' | 'noAnswer' | 'certificate' | 'notGtmworks' }} Answer */
const askFor = 10_000, mostSaid = 10_000;

/**
 * Asks an address whether it is a gtmworks, through the computer's own proxy and certificates and with nobody's sign-in.
 * An address that sends on is followed only where a typed one could go, and the last one is the install's.
 * @param {string} origin
 * @returns {Promise<Answer>}
 */
export function askInstall(origin) {
  return new Promise(resolve => {
    let at = origin;
    const request = net.request({ url: origin + installPath, redirect: 'manual', credentials: 'omit', cache: 'no-store' });
    const end = (/** @type {Answer} */ answer) => { clearTimeout(late); resolve(answer); request.abort(); };
    const late = setTimeout(() => end({ problem: 'noAnswer' }), askFor);
    request.on('redirect', (_status, _method, url) => {
      const next = originOf(url);
      if ('problem' in next) return end({ problem: next.problem === 'notHttps' ? 'notHttps' : 'notGtmworks' });
      at = next.origin;
      request.followRedirect();
    });
    request.on('error', error => end({ problem: /ERR_(CERT|SSL)_/.test(error.message) ? 'certificate' : 'noAnswer' }));
    request.on('response', response => {
      if (response.statusCode >= 500) return end({ problem: 'noAnswer' });
      let body = '';
      response.on('data', chunk => { body += chunk; if (body.length > mostSaid) end({ problem: 'notGtmworks' }); });
      response.on('error', () => end({ problem: 'noAnswer' }));
      response.on('end', () => { const said = response.statusCode === 200 && installSaid(body); end(said ? { origin: at, ...said } : { problem: 'notGtmworks' }); });
    });
    request.end();
  });
}
