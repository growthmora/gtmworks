import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { attachmentKind, attachmentPreview } from '../lib/attachment-preview.mjs';
import { docx, pdf, png, xlsx, zip } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// A file chosen in the box is previewed from its own bytes, in the browser, before it is sent (#1494).
const bytes=value=>new Uint8Array(Buffer.from(value));

test('each kind of file is named by its kind on its tile', () => {
 assert.deepEqual([['shot.png','image/png'],['brief.pdf','application/pdf'],['week1.xlsx',''],['week1.csv','text/csv'],['plan.docx',''],['notes.md',''],['film.mov','video/quicktime'],['logo.svg','image/svg+xml']].map(([name,type])=>attachmentKind(name,type)),
  ['image','pdf','sheet','sheet','document','text','file','file']);
});

test('a spreadsheet shows its first rows, of how many, from the first of how many sheets', async () => {
 const rows=[['Shop','Cans'],...Array.from({length:27},(_,at)=>[`Shop ${at+1}`,at*3])];
 const book=await attachmentPreview('week1.xlsx','',bytes(xlsx(rows)));
 assert.deepEqual(book,{kind:'sheet',rows:rows.slice(0,5).map(row=>row.map(String)),total:27,sheets:1});
 const csv=await attachmentPreview('week1.csv','text/csv',bytes('Shop,Cans\n"Harbour, Deli",41\nNorth Pier,12\n'));
 assert.deepEqual(csv,{kind:'sheet',rows:[['Shop','Cans'],['Harbour, Deli','41'],['North Pier','12']],total:2,sheets:1});
});

// #1973: a spreadsheet's line counts data rows only, as the Library's table does, and a blank line is no row.
test('a CSV counts its data rows, not its head, and draws no blank line', async () => {
 const plan=await attachmentPreview('week1.csv','text/csv',bytes(`Shop,Cans\n${Array.from({length:14},(_,at)=>`Shop ${at+1},${at*3}`).join('\n')}\n\n`));
 assert.equal(plan.kind,'sheet');
 assert.equal(plan.total,14);
 assert.equal(plan.rows.length,5);
 assert.deepEqual(plan.rows[4],['Shop 4','9']);
 const spaced=await attachmentPreview('week1.csv','text/csv',bytes('Shop,Cans\n\nShop 1,3\n\nShop 2,6\n\n'));
 assert.deepEqual(spaced,{kind:'sheet',rows:[['Shop','Cans'],['Shop 1','3'],['Shop 2','6']],total:2,sheets:1});
 assert.deepEqual(await attachmentPreview('week1.csv','text/csv',bytes('Shop,Cans\n\n')),{kind:'sheet',rows:[['Shop','Cans']],total:0,sheets:1});
 // Past the part read, a blank line is no row and a record of one empty quoted field is one.
 const large=`Shop,Note\n${'a'.repeat(4*1024*1024)}\n""\n\n\n`;
 const big=await attachmentPreview('week1.csv','text/csv',bytes(large));
 assert.equal(big.kind,'sheet'); assert.equal(big.total,2);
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

// #1696 review: a file is the person's own, but one made to stall the page or read wrong must not.
test('a workbook\'s relationship ids are read as text, so one written as a pattern neither stalls the page nor is matched', async () => {
 const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const book=zip({
  'xl/workbook.xml':`<workbook xmlns:r="${office}"><sheets><sheet name="A" sheetId="1" r:id="(a+)+"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships><Relationship Id="${'a'.repeat(40)}!" Type="${office}/worksheet" Target="worksheets/other.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Shop</t></is></c></row></sheetData></worksheet>',
 });
 const began=performance.now();
 assert.deepEqual(await attachmentPreview('trap.xlsx','',bytes(book)),{kind:'sheet',rows:[['Shop']],total:0,sheets:1});
 assert.ok(performance.now()-began<1000,'read at once');
});

test('a PDF\'s page count is read whatever order its page tree writes its keys in, and a length kept in another object is followed to the end of the stream', async () => {
 const words='BT /F1 12 Tf 40 700 Td (Hello) Tj ET';
 const made=`%PDF-1.7\n1 0 obj\n<< /Count 2 /Kids [2 0 R 5 0 R] /Type /Pages >>\nendobj\n2 0 obj\n<< /Type /Page /Parent 1 0 R /Contents 3 0 R >>\nendobj\n3 0 obj\n<< /Length 12 0 R >>\nstream\n${words}\nendstream\nendobj\n12 0 obj\n${words.length}\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`;
 assert.deepEqual(await attachmentPreview('brief.pdf','application/pdf',bytes(made)),{kind:'pdf',pages:2,lines:['Hello']});
});

test('a text file or CSV past the part read for its preview counts all its lines, a CSV skips blank ones, and a character cut at that part still reads', async () => {
 const lines=Array.from({length:500_000},(_,at)=>`line ${at+1} é`);
 assert.ok(Buffer.byteLength(lines.join('\n'))>4*1024*1024);
 const text=await attachmentPreview('notes.txt','text/plain',bytes(lines.join('\n')));
 assert.equal(text.kind,'text'); assert.equal(text.total,500_000); assert.equal(text.lines[0],'line 1 é');
 // A blank line past the part read is no row there either, and a quoted newline is still one row.
 const rows=['Shop,Note',...Array.from({length:400_000},(_,at)=>`Shop ${at+1},"two\nlines"`)];
 const sheet=await attachmentPreview('week1.csv','text/csv',bytes(`${rows.join('\n\n')}\n\n`));
 assert.equal(sheet.kind,'sheet'); assert.equal(sheet.total,400_000); assert.deepEqual(sheet.rows[1],['Shop 1','two\nlines']);
});
