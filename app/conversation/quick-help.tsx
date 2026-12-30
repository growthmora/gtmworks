'use client';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';

// "?" quick help (#1509, A40; design-reference-conversation/2-commands-skills-search.html, "The “?” quick help"): a "?"
// alone in an empty box opens it where the lists open. What "/", "@" and "?" do; the commands this person's Role can
// use, as gtmworks listed them for "/" (already filtered, so nothing else reaches it), each a press that writes it into
// the box; and the keys, with Mac's ⌘ named. On a phone the keys are left out, and one line says the + button holds the
// same things. Esc or × closes it, and the "?" (or the Arabic question mark) stays in the box as a character.
// Where each part of the Conversation lives: docs/conversation-code.md.
export type HelpCommand={name:string,description:string};
const kbd=(keys:string[])=><span className="kbds" dir="ltr">{keys.map(key=><span key={key} className="kbd">{key}</span>)}</span>;

export function QuickHelp({id,commands,pick,close}:{id:string,commands:HelpCommand[]|null,pick:(name:string)=>void,close:()=>void}) {
 const {t}=useI18n();
 const row=(keys:string[],words:string)=><div className="hrow">{kbd(keys)}<span>{words}</span></div>;
 // Esc closes it from any of its own buttons too, as it does from the box.
 return <div className="menu qhelp" role="dialog" id={id} aria-labelledby={`${id}-t`} data-help
  onKeyDown={event=>{ if(event.key!=='Escape') return; event.preventDefault(); event.stopPropagation(); close(); }}>
  <div className="qhelp__head"><p className="qhelp__t" id={`${id}-t`}>{t('quickHelp')}</p>
   <button type="button" className="ibtn" aria-label={t('quickHelpClose')} onMouseDown={event=>event.preventDefault()} onClick={close}><ShellIcon name="x"/></button></div>
  <div className="qhelp__cols">
   <div className="qhelp__sec">
    <div className="menu__label">{t('quickHelpType')}</div>
    {row(['/'],t('quickHelpSlash'))}{row(['@'],t('quickHelpAt'))}{row(['?'],t('quickHelpMark'))}
    {commands&&<div className="menu__label">{t('quickHelpCommands')}</div>}
    {commands===null?null:commands.length?commands.map(command=><button key={command.name} type="button" className="hrow" data-command={command.name}
     onMouseDown={event=>event.preventDefault()} onClick={()=>pick(command.name)}>
     <span className="menu__code" dir="ltr">{command.name}</span><span dir="auto">{command.description||command.name}</span></button>)
     :<p className="qhelp__note">{t('quickHelpNoCommands')}</p>}
   </div>
   <div className="qhelp__sec wide-only">
    <div className="menu__label">{t('quickHelpKeys')}</div>
    {row(['Ctrl','K'],t('quickHelpSearch'))}{row(['Enter'],t('quickHelpSend'))}{row(['Shift','Enter'],t('quickHelpNewLine'))}
    {row(['↑','↓'],t('quickHelpMove'))}{row(['Tab'],t('quickHelpPick'))}{row(['Esc'],t('quickHelpEsc'))}
    {row(['T'],t('quickHelpNewTask'))}
    {row(['Alt','T'],t('quickHelpTabNew'))}{row(['Alt','W'],t('quickHelpTabClose'))}{row(['Alt','Shift','T'],t('quickHelpTabReopen'))}
    {row(['Alt',']','['],t('quickHelpTabStep'))}{row(['Alt','Enter'],t('quickHelpBeside'))}
    <p className="qhelp__note">{t('quickHelpTabs')}</p>
    <p className="qhelp__note">{t('quickHelpMac')}</p>
   </div>
  </div>
  <p className="qhelp__note narrow-only">{t('quickHelpPhone')}</p>
 </div>;
}
