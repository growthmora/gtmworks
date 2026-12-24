// The apps a Company's Agents can use (#458): the one list. It holds every entry of the bundled Engine's own catalogue
// (Hermes v0.23.0 optional-mcps/*/manifest.yaml, keyed by the name the Engine gives it), gtmworks's ready-made remote
// servers whose address and sign-in kind are known, and one card for a server the Owner adds. Each app is on or off for
// each Agent. Under ADR 0020 an app comes with every tool it lists, reads and writes: gtmworks writes no tool filter.

import { markOf } from './app-mark.mjs';
import { repositoryUrl } from './repository.mjs';

/** @typedef {'ads'|'content'|'communication'|'analytics'|'sales'|'more'} AppCategory */
/** @typedef {'engine'|'remote'|'own'|'custom'} AppSource */
/** @typedef {{command:string,args:string[],keys?:{name:string,file?:true}[]}} AppPreset */
// A vendor that refuses OAuth dynamic client registration (#914) signs in only with a client of the install's own: the
// install settings holding its id and, optionally, its secret, read on the server alone (lib/app-oauth-client.mjs), and
// the page that tells the install owner how to make it.
/** @typedef {{id:string,secret:string,guide:string}} AppOAuthClient */
// `tokenPage`: where the vendor makes the token an App with a header sign-in asks for.
/** @typedef {{key:string,name:string,mark:string,category:AppCategory,source:AppSource,url?:string,docs?:string,tokenPage?:string,auth?:'oauth'|'header'|'none'|'command',care?:'customers'|'money',preset?:AppPreset,oauthClient?:AppOAuthClient}} App */
// Its tile's letter, for an app with no logo, follows the one rule of markOf (#577).
const app=(/** @type {Omit<App,'mark'>} */ entry)=>Object.freeze({...entry,mark:markOf(entry.name)});

// The guides of the command servers: how to put one in the work sandbox, or where its key comes from (decision 0079).
export const openDesignGuide=`${repositoryUrl}/blob/main/docs/open-design.md`;
export const odooGuide=`${repositoryUrl}/blob/main/docs/odoo.md`;
export const googleAnalyticsGuide=`${repositoryUrl}/blob/main/docs/google-analytics.md`;
export const metaPageGuide=`${repositoryUrl}/blob/main/docs/meta-page.md`;

// An Engine key is the manifest's name; a server key gtmworks makes allows `_` for the Engine's own `hugging_face`.
export const appKey=/^[a-z][a-z0-9_-]{0,63}$/;
// The key of a server the Owner names: its words, hyphenated.
/** @param {unknown} name */
export const serverKeyOf=name=>typeof name==='string'?name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64):'';
// The name Hermes keeps a token server's bearer token under in the profile's .env (v0.23.0 hermes_cli/mcp_config.py
// _env_key_for_server): what Remove deletes (#2850) and a new token replaces (#2851), named in the Activity log, never a value.
/** @param {string} key */
export const tokenKeyName=key=>`MCP_${String(key).toUpperCase().replace(/[^A-Z0-9]/g,'_')}_API_KEY`;
// The Activity log takes a key name of up to 64 characters (app_env_names_ok): a token server's key of up to 52.
export const tokenNameFits=key=>tokenKeyName(key).length<=64;

