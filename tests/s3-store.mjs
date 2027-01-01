import { createHash, createHmac } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

// An S3-compatible bucket for the backup store's tests (#5818), in a process of its own: what restic asks of one, over one
// bucket kept in memory, with every request's signature checked (AWS Signature Version 4). `node s3-store.mjs <folder>`
// writes its port (S3_PORT, or any free one) to <folder>/s3-port, reads how it behaves from <folder>/s3-mode at each request (`down` cuts every
// connection, noted in <folder>/s3-cut, `full` takes no more, `slow` takes a quarter of a second for each object) and notes each object it took, with
// its size, in <folder>/s3-puts, and each it gave, or a part of one, in <folder>/s3-gets.

export const accessKey='test-access-key', secretKey='test/secret+key';
const hash=text=>createHash('sha256').update(text).digest('hex');
const mac=(key,text)=>createHmac('sha256',key).update(text).digest();
const encoded=text=>encodeURIComponent(text).replace(/[!'()*]/g,one=>`%${one.charCodeAt(0).toString(16).toUpperCase()}`);

function refusal(request,url) {
 const [,key,date,region,signed,given]=/Credential=([^/]+)\/(\d+)\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=(\w+)/.exec(request.headers.authorization || '') || [];
 if(key!==accessKey) return ['InvalidAccessKeyId','The Access Key Id you provided does not exist in our records.'];
 const query=[...url.searchParams].map(([name,value])=>`${encoded(name)}=${encoded(value)}`).sort().join('&');
 const canonical=[request.method,url.pathname,query,...signed.split(';').map(name=>`${name}:${String(request.headers[name]).trim()}`),'',signed,request.headers['x-amz-content-sha256']].join('\n');
 const signing=[region,'s3','aws4_request'].reduce(mac,mac(`AWS4${secretKey}`,date));
 const wanted=createHmac('sha256',signing).update(['AWS4-HMAC-SHA256',request.headers['x-amz-date'],`${date}/${region}/s3/aws4_request`,hash(canonical)].join('\n')).digest('hex');
 return wanted===given?null:['SignatureDoesNotMatch','The request signature we calculated does not match the signature you provided.'];
}
// A body signed piece by piece: `<size in hex>;chunk-signature=...`, the piece, and the next.
function unchunked(body) {
 const pieces=[];
 for(let at=0;;) {
  const end=body.indexOf('\r\n',at), size=parseInt(body.subarray(at,end).toString(),16);
  if(!size) return Buffer.concat(pieces);
  pieces.push(body.subarray(end+2,end+2+size));
  at=end+2+size+2;
 }
}

function serve(folder) {
 const objects=new Map();
 let bucket=false;
 const server=createServer(async (request,response)=>{
  let mode='';
  try { mode=readFileSync(`${folder}/s3-mode`,'utf8').trim(); } catch { /* it answers */ }
  if(mode==='down') { appendFileSync(`${folder}/s3-cut`,'cut\n'); request.socket.destroy(); return; }
  const parts=[];
  try { for await (const part of request) parts.push(part); } catch { return; }
  const url=new URL(request.url,'http://store'), name=decodeURIComponent(url.pathname).split('/').slice(2).join('/');
  const answer=(status,body='',headers={})=>{ response.writeHead(status,{'content-length':Buffer.byteLength(body),...headers}); response.end(request.method==='HEAD'?undefined:body); };
  const error=(status,code,message)=>answer(status,`<?xml version="1.0"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`,{'content-type':'application/xml'});
  const refused=refusal(request,url);
  if(refused) return error(403,...refused);
  if(url.searchParams.has('location')) return answer(200,'<?xml version="1.0"?><LocationConstraint></LocationConstraint>');
  if(!name) {
   if(request.method==='PUT') { bucket=true; return answer(200); }
   if(!bucket) return error(404,'NoSuchBucket','The specified bucket does not exist.');
   const prefix=url.searchParams.get('prefix') || '';
   const found=[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,body])=>`<Contents><Key>${key}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified><ETag>"${hash(body).slice(0,32)}"</ETag><Size>${body.length}</Size></Contents>`);
   return answer(200,`<?xml version="1.0"?><ListBucketResult><IsTruncated>false</IsTruncated>${found.join('')}</ListBucketResult>`);
  }
  if(request.method==='PUT') {
   if(mode==='full') return error(507,'XMinioStorageFull','Storage backend has reached its minimum free drive threshold.');
   if(mode==='slow') await new Promise(done=>setTimeout(done,250));
   const raw=Buffer.concat(parts), body=/^STREAMING-/.test(request.headers['x-amz-content-sha256'])?unchunked(raw):raw;
   objects.set(name,body);
   appendFileSync(`${folder}/s3-puts`,`${name} ${body.length}\n`);
   return answer(200,'',{etag:`"${hash(body).slice(0,32)}"`});
  }
  const body=objects.get(name);
  if(request.method==='DELETE') { objects.delete(name); return answer(204); }
  if(!body) return error(404,'NoSuchKey','The specified key does not exist.');
  const headers={etag:`"${hash(body).slice(0,32)}"`,'last-modified':'Thu, 01 Jan 2026 00:00:00 GMT','content-length':body.length};
  const [,from,to]=/bytes=(\d+)-(\d*)/.exec(request.headers.range || '') || [];
  const gives=size=>request.method==='GET' && appendFileSync(`${folder}/s3-gets`,`${name} ${size}\n`);
  if(!from) { gives(body.length); response.writeHead(200,headers); return response.end(request.method==='HEAD'?undefined:body); }
  const piece=body.subarray(Number(from),to?Number(to)+1:body.length);
  gives(piece.length);
  response.writeHead(206,{...headers,'content-length':piece.length,'content-range':`bytes ${from}-${Number(from)+piece.length-1}/${body.length}`});
  response.end(piece);
 });
 server.listen(Number(process.env.S3_PORT || 0),'127.0.0.1',()=>appendFileSync(`${folder}/s3-port`,String(server.address().port)));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) serve(process.argv[2]);
