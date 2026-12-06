// The small files section 17 of the probe attaches (#1494), made here byte by byte so the probe needs nothing beside
// Node: a PNG, a PDF of two pages with words on each, a spreadsheet as CSV and as an Excel workbook, and a Word document.
// Each carries a marker word the probe then looks for in what the fake model was asked.
import {crc32,deflateSync} from 'node:zlib';

// A PNG of one grey pixel.
export function png() {
 const chunk=(type,data)=>{
  const length=Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body=Buffer.concat([Buffer.from(type,'latin1'),data]);
  const sum=Buffer.alloc(4); sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length,body,sum]);
 };
 const header=Buffer.alloc(13); header.writeUInt32BE(1,0); header.writeUInt32BE(1,4); header[8]=8; header[9]=0;
 return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,0x80]))),chunk('IEND',Buffer.alloc(0))]);
}

// A PDF of `pages` pages, each with one line of words in Helvetica.
export function pdf(lines) {
 const objects=[]; const add=body=>{ objects.push(body); return objects.length; };
 const catalog=add(''); const tree=add(''); const font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 const kids=lines.map(line=>{
  const text=`BT /F1 18 Tf 40 700 Td (${line.replace(/[()\\]/g,'\\$&')}) Tj ET`;
  const content=add(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
  return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
 });
 objects[catalog-1]=`<< /Type /Catalog /Pages ${tree} 0 R >>`;
 objects[tree-1]=`<< /Type /Pages /Kids [${kids.map(kid=>`${kid} 0 R`).join(' ')}] /Count ${kids.length} >>`;
 let out='%PDF-1.4\n'; const offsets=[];
 objects.forEach((body,at)=>{ offsets.push(Buffer.byteLength(out)); out+=`${at+1} 0 obj\n${body}\nendobj\n`; });
 const xref=Buffer.byteLength(out);
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.map(offset=>`${String(offset).padStart(10,'0')} 00000 n \n`).join('')}`;
 out+=`trailer\n<< /Size ${objects.length+1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(out,'latin1');
}

// A zip of `files` ({name: text}), each entry deflated, as an Office file is.
export function zip(files) {
 const local=[]; const central=[]; let offset=0;
 for(const [name,text] of Object.entries(files)) {
  const data=Buffer.from(text,'utf8'); const packed=deflateSync(data,{level:6}).subarray(2,-4);
  const nameBytes=Buffer.from(name,'utf8');
  const head=Buffer.alloc(30); head.writeUInt32LE(0x04034b50,0); head.writeUInt16LE(20,4); head.writeUInt16LE(8,8);
  head.writeUInt32LE(crc32(data),14); head.writeUInt32LE(packed.length,18); head.writeUInt32LE(data.length,22); head.writeUInt16LE(nameBytes.length,26);
  local.push(head,nameBytes,packed);
  const entry=Buffer.alloc(46); entry.writeUInt32LE(0x02014b50,0); entry.writeUInt16LE(20,4); entry.writeUInt16LE(20,6); entry.writeUInt16LE(8,10);
  entry.writeUInt32LE(crc32(data),16); entry.writeUInt32LE(packed.length,20); entry.writeUInt32LE(data.length,24); entry.writeUInt16LE(nameBytes.length,28); entry.writeUInt32LE(offset,42);
  central.push(entry,nameBytes);
  offset+=head.length+nameBytes.length+packed.length;
 }
 const directory=Buffer.concat(central);
 const end=Buffer.alloc(22); end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(central.length/2,8); end.writeUInt16LE(central.length/2,10);
 end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,directory,end]);
}

const types=parts=>`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts}</Types>`;
const rels=(type,target)=>`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${type}" Target="${target}"/></Relationships>`;
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// An Excel workbook of one sheet, `rows` of words and numbers, its words in the shared strings as Excel writes them.
export function xlsx(rows) {
 const strings=[]; const index=text=>{ let at=strings.indexOf(text); if(at<0) { strings.push(text); at=strings.length-1; } return at; };
 const column=at=>String.fromCharCode(65+at);
 const sheet=rows.map((row,r)=>`<row r="${r+1}">${row.map((cell,c)=>typeof cell==='number'?`<c r="${column(c)}${r+1}"><v>${cell}</v></c>`:`<c r="${column(c)}${r+1}" t="s"><v>${index(cell)}</v></c>`).join('')}</row>`).join('');
 const escape=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;');
 return zip({
  '[Content_Types].xml':types('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'),
  '_rels/.rels':rels(`${office}/officeDocument`,'xl/workbook.xml'),
  'xl/workbook.xml':`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${office}"><sheets><sheet name="Week 1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${office}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
  'xl/worksheets/sheet1.xml':`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
  'xl/sharedStrings.xml':`<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map(text=>`<si><t>${escape(text)}</t></si>`).join('')}</sst>`,
 });
}

// A Word document of `paragraphs`.
export function docx(paragraphs) {
 const escape=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;');
 return zip({
  '[Content_Types].xml':types('<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'),
  '_rels/.rels':rels(`${office}/officeDocument`,'word/document.xml'),
  'word/document.xml':`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map(text=>`<w:p><w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`,
 });
}