/** @type {readonly App[]} */
export const apps=Object.freeze([
 // The pinned Engine's catalogue. Its name is the key exactly as the manifest gives it.
 app({key:'airtable',name:'Airtable',category:'content',source:'engine',auth:'oauth'}),
 app({key:'algolia',name:'Algolia',category:'more',source:'engine',auth:'oauth'}),
 app({key:'alltrails',name:'AllTrails',category:'more',source:'engine',auth:'none'}),
 app({key:'amplitude',name:'Amplitude',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'asana',name:'Asana',category:'more',source:'engine',auth:'oauth'}),
 app({key:'atlassian',name:'Atlassian',category:'more',source:'engine',auth:'oauth'}),
 app({key:'attio',name:'Attio',category:'sales',source:'engine',auth:'oauth',care:'customers'}),
 app({key:'aws-knowledge',name:'AWS knowledge',category:'more',source:'engine',auth:'none'}),
 app({key:'betterstack',name:'Better Stack',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'buildkite',name:'Buildkite',category:'more',source:'engine',auth:'oauth'}),
 app({key:'calendly',name:'Calendly',category:'sales',source:'engine',auth:'oauth',care:'customers'}),
 app({key:'canva',name:'Canva',category:'content',source:'engine',auth:'oauth'}),
 app({key:'circleci',name:'CircleCI',category:'more',source:'engine',auth:'oauth'}),
 app({key:'clickup',name:'ClickUp',category:'more',source:'engine',auth:'oauth'}),
 app({key:'close',name:'Close',category:'sales',source:'engine',auth:'oauth',care:'customers'}),
 app({key:'cloudflare',name:'Cloudflare',category:'more',source:'engine',auth:'oauth'}),
 app({key:'cloudinary',name:'Cloudinary',category:'content',source:'engine',auth:'oauth'}),
 app({key:'comfy-cloud',name:'Comfy Cloud',category:'content',source:'engine',auth:'oauth'}),
 app({key:'context7',name:'Context7',category:'more',source:'engine',auth:'none'}),
 app({key:'craft',name:'Craft',category:'content',source:'engine',auth:'oauth'}),
 app({key:'datadog',name:'Datadog',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'deepwiki',name:'DeepWiki',category:'more',source:'engine',auth:'none'}),
 app({key:'dropbox',name:'Dropbox',category:'content',source:'engine',auth:'oauth'}),
 app({key:'figma',name:'Figma',category:'content',source:'engine',auth:'oauth'}),
 app({key:'fireflies',name:'Fireflies',category:'communication',source:'engine',auth:'oauth'}),
 app({key:'gamma',name:'Gamma',category:'content',source:'engine',auth:'oauth'}),
 app({key:'gitlab',name:'GitLab',category:'more',source:'engine',auth:'oauth'}),
 app({key:'globalping',name:'Globalping',category:'more',source:'engine',auth:'oauth'}),
 app({key:'grafana',name:'Grafana',category:'analytics',source:'engine',auth:'oauth'}),
 // The address in the Engine's own entry answers anyone, so no sign-in is ever asked for there; this one asks (#4791).
 app({key:'hugging_face',name:'Hugging Face',category:'more',source:'engine',auth:'oauth',url:'https://huggingface.co/mcp?login'}),
 app({key:'indeed',name:'Indeed',category:'more',source:'engine',auth:'oauth'}),
 app({key:'intercom',name:'Intercom',category:'communication',source:'engine',auth:'oauth',care:'customers'}),
 app({key:'kiwi',name:'Kiwi.com',category:'more',source:'engine',auth:'none'}),
 app({key:'klaviyo',name:'Klaviyo',category:'communication',source:'engine',auth:'oauth'}),
 app({key:'linear',name:'Linear',category:'more',source:'engine',auth:'oauth'}),
 app({key:'microsoft-learn',name:'Microsoft Learn',category:'more',source:'engine',auth:'none'}),
 app({key:'miro',name:'Miro',category:'content',source:'engine',auth:'oauth'}),
 app({key:'mixpanel',name:'Mixpanel',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'monday',name:'monday.com',category:'more',source:'engine',auth:'oauth'}),
 app({key:'motherduck',name:'MotherDuck',category:'more',source:'engine',auth:'oauth'}),
 app({key:'n8n-official',name:'n8n',category:'more',source:'engine',auth:'oauth'}),
 app({key:'neon',name:'Neon',category:'more',source:'engine',auth:'oauth'}),
 app({key:'netlify',name:'Netlify',category:'more',source:'engine',auth:'oauth'}),
 app({key:'notion',name:'Notion',category:'content',source:'engine',auth:'oauth'}),
 app({key:'paypal',name:'PayPal',category:'more',source:'engine',auth:'oauth',care:'money'}),
 app({key:'plaid',name:'Plaid',category:'analytics',source:'engine',auth:'oauth',care:'money'}),
 app({key:'postman',name:'Postman',category:'more',source:'engine',auth:'oauth'}),
 app({key:'prisma-postgres',name:'Prisma Postgres',category:'more',source:'engine',auth:'oauth'}),
 app({key:'railway',name:'Railway',category:'more',source:'engine',auth:'oauth'}),
 app({key:'rentahuman',name:'RentAHuman',category:'more',source:'engine',auth:'oauth'}),
 app({key:'robinhood',name:'Robinhood',category:'more',source:'engine',auth:'oauth',care:'money'}),
 app({key:'semgrep',name:'Semgrep',category:'more',source:'engine',auth:'oauth'}),
 app({key:'sentry',name:'Sentry',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'square',name:'Square',category:'more',source:'engine',auth:'oauth',care:'money'}),
 app({key:'strava',name:'Strava',category:'more',source:'engine',auth:'oauth'}),
 app({key:'stripe',name:'Stripe',category:'more',source:'engine',auth:'oauth',care:'money'}),
 app({key:'supabase',name:'Supabase',category:'more',source:'engine',auth:'oauth'}),
 app({key:'todoist',name:'Todoist',category:'more',source:'engine',auth:'oauth'}),
 app({key:'trivago',name:'trivago',category:'more',source:'engine',auth:'none'}),
 app({key:'twelve-data',name:'Twelve Data',category:'analytics',source:'engine',auth:'oauth'}),
 app({key:'twilio-docs',name:'Twilio docs',category:'more',source:'engine',auth:'none'}),
 app({key:'unreal-engine',name:'Unreal Engine',category:'more',source:'engine',auth:'none'}),
 app({key:'vercel',name:'Vercel',category:'more',source:'engine',auth:'oauth'}),
 app({key:'webflow',name:'Webflow',category:'content',source:'engine',auth:'oauth'}),
 app({key:'wolfram',name:'Wolfram',category:'more',source:'engine',auth:'none'}),
 app({key:'wordpress-com',name:'WordPress.com',category:'content',source:'engine',auth:'oauth'}),

 // gtmworks's ready-made remote servers. Each is added through the same path as an Owner's own server, with the address
 // and sign-in kind filled in, and each carries the vendor's own documentation page. A vendor with no official public
 // remote server is left out, never guessed.
 // https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started
 // Meta refuses dynamic registration: a client other than Meta's own listed ones signs in with its own Meta app (#914).
 app({key:'meta-ads',name:'Meta Ads',category:'ads',source:'remote',url:'https://mcp.facebook.com/ads',auth:'oauth',care:'money',docs:'https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started',
  oauthClient:{id:'META_ADS_CLIENT_ID',secret:'META_ADS_CLIENT_SECRET',guide:`${repositoryUrl}/blob/main/docs/connect-meta-ads.md`}}),
 // https://github.com/github/github-mcp-server
 // GitHub's server takes no dynamic registration, and the pinned Engine cannot read the token answer of a GitHub App or an OAuth
 // App (docs/engine-probes/app-box.md B9), so it signs in with a fine-grained token its person makes (#4561): the repositories,
 // the permissions and the end date are theirs to choose, on a page that opens with these filled in.
 app({key:'github',name:'GitHub',category:'more',source:'remote',url:'https://api.githubcopilot.com/mcp/',auth:'header',docs:'https://github.com/github/github-mcp-server',
  tokenPage:'https://github.com/settings/personal-access-tokens/new?name=gtmworks&expires_in=90&contents=read&issues=write'}),
 // https://ads.tiktok.com/resources/help/article/about-tiktok-for-business-mcp-server
 app({key:'tiktok-ads',name:'TikTok Ads',category:'ads',source:'remote',url:'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-flat',auth:'oauth',care:'money',docs:'https://ads.tiktok.com/resources/help/article/about-tiktok-for-business-mcp-server'}),
 // https://docs.apollo.io/docs/apollo-mcp
 app({key:'apollo',name:'Apollo',category:'sales',source:'remote',url:'https://mcp.apollo.io/mcp',auth:'oauth',docs:'https://docs.apollo.io/docs/apollo-mcp'}),
 // https://developer.semrush.com/api/introduction/semrush-mcp
 app({key:'semrush',name:'Semrush',category:'analytics',source:'remote',url:'https://mcp.semrush.com/v2/mcp',auth:'oauth',docs:'https://developer.semrush.com/api/introduction/semrush-mcp'}),
 // https://docs.ahrefs.com/mcp/docs/introduction
 app({key:'ahrefs',name:'Ahrefs',category:'analytics',source:'remote',url:'https://api.ahrefs.com/mcp/mcp',auth:'oauth',docs:'https://docs.ahrefs.com/mcp/docs/introduction'}),
 // https://mcp.supermetrics.com/docs
 app({key:'supermetrics',name:'Supermetrics',category:'analytics',source:'remote',url:'https://mcp.supermetrics.com/mcp',auth:'oauth',docs:'https://mcp.supermetrics.com/docs'}),
 // https://developers.similarweb.com/docs/similarweb-mcp
 app({key:'similarweb',name:'Similarweb',category:'analytics',source:'remote',url:'https://mcp.similarweb.com',auth:'header',docs:'https://developers.similarweb.com/docs/similarweb-mcp'}),
 // https://developers.brevo.com/docs/mcp-protocol
 app({key:'brevo',name:'Brevo',category:'communication',source:'remote',url:'https://mcp.brevo.com/v1/brevo/mcp',auth:'header',docs:'https://developers.brevo.com/docs/mcp-protocol'}),
 // https://mailchimp.com/developer/transactional/guides/how-to-use-mailchimps-transactional-messaging-mcp/
 app({key:'mailchimp-transactional',name:'Mailchimp Transactional',category:'communication',source:'remote',url:'https://mandrillapp.com/mcp',auth:'header',docs:'https://mailchimp.com/developer/transactional/guides/how-to-use-mailchimps-transactional-messaging-mcp/'}),
 // https://docs.zapier.com/mcp/get-started/authentication
 app({key:'zapier',name:'Zapier',category:'more',source:'remote',url:'https://mcp.zapier.com/api/v1/connect',auth:'oauth',docs:'https://docs.zapier.com/mcp/get-started/authentication'}),
 // https://developers.make.com/mcp-server/make-mcp-server
 app({key:'make',name:'Make',category:'more',source:'remote',url:'https://mcp.make.com/v2',auth:'oauth',docs:'https://developers.make.com/mcp-server/make-mcp-server'}),
 // https://developers.buffer.com/guides/integrations/mcp
 app({key:'buffer',name:'Buffer',category:'content',source:'remote',url:'https://mcp.buffer.com/mcp',auth:'oauth',docs:'https://developers.buffer.com/guides/integrations/mcp'}),
 // https://www.hootsuite.com/integrations/mcp
 app({key:'hootsuite-content',name:'Hootsuite content',category:'content',source:'remote',url:'https://mcp.hootsuite.com/perch',auth:'oauth',docs:'https://www.hootsuite.com/integrations/mcp'}),
 // https://www.hootsuite.com/integrations/mcp
 app({key:'hootsuite-inbox',name:'Hootsuite inbox',category:'communication',source:'remote',url:'https://mcp.hootsuite.com/nest',auth:'oauth',docs:'https://www.hootsuite.com/integrations/mcp'}),
 // https://www.hootsuite.com/integrations/mcp
 app({key:'hootsuite-listening',name:'Hootsuite listening',category:'analytics',source:'remote',url:'https://mcp.hootsuite.com/lumen',auth:'oauth',docs:'https://www.hootsuite.com/integrations/mcp'}),
 // https://www.typeform.com/developers/mcp/
 app({key:'typeform',name:'Typeform',category:'content',source:'remote',url:'https://api.typeform.com/mcp',auth:'oauth',docs:'https://www.typeform.com/developers/mcp/'}),
 // https://university.clay.com/docs/connect-to-clay-mcp
 app({key:'clay',name:'Clay',category:'sales',source:'remote',url:'https://api.clay.com/v3/mcp',auth:'oauth',docs:'https://university.clay.com/docs/connect-to-clay-mcp'}),
 // https://docs.lusha.com/mcp-docs
 app({key:'lusha',name:'Lusha',category:'sales',source:'remote',url:'https://mcp.lusha.com',auth:'oauth',docs:'https://docs.lusha.com/mcp-docs',care:'customers'}),
 // https://docs.x.com/tools/mcp
 app({key:'x',name:'X',category:'communication',source:'remote',url:'https://api.x.com/mcp',auth:'header',docs:'https://docs.x.com/tools/mcp'}),

 // Command servers the Owner runs (decision 0079, ADR 0035): presets of the own-tool card in "A command in the work sandbox"
 // mode, with their name, command, arguments and key names filled in and all editable. Open Design runs in the sandbox's home
 // (kept on the Company's work disk, out of the Library), where its guide places it; the others start a program the sandbox's
 // image has (#4833, held by scripts/check-work-sandbox.mjs), so their guides only say where the key comes from. The preset
 // only fills the form.
 // https://github.com/nexu-io/open-design
 app({key:'open-design',name:'Open Design',category:'content',source:'own',auth:'command',docs:openDesignGuide,
  preset:Object.freeze({command:'node',args:Object.freeze(['/home/pn/open-design/apps/daemon/dist/cli.js','mcp','--daemon-url','http://127.0.0.1:7456'])})}),
 // https://github.com/ivnvxd/mcp-server-odoo
 app({key:'odoo',name:'Odoo',category:'sales',source:'own',auth:'command',docs:odooGuide,
  preset:Object.freeze({command:'env',args:Object.freeze(['ODOO_URL=https://your-company.odoo.com','ODOO_YOLO=read','ODOO_RPC_TRANSPORT=json2','/usr/local/bin/uvx','mcp-server-odoo==0.9.0']),
   keys:Object.freeze([Object.freeze({name:'ODOO_API_KEY'})])})}),
 // https://github.com/googleanalytics/google-analytics-mcp
 app({key:'google-analytics',name:'Google Analytics',category:'analytics',source:'own',auth:'command',docs:googleAnalyticsGuide,
  preset:Object.freeze({command:'/usr/local/bin/uvx',args:Object.freeze(['analytics-mcp==1.1.0']),
   keys:Object.freeze([Object.freeze({name:'GOOGLE_APPLICATION_CREDENTIALS',file:true})])})}),
 // https://github.com/IvanBBaev/facebook-mcp
 app({key:'meta-page',name:'Meta Page',category:'communication',source:'own',auth:'command',docs:metaPageGuide,
  preset:Object.freeze({command:'env',args:Object.freeze(['FB_TOOL_PACKAGES=reader,insights,moderation','FB_PACKAGES_READONLY=all','npx','--yes','@ivanbaev/facebook-mcp@0.8.0']),
   keys:Object.freeze([Object.freeze({name:'FB_PAGE_TOKEN'}),Object.freeze({name:'FB_PAGE_ID'})])})}),

 // The Owner's own server: the form, not a connection of its own. Its key is never a server's.
 app({key:'own',name:'Your own tool (MCP)',category:'more',source:'own'}),
]);

