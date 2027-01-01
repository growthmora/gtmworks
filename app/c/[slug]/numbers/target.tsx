'use client';
import { createContext, useContext, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { FigureName } from '@/lib/numbers.mjs';
import type { OwnFigure, SavedFigure, Targeted } from '@/lib/engine/figures.mjs';
import TargetDialog from './target-dialog';
import { daysLeft, pressedBy, say, soFar, targetLine, verdictLine, type Figures } from './saved-words';

// A figure's Target on Numbers (#5940, ADR 0112): what it asks for, where the figure stands now and the verdicts before, under a tile of
// the page's own and in a Saved figure's card alike. An Administrator sets it in its
// dialog, which comes with the screen: a file of its own would be one more name in the Device app's first load (scripts/device-size.mjs).

/** The Saved figures and Targets as the page read them, for its tiles; null while there are none to show. `again` reads them anew, and asks one figure's App again when it is named. */
export type TargetsOfPage={company:string,owner:boolean,figures:Figures,reading:boolean,again:(figure?:string)=>void}|null;
export const PageTargets=createContext<TargetsOfPage>(null);

/** One window's Target. `stands` is the page's own figure it is on: a Saved figure's card shows its value itself. */
function OneTarget({target,figures,stands}:{target:Targeted,figures:Figures,stands:string|null}) {
 const {t,locale}=useI18n(); const by=pressedBy(figures,target.target?.press);
 return <div className="target" data-window={target.window}>
  <p className="target__line"><b>{targetLine(target,locale)}</b>{target.target&&<span>{daysLeft(target.days_left)}</span>}</p>
  {stands&&target.target&&<p>{soFar(stands,target.value,target.window,t,locale)}</p>}
  {target.target&&by&&<p>{say('numbersTargetBy',by)}</p>}
  {target.verdicts.length>0&&<p className="target__verdict" data-reached={target.verdicts[0].reached}>{verdictLine(target.verdicts[0],locale)}</p>}
  {target.verdicts.length>1&&<details className="target__before"><summary>{say('numbersTargetVerdicts')}</summary><ul>{target.verdicts.slice(1).map(one=><li key={one.since}>{verdictLine(one,locale)}</li>)}</ul></details>}
 </div>;
}

/** A figure's Targets and the way to set them. */
export function Targets({figure,name,page}:{figure:OwnFigure|SavedFigure,name:string,page:NonNullable<TargetsOfPage>}) {
 const [setting,setSetting]=useState(false);
 return <>{figure.targets.map(one=><OneTarget key={one.window} target={one} figures={page.figures} stands={'in_use' in figure?null:figure.key}/>)}
  {page.owner&&<span className="kpi__acts"><button type="button" className="link-btn" aria-haspopup="dialog" aria-label={`${say(figure.targets.some(one=>one.target)?'numbersTargetChange':'numbersTargetSet')}: ${name}`} onClick={()=>setSetting(true)}>{say(figure.targets.some(one=>one.target)?'numbersTargetChange':'numbersTargetSet')}</button></span>}
  {setting&&<TargetDialog company={page.company} figure={figure} name={name} figures={page.figures} saved={page.again} closed={()=>setSetting(false)}/>}</>;
}
/** The Target of one of the page's own figures, in its tile. Spend takes none. */
export function TileTarget({name,label}:{name:FigureName,label:string}) {
 const page=useContext(PageTargets); const figure=page?.figures.own.find(one=>one.key===name);
 return page&&figure?<Targets figure={figure} name={label} page={page}/>:null;
}
