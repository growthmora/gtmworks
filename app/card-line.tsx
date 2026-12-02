'use client';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import type { CardLine } from '@/lib/business-lines-skill.mjs';
import './card-line.css';

// A Card's Business line as a person reads it (#1158, spec #1050): a line by its name, Whole Company, or a name that is
// not a line, shown as it is and marked so, so no Card is hidden. The board's tile, the list and Card details draw it the
// same way; a Company with no line draws nothing (its Cards carry no line).

/** The words a line takes in plain text: a select's option, a tooltip, a label. */
export function useLineWords() {
 const {t}=useI18n();
 return (line:CardLine)=>line.kind==='whole'?t('wholeCompany'):line.kind==='other'?t('lineNotALine',line.name):line.name;
}

/** A Card's line drawn inline: its icon and its name, Whole Company, or the name with "not a line" after it. */
export function CardLineName({line,icon=true,className=''}:{line:CardLine,icon?:boolean,className?:string}) {
 const {t}=useI18n();
 const words=useLineWords();
 return <span className={`card-line${line.kind!=='line'?` card-line--${line.kind}`:''}${className?` ${className}`:''}`} data-line={line.kind} title={words(line)}>
  {icon&&<ShellIcon name="folder"/>}
  {line.kind==='whole'?<span className="od-truncate">{t('wholeCompany')}</span>:<bdi className="od-truncate" dir="auto">{line.name}</bdi>}
  {line.kind==='other'&&<span className="card-line__not">{t('notALine')}</span>}
 </span>;
}
