import type { KeyboardEvent } from 'react';

// Ctrl+Enter, ⌘+Enter on a Mac, in a field of several lines: Enter alone starts a new line there, so this is the key that
// saves what is written, in every such field of the app (#5271).

/** Runs `save` when `event` is that key: once for each press of it, and never on a word still being composed. */
export function saveKey(event:KeyboardEvent<HTMLElement>,save:()=>void) {
 if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.nativeEvent.isComposing) return;
 event.preventDefault();
 if(!event.repeat) save();
}

/** The `onKeyDown` of a field in a form: the key presses the form's own button, so one that rests stays resting. */
export const saveFormKey=(event:KeyboardEvent<HTMLTextAreaElement>)=>saveKey(event,()=>
 [...event.currentTarget.form?.elements??[]].find((one):one is HTMLButtonElement=>one instanceof HTMLButtonElement&&one.type==='submit')?.click());
