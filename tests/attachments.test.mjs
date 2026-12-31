import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachedLink, attachmentHeaders, isPlayable, engineImagePath, imageMarkerRefusal, imageMarkerWords, bodyLengthRefused, conversationFilesProblem, fileRefusal, filesProblem, isThumbnail, linkReference, maxBytes, maxFiles, maxRequestBytes, pastedContent, pastedContentName, turnFileKind, turnFileRefusal, turnFilesProblem, turnRequestBytes } from '../lib/attachments.mjs';

test('a raster image is shown in the page; any other type is downloaded as opaque bytes', () => {
 for(const type of ['image/png','image/jpeg','image/gif','image/webp']) {
  assert.equal(isThumbnail(type),true,type);
  assert.equal(attachmentHeaders({name:'a.png',content_type:type})['Content-Type'],type);
  assert.match(attachmentHeaders({name:'a.png',content_type:type})['Content-Disposition'],/^inline;/);
 }
 // An uploaded page or vector image could run script on our own origin, so it is never shown in place or typed as what it claims.
 for(const type of ['text/html','image/svg+xml','application/pdf','application/javascript','']) {
  assert.equal(isThumbnail(type),false,type);
  const headers=attachmentHeaders({name:'a.bin',content_type:type});
  assert.equal(headers['Content-Type'],'application/octet-stream',type);
  assert.match(headers['Content-Disposition'],/^attachment;/,type);
 }
});

// #2481: a Conversation's file route plays a reply's video or sound, and no other route does: a video or sound is served
// inline, with its own type, only when the caller asks for media.
test('a video or sound is served inline only to a route that asks for media, and its page may load itself', () => {
 for(const type of ['video/mp4','video/webm','video/quicktime','audio/mpeg','audio/mp4','audio/wav','audio/ogg']) {
  assert.equal(isPlayable(type),true,type);
  const headers=attachmentHeaders({name:'a.mp4',content_type:type},{media:true});
  assert.equal(headers['Content-Type'],type);
  assert.match(headers['Content-Disposition'],/^inline;/);
  assert.match(headers['Content-Security-Policy'],/sandbox/);
  assert.match(headers['Content-Security-Policy'],/media-src 'self'/);
  assert.equal(headers['X-Content-Type-Options'],'nosniff');
  const other=attachmentHeaders({name:'a.mp4',content_type:type});
  assert.equal(other['Content-Type'],'application/octet-stream',`${type}: no other route plays it`);
  assert.match(other['Content-Disposition'],/^attachment;/);
 }
 for(const type of ['text/html','image/svg+xml','application/octet-stream','video/x-flv']) {
  assert.equal(isPlayable(type),false,type);
  assert.match(attachmentHeaders({name:'a.bin',content_type:type},{media:true})['Content-Disposition'],/^attachment;/,type);
 }
});

test('every download is sandboxed, never sniffed and never cached', () => {
 const headers=attachmentHeaders({name:'a.png',content_type:'image/png'});
 assert.equal(headers['X-Content-Type-Options'],'nosniff');
 assert.match(headers['Content-Security-Policy'],/sandbox/);
 assert.equal(headers['Cache-Control'],'private, no-store');
});

test('the file name travels percent-encoded, so Arabic and quotes cannot break the header', () => {
 const header=attachmentHeaders({name:'تصميم "الإعلان" (1).png',content_type:'image/png'})['Content-Disposition'];
 assert.equal(header,"inline; filename*=UTF-8''%D8%AA%D8%B5%D9%85%D9%8A%D9%85%20%22%D8%A7%D9%84%D8%A5%D8%B9%D9%84%D8%A7%D9%86%22%20%281%29.png");
});

test('a message carries at most five files of at most 20 MiB, none empty', () => {
 assert.equal(maxFiles,5); assert.equal(maxBytes,20*1024*1024);
 assert.equal(filesProblem([]),null);
 assert.equal(filesProblem(Array.from({length:5},()=>({size:1}))),null);
 assert.equal(filesProblem([{size:maxBytes}]),null);
 assert.equal(filesProblem(Array.from({length:6},()=>({size:1}))),'count');
 assert.equal(filesProblem([{size:maxBytes+1}]),'size');
 assert.equal(filesProblem([{size:0}]),'empty','an empty file is empty, not too large (#1586)');
 assert.equal(filesProblem([{size:0},{size:maxBytes+1}]),'empty');
});

