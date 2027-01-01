import { i18n } from '@/lib/i18n.mjs';
import Page from '@/app/page-frame';
import Skills, { skillsHead } from './skills';
import type { SkillsScreen } from './skills-read';

/** Skills, or Add a skill, drawn from its read, by its page and by the Device app (device/screens.tsx). */
export function SkillsView({slug,person,data}:{slug:string,person:string,data:SkillsScreen}) {
 const {t}=i18n(), title=t('skills');
 const head=skillsHead({slug,title,canAdd:data.canAdd,adding:data.adding});
 return <Page title={title} crumbs={head.crumbs} actions={head.actions}><main className="content"><Skills person={person} slug={slug} read={data}/></main></Page>;
}
