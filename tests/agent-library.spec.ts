import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { fileSize } from '../lib/agent-details.mjs';

// #194, #353, #395, #1141: the Library of an Agent is its own folder in the Company's work folder and the images and
// videos it generated, read through the Engine and never copied into gtmworks. The Owner and Managers open it — every
// row newest first, the generated images and videos folders among the work folder's entries by their newest file, each
// folder with how many files it holds and when the newest was saved, a folder inside it, a file's download and the
// reference's toast — and a Contributor and a Viewer have none and are refused by the server. No page and no answer
// names the Engine or a path on its disk.
const query=(sql:string)=>laneRunAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
const profile=`ag-${agent.replaceAll('-','')}`;
// The Agent's own folder of the Company's work folder, as the Engine's read-only mount of it lists it (#395).
const work=`/opt/data/work/${profile}`;
// A second Agent that has made nothing yet: the sandbox makes its folder at its first command, so the Engine has none.
const idle=randomUUID();
const idleProfile=`ag-${idle.replaceAll('-','')}`;
// The folder the Engine writes a generated image into (#353; agent/provider_media.py, GENERATED_SUBDIR, cache_dir).
const images=`/opt/data/profiles/${profile}/cache/generated/images`;
// The folder the Engine writes a generated video into (#1141; agent/video_gen_provider.py save_url_video).
const videos=`/opt/data/profiles/${profile}/cache/generated/videos`;
const mp4=new Uint8Array([0,0,0,24,102,116,121,112,109,112,52,50]);
const at=Date.parse('2026-11-18T09:37:00Z')/1000;
const brief='# Brief\n\nSell more.\n';
const png=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13]);
let fake:Awaited<ReturnType<typeof fakeHermes>>;

