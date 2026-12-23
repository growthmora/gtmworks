import { randomBytes, randomUUID, createHmac, generateKeyPairSync, sign, verify } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { checkSettings } from './settings.mjs';
import { generateSetupCode, isSetupCode } from './setup-code.mjs';
import { setupLink } from './setup-link.mjs';

const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const signature=(body,secret)=>createHmac('sha256',secret).update(body).digest('base64url');
export function generateInstallEnv() {
 const secret=randomBytes(32).toString('hex');
 const token=role=>{
  const body=`${encode({alg:'HS256',typ:'JWT'})}.${encode({role,iss:'supabase',exp:4102444800})}`;
  return `${body}.${signature(body,secret)}`;
 };
 return {POSTGRES_PASSWORD:randomBytes(32).toString('hex'),PGSODIUM_ROOT_KEY:randomBytes(32).toString('hex'),SUPABASE_JWT_SECRET:secret,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:token('anon'),SUPABASE_SERVICE_ROLE_KEY:token('service_role'),
  WEBHOOK_ENCRYPTION_KEY:randomBytes(32).toString('base64'),...jwtKeys({SUPABASE_JWT_SECRET:secret}),APP_ORIGIN:'http://localhost:3000',
  SUPABASE_PUBLIC_URL:'http://localhost:3000',NEXT_PUBLIC_SUPABASE_URL:'http://gateway:8080',...setupCode(),...planBoardKey()};
}
// An Engine's key (ADR 0018): the installer makes it into the Engine's own file (.engines/first/.env), where only that
// Engine and the installer read it. It never sits in .env.install, the file the app and the worker read their
// environment from (#385).
export const generateEngineKey=()=>randomBytes(32).toString('hex');
// The one-time code in the setup link the installer prints (issue #50); only the app reads it.
const setupCode=()=>({SETUP_CODE:generateSetupCode()});
// The Plan board Add-on's gate key (#1366, addons/plan-board/contract.mjs): held by the app's gate, its worker and the Add-on alone.
// Its database role's password (#1367): the installer gives it to the role and the Add-on alone reads it.
const planBoardKey=()=>({PLAN_BOARD_KEY:randomBytes(32).toString('hex'),PLAN_BOARD_DATABASE_PASSWORD:randomBytes(32).toString('hex')});
// The key Supabase Auth signs every token with (#4456): an ES256 key of the install's own, since Auth signs no OpenID ID
// token with the shared secret, and a client that asks for `openid` (ChatGPT does) was answered 500. Two values, each JSON
// on one line as Docker's and Compose's env files both take it: SUPABASE_JWT_SIGNING_KEYS holds the private key and only
// Auth gets it (GOTRUE_JWT_KEYS); SUPABASE_JWT_VERIFY_KEYS is what the database's API and Storage check a token with. Both
// keep SUPABASE_JWT_SECRET as a key that only verifies, so the anon and service_role keys and every token signed before
// this key still pass. A key made once is kept: a new one would refuse every token of the one before it.
function jwtKeys(env) {
 if(!env.SUPABASE_JWT_SECRET) return {};
 let signing=env.SUPABASE_JWT_SIGNING_KEYS;
 if(!signing) {
  const {kty,crv,x,y,d}=generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'});
  signing=JSON.stringify([{kty,crv,x,y,d,kid:randomUUID(),alg:'ES256',use:'sig',key_ops:['sign']},
   {kty:'oct',k:Buffer.from(env.SUPABASE_JWT_SECRET).toString('base64url'),alg:'HS256',key_ops:['verify']}]);
 }
 return {SUPABASE_JWT_SIGNING_KEYS:signing,SUPABASE_JWT_VERIFY_KEYS:verifyKeys(signing)};
}
// The same keys without the private part; empty when the signing keys cannot be read, which the installer's check names.
function verifyKeys(signing) {
 try { return JSON.stringify({keys:JSON.parse(signing).map(({d,...key})=>({...key,key_ops:['verify']}))}); } catch { return ''; }
}
// The signing keys are Auth's one ES256 key, whose public part checks what its private part signs, and the install's secret.
function signingKeysHold(env) {
 try {
  const [key,secretKey,...extra]=JSON.parse(env.SUPABASE_JWT_SIGNING_KEYS), {d,...publicKey}=key;
  return !extra.length && key.crv==='P-256' && key.alg==='ES256' && !!key.kid && key.key_ops.includes('sign')
   && secretKey.alg==='HS256' && !secretKey.key_ops.includes('sign') && Buffer.from(secretKey.k,'base64url').toString()===env.SUPABASE_JWT_SECRET
   && verify('sha256',Buffer.from('gtmworks'),{key:publicKey,format:'jwk'},sign('sha256',Buffer.from('gtmworks'),{key,format:'jwk'}));
 } catch { return false; }
}
// What an install made before a value existed lacks, generated now so `install.sh update` keeps it upgradable.
export function missingInstallEnv(env) {
 return Object.fromEntries(Object.entries({...setupCode(),...planBoardKey(),...jwtKeys(env)}).filter(([name,value])=>value && !env[name]));
}
// The installer's last line: the setup link while first run is open, the sign-in address after. Nothing else prints the code.
export function readyLine(env,setup) {
 return setup==='open'?`Set up gtmworks with this one-time link: ${setupLink(env.APP_ORIGIN,env.SETUP_CODE)}`
  :`gtmworks is ready: ${env.APP_ORIGIN}/sign-in`;
}

