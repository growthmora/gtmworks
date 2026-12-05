import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { attachmentKind, attachmentPreview } from '../lib/attachment-preview.mjs';
import { docx, pdf, png, xlsx } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// A file chosen in the box is previewed from its own bytes, in the browser, before it is sent (#1494).
const bytes=value=>new Uint8Array(Buffer.from(value));

test('each kind of file is named by its kind on its tile', () => {
 assert.deepEqual([['shot.png','image/png'],['brief.pdf','application/pdf'],['week1.xlsx',''],['week1.csv','text/csv'],['plan.docx',''],['notes.md',''],['film.mov','video/quicktime'],['logo.svg','image/svg+xml']].map(([name,type])=>attachmentKind(name,type)),
  ['image','pdf','sheet','sheet','document','text','file','file']);
});

test('a spreadsheet shows its first rows, of how many, from the first of how many sheets', async () => {
 const rows=[['Shop','Cans'],...Array.from({length:27},(_,at)=>[`Shop ${at+1}`,at*3])];
 const book=await attachmentPreview('week1.xlsx','',bytes(xlsx(rows)));
 assert.deepEqual(book,{kind:'sheet',rows:rows.slice(0,5).map(row=>row.map(String)),total:28,sheets:1});
 const csv=await attachmentPreview('week1.csv','text/csv',bytes('Shop,Cans\n"Harbour, Deli",41\nNorth Pier,12\n'));
 assert.deepEqual(csv,{kind:'sheet',rows:[['Shop','Cans'],['Harbour, Deli','41'],['North Pier','12']],total:3,sheets:1});
});

test('a Word document and a text file show their first lines', async () => {
 assert.deepEqual(await attachmentPreview('plan.docx','',bytes(docx(['Launch plan','Week one: & the <stockists>']))),{kind:'document',lines:['Launch plan','Week one: & the <stockists>'],total:2});
 const long=Array.from({length:30},(_,at)=>`line ${at+1}`).join('\n');
 const text=await attachmentPreview('notes.txt','text/plain',bytes(long));
 assert.equal(text.kind,'text'); assert.equal(text.total,30); assert.equal(text.lines.length,12); assert.equal(text.lines[0],'line 1');
});

test('a PDF shows its pages and its first page\'s words, packed or not; a locked one says so', async () => {
 assert.deepEqual(await attachmentPreview('brief.pdf','application/pdf',bytes(pdf(['Brief page one: tidewater','Brief page two']))),{kind:'pdf',pages:2,lines:['Brief page one: tidewater']});
 // A content stream packed with Flate, as most PDFs are.
 const words='BT /F1 12 Tf 40 700 Td [(Launch) -250 (in May)] TJ 0 -14 Td (Second line) Tj ET';
 const packed=deflateSync(Buffer.from(words));
 const flat=Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Type /Pages /Kids [2 0 R] /Count 1 >>\nendobj\n2 0 obj\n<< /Type /Page /Parent 1 0 R /Contents 3 0 R >>\nendobj\n3 0 obj\n<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`,'latin1'),packed,Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n','latin1')]);
 assert.deepEqual(await attachmentPreview('brief.pdf','application/pdf',new Uint8Array(flat)),{kind:'pdf',pages:1,lines:['Launch in May','Second line']});
 const locked=Buffer.from(pdf(['secret']).toString('latin1').replace('trailer\n<<','trailer\n<< /Encrypt 9 0 R'),'latin1');
 assert.deepEqual(await attachmentPreview('brief.pdf','application/pdf',new Uint8Array(locked)),{kind:'locked',pages:1});
});

test('an image is drawn whole; a file this cannot read says it cannot be previewed', async () => {
 assert.deepEqual(await attachmentPreview('shot.png','image/png',bytes(png())),{kind:'image'});
 for(const [name,type,body] of [['film.mov','video/quicktime','x'],['broken.xlsx','',Buffer.from('not a zip')],['broken.pdf','application/pdf','hello'],['bin.txt','text/plain',Buffer.from([0,1,2,255])]])
  assert.deepEqual(await attachmentPreview(name,type,bytes(body)),{kind:'none'},name);
});
