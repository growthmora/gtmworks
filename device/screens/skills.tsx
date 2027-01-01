import type { SkillsScreen } from '@/app/c/[slug]/[[...section]]/skills-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['skills'],()=>import('@/app/c/[slug]/[[...section]]/skills-screen'));
function Skills({slug,person,data}:Given) { const {SkillsView}=useCode(); return <SkillsView slug={slug} person={person} data={data as SkillsScreen}/>; }
export const skills:Draws<'skills'>={skills:Skills};