/** @param {unknown} key */
export const appByKey=key=>apps.find(entry=>entry.key===key);
// An app gtmworks connects itself, from the Engine's catalogue or a ready-made address: not a card of the own-tool form,
// whose key, once added, is a server the Owner added like any other.
/** @param {unknown} key */
export const offeredApp=key=>{ const entry=appByKey(key); return entry&&entry.source!=='own'?entry:undefined; };
// The preset whose name a server has (Open Design, decision 0079), or undefined.
/** @param {unknown} key */
export const presetOf=key=>{ const entry=appByKey(key); return entry?.preset?entry:undefined; };
// A server gtmworks found in an Agent's profile: its name is its key. A command server added under a preset's name keeps
// the preset's name, category and guide on its card; any other server of that name is the Owner's own. Frozen, as
// catalogue entries are, because it travels to the browser as a card.
/** @param {string} key @param {{command?:boolean}} [kind] @returns {App} */
export const customApp=(key,{command=false}={})=>{
 const preset=command?presetOf(key):undefined;
 return Object.freeze({key,name:preset?.name??key,mark:preset?.mark??markOf(key),category:preset?.category??'more',source:'custom',...(preset?.docs?{docs:preset.docs}:{})});
};

// An app an Agent names in words (a request's apps #17, a handed step's app #139): the known app of that name, in any
// case, among the ready-made roles' apps and this list, or undefined.
const known=apps.filter(entry=>entry.key!=='own');
/** @param {string} name @returns {{key:string,name:string,mark:string}|undefined} */
export function knownApp(name) {
 const asked=name.trim().toLowerCase();
 return known.find(entry=>entry.name.toLowerCase()===asked);
}

