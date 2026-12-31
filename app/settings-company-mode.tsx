import { counted } from '@/lib/i18n.mjs';
import { Label } from './settings-page-parts';
import { SettingsIcon } from './settings-icons';
import { SettingsReadAgain } from './settings-read-again';

/** The Company's way of working in Settings › Company: alone, or with a team and how many Members it has. `count` is null
 * when they could not be counted (#5820), which is said with its reason and never drawn as a number. */
export function CompanyMode({t,solo,count}:{t:import('@/lib/i18n.mjs').I18n['t'],solo:boolean,count:number|null}) {
 const words=solo?t('settingsModeAlone'):count===null?t('settingsModeTeamUnread',t('unavailable')):t(...counted('settingsModeTeam',count));
 return <section className="dp-sec" aria-labelledby="co-h-mode"><Label id="co-h-mode">{t('settingsMode')}</Label>
  <div className="panel-card"><div className="panel-row"><span className="panel-row__icon"><SettingsIcon name={solo?'user':'team'}/></span><span className="panel-row__text">
   <span className="panel-row__t">{words}</span>{!solo&&count===null&&<span className="panel-row__d">{t('settingsModeTeamUnreadWhy')} <SettingsReadAgain/></span>}</span></div></div></section>;
}
