import { authorizationServerUrl } from './outside-assistant.mjs';
import { isUuid } from './uuid.mjs';

// What a page's sign-in check reads from the session's access token itself (#3672, ADR 0069), before it asks the database
// whether its session is live (public.session_person, lib/supabase signedInUser). The app does not hold the install's
// JWT secret (#446, lib/install-env.mjs), so the signature is checked by the database's API when that question is asked
// with the token, and refused there; this refuses at once a token that could never pass: one that is not a signed-in
// person's (its audience and role), one another Auth issued, one past its expiry, or one that names no person or session.
// Nothing it returns is trusted before the database has answered.

/** The claims of an access token, read without its signature, or null when one is missing or not a signed-in person's.
 * @param {unknown} token @param {{issuer?:string,now?:number}} [at] now in ms
 * @returns {{sub:string,session_id:string,email?:string}|null} */
export function tokenClaims(token,{issuer=authorizationServerUrl(),now=Date.now()}={}) {
 if(typeof token!=='string') return null;
 const parts=token.split('.');
 if(parts.length!==3||!parts[2]) return null;
 let claims;
 try { claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8')); } catch { return null; }
 if(!claims||typeof claims!=='object') return null;
 const {sub,session_id,aud,role,iss,exp,email,client_id}=claims;
 if(!isUuid(sub)||!isUuid(session_id)) return null;
 // An Outside assistant's token signs no page in: it comes to /mcp alone (ADR 0051).
 if(client_id) return null;
 if(aud!=='authenticated'||role!=='authenticated'||iss!==issuer) return null;
 if(typeof exp!=='number'||exp*1000<=now) return null;
 return {sub,session_id,...(typeof email==='string'&&email?{email}:{})};
}