// #355: a request's body is refused before it is read when the request declares no length (a chunked multipart form
// never does) or a length past the limit, so reading the parts can never stream past the limit. The routes ask this
// same function before `formData()` or `text()`, for a multipart form and for dictation's recording.
test('a request with no content length, or one past the limit, is refused before its body is read', () => {
 assert.equal(bodyLengthRefused(String(maxRequestBytes), maxRequestBytes), false, 'exactly the limit is read');
 assert.equal(bodyLengthRefused('0', maxRequestBytes), false, 'an empty body is read');
 assert.equal(bodyLengthRefused(String(maxRequestBytes + 1), maxRequestBytes), true, 'one byte past it is refused');
 assert.equal(bodyLengthRefused(null, maxRequestBytes), true, 'a chunked form has no length');
 assert.equal(bodyLengthRefused(undefined, maxRequestBytes), true, 'nor does a request without the header');
 assert.equal(bodyLengthRefused('', maxRequestBytes), true, 'an empty header says nothing about the length');
 assert.equal(bodyLengthRefused('  ', maxRequestBytes), true, 'and neither does spaces');
 for(const value of ['12.5', 'ten', '-1', '1e3', 'Infinity', '0x10']) assert.equal(bodyLengthRefused(value, maxRequestBytes), true, value);
});

// #155: what a Conversation's message may carry is narrower than a Card's, because the Engine reads images only and one
// request is at most 10 MB. Each way it is refused is checked here, and the server and the composer ask the same
// function, so the line a person reads and the refusal the route answers are one rule.
const image=(size=1024,type='image/png')=>({name:'a.png',content_type:type,size});
test('a message carries only the image kinds the Agent reads, at most five, of at most 20 MiB each', () => {
 assert.equal(maxRequestBytes,10_000_000);
 assert.equal(conversationFilesProblem([]),null);
 assert.equal(conversationFilesProblem([image()]),null);
 assert.equal(conversationFilesProblem(Array.from({length:maxFiles},()=>image())),null);
 for(const type of ['application/pdf','text/plain','image/svg+xml','']) assert.equal(conversationFilesProblem([image(1024,type)]),'type',type);
 assert.equal(conversationFilesProblem(Array.from({length:maxFiles+1},()=>image())),'count','more files than maxFiles');
 assert.equal(conversationFilesProblem([image(0)]),'empty','an empty file');
 assert.equal(conversationFilesProblem([image(maxBytes+1)]),'size','a file past the per-file size');
});

// #155, #156: a Conversation's composer and its route say the same words for the same problem.
test('each file problem has one catalogue line, shared by a Conversation\'s composer and its route', () => {
 assert.deepEqual(['type','count','size','empty','request'].map(fileRefusal),['attachTypeRefused','attachCountRefused','attachSizeRefused','attachEmptyRefused','attachRequestRefused']);
});

test('the message is refused when its text and base64 images would pass the Engine request limit', () => {
 // Base64 is four bytes for every three, so this many bytes of image comes to just under the limit alone.
 const almost=maxRequestBytes/4*3;
 assert.equal(conversationFilesProblem([image(almost-200,'image/png')],''),null,'one image just under the limit is sent');
 assert.equal(conversationFilesProblem([image(almost,'image/png')],''),'request','the base64 of the image passes it');
 assert.equal(conversationFilesProblem([image(almost-200,'image/png')],'x'.repeat(400)),'request','the text counts beside the images');
 assert.equal(conversationFilesProblem([image(almost/2,'image/png'),image(almost/2,'image/png')],''),'request','many images count together');
 assert.equal(conversationFilesProblem([],'x'.repeat(maxRequestBytes+1)),'request','the text alone can pass it');
});

test('a Turn on the socket takes any kind of file, at most five of at most 20 MiB, words and files under the request gtmworks takes', () => {
 const pdf={size:1000,type:'application/pdf'};
 assert.equal(turnFilesProblem([pdf,{size:10,type:'text/csv'},{size:10,type:''}]),null);
 assert.equal(turnFilesProblem(Array.from({length:maxFiles+1},()=>pdf)),'count');
 assert.equal(turnFilesProblem([{size:maxBytes+1,type:'application/pdf'}]),'size');
 assert.equal(turnFilesProblem([{size:0,type:'text/plain'}]),'empty');
 assert.equal(turnFilesProblem([{size:maxBytes,type:'a'}],'x'.repeat(turnRequestBytes-maxBytes)),'request');
 // An image goes as the Engine's image, any other file as a file it reads with its tools.
 assert.equal(turnFileKind('image/png'),'image'); assert.equal(turnFileKind('application/pdf'),'file'); assert.equal(turnFileKind('image/svg+xml'),'file');
 // Its refusals name files, not images.
 assert.deepEqual(['count','size','empty','request'].map(turnFileRefusal),['attachFilesCountRefused','attachFilesSizeRefused','attachEmptyRefused','attachFilesRequestRefused']);
});

