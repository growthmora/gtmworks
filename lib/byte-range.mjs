// A `Range` request's bytes (#2481), for a video or sound a Conversation's file route plays.
// The bytes a `Range: bytes=a-b` asks for of a body `size` long, as `[start, end]` inclusive; 'whole' for no (or a
// malformed, or a many-ranged) header, which is answered with the whole file as before; 'unsatisfiable' for a range that
// starts past the end.
/** @param {string|null} header @param {number} size @returns {[number,number]|'whole'|'unsatisfiable'} */
export function byteRange(header,size) {
 const found=/^bytes=(\d*)-(\d*)$/.exec((header??'').trim());
 if(!found||(!found[1]&&!found[2])) return 'whole';
 const last=size-1;
 if(!found[1]) { const tail=Number(found[2]); return tail<1||!size?'unsatisfiable':[Math.max(0,size-tail),last]; }
 const start=Number(found[1]); const end=found[2]?Math.min(Number(found[2]),last):last;
 return start>last||end<start?'unsatisfiable':[start,end];
}
