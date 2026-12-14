import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

export function validateEmail(email) {
 if(typeof email!=='string' || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /\p{Cc}/u.test(email)) {
  throw new Error('usage: node scripts/bootstrap-owner.mjs <email>');
 }
 return email.toLowerCase();
}

export function bootstrapSql(email) {
 // Hex encoding keeps email data out of SQL syntax, including DO delimiters.
 const hex=Buffer.from(validateEmail(email)).toString('hex');
 return `do $bootstrap$
declare
 mail text := convert_from(decode('${hex}','hex'),'UTF8');
 person uuid; company uuid; owners integer; engine uuid; banned timestamptz;
begin
 -- The person's lock first (#3127, #3155): Delete account takes it before it updates members, so taking it here before the
 -- table locks keeps that order and cannot close a deadlock with a deletion under way. The ban is read under it, as
 -- create_company_with_owner does.
 select u.id,u.banned_until into person,banned from auth.users u where lower(u.email)=mail for share;
 if person is null then raise exception 'Auth user must exist before bootstrap'; end if;
 if banned>now() then raise exception 'accountClosed' using errcode='42501'; end if;
 -- Serialize the check and assignment, including competing membership writes.
 lock table public.companies, public.members in share row exclusive mode;
 select id into company from public.companies where slug='rs-learning';
 select count(*) into owners from public.members where company_id=company and role='owner' and removed_at is null;
 if owners>0 then
  if owners=1 and exists(select 1 from public.members where company_id=company and person_id=person and role='owner' and removed_at is null) then return; end if;
  raise exception 'RS Learning already has an Owner; bootstrap refuses a second Owner';
 end if;
 if company is null then
  company=gen_random_uuid();
  -- A Company names the one Engine record it is made on (#382); scripts/local-db.sh points every record at the lane's
  -- fake Hermes and encrypts its key.
  engine=gen_random_uuid();
  insert into public.company_engines(id,address,key_encrypted) values(engine,'http://127.0.0.1:8642','bootstrap');
  insert into public.companies(id,slug,name,engine_id) values(company,'rs-learning','RS Learning',engine);
 end if;
 -- OWNER_EMAIL is Omar: the Owner Membership below is what lets him manage the company and its agent engine.
 insert into public.people(id,name) values(person,split_part(mail,'@',1))
 on conflict(id) do nothing;
 insert into public.members(company_id,person_id,role)
 values(company,person,'owner')
 on conflict(company_id,person_id) do update set role='owner',removed_at=null;
end $bootstrap$;`;
}

// Runs against the local Supabase stack only; there is no remote target.
function run(args) {
 if(args.length!==1) throw new Error('usage: node scripts/bootstrap-owner.mjs <email>');
 const sql=bootstrapSql(args[0]);
 const dir=mkdtempSync(join(tmpdir(),'gtmworks-owner-'));
 try {
  const file=join(dir,'bootstrap.sql');
  writeFileSync(file,sql,{mode:0o600});
  const query=spawnSync('supabase',['db','query','--file',file],{encoding:'utf8'});
  if(query.error || query.status!==0) throw new Error('Owner bootstrap failed: Auth user missing, an Owner already exists, or database query failed');
  console.log('RS Learning first Owner verified.');
 } finally { rmSync(dir,{recursive:true,force:true}); }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 try { run(process.argv.slice(2)); }
 catch(error) { console.error(error.message); process.exitCode=1; }
}
