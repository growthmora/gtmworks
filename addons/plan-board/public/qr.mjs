// A QR code of a Plan card's link (#1379, Share), drawn by the Add-on itself: the page loads nothing from anywhere else.
// The symbol of ISO/IEC 18004 in byte mode at error correction level M, versions 1 to 15 (up to 412 bytes, far beyond a
// card's address), with the mask of the lowest penalty. Served to the page as /qr.mjs, and read by the Add-on's tests.

/** Error correction codewords per block at level M, by version (1 to 15). */
const eccPerBlock=[10,16,26,18,24,16,18,22,22,26,30,22,22,24,24];
/** Blocks at level M, by version. */
const blocksOf=[1,1,1,2,2,4,4,4,5,5,5,8,9,9,10];
const largestVersion=15;

/** Modules a version's data and error correction fill. @param {number} version */
function rawModules(version) {
 let modules=(16*version+128)*version+64;
 if(version>=2) { const aligned=Math.floor(version/7)+2; modules-=(25*aligned-10)*aligned-55; if(version>=7) modules-=36; }
 return modules;
}
/** Data codewords a version holds at level M. @param {number} version */
const dataCodewords=version=>Math.floor(rawModules(version)/8)-eccPerBlock[version-1]*blocksOf[version-1];

/** A product in GF(256), modulo x^8 + x^4 + x^3 + x^2 + 1. @param {number} x @param {number} y */
function times(x,y) {
 let z=0;
 for(let i=7;i>=0;i--) { z=(z<<1)^((z>>>7)*0x11d); z^=((y>>>i)&1)*x; }
 return z;
}
/** The Reed-Solomon divisor of a degree. @param {number} degree */
function divisor(degree) {
 const result=new Array(degree).fill(0);
 result[degree-1]=1;
 let root=1;
 for(let i=0;i<degree;i++) {
  for(let j=0;j<result.length;j++) { result[j]=times(result[j],root); if(j+1<result.length) result[j]^=result[j+1]; }
  root=times(root,2);
 }
 return result;
}
/** The error correction codewords of a block. @param {number[]} data @param {number[]} by */
function remainder(data,by) {
 const result=by.map(()=>0);
 for(const byte of data) {
  const factor=byte^/** @type {number} */(result.shift());
  result.push(0);
  by.forEach((coefficient,i)=>{ result[i]^=times(coefficient,factor); });
 }
 return result;
}

/**
 * The modules of the QR code of a text, true for dark, row by row, without the quiet zone around it.
 * @param {string} text @returns {boolean[][]}
 */
