import Link from '@/lib/link';
import { i18n } from '@/lib/i18n.mjs';
import { memoryAgent, settingsHref } from '@/lib/settings-sections.mjs';
import { agentPageHref } from '@/lib/agent-page.mjs';
import { knowledgeParts } from '@/lib/company-knowledge.mjs';
import { KnowledgeText } from './settings-section-parts';
import type { SettingsSectionData } from './c/[slug]/settings/screen-read';

// The Company knowledge section of the settings overlay (#27; design-reference: sovKnowHTML): one tab per part
// (?section=knowledge&part=<key>), the chosen part with who last edited it and the Agents that read it, and the way to an
// Agent's own memory. The text is the shared Skill company-knowledge in the Engine (#344), read for a Member only; who
// last edited the part is the Company's log, read with the reader's own session (RLS). An Owner or a Manager gets the
// editor, and check_company_knowledge checks the Role again. The text keeps its own direction.
// What gtmworks stores of the chosen part (its last edit and the Agents the reader sees) is the section's read
// (app/c/[slug]/settings/screen-read.ts); the text is the Engine's, read by the browser after the section is drawn (ADR 0030:
// app/settings-section-parts.tsx).
export function CompanyKnowledge({slug,company,canManage,person,stored:{part,edit,agents},asked}:{slug:string,company:string,canManage:boolean,person:string,stored:Pick<SettingsSectionData<'knowledge'>,'part'|'edit'|'agents'>,asked:number}) {
 const {t}=i18n();
 const title=t(knowledgeParts.find(([key])=>key===part)![1]);
 // The Agents this reader sees (RLS): a Member is not told of an Agent hidden from them.
 // "Open the memory of {Agent}" (#193, #2067): the main Agent the reader sees, else the first Agent they see.
 const memAgent=memoryAgent(agents);
 return <>
  <div className="od-rail know-tabs" role="group" aria-label={t('knowPages')}>{knowledgeParts.map(([key,label])=>
   <Link key={key} replace className="chip" id={`know-tab-${key}`} href={settingsHref(slug,'knowledge',{part:key})} aria-pressed={key===part}>{t(label)}</Link>)}</div>
  <KnowledgeText company={company} part={part} title={title} canManage={canManage} person={person} edit={edit} agents={agents.map(agent=>({id:agent.id}))} asked={asked}/>
  {memAgent&&<Link className="link-btn know-memory" href={agentPageHref(slug,memAgent.id,'memory')}>{t('knowOpenMemory',memAgent.name)}</Link>}
 </>;
}
