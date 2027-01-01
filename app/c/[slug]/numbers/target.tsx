'use client';
import { createContext, useContext, useState } from 'react';
import { later } from '@/lib/later';
import { useI18n } from '@/lib/i18n-client';
import type { FigureName } from '@/lib/numbers.mjs';
import type { OwnFigure, Press, Pressed, SavedFigure, Targeted } from '@/lib/engine/figures.mjs';
import { browserZone } from '@/lib/time-zone.mjs';
import { toast } from '@/app/toast';
import { ask } from './app-read';
import { amount, daysLeft, pressedBy, targetLine, verdictLine, type Figures } from './saved-words';

// A figure's Target on Numbers (#5940, ADR 0112): what it asks for, where the figure stands now and the verdicts before, under a tile of
// the page's own and in a Saved figure's card alike. An Administrator sets it in its dialog.
const TargetDialog=later(()=>import('./target-dialog'),file=>file.default);

/** The Saved figures and Targets as the page read them, for its tiles; null while there are none to show. `again` reads them anew. */
export type TargetsOfPage={company:string,owner:boolean,figures:Figures,again:()=>void}|null;
export const PageTargets=createContext<TargetsOfPage>(null);

/** An Administrator's press, told to the Engine: whether it was kept. One that was not says why and the page is read again. */
export async function press(company:string,act:Press):Promise<Pressed> {
 return await ask<Pressed>('/api/numbers/figures',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...act,tz:browserZone()})})??{state:'unread'};
}
/** What a press came to, said at the foot of the page. */
export const told=(said:Pressed,t:ReturnType<typeof useI18n>['t'])=>{ toast(t(said.state==='saved'?'numbersSavedPressed':said.state==='changed'||said.state==='refused'?'numbersSavedChanged':'numbersSavedUnsaved'),said.state==='saved'?{icon:'check'}:{icon:'x'}); };

/** One window's Target. A Saved figure's card shows the value itself, so there `value` is left out. */
function OneTarget({target,figures,value}:{target:Targeted,figures:Figures,value:boolean}) {
 const {t,locale}=useI18n(); const by=pressedBy(figures,target.target?.press,t); const now=target.value?.state==='read'&&target.value.values.length===1?target.value.values[0]:null;
 return <div className="target" data-window={target.window}>
  <p className="target__line"><b>{targetLine(target,t,locale)}</b>{target.target&&<span>{daysLeft(target.days_left,t)}</span>}</p>
  {value&&target.target&&<p>{now?t('numbersTargetSoFar',amount(now.value,now.unit,locale),t(target.window==='week'?'numbersTargetWeek':'numbersTargetMonth')):t('numbersUnread')}</p>}
  {target.target&&by&&<p>{t('numbersTargetBy',by)}</p>}
  {target.verdicts.length>0&&<p className="target__verdict" data-reached={target.verdicts[0].reached}>{verdictLine(target.verdicts[0],t,locale)}</p>}
  {target.verdicts.length>1&&<details className="target__before"><summary>{t('numbersTargetVerdicts')}</summary><ul>{target.verdicts.slice(1).map(one=><li key={one.since}>{verdictLine(one,t,locale)}</li>)}</ul></details>}
 </div>;
}

/** A figure's Targets and the way to set them. */
export function Targets({figure,name,page,value=true}:{figure:OwnFigure|SavedFigure,name:string,page:NonNullable<TargetsOfPage>,value?:boolean}) {
 const {t}=useI18n(); const [setting,setSetting]=useState(false);
 return <>{figure.targets.map(one=><OneTarget key={one.window} target={one} figures={page.figures} value={value}/>)}
  {page.owner&&<span className="kpi__acts"><button type="button" className="link-btn" aria-haspopup="dialog" aria-label={`${t(figure.targets.some(one=>one.target)?'numbersTargetChange':'numbersTargetSet')}: ${name}`} onClick={()=>setSetting(true)}>{t(figure.targets.some(one=>one.target)?'numbersTargetChange':'numbersTargetSet')}</button></span>}
  {setting&&<TargetDialog company={page.company} figure={figure} name={name} figures={page.figures} saved={page.again} closed={()=>setSetting(false)}/>}</>;
}
/** The Target of one of the page's own figures, in its tile. Spend takes none. */
export function TileTarget({name,label}:{name:FigureName,label:string}) {
 const page=useContext(PageTargets); const figure=page?.figures.own.find(one=>one.key===name);
 return page&&figure?<Targets figure={figure} name={label} page={page}/>:null;
}
