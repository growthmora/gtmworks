// What a webhook's filters say, in plain words, for its Agent's page (#5330). Hermes keeps them on the webhook's route and reads
// them as gateway/platforms/webhook_filters.py does: a list whose every rule must hold, each one comparison of a field of the
// event, or any, all or not of such rules. A field's name and a value are the sender's or a person's own words, so each is
// isolated: an Arabic value keeps its direction inside the English line.

/** @typedef {(key:string,...values:unknown[])=>string} Say */
const own=(/** @type {unknown} */ value)=>`\u2068${typeof value==='string'?value:JSON.stringify(value)}\u2069`;
const quoted=(/** @type {unknown} */ value)=>typeof value==='string'?`“${own(value)}”`:own(value);
const compared=/** @type {const} */(['equals','not_equals','contains','regex']);

/** @param {Say} t @param {any} rule @param {boolean} [inside] @returns {string} */
function ruleOf(t,rule,inside=false) {
 if(!rule||typeof rule!=='object') return t('webhookFilterOther');
 for(const [kind,word] of [['all','webhookFilterAnd'],['any','webhookFilterOr']]) if(Array.isArray(rule[kind])&&rule[kind].length) {
  const said=rule[kind].map((/** @type {any} */ one)=>ruleOf(t,one,true)).reduceRight((/** @type {string} */ rest,/** @type {string} */ one)=>t(word,one,rest));
  return inside&&rule[kind].length>1?`(${said})`:said;
 }
 if('not' in rule) return t('webhookFilterNot',ruleOf(t,rule.not,true));
 if(typeof rule.field!=='string') return t('webhookFilterOther');
 const field=own(rule.field);
 if('exists' in rule) return t(rule.exists?'webhookFilterThere':'webhookFilterMissing',field);
 if(rule.missing===true) return t('webhookFilterMissing',field);
 const how=compared.find(one=>one in rule);
 if(how) return t(`webhookFilter.${how}`,field,quoted(rule[how]));
 if(Array.isArray(rule.in)) return t('webhookFilter.in',field,rule.in.map(quoted).join(', '));
 return t('webhookFilterOther');
}

/** Each rule an event must pass, in words. @param {Say} t @param {unknown} filters @returns {string[]} */
export const filterWords=(t,filters)=>(Array.isArray(filters)?filters:filters?[filters]:[]).map(one=>ruleOf(t,one));
