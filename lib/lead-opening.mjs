import { randomUUID } from 'node:crypto';
import { i18n } from './i18n.mjs';

// #434: Lead opens a new Company's first Conversation. When an active Owner opens the main Agent's chat, or an empty
// Conversation with it, while the Company has a model and nothing was written in it yet, the database makes Lead's
// message, in the Owner's language, the first of the Owner's Conversation with it: it says Lead manages the team and asks what the Company sells, to whom, and the goal now
// (open_lead_conversation, once per Company). The Owner's answer goes as their Turn's words alone: the Engine's chat socket
// takes no instructions for a Turn, so the Agent is not told it answers the opening (#1511 notes it for Omar).
// `service` is a service-role client, so nobody else can write Lead's words.

/** Lead's opening, in the Owner's language. @param {string} language @param {{owner:string,lead:string,company:string}} names */
const openingWords=(language,{owner,lead,company})=>i18n(language).t('leadOpening',owner,lead,company);

// #882: in a Company whose Conversations are the Engine's, the opening is no message. An Engine session holds a message
// only once a Run made it, and a Run would put a person's message before it, so the database marks the Conversation the
// main Agent opened (conversations.lead_opening) and the opening is drawn at its top from these words, in the Owner's
// language as they read it (lib/conversation-messages.ts).
/** The opening of a Conversation on the Engine, from its person's name and language and the Agent's and Company's names
 * as the database or the page reads them. @param {{owner?:string|null,language?:string|null,lead:string,company?:string|null}} names */
export const openingFor=({owner,language,lead,company})=>openingWords(language==='ar'?'ar':'en',{owner:String(owner??'').split(' ')[0]||'',lead,company:company??''});

/** The Conversation opened now, or null when the Company is not to be opened (something was written in it already, or
 * `person` is not an active Owner). `conversation` is the one to open when it is the Owner's with Lead, else the id a
 * new one gets. @param {any} service @param {{company:string,person:string,body:string,conversation?:string}} opening
 * @returns {Promise<string|null>} */
async function openFirstConversation(service,{company,person,body,conversation=randomUUID()}) {
 const {data,error}=await service.rpc('open_lead_conversation',{c:company,person,conversation,body});
 if(error) throw new Error(error.message);
 return typeof data==='string'?data:null;
}

/** An Owner's visit to Lead, its empty chat or an empty Conversation with it: the opening is written once the Company has
 * a model (lib/provider-keys.mjs companyHasModel, #422), and never on a read that could not tell. Answers the Conversation
 * opened, or null. @param {any} service @param {{model:Promise<boolean|null>|boolean|null,company:string,person:string,conversation?:string,language:string,owner:string,lead:string,companyName:string}} visit */
export async function openOnVisit(service,{model,company,person,conversation,language,owner,lead,companyName}) {
 if(await model!==true) return null;
 return openFirstConversation(service,{company,person,conversation,body:openingWords(language,{owner:owner.split(' ')[0]||'',lead,company:companyName})});
}