test.describe.configure({mode:'serial'});
test.use({timezoneId:'UTC'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 // The fake Engine holds the Agent's profile and the work folder the Engine makes in every profile, with two folders —
 // one of them empty — a folder inside the first, and a file beside them.
 fake=await laneHermes();
 for(const name of [profile,idleProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'empty',isFolder:true},{name:'brief.md',size:Buffer.byteLength(brief),mtime:at}]);
 fake.settings.files.set(`${work}/reports`,[{name:'2026',isFolder:true},{name:'q3.csv',size:12,mtime:at}]);
 fake.settings.files.set(`${work}/reports/2026`,[{name:'q3.csv',size:12,mtime:at}]);
 fake.settings.files.set(`${work}/empty`,[]);
 fake.settings.fileBytes.set(`${work}/brief.md`,{body:brief,type:'text/markdown'});
 // The Engine generated one image into the profile's own folder, and the folder it makes with it.
 fake.settings.images.set(profile,[{name:'promo.png',size:png.length,mtime:at}]);
 fake.settings.fileBytes.set(`${images}/promo.png`,{body:png,type:'image/png'});
 // And one video into the profile's own generated videos folder (#1141).
 fake.settings.videos.set(profile,[{name:'teaser.mp4',size:mp4.length,mtime:at}]);
 fake.settings.fileBytes.set(`${videos}/teaser.mp4`,{body:mp4,type:'video/mp4'});
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${agent}','${company}');
   insert into public.agent_profiles(agent_id,company_id) values ('${idle}','${company}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${company}','Librarian',false,'${profile}'),
    ('${idle}','${company}','Archivist',false,'${idleProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${companyProfile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values
    ('${company}','20000000-0000-0000-0000-000000000003','${agent}'),
    ('${company}','20000000-0000-0000-0000-000000000004','${agent}');
  end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

async function openFiles(page:Page,email:string,{id=agent,name='Librarian'}={}) {
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,email,`/c/pq-learning/chat/${id}`);
 const details=page.getByRole('complementary',{name:`Details: ${name}`,exact:true});
 await expect(details).toBeVisible();
 await details.getByRole('tab',{name:'Files',exact:true}).click();
 const panel=details.getByRole('tabpanel');
 await expect(panel).toHaveAttribute('aria-labelledby','dp-tab-files');
 return {details,panel};
}

test('the Owner opens the Agent\'s Library above its files, its generated images and videos and a folder inside it, and downloads a file from each',async({page})=>{
 const {panel}=await openFiles(page,'omar@example.com');
 // The Library is the Files tab's first section: its heading counts every file the Agent has in either root, every row
 // is newest first (#1609) with the generated images and videos folders in their place by their newest file, each folder
 // row says how many it holds and when the newest was saved or Empty, and the Files of its Cards and the reader's own
 // Conversations stay below it.
 const library=panel.locator('.dp-library');
 await expect(library.locator('.dp-label')).toHaveText('Library of Librarian 4');
 await expect(panel.locator('.dp-label > span').nth(1)).toHaveText('Files 0');
 await expect(library.locator('li.lib-file').first()).toContainText('brief.md');
 await expect(library.locator('li.lib-file').nth(1)).toContainText('Generated images');
 await expect(library.getByRole('button',{name:/^Generated images/})).toHaveAccessibleName(/^Generated images One file · /);
 await expect(library.locator('li.lib-file').nth(2)).toContainText('Generated videos');
 await expect(library.getByRole('button',{name:/^Generated videos/})).toHaveAccessibleName(/^Generated videos One file · /);
 await expect(library.locator('li.lib-file').nth(3)).toContainText('reports');
 await expect(library.getByRole('button',{name:/^reports/})).toHaveAccessibleName(/^reports One file · /);
 await expect(library.getByRole('button',{name:/^empty/})).toHaveAccessibleName(/^empty Empty$/);
 await expect(library.getByRole('link',{name:'Download brief.md',exact:true})).toHaveAttribute('href',`/c/pq-learning/agent-files/${agent}?name=brief.md`);
 const briefRow=library.locator('li.lib-file').filter({hasText:'brief.md'});
 await expect(briefRow.locator('.panel-row__d')).toContainText(fileSize(Buffer.byteLength(brief)));
 await expect(briefRow.locator('time')).toHaveAttribute('datetime',new Date(at*1000).toISOString());
 // The hint, and the line that says the work folder is the Company's: every Agent of it can read and change it (#395).
 await expect(library.locator('.lib-hint')).toHaveText(['Every agent can read and change these files.']);

 // A folder opens in place with its own count of files, the focus on the way back to the Library (the reference's
 // lib-open focuses #lib-root), and the way back puts the focus on that folder's row; a folder inside a folder opens
 // the same way.
 await library.getByRole('button',{name:/^reports/}).click();
 await expect(library.getByRole('heading',{name:'reports 1'})).toBeVisible();
 await expect(library.getByRole('button',{name:'Library of Librarian'})).toBeFocused();
 await expect(library.getByRole('button',{name:/^2026/})).toHaveAccessibleName(/^2026 One file · /);
 await expect(library.getByText('q3.csv')).toBeVisible();
 await library.getByRole('button',{name:'Library of Librarian'}).click();
 await expect(library.getByRole('button',{name:/^reports/})).toBeFocused();
 await library.getByRole('button',{name:/^reports/}).click();
 await library.getByRole('button',{name:/^2026/}).click();
 await expect(library.getByRole('heading',{name:'2026 1'})).toBeVisible();
 await expect(library.getByRole('button',{name:'Library of Librarian'})).toBeFocused();
 await library.getByRole('button',{name:'Library of Librarian'}).click();
 await expect(library.getByRole('button',{name:/^2026/})).toBeFocused();
 await library.getByRole('button',{name:'Library of Librarian'}).click();
 await library.getByRole('button',{name:/^empty/}).click();
 await expect(library.getByText('This folder is empty.')).toBeVisible();
 await library.getByRole('button',{name:'Library of Librarian'}).click();

 // "Download" saves the file under its own name, with the toast the reference shows, and the answer is the gtmworks
 // route's as an attachment — never an Engine address, and no path on its disk.
 const link=library.getByRole('link',{name:'Download brief.md',exact:true});
 await link.click();
 await expect(page.locator('.toast')).toContainText('Downloading “brief.md”');
 const file=await page.request.get((await link.getAttribute('href'))!);
 expect(file.status()).toBe(200);
 expect(file.headers()['content-disposition']).toBe("attachment; filename*=UTF-8''brief.md");
 expect(file.headers()['x-content-type-options']).toBe('nosniff');
 expect(await file.text()).toBe(brief);
 const answered=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}`);
 expect(answered.status()).toBe(200);
 const body=await answered.text();
 expect(body).not.toContain('/opt/');
 expect(body).not.toContain(fake.address);
 expect(body).not.toMatch(/hermes/i);

 // The generated images folder opens as any folder of the Library — the focus on the way back, its picture's own
 // download — and its download is the same route: inline as a raster is, and no Engine address or disk path in the
 // answer the listing gave for it.
 await library.getByRole('button',{name:/^Generated images/}).click();
 await expect(library.getByRole('heading',{name:'Generated images 1'})).toBeVisible();
 await expect(library.getByRole('button',{name:'Library of Librarian'})).toBeFocused();
 const image=library.getByRole('link',{name:'Download promo.png',exact:true});
 await expect(image).toHaveAttribute('href',`/c/pq-learning/agent-files/${agent}?root=images&name=promo.png`);
 await image.click();
 await expect(page.locator('.toast').filter({hasText:'promo.png'})).toContainText('Downloading “promo.png”');
 const generatedFile=await page.request.get((await image.getAttribute('href'))!);
 expect(generatedFile.status()).toBe(200);
 expect(generatedFile.headers()['content-type']).toBe('image/png');
 expect(generatedFile.headers()['content-disposition']).toBe("inline; filename*=UTF-8''promo.png");
 expect([...new Uint8Array(await generatedFile.body())]).toEqual([...png]);
 await library.getByRole('button',{name:'Library of Librarian'}).click();
 await expect(library.getByRole('button',{name:/^Generated images/})).toBeFocused();
 const generatedAnswer=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}&root=images`);
 expect(generatedAnswer.status()).toBe(200);
 const generatedBody=await generatedAnswer.text();
 expect(generatedBody).not.toContain('/opt/');
 expect(generatedBody).not.toMatch(/hermes/i);
 // The generated videos folder (#1141) opens the same way; a video downloads through the same route as an attachment,
 // with its bytes and no Engine address or disk path in the listing's answer.
 await library.getByRole('button',{name:/^Generated videos/}).click();
 await expect(library.getByRole('heading',{name:'Generated videos 1'})).toBeVisible();
 await expect(library.getByRole('button',{name:'Library of Librarian'})).toBeFocused();
 const video=library.getByRole('link',{name:'Download teaser.mp4',exact:true});
 await expect(video).toHaveAttribute('href',`/c/pq-learning/agent-files/${agent}?root=videos&name=teaser.mp4`);
 await video.click();
 await expect(page.locator('.toast').filter({hasText:'teaser.mp4'})).toContainText('Downloading “teaser.mp4”');
 const videoFile=await page.request.get((await video.getAttribute('href'))!);
 expect(videoFile.status()).toBe(200);
 expect(videoFile.headers()['content-disposition']).toBe("attachment; filename*=UTF-8''teaser.mp4");
 expect([...new Uint8Array(await videoFile.body())]).toEqual([...mp4]);
 await library.getByRole('button',{name:'Library of Librarian'}).click();
 await expect(library.getByRole('button',{name:/^Generated videos/})).toBeFocused();
 const videosAnswer=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}&root=videos`);
 expect(videosAnswer.status()).toBe(200);
 expect(await videosAnswer.text()).not.toMatch(/\/opt\/|hermes/i);
 await expect(panel.locator('.dp-library')).not.toContainText(/hermes|\/opt\//i);
});

test('a Contributor and a Viewer have no Library, and the server refuses them',async({page})=>{
 for(const email of ['reviewer@example.com','viewer@example.com']) {
  await page.context().clearCookies();
  const {panel}=await openFiles(page,email);
  await expect(panel.locator('.dp-library')).toHaveCount(0);
  await expect(panel.locator('.dp-label > span')).toHaveText('Files 0');
  const listed=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}&folder=reports`);
  expect(listed.status(),email).toBe(403);
  const generated=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}&root=images`);
  expect(generated.status(),email).toBe(403);
  const generatedVideos=await page.request.get(`/api/agent-files?company=${company}&agent=${agent}&root=videos`);
  expect(generatedVideos.status(),email).toBe(403);
  const file=await page.request.get(`/c/pq-learning/agent-files/${agent}?name=brief.md`);
  expect(file.status(),email).toBe(403);
 }
});

// #395: an Agent that has made nothing yet has no folder in the work folder, and its Library is empty rather than
// unreadable, promising only what the work folder and the generated images give it, under the shared-folder line.
test('the shared-folder line and an empty Library',async({page})=>{
 const {panel}=await openFiles(page,'omar@example.com',{id:idle,name:'Archivist'});
 const library=panel.locator('.dp-library');
 await expect(library.locator('.lib-empty')).toHaveText('Nothing here yet. Files Archivist makes will show here.');
 await expect(library.locator('.lib-hint')).toHaveText('Every agent can read and change these files.');
 await expect(library).not.toContainText(/card/i);
});

// #1260: in the generated images folder the Owner deletes a picture after saying yes; it is gone from the Library and
// from the Engine, and one Activity log row names who and the path. The generated folders' own rows are never deleted,
// and a Viewer is refused by the route.
test('the Owner deletes a generated image after saying yes, and the Activity log names who and the path',async({page})=>{
 fake.settings.images.set(profile,[...(fake.settings.images.get(profile)??[]).filter(entry=>entry.name!=='old.png'),{name:'old.png',size:png.length,mtime:at}]);
 fake.settings.fileBytes.set(`${images}/old.png`,{body:png,type:'image/png'});
 const asked=fake.settings.deleted.length;
 const {panel}=await openFiles(page,'omar@example.com');
 const library=panel.locator('.dp-library');
 await expect(library.getByRole('button',{name:/^Delete Generated/})).toHaveCount(0);
 await library.getByRole('button',{name:/^Generated images/}).click();
 await expect(library.getByRole('heading',{name:'Generated images 2'})).toBeVisible();
 await library.getByRole('button',{name:'Delete old.png',exact:true}).click();
 await expect(library.getByText('Delete “old.png” from Librarian’s Library? It can’t be brought back.')).toBeVisible();
 await expect(library.getByRole('button',{name:'Cancel'})).toBeFocused();
 expect(fake.settings.deleted.length).toBe(asked);
 await library.getByRole('button',{name:'Delete',exact:true}).click();
 await expect(page.locator('.toast').filter({hasText:'old.png'})).toContainText('Deleted “old.png”');
 await expect(library.getByRole('heading',{name:'Generated images 1'})).toBeVisible();
 await expect(library.getByText('old.png')).toHaveCount(0);
 expect(fake.settings.deleted.slice(asked)).toEqual([{path:`${images}/old.png`,recursive:false}]);
 expect(fake.settings.fileBytes.has(`${images}/old.png`)).toBe(false);
 const rows=(await laneRowsAsync(`select actor_id,details from public.company_log where company_id='${company}' and agent_id='${agent}' and action='agent_library_deleted'`)) as {actor_id:string,details:Record<string,string>}[];
 expect(rows).toEqual([{actor_id:'20000000-0000-0000-0000-000000000001',details:{agent_name:'Librarian',root:'images',path:'old.png'}}]);
 // A root that is not the Library's is refused by the route, before the Engine is asked.
 const elsewhere=await page.request.delete('/api/agent-files',{data:{company,agent,root:'cache',name:'brief.md'}});
 expect(elsewhere.status()).toBe(400);
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com',`/c/pq-learning/chat/${agent}`);
 const viewer=await page.request.delete('/api/agent-files',{data:{company,agent,root:'images',name:'promo.png'}});
 expect(viewer.status()).toBe(403);
 expect(fake.settings.deleted.length).toBe(asked+1);
});

// #1263: in the work folder the Owner uploads two files, makes a folder, uploads into it and deletes a file after saying
// yes, each through gtmworks's plugin (never the Engine's own file routes) and each one Activity log row with who and the
// path; a file over the limit is refused with the limit named before it is sent, and a Viewer is refused by the routes.
test('the Owner uploads to the work folder, makes a folder and deletes a file, and the Activity log names each',async({page})=>{
 const writes=fake.settings.libraryWrites.length;
 const {panel}=await openFiles(page,'omar@example.com');
 const library=panel.locator('.dp-library');
 await expect(library.getByText('Up to 25 MB a file')).toBeVisible();
 const notes='# Notes\n\nFor the launch.\n';
 await library.locator('input[type="file"]').setInputFiles([{name:'notes.md',mimeType:'text/markdown',buffer:Buffer.from(notes)},{name:'logo.png',mimeType:'image/png',buffer:Buffer.from(png)}]);
 await expect(page.locator('.toast').filter({hasText:'Uploaded “logo.png”'})).toBeVisible();
 await expect(library.getByRole('button',{name:/^notes\.md/})).toBeVisible();
 await expect(library.getByRole('button',{name:/^logo\.png/})).toBeVisible();
 expect(fake.settings.fileBytes.get(`${work}/notes.md`)?.body.toString()).toBe(notes);
 // It downloads back the same.
 const back=await page.request.get(`/c/pq-learning/agent-files/${agent}?name=notes.md`);
 expect(await back.text()).toBe(notes);
 // A file over the limit is refused in the page, with the limit named, and nothing of it is sent.
 const sent=fake.settings.libraryWrites.length;
 await library.locator('input[type="file"]').setInputFiles({name:'huge.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(25*1024*1024+1)});
 await expect(library.getByRole('alert')).toContainText('“huge.bin” is over 25 MB, the most a file may be.');
 expect(fake.settings.libraryWrites.length).toBe(sent);
 // A new folder, then an upload into it.
 await library.getByRole('button',{name:'New folder',exact:true}).click();
 await expect(library.getByRole('textbox',{name:'Folder name'})).toBeFocused();
 await library.getByRole('textbox',{name:'Folder name'}).fill('../out');
 await library.getByRole('button',{name:'Make folder'}).click();
 await expect(library.getByRole('alert')).toHaveText('A name can’t start with a dot, or hold / \\ or :.');
 await library.getByRole('textbox',{name:'Folder name'}).fill('launch');
 await library.getByRole('button',{name:'Make folder'}).click();
 await expect(page.locator('.toast').filter({hasText:'launch'})).toContainText('Made the folder “launch”');
 await library.getByRole('button',{name:/^launch/}).click();
 await expect(library.getByRole('heading',{name:'launch 0'})).toBeVisible();
 await library.locator('input[type="file"]').setInputFiles({name:'plan.txt',mimeType:'text/plain',buffer:Buffer.from('the plan')});
 await expect(library.getByRole('heading',{name:'launch 1'})).toBeVisible();
 // Deleting asks first.
 await library.getByRole('button',{name:'Delete plan.txt',exact:true}).click();
 await expect(library.getByText('Delete “plan.txt” from Librarian’s Library? It can’t be brought back.')).toBeVisible();
 await expect(library.getByRole('button',{name:'Cancel'})).toBeFocused();
 await library.getByRole('button',{name:'Delete',exact:true}).click();
 await expect(library.getByRole('heading',{name:'launch 0'})).toBeVisible();
 expect(fake.settings.fileBytes.has(`${work}/launch/plan.txt`)).toBe(false);
 expect(fake.settings.libraryWrites.slice(writes).map(write=>[write.act,write.folder,write.name])).toEqual([['upload','','notes.md'],['upload','','logo.png'],
  ['folder','','launch'],['upload','launch','plan.txt'],['delete','launch','plan.txt']]);
 expect(fake.settings.managementRequests.some(asked=>/^\/api\/files\/(upload|mkdir)/.test(new URL(asked.path??'','http://x').pathname))).toBe(false);
 const rows=(await laneRowsAsync(`select actor_id,action,details from public.company_log where company_id='${company}' and agent_id='${agent}' and details->>'root'='work' order by id`)) as {actor_id:string,action:string,details:Record<string,string>}[];
 expect(rows.map(row=>[row.actor_id,row.action,row.details.path])).toEqual([['20000000-0000-0000-0000-000000000001','agent_library_uploaded','notes.md'],
  ['20000000-0000-0000-0000-000000000001','agent_library_uploaded','logo.png'],['20000000-0000-0000-0000-000000000001','agent_library_folder_made','launch'],
  ['20000000-0000-0000-0000-000000000001','agent_library_uploaded','launch/plan.txt'],['20000000-0000-0000-0000-000000000001','agent_library_deleted','launch/plan.txt']]);
 await page.context().clearCookies();
 await signIn(page,'viewer@example.com',`/c/pq-learning/chat/${agent}`);
 const viewer=await page.request.put(`/api/agent-files?company=${company}&agent=${agent}&name=x.txt`,{headers:{'content-type':'application/octet-stream'},data:Buffer.from('x')});
 expect(viewer.status()).toBe(403);
 expect((await page.request.post('/api/agent-files',{data:{company,agent,name:'x'}})).status()).toBe(403);
 expect(fake.settings.libraryWrites.length).toBe(writes+5);
});

// ADR 0072: a private Conversation is read by its owner and Administrators. A copy of each file it carries is kept in the
// Agent's `attachments/` folder of the work folder (#3558), which the Library shows to an Administrator alone.
test('a file a Contributor sends in a private Conversation is in no Manager\'s Library, and an Administrator keeps it',async({page})=>{
 test.setTimeout(180000);
 const conversation=randomUUID(); const contributor='20000000-0000-0000-0000-000000000005';
 await query(`do $$ begin
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${contributor}','${agent}'),('${company}','20000000-0000-0000-0000-000000000002','${agent}') on conflict do nothing;
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${contributor}','${agent}','Librarian',null);
  end $$;`);
 const salaries='name,pay\nAda,9000\n';
 await signIn(page,'multi@example.com',`/c/pq-learning/conversations/${conversation}`);
 await page.locator('.composer input[type=file]').setInputFiles({name:'salaries.csv',mimeType:'text/csv',buffer:Buffer.from(salaries)});
 const box=page.getByLabel('Message',{exact:true}); await box.fill('Keep this to us.'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toBeVisible({timeout:60000});
 await expect.poll(()=>fake.settings.fileBytes.get(`${work}/attachments/salaries.csv`)?.body.toString()).toBe(salaries);
 const api=`/api/agent-files?company=${company}&agent=${agent}`;
 const download=`/c/pq-learning/agent-files/${agent}?folder=attachments&name=salaries.csv`;
 const preview=`/api/agent-files/preview?company=${company}&agent=${agent}&folder=attachments&name=salaries.csv`;

 await page.context().clearCookies();
 const {panel}=await openFiles(page,'manager@example.com');
 await expect(panel.locator('.dp-library').getByRole('button',{name:/^reports/})).toBeVisible();
 await expect(panel.locator('.dp-library')).not.toContainText('attachments');
 const listed=await page.request.get(api);
 expect(listed.status()).toBe(200);
 expect(await listed.text()).not.toContain('attachments');
 expect((await page.request.get(`${api}&folder=attachments`)).status()).toBe(404);
 expect((await page.request.get(download)).status()).toBe(404);
 expect((await page.request.get(preview)).status()).toBe(404);
 for(const folder of ['./attachments','attachments/','reports/../attachments']) expect((await page.request.get(`${api}&folder=${encodeURIComponent(folder)}`)).status(),folder).toBe(400);
 const writes=fake.settings.libraryWrites.length;
 expect((await page.request.delete('/api/agent-files',{data:{company,agent,root:'work',folder:'attachments',name:'salaries.csv'}})).status()).toBe(404);
 expect((await page.request.delete('/api/agent-files',{data:{company,agent,root:'work',name:'attachments'}})).status()).toBe(404);
 expect((await page.request.put(`${api}&folder=attachments&name=x.txt`,{headers:{'content-type':'application/octet-stream'},data:Buffer.from('x')})).status()).toBe(404);
 expect((await page.request.post('/api/agent-files',{data:{company,agent,folder:'attachments',name:'x'}})).status()).toBe(404);
 expect(fake.settings.libraryWrites.length).toBe(writes);
 const folders=`/api/projects?company=${company}&agent=${agent}&intent=folders`;
 expect(await (await page.request.get(folders)).text()).not.toContain('attachments');
 expect((await page.request.get(`${folders}&folder=attachments`)).status()).toBe(404);

 await page.context().clearCookies();
 await signIn(page,'omar@example.com',`/c/pq-learning/chat/${agent}`);
 expect(await (await page.request.get(api)).text()).toContain('attachments');
 expect(await (await page.request.get(download)).text()).toBe(salaries);
});