test('a link is an http or https address with no space, quoted in its reference only when it must be', () => {
 assert.equal(attachedLink(' https://tidewater.example/launch '),'https://tidewater.example/launch');
 for(const bad of ['tidewater.example','javascript:alert(1)','ftp://a.example/x','https://a b.example','https://',`https://a.example/${'x'.repeat(2000)}`,12])
  assert.equal(attachedLink(bad),null,String(bad).slice(0,40));
 assert.equal(linkReference('https://a.example/x'),'@url:https://a.example/x');
 assert.equal(linkReference('https://a.example/(x)'),'@url:`https://a.example/(x)`');
 assert.equal(linkReference('https://a.example/`(x)'),'@url:"https://a.example/`(x)"');
 // The Engine takes `,.;!?` off the end of a value written bare (agent/context_references.py
 // _strip_trailing_punctuation), so a link ending in one is quoted and reaches it whole (#1696 review).
 assert.equal(linkReference('https://a.example/report?mode=go!'),'@url:`https://a.example/report?mode=go!`');
 assert.equal(linkReference('https://a.example/a.'),'@url:`https://a.example/a.`');
 // A link holding all three quotes has no quote left to wrap it in, so it is not taken.
 assert.equal(attachedLink('https://a.example/?q=(x)"\'`.'),null);
 assert.equal(attachedLink('https://a.example/?q="\''),'https://a.example/?q="\'');
});

test('a large paste is named as Hermes Desktop names one, and read back by that name', () => {
 const name=pastedContentName(new Date('2026-12-05T10:52:03Z'),'ab12');
 assert.equal(name,'pasted_content_20261205_105203_ab12.txt');
 assert.match(`attachments/${name}`,pastedContent);
 assert.doesNotMatch('attachments/notes.txt',pastedContent);
});

// #1696 review: a person's row ends in `@image:` lines the Engine wrote (probe line 18.18); only a path of the Engine's
// own staged images is read as one, so words that happen to end in such a line stay words.
test('an image line is the Engine\'s only when it names an image the Engine staged in a profile\'s images folder', () => {
 for(const path of ['/opt/data/images/upload_a1b2c3d4.png','/opt/data/profiles/chat/images/upload_x9_Q.jpeg','/opt/data/profiles/chat/images/upload_k2.webp'])
  assert.equal(engineImagePath(path),true,path);
 for(const path of ['hello','/etc/passwd','/opt/data/profiles/chat/images/notes.png','/opt/data/profiles/chat/images/upload_a.txt','/opt/data/profiles/chat/images/../secret/upload_a.png','images/upload_a.png'])
  assert.equal(engineImagePath(path),false,path);
});

// #1632: words that would read back as an image the Engine attached to the message are refused before they are sent, so
// a marker in a row gtmworks wrote is the Engine's, for an image staged with that very message.
test('words whose last line is an image marker the reader takes are refused; the same words anywhere else are words', () => {
 const staged='/opt/data/profiles/co-1/images/upload_ab12cd.png';
 for(const words of [`Whose is this?\n@image:${staged}`,`@image:${staged}`,`Look\n@image:\`${staged}\``,`Look\n@image:${staged}\n\n`,`Look\r\n@image:${staged}\r\n`,
  `See\n\n[Image attached at: /opt/data/profiles/co-1/cache/documents/native-inputs/${'a'.repeat(64)}/api_x.png]`,
  `See\n\n[Image attached at: /x.png]\n[screenshot]`,'See\n[screenshot detail=high]','[screenshot]',
  // #5653: `[image]` stands for an image only under such a line.
  `See\n\n[Image attached at: /x.png]\n[image]`,`Look\n@image:${staged}\n[image]`,`Look\n@image:${staged}\n[screenshot]`])
  assert.equal(imageMarkerWords(words),true,JSON.stringify(words));
 for(const words of ['Plan the December campaign','',`@image:${staged}\nwhat is this?`,'Look\n@image:/opt/data/secrets.png','Look\n@image:/opt/data/profiles/co-1/images/upload_x.svg',
  `Look\n@image:/opt/data/profiles/co-1/images/../images/upload_x.png`,'Look at [screenshot] here','Look\n [screenshot]','Put this one there: [image]','Our header:\n[image]','[image]','Two of them\n[image]\n[image]','@file:/opt/a.txt\n\nhi'])
  assert.equal(imageMarkerWords(words),false,JSON.stringify(words));
 assert.equal(imageMarkerRefusal,'conversationImageMarkerRefused');
});
