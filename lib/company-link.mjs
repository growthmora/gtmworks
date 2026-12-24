import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isUuid } from './uuid.mjs';

// The one shape of every link that lets a person into a Company (#383, #950, ADR 0019): a 256-bit secret after `#` in
// the address, as the setup link does (#50), so no request, proxy or server log receives it. Only its sha256 is stored,
// in tables only server code reads; the page reads the secret from the fragment with setupCodeFromHash and sends it in
// a form body. This file runs on the server only.
export const linkSecretShape=/^[a-f0-9]{64}$/;
export const generateLinkSecret=()=>randomBytes(32).toString('hex');
// The secret of a link its form may send twice: the answer to the first press can be lost after the link was made, and its
// secret with it. The form names one attempt for as long as it is open, so the same details sent again are the same
// secret, which the server alone can work out; the database then holds that link already (its hash is unique) and it is
// shown, never made a second time beside one nobody has seen. Changed details are another link.
/** @param {unknown} attempt @param {unknown[]} details */
export function attemptSecret(attempt,details,key=process.env.SUPABASE_SERVICE_ROLE_KEY) {
 return isUuid(attempt)&&key?createHmac('sha256',key).update(JSON.stringify(['link',attempt,...details])).digest('hex'):generateLinkSecret();
}
/** Whether the database refused a link because it holds that very secret. @param {{code?:string,message?:string}|null} error */
export const linkAlreadyMade=error=>error?.code==='23505'&&/company_links_secret_hash_key/.test(error.message??'');
export const linkSecretHash=secret=>createHash('sha256').update(secret).digest('hex');
// An Invite link (#950): the page a new Person opens to join the Company it names.
export const inviteLink=(origin,secret)=>`${origin}/join#code=${secret}`;
// A password link (#954): the page a Member opens to set a new password, made by an Administrator or a Manager.
export const passwordLink=(origin,secret)=>`${origin}/password#code=${secret}`;
