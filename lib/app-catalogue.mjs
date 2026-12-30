// The apps a Company's Agents can use (#458): the one list. It holds the ready-made remote servers whose address and
// sign-in kind are known, and one card for a server the Owner adds. Hermes carried most of these in a catalogue of its own
// until v0.23.0 (optional-mcps/*/manifest.yaml); v1.1.0 has none (hermes_cli/web_routers/mcp.py answers an empty list and
// refuses an install), so each stands here at the address Hermes last gave it, under the same key (#4864). Each app is on or off for
// each Agent. Under ADR 0020 an app comes with every tool it lists, reads and writes: gtmworks writes no tool filter.

import { markOf } from './app-mark.mjs';
import { repositoryUrl } from './repository.mjs';

/** @typedef {'ads'|'content'|'communication'|'analytics'|'sales'|'more'} AppCategory */
/** @typedef {'remote'|'own'|'custom'} AppSource */
// What a person types before an App can sign in, and what it is: the address of a server of their own, or the client they
// made at a vendor that registers none by itself, whose secret goes to the profile's own .env.
/** @typedef {{name:string,prompt:string,required:boolean,is:'address'|'clientId'|'clientSecret'}} AppField */
/** @typedef {{command:string,args:string[],keys?:{name:string,file?:true}[]}} AppPreset */
// A vendor that refuses OAuth dynamic client registration (#914) signs in only with a client of the install's own: the
// install settings holding its id and, optionally, its secret, read on the server alone (lib/app-oauth-client.mjs), and
// the page that tells the install owner how to make it.
/** @typedef {{id:string,secret:string,guide:string}} AppOAuthClient */
// `tokenPage`: where the vendor makes the token an App with a header sign-in asks for.
/** @typedef {{key:string,name:string,mark:string,category:AppCategory,source:AppSource,url?:string,docs?:string,tokenPage?:string,auth?:'oauth'|'header'|'none'|'command',care?:'customers'|'money',preset?:AppPreset,oauthClient?:AppOAuthClient,fields?:AppField[]}} App */
// Its tile's letter, for an app with no logo, follows the one rule of markOf (#577).
const app=(/** @type {Omit<App,'mark'>} */ entry)=>Object.freeze({...entry,mark:markOf(entry.name)});

// The guides of the command servers: how to put one in the work sandbox, or where its key comes from (decision 0079).
export const openDesignGuide=`${repositoryUrl}/blob/main/docs/open-design.md`;
export const odooGuide=`${repositoryUrl}/blob/main/docs/odoo.md`;
export const googleAnalyticsGuide=`${repositoryUrl}/blob/main/docs/google-analytics.md`;
export const metaPageGuide=`${repositoryUrl}/blob/main/docs/meta-page.md`;

// An App's tool as the Engine names it, `mcp__<server>__<tool>` (tools/mcp_tool.py): the App's name and the tool's; null for a tool
// of no App. A server the Owner added is named by its key.
/** @param {unknown} name @returns {{app:string,tool:string}|null} */
export const appToolOf=name=>{
 const [,server,tool]=/^mcp__(.+?)__(.*)$/s.exec(String(name))??[];
 return server?{app:apps.find(one=>one.key.replaceAll('-','_')===server)?.name??server,tool}:null;
};

// A server's key; it allows `_` for `hugging_face`, the name Hermes's catalogue gave it.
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

// A server uvx starts runs on the Python of the sandbox's image, whose sitecustomize is its way out (#5145): uv prefers one it
// downloaded for an Agent's work, which has none. Set for these servers alone, as that work may need another version.
const imagePython='UV_PYTHON_PREFERENCE=only-system';

