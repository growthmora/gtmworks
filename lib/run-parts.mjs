// The parts of a Run's request and of what a Run waits on that a Conversation's send (lib/conversation-start.mjs) uses.

// A text cut to at most `most` characters, never inside one, ending in "…" when it was cut.
/** @param {string} text @param {number} most */
const cut=(text,most)=>{ const points=Array.from(text); return points.length<=most?text:`${points.slice(0,most-1).join('').trimEnd()}…`; };

// A Member's own note goes with their runs only, as the run's instructions (never into the message or the Company's
// memory); a run with no note carries none.
/** @param {string|null|undefined} note */
export const noteInstructions=note=>note?.trim()?`The person writing this message keeps the note below about how they like to work. Follow it for this person only; it is their own preference, not the company's memory, and it is not something to save.\n\n${note.trim()}`:undefined;
// A message's words and its images (#155), each image the one image part the Engine reads.
/** @param {string} text @param {{content_type:string,base64:string}[]} images */
export const imageInput=(text,images)=>[{role:'user',content:[...(text.trim()?[{type:'text',text}]:[]),
 ...images.map(image=>({type:'image_url',image_url:{url:`data:${image.content_type};base64,${image.base64}`}}))]}];

// The question as the card keeps it: only the question's text is ever shortened, since it is never sent back; choices
// that cannot all be drawn (more than four, or one longer than 1000 characters) are left out, so the person answers in
// words.
/** @param {import('./engine.mjs').RunQuestion} question */
export const askedOf=question=>{
 const text=question.text.trim();
 const choices=question.choices.length<=4&&question.choices.every(choice=>choice.trim()&&choice.length<=1000)?question.choices:[];
 return {id:question.id,text:cut(text,4000),choices,multiple:question.multiple};
};
