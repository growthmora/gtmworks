import type { OpenedSection, SettingsFrameData } from '@/app/c/[slug]/settings/screen-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['settings-section'],()=>import('@/app/c/[slug]/settings/screen'));
function Settings({slug,person,data,around}:Given) { const {SettingsView}=useCode(); return <SettingsView slug={slug} person={person} frame={around as SettingsFrameData} opened={data as OpenedSection}/>; }
export const settings:Draws<'settings'>={'settings-section':Settings};
