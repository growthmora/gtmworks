import type { I18n } from '@/lib/i18n.mjs';
import { installedVersion, type WhatsNewEntry } from '@/lib/updates.mjs';
import { Head, Label } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { AboutNotes, OlderAboutNotes } from './settings-about-notes';

type Entry=WhatsNewEntry;
// The newest changes are shown; the earlier ones open from one row below them.
const shownNotes=5;

// Settings › About (#616), for every Role, where Help in the rail opens (#4185): where to look and who to ask, the
// gtmworks project last, since it is on GitHub and asks for an account there. Then the installed version as the image knows it (GTMWORKS_VERSION), What's new
// from the same release notes Update ready reads, and the licenses, each opened as plain text
// from the app itself (/licenses/<name>), so an install offline still shows them. The Settings page hands in the release notes
// the server reads from their files (lib/whats-new.mjs, #1231). It reads nothing from the database and imports no server
// code, so its component test draws it as the server does.
export function AboutSection({t,locale,version,entries,writer=false}:{t:I18n['t'],locale:string,version?:string,entries:Entry[],writer?:boolean}) {
 const installed=installedVersion(version);
 const newest=entries.slice(0,shownNotes);
 const outside=(href:string,title:string,detail:string)=><a className="panel-row" href={href} target="_blank" rel="noopener">
  <span className="panel-row__text"><span className="panel-row__t">{title}</span><span className="panel-row__d">{detail}</span></span>
  <span className="panel-row__meta"><SettingsIcon name="forward"/><span className="sr-only">{t('aboutOpens')}</span></span></a>;
 const help=(title:string,detail:string)=><div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{title}</span><span className="panel-row__d">{detail}</span></span></div>;
 return <><Head title={t('settingsAboutApp')}/>
  <section className="dp-sec" aria-labelledby="ab-h-help"><Label id="ab-h-help">{t('aboutHelp')}</Label>
   <div className="panel-card">{writer&&help(t('aboutHelpBox'),t('aboutHelpBoxD'))}{help(t('aboutHelpAdmin'),t('aboutHelpAdminD'))}{outside('/support',t('aboutHelpProject'),t('aboutHelpProjectD'))}</div></section>
  <section className="dp-sec" aria-labelledby="ab-h-ver"><Label id="ab-h-ver">{t('version')}</Label>
   <div className="panel-card"><div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('aboutProduct')}</span></span>
    <span className="panel-row__meta ab-version">{installed.kind==='source'?t('aboutVersionSource'):<bdi dir="ltr">{installed.name}</bdi>}</span></div></div></section>
  <section className="dp-sec" aria-labelledby="ab-h-new"><Label id="ab-h-new">{t('whatsNew')}</Label>
   <div className="panel-card"><AboutNotes entries={newest} locale={locale}/>
    {entries.length>shownNotes&&<OlderAboutNotes count={entries.length-shownNotes} last={newest[shownNotes-1].issue} locale={locale}/>}</div></section>
  <section className="dp-sec" aria-labelledby="ab-h-lic"><Label id="ab-h-lic">{t('aboutLicenses')}</Label>
   <div className="panel-card">{outside('/licenses/gtmworks',t('aboutProduct'),t('aboutLicenseMit'))}{outside('/licenses/third-party',t('aboutThirdParty'),t('aboutThirdPartyD'))}</div></section>
 </>;
}