export function qrModules(text) {
 const bytes=[...new TextEncoder().encode(text)];
 let version=1;
 const bitsFor=(/** @type {number} */ v)=>4+(v<10?8:16)+8*bytes.length;
 while(version<=largestVersion&&bitsFor(version)>dataCodewords(version)*8) version++;
 if(version>largestVersion) throw new Error('The text is too long for a QR code.');
 const capacity=dataCodewords(version)*8;

 // The bits: byte mode, the count, the bytes, the terminator, then pad bytes.
 /** @type {number[]} */
 const bits=[];
 const put=(/** @type {number} */ value,/** @type {number} */ length)=>{ for(let i=length-1;i>=0;i--) bits.push((value>>>i)&1); };
 put(4,4);
 put(bytes.length,version<10?8:16);
 for(const byte of bytes) put(byte,8);
 put(0,Math.min(4,capacity-bits.length));
 put(0,(8-bits.length%8)%8);
 for(let pad=0xec;bits.length<capacity;pad^=0xec^0x11) put(pad,8);
 const data=[];
 for(let i=0;i<bits.length;i+=8) data.push(bits.slice(i,i+8).reduce((byte,bit)=>byte<<1|bit,0));

 // Its blocks, each with its error correction, interleaved.
 const blocks=blocksOf[version-1], ecc=eccPerBlock[version-1];
 const raw=Math.floor(rawModules(version)/8);
 const short=blocks-raw%blocks, shortLength=Math.floor(raw/blocks);
 const by=divisor(ecc);
 /** @type {number[][]} */
 const made=[];
 for(let i=0,at=0;i<blocks;i++) {
  const length=shortLength-ecc+(i<short?0:1);
  const block=data.slice(at,at+length);
  at+=length;
  made.push([...block,...(i<short?[0]:[]),...remainder(block,by)]);
 }
 /** @type {number[]} */
 const codewords=[];
 for(let i=0;i<made[0].length;i++) made.forEach((block,j)=>{ if(i!==shortLength-ecc||j>=short) codewords.push(block[i]); });

 // The symbol's function patterns.
 const size=version*4+17;
 const modules=Array.from({length:size},()=>new Array(size).fill(false));
 const fixed=Array.from({length:size},()=>new Array(size).fill(false));
 const set=(/** @type {number} */ x,/** @type {number} */ y,/** @type {boolean} */ dark)=>{ modules[y][x]=dark; fixed[y][x]=true; };
 for(let i=0;i<size;i++) { set(6,i,i%2===0); set(i,6,i%2===0); }
 for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]]) {
  for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++) {
   const x=cx+dx, y=cy+dy, far=Math.max(Math.abs(dx),Math.abs(dy));
   if(x>=0&&x<size&&y>=0&&y<size) set(x,y,far!==2&&far!==4);
  }
 }
 const aligned=[];
 if(version>1) {
  const count=Math.floor(version/7)+2, gap=Math.ceil((version*4+4)/(count*2-2))*2;
  aligned.push(6);
  for(let at=size-7;aligned.length<count;at-=gap) aligned.splice(1,0,at);
 }
 aligned.forEach((x,i)=>aligned.forEach((y,j)=>{
  if((i===0&&j===0)||(i===0&&j===aligned.length-1)||(i===aligned.length-1&&j===0)) return;
  for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) set(x+dx,y+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 }));
 const format=(/** @type {number} */ mask)=>{
  const value=mask; // level M is 00
  let rem=value;
  for(let i=0;i<10;i++) rem=(rem<<1)^((rem>>>9)*0x537);
  const bitsOf=((value<<10)|rem)^0x5412;
  const bit=(/** @type {number} */ i)=>((bitsOf>>>i)&1)===1;
  for(let i=0;i<=5;i++) set(8,i,bit(i));
  set(8,7,bit(6)); set(8,8,bit(7)); set(7,8,bit(8));
  for(let i=9;i<15;i++) set(14-i,8,bit(i));
  for(let i=0;i<8;i++) set(size-1-i,8,bit(i));
  for(let i=8;i<15;i++) set(8,size-15+i,bit(i));
  set(8,size-8,true);
 };
 format(0);
 if(version>=7) {
  let rem=version;
  for(let i=0;i<12;i++) rem=(rem<<1)^((rem>>>11)*0x1f25);
  const bitsOf=(version<<12)|rem;
  for(let i=0;i<18;i++) { const dark=((bitsOf>>>i)&1)===1, a=size-11+i%3, b=Math.floor(i/3); set(a,b,dark); set(b,a,dark); }
 }

 // The codewords, in the zigzag from the bottom right.
 let i=0;
 for(let right=size-1;right>=1;right-=2) {
  if(right===6) right=5;
  for(let vertical=0;vertical<size;vertical++) for(let j=0;j<2;j++) {
   const x=right-j, upward=((right+1)&2)===0, y=upward?size-1-vertical:vertical;
   if(!fixed[y][x]&&i<codewords.length*8) { modules[y][x]=((codewords[i>>>3]>>>(7-(i&7)))&1)===1; i++; }
  }
 }

 // The mask of the lowest penalty.
 const masks=[(/** @type {number} */ x,/** @type {number} */ y)=>(x+y)%2===0,(x,y)=>y%2===0,(x)=>x%3===0,(x,y)=>(x+y)%3===0,
  (x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,(x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
 const masked=(/** @type {number} */ mask)=>{
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) if(!fixed[y][x]&&masks[mask](x,y)) modules[y][x]=!modules[y][x];
 };
 let best=0, lowest=Infinity;
 for(let mask=0;mask<8;mask++) {
  masked(mask); format(mask);
  const score=penalty(modules);
  if(score<lowest) { lowest=score; best=mask; }
  masked(mask);
 }
 masked(best); format(best);
 return modules;
}

/** The penalty of a symbol, by the four rules of the standard. @param {boolean[][]} modules */
function penalty(modules) {
 const size=modules.length;
 let score=0;
 const lines=[...modules,...modules[0].map((_,x)=>modules.map(row=>row[x]))];
 const finderLike=[[true,false,true,true,true,false,true,false,false,false,false],[false,false,false,false,true,false,true,true,true,false,true]];
 for(const line of lines) {
  let run=1;
  for(let i=1;i<=size;i++) {
   if(i<size&&line[i]===line[i-1]) run++;
   else { if(run>=5) score+=3+run-5; run=1; }
  }
  for(let i=0;i+11<=size;i++) if(finderLike.some(pattern=>pattern.every((dark,j)=>line[i+j]===dark))) score+=40;
 }
 let dark=0;
 for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
  if(modules[y][x]) dark++;
  if(x<size-1&&y<size-1&&modules[y][x]===modules[y][x+1]&&modules[y][x]===modules[y+1][x]&&modules[y][x]===modules[y+1][x+1]) score+=3;
 }
 score+=Math.max(0,Math.ceil(Math.abs(dark*20-size*size*10)/(size*size))-1)*10;
 return score;
}

/** An SVG path of a symbol's dark modules, one unit each, inside a quiet zone of four. @param {boolean[][]} modules */
export function qrPath(modules) {
 return modules.flatMap((row,y)=>row.flatMap((dark,x)=>dark?[`M${x+4} ${y+4}h1v1h-1z`]:[])).join('');
}
