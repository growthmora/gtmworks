// Temporary diagnostic (#4247): where the main thread spent a long task during the faces' window.
export function mark(name:string) {
 if(typeof window==='undefined') return;
 const held=globalThis as unknown as {__marks?:{name:string,at:number}[]};
 (held.__marks??=[]).push({name,at:performance.now()});
}