/** @type {readonly App[]} */
export const apps=Object.freeze([
 // The Apps of Hermes's own last catalogue. Each key is the name its manifest gave, so a profile's server is still that App.
 app({key:'airtable',name:'Airtable',category:'content',source:'remote',url:'https://mcp.airtable.com/mcp',auth:'oauth',docs:'https://support.airtable.com/articles/9897799762-using-the-airtable-mcp-server'}),
 app({key:'algolia',name:'Algolia',category:'more',source:'remote',url:'https://mcp.algolia.com/mcp',auth:'oauth',docs:'https://www.algolia.com/doc/guides/model-context-protocol/productivity-mcp'}),
 app({key:'alltrails',name:'AllTrails',category:'more',source:'remote',url:'https://www.alltrails.com/mcp',auth:'none',docs:'https://www.alltrails.com/mcp'}),
 app({key:'amplitude',name:'Amplitude',category:'analytics',source:'remote',url:'https://mcp.amplitude.com/mcp',auth:'oauth',docs:'https://amplitude.com/docs/amplitude-ai/amplitude-mcp'}),
 app({key:'asana',name:'Asana',category:'more',source:'remote',url:'https://mcp.asana.com/v2/mcp',auth:'oauth',docs:'https://developers.asana.com/docs/integrating-with-asanas-mcp-server',
  fields:[{name:'ASANA_CLIENT_ID',prompt:'Asana MCP app Client ID (developer console → your MCP app → OAuth)',required:true,is:'clientId'},
   {name:'ASANA_CLIENT_SECRET',prompt:'Asana MCP app Client secret',required:true,is:'clientSecret'}]}),
 app({key:'atlassian',name:'Atlassian',category:'more',source:'remote',url:'https://mcp.atlassian.com/v1/mcp/authv2',auth:'oauth',docs:'https://support.atlassian.com/rovo/docs/getting-started-with-the-atlassian-remote-mcp-server/'}),
 app({key:'attio',name:'Attio',category:'sales',source:'remote',url:'https://mcp.attio.com/mcp',auth:'oauth',care:'customers',docs:'https://attio.com/help/apps/other-apps/using-the-attio-mcp-server'}),
 app({key:'aws-knowledge',name:'AWS knowledge',category:'more',source:'remote',url:'https://knowledge-mcp.global.api.aws',auth:'none',docs:'https://awslabs.github.io/mcp/servers/aws-knowledge-mcp-server/'}),
 app({key:'betterstack',name:'Better Stack',category:'analytics',source:'remote',url:'https://mcp.betterstack.com',auth:'oauth',docs:'https://betterstack.com/docs/getting-started/integrations/mcp/'}),
 app({key:'buildkite',name:'Buildkite',category:'more',source:'remote',url:'https://mcp.buildkite.com/mcp',auth:'oauth',docs:'https://buildkite.com/docs/apis/mcp-server'}),
 app({key:'calendly',name:'Calendly',category:'sales',source:'remote',url:'https://mcp.calendly.com',auth:'oauth',care:'customers',docs:'https://developer.calendly.com/calendly-mcp-server'}),
 app({key:'canva',name:'Canva',category:'content',source:'remote',url:'https://mcp.canva.com/mcp',auth:'oauth',docs:'https://www.canva.dev/docs/mcp/'}),
 app({key:'circleci',name:'CircleCI',category:'more',source:'remote',url:'https://mcp.circleci.com/v1/mcp',auth:'oauth',docs:'https://circleci.com/docs/guides/toolkit/circleci-mcp-overview/'}),
 app({key:'clickup',name:'ClickUp',category:'more',source:'remote',url:'https://mcp.clickup.com/mcp',auth:'oauth',docs:'https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server'}),
 app({key:'close',name:'Close',category:'sales',source:'remote',url:'https://mcp.close.com/mcp',auth:'oauth',care:'customers',docs:'https://help.close.com/docs/mcp-server'}),
 app({key:'cloudflare',name:'Cloudflare',category:'more',source:'remote',url:'https://mcp.cloudflare.com/mcp?codemode=false',auth:'oauth',docs:'https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/'}),
 app({key:'cloudinary',name:'Cloudinary',category:'content',source:'remote',url:'https://asset-management.mcp.cloudinary.com/mcp',auth:'oauth',docs:'https://cloudinary.com/documentation/cloudinary_llm_mcp'}),
 app({key:'comfy-cloud',name:'Comfy Cloud',category:'content',source:'remote',url:'https://cloud.comfy.org/mcp',auth:'oauth',docs:'https://docs.comfy.org/agent-tools/cloud'}),
 app({key:'context7',name:'Context7',category:'more',source:'remote',url:'https://mcp.context7.com/mcp',auth:'none',docs:'https://context7.com/docs/resources/all-clients'}),
 app({key:'craft',name:'Craft',category:'content',source:'remote',url:'https://mcp.craft.do/my/mcp',auth:'oauth',docs:'https://support.craft.do/hc/en-us/articles/29455875123101'}),
 app({key:'datadog',name:'Datadog',category:'analytics',source:'remote',url:'https://mcp.datadoghq.com/api/unstable/mcp-server/mcp',auth:'oauth',docs:'https://docs.datadoghq.com/bits_ai/mcp_server/'}),
 app({key:'deepwiki',name:'DeepWiki',category:'more',source:'remote',url:'https://mcp.deepwiki.com/mcp',auth:'none',docs:'https://docs.devin.ai/work-with-devin/deepwiki-mcp'}),
 app({key:'dropbox',name:'Dropbox',category:'content',source:'remote',url:'https://mcp.dropbox.com/mcp',auth:'oauth',docs:'https://help.dropbox.com/integrations/connect-dropbox-mcp-server'}),
 app({key:'figma',name:'Figma',category:'content',source:'remote',url:'https://mcp.figma.com/mcp',auth:'oauth',docs:'https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/'}),
 app({key:'fireflies',name:'Fireflies',category:'communication',source:'remote',url:'https://api.fireflies.ai/mcp',auth:'oauth',docs:'https://docs.fireflies.ai/getting-started/mcp-configuration'}),
 app({key:'gamma',name:'Gamma',category:'content',source:'remote',url:'https://mcp.gamma.app/mcp',auth:'oauth',docs:'https://developers.gamma.app/docs/gamma-mcp-server'}),
 app({key:'gitlab',name:'GitLab',category:'more',source:'remote',url:'https://gitlab.com/api/v4/mcp',auth:'oauth',docs:'https://docs.gitlab.com/user/model_context_protocol/mcp_server/'}),
 app({key:'globalping',name:'Globalping',category:'more',source:'remote',url:'https://mcp.globalping.dev/mcp',auth:'oauth',docs:'https://github.com/jsdelivr/globalping-mcp-server'}),
 app({key:'grafana',name:'Grafana',category:'analytics',source:'remote',url:'https://mcp.grafana.com/mcp',auth:'oauth',docs:'https://grafana.com/docs/grafana-cloud/ai-tools/mcp-servers/cloud-mcp/'}),
 // The address in Hermes's own entry answered anyone, so no sign-in is ever asked for there; this one asks (#4791).
 app({key:'hugging_face',name:'Hugging Face',category:'more',source:'remote',auth:'oauth',url:'https://huggingface.co/mcp?login',docs:'https://huggingface.co/docs/hub/agents-mcp'}),
 app({key:'indeed',name:'Indeed',category:'more',source:'remote',url:'https://mcp.indeed.com/claude/mcp',auth:'oauth',docs:'https://docs.indeed.com/indeed-mcp'}),
 app({key:'intercom',name:'Intercom',category:'communication',source:'remote',url:'https://mcp.intercom.com/mcp',auth:'oauth',care:'customers',docs:'https://developers.intercom.com/docs/guides/mcp'}),
 app({key:'kiwi',name:'Kiwi.com',category:'more',source:'remote',url:'https://mcp.kiwi.com',auth:'none',docs:'https://www.kiwi.com/stories/kiwi-mcp-connector/'}),
 app({key:'klaviyo',name:'Klaviyo',category:'communication',source:'remote',url:'https://mcp.klaviyo.com/mcp?core-tools-only=true&disable-tools-with-user-generated-content=true',auth:'oauth',docs:'https://developers.klaviyo.com/en/docs/klaviyo_mcp_server'}),
 app({key:'linear',name:'Linear',category:'more',source:'remote',url:'https://mcp.linear.app/mcp',auth:'oauth',docs:'https://linear.app/docs/mcp'}),
 app({key:'microsoft-learn',name:'Microsoft Learn',category:'more',source:'remote',url:'https://learn.microsoft.com/api/mcp',auth:'none',docs:'https://learn.microsoft.com/en-us/training/support/mcp-get-started'}),
 app({key:'miro',name:'Miro',category:'content',source:'remote',url:'https://mcp.miro.com/',auth:'oauth',docs:'https://developers.miro.com/docs/connecting-to-miro-mcp'}),
 app({key:'mixpanel',name:'Mixpanel',category:'analytics',source:'remote',url:'https://mcp.mixpanel.com/mcp',auth:'oauth',docs:'https://docs.mixpanel.com/docs/mcp'}),
 app({key:'monday',name:'monday.com',category:'more',source:'remote',url:'https://mcp.monday.com/mcp',auth:'oauth',docs:'https://developer.monday.com/apps/docs/mondaycom-mcp-integration'}),
 app({key:'motherduck',name:'MotherDuck',category:'more',source:'remote',url:'https://api.motherduck.com/mcp',auth:'oauth',docs:'https://motherduck.com/docs/key-tasks/ai-and-motherduck/mcp-setup/'}),
 app({key:'n8n-official',name:'n8n',category:'more',source:'remote',docs:'https://docs.n8n.io/connect/connect-to-n8n-mcp-server/',auth:'oauth',
  fields:[{name:'N8N_MCP_SERVER_URL',prompt:'MCP Server URL (n8n Settings > Instance-level MCP > Connect; ends in /mcp-server/http)',required:true,is:'address'}]}),
 app({key:'neon',name:'Neon',category:'more',source:'remote',url:'https://mcp.neon.tech/mcp',auth:'oauth',docs:'https://neon.com/docs/ai/neon-mcp-server'}),
 app({key:'netlify',name:'Netlify',category:'more',source:'remote',url:'https://netlify-mcp.netlify.app/mcp',auth:'oauth',docs:'https://docs.netlify.com/build/build-with-ai/agent-setup-guides/agent-setup-overview/'}),
 app({key:'notion',name:'Notion',category:'content',source:'remote',url:'https://mcp.notion.com/mcp',auth:'oauth',docs:'https://developers.notion.com/docs/mcp'}),
 app({key:'paypal',name:'PayPal',category:'more',source:'remote',url:'https://mcp.paypal.com/sse',auth:'oauth',care:'money',docs:'https://developer.paypal.com/tools/mcp-server/'}),
 app({key:'plaid',name:'Plaid',category:'analytics',source:'remote',url:'https://api.dashboard.plaid.com/mcp/',auth:'oauth',care:'money',docs:'https://plaid.com/docs/resources/mcp/'}),
 app({key:'postman',name:'Postman',category:'more',source:'remote',url:'https://mcp.postman.com/minimal',auth:'oauth',docs:'https://learning.postman.com/docs/reference/postman-api/postman-mcp-server/postman-mcp-remote-server/'}),
 app({key:'prisma-postgres',name:'Prisma Postgres',category:'more',source:'remote',url:'https://mcp.prisma.io/mcp',auth:'oauth',docs:'https://www.prisma.io/docs/postgres/integrations/mcp-server'}),
 app({key:'railway',name:'Railway',category:'more',source:'remote',url:'https://mcp.railway.com',auth:'oauth',docs:'https://docs.railway.com/guides/mcp-server'}),
 app({key:'rentahuman',name:'RentAHuman',category:'more',source:'remote',url:'https://rentahuman.ai/api/mcp',auth:'oauth',docs:'https://rentahuman.ai/docs#mcp'}),
 app({key:'robinhood',name:'Robinhood',category:'more',source:'remote',url:'https://agent.robinhood.com/mcp/trading',auth:'oauth',care:'money',docs:'https://robinhood.com/us/en/support/articles/agentic-trading-overview/'}),
 app({key:'semgrep',name:'Semgrep',category:'more',source:'remote',url:'https://mcp.semgrep.ai/mcp',auth:'oauth',docs:'https://semgrep.dev/docs/mcp'}),
 app({key:'sentry',name:'Sentry',category:'analytics',source:'remote',url:'https://mcp.sentry.dev/mcp',auth:'oauth',docs:'https://docs.sentry.io/product/sentry-mcp/'}),
 app({key:'square',name:'Square',category:'more',source:'remote',url:'https://mcp.squareup.com/sse',auth:'oauth',care:'money',docs:'https://developer.squareup.com/docs/mcp'}),
 app({key:'strava',name:'Strava',category:'more',source:'remote',url:'https://mcp.strava.com/mcp',auth:'oauth',docs:'https://support.strava.com/en-us/articles/15401531-strava-mcp-connector'}),
 app({key:'stripe',name:'Stripe',category:'more',source:'remote',url:'https://mcp.stripe.com',auth:'oauth',care:'money',docs:'https://docs.stripe.com/mcp'}),
 app({key:'supabase',name:'Supabase',category:'more',source:'remote',url:'https://mcp.supabase.com/mcp',auth:'oauth',docs:'https://supabase.com/docs/guides/ai-tools/mcp'}),
 app({key:'todoist',name:'Todoist',category:'more',source:'remote',url:'https://ai.todoist.net/mcp',auth:'oauth',docs:'https://www.todoist.com/help/articles/todoist-mcp-server'}),
 app({key:'trivago',name:'trivago',category:'more',source:'remote',url:'https://mcp.trivago.com/mcp',auth:'none',docs:'https://mcp.trivago.com/mcp'}),
 app({key:'twelve-data',name:'Twelve Data',category:'analytics',source:'remote',url:'https://mcp.twelvedata.com/mcp',auth:'oauth',docs:'https://twelvedata.com/docs'}),
 app({key:'twilio-docs',name:'Twilio docs',category:'more',source:'remote',url:'https://mcp.twilio.com/docs',auth:'none',docs:'https://www.twilio.com/docs/ai/mcp'}),
 app({key:'unreal-engine',name:'Unreal Engine',category:'more',source:'remote',url:'http://127.0.0.1:8000/mcp',auth:'none',docs:'https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor'}),
 app({key:'vercel',name:'Vercel',category:'more',source:'remote',url:'https://mcp.vercel.com',auth:'oauth',docs:'https://vercel.com/docs/mcp'}),
 app({key:'webflow',name:'Webflow',category:'content',source:'remote',url:'https://mcp.webflow.com/mcp',auth:'oauth',docs:'https://developers.webflow.com/mcp/reference/getting-started'}),
 app({key:'wolfram',name:'Wolfram',category:'more',source:'remote',url:'https://agenttools.wolfram.com/mcp',auth:'none',docs:'https://www.wolfram.com/agent-tools/'}),
 app({key:'wordpress-com',name:'WordPress.com',category:'content',source:'remote',url:'https://public-api.wordpress.com/wpcom/v2/mcp/v1',auth:'oauth',docs:'https://developer.wordpress.com/docs/mcp/'}),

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
  preset:Object.freeze({command:'env',args:Object.freeze(['ODOO_URL=https://your-company.odoo.com','ODOO_YOLO=read','ODOO_RPC_TRANSPORT=json2',imagePython,'/usr/local/bin/uvx','mcp-server-odoo==0.9.0']),
   keys:Object.freeze([Object.freeze({name:'ODOO_API_KEY'})])})}),
 // https://github.com/googleanalytics/google-analytics-mcp
 app({key:'google-analytics',name:'Google Analytics',category:'analytics',source:'own',auth:'command',docs:googleAnalyticsGuide,
  preset:Object.freeze({command:'env',args:Object.freeze([imagePython,'/usr/local/bin/uvx','analytics-mcp==1.1.0']),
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

// The part of a server's settings its sign-in needs, written before one or a turn-on (deep-merged by the Engine): the
// sign-in returning to gtmworks and, for a vendor that refuses dynamic registration, the install's own client, so Hermes
// skips registration. No tool filter: an app gives an Agent every tool it lists (ADR 0020).
/** @typedef {{id:string,secret?:string}} OAuthClient */
/** @param {string|null} redirectUri @param {OAuthClient|null} [client] */
export const oauthConfig=(redirectUri,client)=>redirectUri?{oauth:{redirect_uri:redirectUri,...(client?{client_id:client.id,...(client.secret?{client_secret:client.secret}:{})}:{})}}:{};
/** @param {{key:string,auth?:string}} entry @param {string|null} redirectUri @param {OAuthClient|null} [client] */
export const appConfig=(entry,redirectUri,client)=>({mcp_servers:{[entry.key]:{enabled:true,...(entry.auth==='oauth'?oauthConfig(redirectUri,client):{})}}});
// A server's address: http or https, with no credentials and no more than a server address needs.
/** @param {unknown} value */
export const serverAddressOk=value=>{
 if(typeof value!=='string'||!value||value.length>2000||/[\s\u0000-\u001f]/.test(value)) return false;
 try { const url=new URL(value); return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&Boolean(url.hostname); } catch { return false; }
};

// What an App answers to in the Connect apps search (#201, #3236): its name, then its use line, its
// alias and its category; never its "Can" line, the same "reads and writes" on almost every App, which made "ads" find all.
/** @param {{name:string,style:string,category:string}} app @param {Record<string,string>[]} catalogues */
export const appSearchWords=({name,style,category},catalogues)=>[name,...catalogues.flatMap(words=>[`use.${style}`,`alias.${style}`,`category.${category}`].map(key=>words[key]))].filter(Boolean).join(' ');
