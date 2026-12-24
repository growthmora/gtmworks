// What a person typed on first run's form, a first-Administrator link's or an Invite link's, kept after `#` beside the
// link's own secret: a refusal, a reload and a press with no connection all come back to it (#3466). No request or log
// carries a fragment. The password is never kept.
const kept=['name','email','company'] as const;
export type Typed=Record<typeof kept[number],string>;
export const typedFromHash=(hash:string):Typed=>{ const fields=new URLSearchParams(hash.replace(/^#/,'')); return {name:fields.get('name')??'',email:fields.get('email')??'',company:fields.get('company')??''}; };
/** Called as the form is sent, before the answer: one that never comes leaves the browser's own error page, whose way back
 * opens this address again. */
export function keepTyped(form:HTMLFormElement,code:string) {
 const data=new FormData(form), fields=new URLSearchParams({code});
 for(const field of kept) { const value=data.get(field); if(typeof value==='string'&&value) fields.set(field,value); }
 window.history.replaceState(window.history.state,'',`#${fields}`);
}
