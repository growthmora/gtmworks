import type { I18n } from '@/lib/i18n.mjs';
import { backupExcludes, backupIncludes, backupCommands } from '@/lib/backup.mjs';
import { SettingsIcon } from './settings-icons';
import { CopyCommand } from './settings-backup-copy';
import { Head } from './settings-page-parts';

// Settings › Backup, for the install owner alone (#33, #917). The reference's "What a backup holds" section (design-reference/app.js,
// sovBackupHTML), without its Back up now button, automatic-backup switch, backups list and restore buttons: this screen
// only says what the archive holds and leaves out, and shows the host commands, each copyable with one press. Restore
// stays on the host and accepts an empty install only; no route backs up or restores.
export function BackupSection({t}:{t:I18n['t']}) {
 const label=(id:string,text:string)=><h4 className="dp-label" id={id}><span>{text}</span></h4>;
 return <>
  <Head title={t('settingsBackup')} info={t('settingsBackupSub')}/>
  <section className="dp-sec" aria-labelledby="bk-h-in">
   {label('bk-h-in',t('settingsBackupHolds'))}
   <div className="ln-rules">
    <div className="panel-card ln-rule"><b><SettingsIcon name="check"/>{t('settingsBackupIncluded')}</b>
     <ul className="bk-list">{backupIncludes.map(item=><li key={item.title}><span className="panel-row__t">{t(item.title)}</span><span className="panel-row__d"><span>{t(item.detail)}</span>{item.file&&<> <code dir="ltr">{item.file}</code></>}</span></li>)}</ul></div>
    <div className="panel-card ln-rule"><b><SettingsIcon name="x"/>{t('settingsBackupNotIncluded')}</b>
     <ul className="bk-list">{backupExcludes.map(item=><li key={item.title}><span className="panel-row__t">{t(item.title)}</span>{item.detail&&<span className="panel-row__d">{t(item.detail)}</span>}</li>)}</ul></div>
   </div>
  </section>
  <section className="dp-sec" aria-labelledby="bk-h-cmd">
   {label('bk-h-cmd',t('settingsBackupCommands'))}
   <div className="panel-card">
    {backupCommands.install.map(({title,command})=><div className="panel-row bk-cmd" key={command}>
     <span className="panel-row__text"><span className="panel-row__t">{t(title)}</span><code className="sub-code sub-code--cmd" dir="ltr">{command}</code></span>
     <CopyCommand command={command}/>
    </div>)}
   </div>
   {/* What a restore needs is new information, not help, so it stays one short line under the commands (#614). */}
   <p className="set-hint">{t('settingsBackupRestoreEmpty')}</p>
  </section>
  <section className="dp-sec" aria-labelledby="bk-h-src">
   {label('bk-h-src',t('settingsBackupFromSource'))}
   <div className="panel-card">
    {backupCommands.source.map(command=><div className="panel-row bk-cmd" key={command}>
     <span className="panel-row__text"><code className="sub-code sub-code--cmd" dir="ltr">{command}</code></span>
     <CopyCommand command={command}/>
    </div>)}
   </div>
  </section>
 </>;
}