// What a Company sees of an app: connected (its sign-in works), waiting (it is on and nobody has signed in to it yet: the
// Engine holds no token for it, #1362), attention (the server answered and refused: a token that was revoked or a vendor
// that does not answer), unchecked (the Engine itself gave no answer, so the app is not judged and its card never asks for
// a new sign-in, #1025) or off. An app that is on reads checking while its own test has not answered yet (#770, #898): the
// list never waits for it.
/** @typedef {'connected'|'waiting'|'attention'|'unchecked'|'off'|'checking'} AppState */
/** A test's state as testServer gives it (#458): only the server's own refusal is attention and only the Engine's "no
 *  token" is waiting; the Engine's refusal or its silence says nothing of the app.
 *  @param {boolean} installed @param {'connected'|'waiting'|'attention'|'refused'|'failed'|'unreachable'} tested */
export const appState=(installed,tested)=>!installed?'off':tested==='connected'||tested==='waiting'||tested==='attention'?tested:'unchecked';
// An app is on per Agent (#30): each Agent's state is its own profile's. The card shows one state for all of them:
// connected when any Agent with a profile of its own is connected, else checking while any of them is still being tested,
// else attention when any of them is (a sign-in that broke outranks one never made, and a real refusal a test that did
// not run), else waiting, else unchecked, else off. An Agent still on the main Agent's profile adds nothing of its own.
/** @param {{own:boolean,state:AppState|null}[]} agents @returns {AppState} */
export const mergedState=agents=>{
 const states=agents.filter(agent=>agent.own).map(agent=>agent.state);
 return /** @type {AppState[]} */ (['connected','checking','attention','waiting','unchecked']).find(state=>states.includes(state))??'off';
};
// The Company's apps told by state (#1362): "connected" counts only the apps connected; those that wait for a sign-in or
// need attention are told beside it, never inside it. `checking` is the apps whose own test has not answered (#2513):
// while there is one, the connected number is not final, so a screen shows no number until it ends.
/** @param {readonly {state:AppState}[]} items */
export const appsTally=items=>({connected:items.filter(item=>item.state==='connected').length,waiting:items.filter(item=>item.state==='waiting').length,attention:items.filter(item=>item.state==='attention').length,checking:items.filter(item=>item.state==='checking').length});

