'use client';
// A slide saved as the picture its channel takes (lab): the drawing on the page itself, at its real pixels, put in an SVG
// with its typefaces and its photo inside it, and painted once on a canvas. Nothing is sent anywhere and no server draws.
let faces:Promise<string>|null=null;
const asData=(blob:Blob)=>new Promise<string>((done,fail)=>{ const reader=new FileReader(); reader.onload=()=>done(String(reader.result)); reader.onerror=()=>fail(reader.error); reader.readAsDataURL(blob); });
const read=async(url:string)=>{ const answer=await fetch(url); if(!answer.ok) throw new Error(`could not read ${url}`); return answer.blob(); };
// The slides' typefaces (app/studio/faces.css, as the page loaded them) with each file written into it, read once per page.
const facesInside=()=>faces??=(async()=>{
 const own=[...document.styleSheets].flatMap(sheet=>{ try { return [...sheet.cssRules].map(rule=>({rule,from:sheet.href??location.href})); } catch { return []; } }).filter((one):one is {rule:CSSFontFaceRule,from:string}=>one.rule instanceof CSSFontFaceRule&&/GW /.test(one.rule.style.getPropertyValue('font-family')));
 return (await Promise.all(own.map(async ({rule,from})=>{ const file=/url\(["']?([^"')]+)/.exec(rule.cssText)?.[1]; return file?rule.cssText.replace(file,await asData(await read(new URL(file,from).href))):''; }))).join('\n');
})().catch(error=>{ faces=null; throw error; });

/** The PNG of a slide drawn at its real pixels (app/studio/slide.tsx `px`). */
export async function pictureOf(node:HTMLElement,width:number,height:number):Promise<Blob> {
 const copy=node.cloneNode(true) as HTMLElement;
 for(const image of copy.querySelectorAll('img')) image.src=await asData(await read(image.src));
 copy.setAttribute('xmlns','http://www.w3.org/1999/xhtml');
 const drawn=new XMLSerializer().serializeToString(copy);
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><style xmlns="http://www.w3.org/1999/xhtml">${(await facesInside()).replaceAll('&','&amp;').replaceAll('<','&lt;')}</style>${drawn}</foreignObject></svg>`;
 const image=new Image(); image.decoding='sync'; image.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
 await image.decode();
 // A typeface inside a picture is ready a moment after the picture is: the first frame may be drawn without it.
 await new Promise(done=>setTimeout(done,120));
 const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height;
 canvas.getContext('2d')!.drawImage(image,0,0,width,height);
 return new Promise((done,fail)=>canvas.toBlob(blob=>blob?done(blob):fail(new Error('no picture')),'image/png'));
}
export function saveFile(blob:Blob,name:string) { const link=document.createElement('a'); link.href=URL.createObjectURL(blob); link.download=name; document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(link.href),10000); }