// The containers, and the installer before ADR 0010 (whose update runs this file once downloaded), accept an install
// with no Hermes key yet; `complete` (this installer, after adding what is missing) requires a setup code. A key found
// here is always checked: an install made before ADR 0018 still holds the Engine's key as HERMES_API_KEY until the
// installer moves it into the Engine's own file (#385), and a wrong one is never adopted.
export function validateInstallEnv(env,{complete=false}={}) {
 for(const name of ['POSTGRES_PASSWORD','PGSODIUM_ROOT_KEY','SUPABASE_JWT_SECRET']) {
  if(!/^[a-f0-9]{64}$/.test(env[name] || '') || /^(.)\1+$/.test(env[name])) throw new Error(`${name} must be an install-generated secret`);
 }
 for(const name of ['PLAN_BOARD_KEY','PLAN_BOARD_DATABASE_PASSWORD']) {
  if(env[name]!==undefined && (!/^[a-f0-9]{64}$/.test(env[name]) || /^(.)\1+$/.test(env[name]))) throw new Error(`${name} must be an install-generated secret`);
 }
 if(env.HERMES_API_KEY!==undefined && (!/^[a-f0-9]{64}$/.test(env.HERMES_API_KEY) || /^(.)\1+$/.test(env.HERMES_API_KEY))) throw new Error('HERMES_API_KEY must be an install-generated secret');
 if((complete || env.SETUP_CODE!==undefined) && !isSetupCode(env.SETUP_CODE)) throw new Error('SETUP_CODE must be an install-generated secret');
 if((complete || env.SUPABASE_JWT_SIGNING_KEYS!==undefined) && !signingKeysHold(env)) throw new Error('SUPABASE_JWT_SIGNING_KEYS must be the install-generated keys');
 if((complete || env.SUPABASE_JWT_VERIFY_KEYS!==undefined) && (!env.SUPABASE_JWT_VERIFY_KEYS || env.SUPABASE_JWT_VERIFY_KEYS!==verifyKeys(env.SUPABASE_JWT_SIGNING_KEYS))) throw new Error('SUPABASE_JWT_VERIFY_KEYS must be the public part of SUPABASE_JWT_SIGNING_KEYS');
 for(const [name,role] of KEY_ROLES) if(!supabaseKey(env[name],role,env.SUPABASE_JWT_SECRET)) throw new Error(`${name} must be signed with SUPABASE_JWT_SECRET for ${role}`);
 checkSharedValues(env);
 checkPublicUrl(env);
}

const KEY_ROLES=[['NEXT_PUBLIC_SUPABASE_ANON_KEY','anon'],['SUPABASE_SERVICE_ROLE_KEY','service_role']];
// A Supabase key of the install: an unexpired HS256 token for its role and, given the secret that signed it, signed by it.
function supabaseKey(value,role,secret) {
 const [header,payload,mac,...extra]=(value || '').split('.');
 try {
  const claims=JSON.parse(Buffer.from(payload,'base64url'));
  return !extra.length && !!mac && JSON.parse(Buffer.from(header,'base64url')).alg==='HS256' && claims.role===role && claims.exp>Date.now()/1000
   && (secret===undefined || mac===signature(`${header}.${payload}`,secret));
 } catch { return false; }
}
function checkSharedValues(env) {
 if(new Set(Buffer.from(env.WEBHOOK_ENCRYPTION_KEY || '', 'base64')).size<2) throw new Error('WEBHOOK_ENCRYPTION_KEY must be an install-generated secret');
 checkSettings({...env,NODE_ENV:'production',GTMWORKS_SELF_HOSTED:'true'});
}
function checkPublicUrl(env) {
 const publicUrl=new URL(env.SUPABASE_PUBLIC_URL);
 if(publicUrl.origin!==env.APP_ORIGIN || publicUrl.href!==`${env.APP_ORIGIN}/`) throw new Error('SUPABASE_PUBLIC_URL must equal APP_ORIGIN');
}

