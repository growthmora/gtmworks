// What is left of a Channel while spec #921 switches Channels off (#922): the marks "Waiting on you" still draws in an
// item a Channel left, which ticket #923 takes away with that code.
// Marks every Agent name the message called (#152), the longest name first so "@Lead Writer" is one mark and not "@Lead"
// followed by " Writer": the same rule the database's mention_at reads. A name between spaces, punctuation or the ends is
// a call; one inside a longer word or an address is not.
export function withMention(body:string,agents:string[]|string|null|undefined):{text:string,mention:boolean}[] {
 const names=(Array.isArray(agents)?agents:[agents]).flatMap(name=>typeof name==='string'&&name.trim()?[name.trim()]:[]);
 if(!names.length) return [{text:body,mention:false}];
 const escaped=[...names].sort((a,b)=>b.length-a.length).map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
 const pattern=new RegExp(`(^|[\\s\\p{P}])@(${escaped.join('|')})(?=$|[\\s\\p{P}])`,'giu');
 const parts:{text:string,mention:boolean}[]=[]; let end=0;
 for(const match of body.matchAll(pattern)) {
  const at=(match.index??0)+match[1].length; const text=match[0].slice(match[1].length);
  if(at>end) parts.push({text:body.slice(end,at),mention:false});
  parts.push({text,mention:true});
  end=at+text.length;
 }
 if(end<body.length) parts.push({text:body.slice(end),mention:false});
 return parts.filter(part=>part.text);
}
