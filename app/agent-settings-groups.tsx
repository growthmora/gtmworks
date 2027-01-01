import type { I18n } from '@/lib/i18n.mjs';
import { named } from '@/lib/bidi';
import { Group, SubLabel } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { LookRow } from './agent-look-window';
import { NamePart, AboutPart, HowPart, ThinkingPart, VoicePart, VoiceSpeedPart, ArchivePart } from './settings-agent-parts';
import { PauseButton } from './agent-pause';
import { DeleteAgent } from './settings-delete-agent';
import { AgentQuickCommands } from './agent-quick-commands';
import { AgentAboutValue } from './agent-about-text';
import { AgentWorking } from './agent-working';
import { AgentSeersSection } from './agent-seers-section';

type T=I18n['t'];
type Agent={id:string,name:string,is_default:boolean};

// One Agent's settings in five groups and More (#615), the one place they live: the Settings tab of the Agent's own page
// in the Agents place (#3707, #4130). Talk is in the page's bar and its Apps, Tools, permissions and Skills are the Tools
// and Learning tabs beside it.
// `afterDelete`: where the page goes once the Agent is deleted (app/settings-delete-agent.tsx).
export function AgentSettingsGroups({t,slug,company,personName,agent,readAt,owner,canManage,afterDelete}:{t:T,slug:string,company:string,personName:string,agent:Agent,readAt:number,owner:boolean,canManage:boolean,afterDelete?:string}) {
 const isMain=agent.is_default;
 // The handle gtmworks calls the Agent by in messages, which follows its name (lib/composer-mentions.mjs: @ and the name,
 // lowercased; #1569).
 const handle=`@${agent.name.trim().toLowerCase()}`;
 // The main mark is a row of Identity (#615): it is the Company's own Agent, and it is read for every Role.
 const mainRow=isMain?<li className="panel-row" id="set-main"><span className="panel-row__icon"><SettingsIcon name="check"/></span><span className="panel-row__text"><span className="panel-row__t">{named(t,'settingsIsMain',agent.name)}</span><span className="panel-row__d">{t('settingsIsMainD')}</span></span></li>:null;
 return <>
   {/* The page in five groups by what is being changed (#615): Identity, How it works, Thinking, Voice, and More, closed
       until opened, with the voice's speed, Pause and Delete (named Advanced until the Advanced settings tab, #1211, so
       only one thing on the page carries that word). Every control, permission and confirmation is the one it was
       before; only its place changed. */}
   <div className="dp-sections set-groups">
    {!canManage&&<p className="ro-note"><SettingsIcon name="shield"/><span>{t('settingsAgentsRO')}</span></p>}
    <Group id="set-h-identity" title={t('settingsGroupIdentity')}>
     {/* The name is the Agent's profile's name to show, written by gtmworks's plugin with Hermes's own function, the
         profile id kept (#1569): the Owner and the Managers change it with the bar on the Agent's own profile, every other
         Role reads it, as does anyone for an Agent still on the Company's shared profile. The pinned
         Engine has no way to write a named profile's role (#161), so Role stays the reference's read-only row. */}
     <ul className="panel-card">
      <NamePart company={company} agent={agent.id} name={agent.name} handle={handle} canManage={canManage} asked={readAt}/>
      <LookRow agent={{id:agent.id,name:agent.name}}/>
      <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsRole')}</span><span className="panel-row__d ro-val" id="set-role-val"><AgentAboutValue agent={agent.id}/></span></span></li>
      {mainRow}
     </ul>
     {/* Who sees it, by name, to those who may choose (#3486). */}
     {canManage&&<AgentSeersSection slug={slug} company={company} agent={agent}/>}
     {/* About is the Agent's profile description (#161). */}
     <section className="dp-sec" aria-labelledby="set-h-about"><SubLabel id="set-h-about" info={t('settingsAboutHint')} infoId="set-desc-hint">{t('settingsAbout')}</SubLabel>
      <AboutPart company={company} agent={agent.id} name={agent.name} canManage={canManage} asked={readAt}/></section>
    </Group>
    {/* How it works is the profile SOUL.md outside gtmworks's section (#176): the Owner edits it, every other Role
        reads it with its line breaks; an Engine that could not be read shows no text at all. A Manager reads it
        read-only, and its own line says why. Good morning is a Routine since #1030, in Routines. The rules it was told
        left with the rule record (#929): an Agent keeps what it is told in its own memory, on the Memory tab. */}
    <Group id="set-h-how" title={t('settingsHow')} info={t('settingsHowHint',agent.name)} infoId="set-instr-hint">
     {!owner&&<p className="set-hint">{t('settingsHowRO')}</p>}
     <HowPart company={company} agent={agent.id} name={agent.name} owner={owner} asked={readAt}/>
    </Group>
    {/* Thinking: the Agent's own Engine profile's model (#29), written there and read back, then its thinking level
        (#179): the eight the Engine accepts, saved with the same bar, read as text by every other Role. */}
    <Group id="set-h-thinks" title={t('settingsGroupThinking')} info={t('settingsThinksHint')}>
     <ThinkingPart company={company} agent={agent.id} name={agent.name} owner={owner} asked={readAt}/></Group>
    {/* Its personality, its time zone and how it keeps a long chat or job going (#3707): the Engine's own keys of its
        profile, an Administrator's to change, read by every Role (app/agent-working.tsx). */}
    <Group id="set-h-working" title={t('workingTitle')}>
     <AgentWorking key={`working-${agent.id}`} company={company} agent={agent.id} name={agent.name} owner={owner}/></Group>
    {/* The Agent's voice (#162): its real voice with Listen; the speed is in More. The language it listens in is the
        Company's, on Settings → Voice (#863). */}
    <Group id="set-h-voice" title={t('settingsVoice')}>
     <VoicePart company={company} agent={agent.id} personName={personName} canManage={canManage} asked={readAt}/>
    </Group>
    {/* Archiving its idle Conversations (#1470): the Engine's own sweep, for a Manager and up alone; no one else sees it. */}
    {canManage&&<Group id="set-h-conversations" title={t('settingsGroupConversations')}>
     <ArchivePart company={company} agent={agent.id} asked={readAt}/>
    </Group>}
    {/* An Agent's quick commands (#3707 closing slice): aliases on its own Engine profile, Adminstrators adding them. */}
    <Group id="set-h-quick" title={t('quickCommandsTitle')} info={t('quickCommandsHint')}>
     <AgentQuickCommands key={`quick-${agent.id}`} company={company} agent={agent.id} owner={owner}/>
    </Group>
    {/* More (#615, #1211): closed when the page opens, for every Role. The voice's speed joins the page's save bar; Pause and
        Delete follow: Pause a Manager's too (#5938), Delete the Owner's, with its typed-name confirmation as before. */}
    <details className="set-advanced" id="set-advanced" key={agent.id}>
     <summary className="set-advanced__s" id="set-g-advanced"><h4 className="set-advanced__h">{t('settingsGroupMore')}</h4><SettingsIcon name="forward"/></summary>
     <div className="set-advanced__body">
      <VoiceSpeedPart company={company} agent={agent.id} canManage={canManage} asked={readAt}/>
      {canManage&&<section className="dp-sec" aria-labelledby="set-h-danger"><SubLabel id="set-h-danger">{t('settingsDanger')}</SubLabel><ul className="panel-card">
       <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsPause')}</span><span className="panel-row__d">{t('settingsPauseD')}</span></span>
        <PauseButton company={company} slug={slug} agent={agent} where="row" id="danger-pause"/></li>
       {owner&&(isMain?<li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsDelete',agent.name)}</span><span className="panel-row__d">{t('settingsDeleteMain')}</span></span></li>
        :<DeleteAgent company={company} slug={slug} agent={agent} after={afterDelete}/>)}
      </ul></section>}
     </div>
    </details>
   </div>
 </>;
}
