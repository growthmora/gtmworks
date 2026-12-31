import type { i18n } from '@/lib/i18n.mjs';
import type { CompanySkillPage } from '@/lib/company-skill-page.mjs';
import { Head } from './settings-page-parts';
import { SkillBack } from './settings-page-frame';
import { skillContent } from '@/lib/skill-text.mjs';
import type { ReactNode } from 'react';

// One learned Skill's page in Settings › Learning (#181; design-reference: sovSkillHTML, 7271-7303). The pinned Engine
// has no management route over the Skill ledger (engine.md): its own text is all there is, so the page draws one column
// under Steps, not the reference's Before and After, with no version, no Why and no restore. The Skill's name heads the
// page, the line under it names whose Skill it is (every Agent learns by itself, #1483, so no mode is named), and Back
// returns to Learning.
// Opened from the learned Skill's row on the Agent's page (#180) and from the Learning list.
type T = ReturnType<typeof i18n>['t'];

export function SkillPage({t,slug,data,retry}:{t:T,slug:string,data:CompanySkillPage,retry?:ReactNode}) {
 const { description, steps } = data.state === 'found' ? skillContent(data.content) : { description: null, steps: [] };
 return <>
  <SkillBack slug={slug} agent={data.agent.id} skill={data.skill}/>
  <Head title={data.skill}/>
  <div className="sk-who">
   <span>{t('settingsSkillPageOf', data.agent.name)}</span>
   {description && <p className="sk-desc" dir="auto">{description}</p>}
  </div>
  {data.state !== 'found'
   ? <div className="panel-card"><p className="panel-empty"><span>{t('settingsSkillPageUnread')}</span>{retry&&<> {retry}</>}</p></div>
   : <div className="sk-diff sk-diff--one"><section className="sk-col is-cur" aria-labelledby="sk-h-steps">
      <h4 id="sk-h-steps">{t('settingsSkillSteps')}</h4>
      <ol>{steps.map((line, index) => <li key={index} dir="auto">{line}</li>)}</ol>
     </section></div>}
 </>;
}
