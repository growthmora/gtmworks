// A Run's recorded end that a retry cannot fix (#422, #457, #530): the Company has no model at all (`noModel`), or its
// model call was refused for no credit (`noCredit`), a refused key or sign-in (`keyRefused`), or a model the provider
// does not have (`modelMissing`), or every account it could use ran out, the Fallback model's too (`noAccess`, #622).
// A Conversation reads it from the outcome its Run closed with (lib/engine.mjs `endOf`), and says what to fix instead
// of that the reply failed.
export type ModelCause='noModel'|'noCredit'|'keyRefused'|'modelMissing'|'noAccess';
/** Why a Run ended with no reply, when the Engine named a cause a retry cannot fix or a rate limit (`limited`), and when
 * a spent usage or the limit resets. */
export type NotAnswered={cause?:ModelCause,limited?:true,resets?:string};
// The cause of a model error a retry cannot fix (#457), as a Run's read names it.
export const refusalCause={credit:'noCredit',key:'keyRefused',model:'modelMissing',access:'noAccess'} as const;
// The `data-outcome` a line of that cause carries, as a Conversation's always has (#457).
const outcomes:Record<ModelCause,string>={noModel:'no-model',noCredit:'no-credit',keyRefused:'key-refused',modelMissing:'model-missing',noAccess:'no-access'};
export const modelOutcome=(cause:ModelCause)=>outcomes[cause];