// What the web app and the worker get from .env.install, and nothing more (#446): docker-compose.install.yml names each
// value by its own name, and tests/container-env.test.mjs holds the file to these lists. The database password,
// pgsodium's root key, the JWT secret and Auth's signing keys stay with the installer and the database, auth, REST and storage containers:
// the app never reads them, and with them a break-in into the app could sign in to the database as `postgres` or mint a
// token for anyone, past every grant and row-level policy.
const SHARED_ENV=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','WEBHOOK_ENCRYPTION_KEY','APP_ORIGIN'];
export const CONTAINER_ENV={web:[...SHARED_ENV,'SUPABASE_PUBLIC_URL','SETUP_CODE'],worker:SHARED_ENV};
// Values an install may add when it wants what they unlock, each by its own name and empty when not set: the install's
// own Meta app for Meta Ads (#914, docs/connect-meta-ads.md), read by the web app only, on the server; and the Plan board
// Add-on's gate key (#1366), which the app's gate holds with the Add-on (lib/plan-board-gate.mjs) and the worker signs an alert's push
// with (#4439, lib/company-alert-push.mjs); and the install owner's
// key of the Plan board's photo library (#1382, docs/plan-board-photo-library.md), which the gate alone reads; the hosts an
// import of a board may send its key and token to (#1398, PLAN_BOARD_IMPORT_HOSTS), none when empty; and the domain the
// install receives the Plan board's email at with the secret its mail service hands it over with (#1396,
// docs/plan-board-email.md), which the gate alone reads too; the addresses of the Plan board's map, OpenStreetMap's
// when empty (#1389, docs/plan-board-map.md); and the Sentry DSN both the web app and the worker report their own
// failures to, when the install sets one (ADR 0052).
export const OPTIONAL_ENV={web:['META_ADS_CLIENT_ID','META_ADS_CLIENT_SECRET','PLAN_BOARD_KEY','PLAN_BOARD_PHOTOS_KEY','PLAN_BOARD_IMPORT_HOSTS','PLAN_BOARD_RECEIVING_DOMAIN','PLAN_BOARD_RECEIVING_SECRET',
 'PLAN_BOARD_MAP_TILES','PLAN_BOARD_MAP_ATTRIBUTION','PLAN_BOARD_MAP_SATELLITE','PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION','PLAN_BOARD_MAP_SEARCH','SENTRY_DSN'],worker:['PLAN_BOARD_KEY','SENTRY_DSN']};
export const HOST_ONLY_ENV=['POSTGRES_PASSWORD','PGSODIUM_ROOT_KEY','SUPABASE_JWT_SECRET','SUPABASE_JWT_SIGNING_KEYS','SUPABASE_JWT_VERIFY_KEYS'];
// The check each container runs before it starts: its own values are there and well formed, and no host-only secret
// reached it. The keys' signatures are the installer's check (`validate complete`), since checking one needs the secret.
export function validateContainerEnv(env,service) {
 if(!Object.hasOwn(CONTAINER_ENV,service)) throw new Error('validate names the web or worker container');
 for(const name of HOST_ONLY_ENV) if(env[name]!==undefined) throw new Error(`${name} belongs to the installer and the database, not the ${service} container`);
 for(const name of CONTAINER_ENV[service]) if(!env[name]?.trim()) throw new Error(`${name} must be set`);
 for(const [name,role] of KEY_ROLES) if(!supabaseKey(env[name],role)) throw new Error(`${name} must be an install key for ${role}`);
 checkSharedValues(env);
 if(service==='web') {
  if(!isSetupCode(env.SETUP_CODE)) throw new Error('SETUP_CODE must be an install-generated secret');
  checkPublicUrl(env);
 }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 try {
  if(process.argv[2]==='generate') console.log(Object.entries(generateInstallEnv()).map(([name,value])=>`${name}=${value}`).join('\n'));
  else if(process.argv[2]==='engine-key') console.log(generateEngineKey());
  else if(process.argv[2]==='missing') Object.entries(missingInstallEnv(process.env)).forEach(([name,value])=>console.log(`${name}=${value}`));
  else if(process.argv[2]==='validate'&&[undefined,'complete'].includes(process.argv[3])) validateInstallEnv(process.env,{complete:process.argv[3]==='complete'});
  else if(process.argv[2]==='validate'&&Object.hasOwn(CONTAINER_ENV,process.argv[3])) validateContainerEnv(process.env,process.argv[3]);
  else if(process.argv[2]==='ready') console.log(readyLine(process.env,process.argv[3]));
  else throw new Error('usage: install-env.mjs generate | engine-key | missing | validate [complete | web | worker] | ready [open]');
 } catch(error) { console.error(error.message); process.exitCode=1; }
}
