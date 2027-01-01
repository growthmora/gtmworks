import type { Doubt, FigureValue, FigureVersion, Targeted, Verdict } from '@/lib/engine/figures.mjs';
import type { CompanyFigures } from '@/lib/numbers-figures.mjs';
import type { I18n } from '@/lib/i18n.mjs';
import en from '@/lib/messages/saved-figures.en.json';
import { yearSaid } from '@/lib/work-date.mjs';
import { dateRange } from './tile';

// What a Saved figure and a Target say on Numbers (#5940). Each number comes as its own digits and is written from them: one of
// JavaScript's would be rounded before it is shown.

export type Figures=Extract<CompanyFigures,{state:'read'}>;
type T=I18n['t'];
/** The words of Saved figures and Targets: their own catalogue, kept out of the one every page loads (AGENTS.md). */
export const say=(key:keyof typeof en,...values:(string|number)[])=>en[key].replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
const currency=/^[A-Z]{3}$/;
/** A number as it is read, four decimals at most, a currency's own two at least once it has any. */
const digits=(value:string,unit:string|null,locale:string)=>new Intl.NumberFormat(locale,{maximumFractionDigits:4,minimumFractionDigits:unit&&currency.test(unit)&&value.includes('.')?2:0}).format(value as `${number}`);
/** With its unit: "EGP 2,525.50", "42 visits"; what the page's own figures count is their name already. */
export const amount=(value:string,unit:string|null,locale:string)=>!unit||unit==='leads'||unit==='sales'?digits(value,null,locale):currency.test(unit)?`${unit} ${digits(value,unit,locale)}`:`${digits(value,unit,locale)} ${unit}`;
export const agentName=({agents}:Figures,profile:string)=>agents.find(one=>one.profile===profile)?.name??say('numbersSavedAgentGone');
/** Who pressed, or null for a press gtmworks could not read. */
export const pressedBy=({presses}:Figures,press:string|null|undefined)=>press&&presses[press]?presses[press].person??say('numbersSavedSomeone'):null;
export const dayOf=(day:string,locale:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC',...yearSaid(day,'UTC')}).format(new Date(`${day}T00:00:00Z`));
/** The days of a window, with their year when it is another one: a figure's windows go back more than a year. */
export const spanSaid=(span:{since:string,until:string},locale:string)=>dateRange(span,locale,yearSaid(span.until,'UTC'));
export const daysLeft=(days:number)=>days===0?say('numbersSavedLastDay'):days===1?say('numbersSavedDayLeft'):say('numbersSavedDaysLeft',days);
/** Why a figure has no value, in the reader's words. */
export function whyUnread(value:{why:string,said?:string|null},{app,reader}:Pick<FigureVersion,'app'|'reader'>,figures:Figures) {
 const plain={signed_out:'numbersSavedWhySignedOut',no_tool:'numbersSavedWhyNoTool',not_reading:'numbersSavedWhyNotReading',cut:'numbersSavedWhyCut',several:'numbersSavedWhySeveral',none:'numbersSavedWhyNone',text:'numbersSavedWhyText',currency:'numbersSavedWhyCurrency',time:'numbersSavedWhyTime'} as const;
 if(value.why==='no_app') return say('numbersSavedWhyNoApp',agentName(figures,reader),app);
 if(value.why==='app'&&value.said) return say('numbersSavedWhyApp',value.said);
 return say(Object.hasOwn(plain,value.why)?plain[value.why as keyof typeof plain]:'numbersSavedWhyOther');
}
export const doubtLine=(doubt:Doubt,figures:Figures,unit:string,locale:string)=>say(doubt.holds?'numbersSavedDoubt':'numbersSavedDoubtOwn',agentName(figures,doubt.by),amount(doubt.value,unit,locale),spanSaid(doubt,locale));
/** Where a Target's figure stands so far; a value it has none of is unavailable, and why is said as the figure's own tile says it. */
export function soFar(key:string,value:FigureValue|null,window:Targeted['window'],t:T,locale:string) {
 if(value?.state==='read'&&value.values.length===1) return say('numbersTargetSoFar',amount(value.values[0].value,value.values[0].unit,locale),say(window==='week'?'numbersTargetWeek':'numbersTargetMonth'));
 const lead=key==='costPerLead', why=value?.state==='read'?'numbersTwoCurrencies':value?.why==='no_count'?lead?'numbersCostNoLeads':'numbersCostNoSales':value?.why==='currencies'?lead?'numbersCostLeadCurrencies':'numbersCostSaleCurrencies':'numbersUnread';
 return `${t('unavailable')} · ${t(why)}`;
}
export const verdictLine=({since,until,reached,value,missed,unit}:Verdict,locale:string)=>reached?say('numbersTargetReached',spanSaid({since,until},locale),amount(value,unit,locale))
 :say('numbersTargetMissed',spanSaid({since,until},locale),amount(missed,unit,locale),amount(value,unit,locale));
export const targetLine=({target,way,until,window}:Targeted,locale:string)=>target?say(way==='least'?'numbersTargetLeast':'numbersTargetMost',amount(target.number,target.unit,locale),dayOf(until,locale))
 :say('numbersTargetEnded',say(window==='week'?'numbersTargetWeek':'numbersTargetMonth'));
