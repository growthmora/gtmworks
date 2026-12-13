import { getI18n } from '@/lib/i18n-server';
import Link from '@/lib/link';
import { ShellIcon } from '@/components/shell-icon';
import { skillsModel, type SkillAgent } from '@/lib/skills-page.mjs';
import en from '@/lib/messages/skills.en.json';
import ar from '@/lib/messages/skills.ar.json';
import SkillWrite from './skill-write';
import SkillsList from './skills-list';
import '@/app/skills-page.css';
import dynamic from 'next/dynamic';
// The hub (#1259) is an Administrator's alone, so its code loads only when it is drawn (DESIGN.md: a part of one section loads on demand).
const SkillHub=dynamic(()=>import('@/app/skill-hub').then(part=>part.SkillHub));
// A server component (#55): the browser gets the Skills list (skills-list.tsx) and, behind Add a skill, the write forms and
// an Administrator's hub, loaded on demand. Its own strings live in skills.en.json and skills.ar.json (checked like the
// main catalogues) because the main ones are bundled for the browser; the list and the forms are given the words they draw.
// The Skills page (#2039, the approved design): every Agent's Skills, read now from each Agent's profile in the Engine
// (#343, lib/company-skills.mjs readSkillsPage), with their switches; agents is null when the Engine cannot be read now.
// Adding a Skill waits behind one button in the page's head (`?add`): the SKILL.md upload and the text box (My skills),
// written by an Owner or a Manager (`manage`) into one Agent's own profile, and an Administrator's (`owner`) skills hub
// (#1259, app/skill-hub.tsx); no other Member is offered them, nor a switch, and the server checks each again.
const hubWords=(text:Record<string,string>)=>Object.fromEntries(Object.entries(text).filter(([key])=>key.startsWith('hub')));
// The write form's words (app/c/[slug]/[[...section]]/skill-write.tsx): every skill… key but the hub's.
const writeWords=(text:Record<string,string>)=>Object.fromEntries(Object.entries(text).filter(([key])=>key.startsWith('skill')||key==='installSkill'||key==='saveSkill'));
// The list's words (skills-list.tsx): every key but the hub's and the write form's.
const listWords=(text:Record<string,string>)=>Object.fromEntries(Object.entries(text).filter(([key])=>!key.startsWith('hub')&&!key.startsWith('skillProblem')));
export default async function Skills({company,slug,agents,manage,owner=false,adding=false}:{company:string,slug:string,agents:SkillAgent[]|null,manage:boolean,owner?:boolean,adding?:boolean}) { const {t,language}=await getI18n(); const text:Record<string,string>=language==='ar'?ar:en; const s=(key:string,...values:unknown[])=>text[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)] ?? ''));
 const own=manage?(agents||[]).filter(agent=>agent.own).map(({id,name})=>({id,name})):[];
 const canAdd=own.length>0||owner;
 const write=(file:boolean)=><SkillWrite company={company} slug={slug} agents={own} file={file} words={writeWords(text)}/>;
 if(adding&&canAdd) return <div className="sk-adding">
  <Link className="sk-back" href={`/c/${slug}/skills`}><ShellIcon name="back"/>{s('backToSkills')}</Link>
  <header className="sk-head"><h1>{s('addSkill')}</h1></header>
  {own.length>0&&<section className="panel agents-panel section-title skills-controls"><h2>{s('uploadSkill')}</h2><p>{s('skillsAreInstructionsInSkillMd')}</p>{write(true)}</section>}
  {own.length>0&&<section className="panel agents-panel section-title skills-controls"><h2>{s('mySkills')}</h2><p>{s('skillsTheTeamWrote')}</p>{write(false)}</section>}
  {owner&&<SkillHub company={company} text={hubWords(text)}/>}
 </div>;
 return <>
  <header className="sk-head"><h1>{t('skills')}</h1>{canAdd&&<Link className="sk-add" href={`/c/${slug}/skills?add=1`}><ShellIcon name="plus"/>{s('addSkill')}</Link>}</header>
  {agents===null?<p className="empty">{s('skillsNotRead')}</p>:agents.length===0?<p className="empty">{t('noSkillsYet')}</p>
   :<SkillsList company={company} model={skillsModel(agents)} manage={manage} words={listWords(text)}/>}
 </>;
}