// The Connect apps list's groups (#2513): "Connected" holds the apps that work; every other app that is on waits for
// something from the person (a first sign-in, a reconnect, a test to try again); the rest are off. An app whose test has
// not answered yet asks nothing of anyone (#3042): it stays under "Connected", as the approved reference draws it, whose
// count a screen holds back while one is checked, and moves to "Waiting for you" only once its test says it waits.
/** @param {readonly {state:AppState}[]} items */
export const appsGroups=items=>({connected:items.filter(item=>item.state==='connected'||item.state==='checking'),waiting:items.filter(item=>!['connected','checking','off'].includes(item.state)),off:items.filter(item=>item.state==='off')});

// The fragment of a profile's config written before a sign-in or a turn-on (deep-merged by the Engine): the server on, at the
// address gtmworks names for an Engine App whose own never asks for a sign-in (#4791), and, for OAuth, the sign-in returning
// to gtmworks and, for a vendor that refuses dynamic registration, the install's own client, so Hermes skips registration
// (tools/mcp_oauth.py). No tool filter: an app gives an Agent every tool it lists (ADR 0020).
/** @typedef {{id:string,secret?:string}} OAuthClient */
/** @param {string|null} redirectUri @param {OAuthClient|null} [client] */
export const oauthConfig=(redirectUri,client)=>redirectUri?{oauth:{redirect_uri:redirectUri,...(client?{client_id:client.id,...(client.secret?{client_secret:client.secret}:{})}:{})}}:{};
/** @param {App} entry @param {string|null} redirectUri @param {OAuthClient|null} [client] */
export const appConfig=(entry,redirectUri,client)=>({mcp_servers:{[entry.key]:{enabled:true,...(entry.source==='engine'&&entry.url?{url:entry.url}:{}),...(entry.auth==='oauth'?oauthConfig(redirectUri,client):{})}}});

// What an App answers to in the Connect apps search (#201, #3236): its name, then its use line, its
// alias and its category; never its "Can" line, the same "reads and writes" on almost every App, which made "ads" find all.
/** @param {{name:string,style:string,category:string}} app @param {Record<string,string>[]} catalogues */
export const appSearchWords=({name,style,category},catalogues)=>[name,...catalogues.flatMap(words=>[`use.${style}`,`alias.${style}`,`category.${category}`].map(key=>words[key]))].filter(Boolean).join(' ');
