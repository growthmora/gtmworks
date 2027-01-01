import type { I18n } from '@/lib/i18n.mjs';

// The note the Activity log page (page.tsx) draws in place of its rows. It imports no server code, so a component test
// draws it as the page does: a log with rows that no row matches says so and offers everything back. Which note it is
// comes from logEmptyNote (lib/activity-log.mjs), read from the Company's whole log.
export function LogEmpty({t,slug,note}:{t:I18n['t'],slug:string,note:'noMatch'|'empty'}) {
 return <div className="panel-card lgp-empty"><p className="panel-empty">{note==='noMatch'?t('logNoMatch'):t('logEmpty')}</p>{note==='noMatch'?<a className="btn btn--secondary btn--sm" href={`/c/${slug}/log`}>{t('logShowAll')}</a>:null}</div>;
}

// What stands in place of the lines of what Agents changed outside (#5939): none yet, none that match, or that the Engine
// did not answer, with the same address asked again.
export function LogOutsideEmpty({t,slug,note,again}:{t:I18n['t'],slug:string,note:'noMatch'|'empty'|'unread',again:string}) {
 if(note==='noMatch') return <LogEmpty t={t} slug={slug} note={note}/>;
 return <div className="panel-card lgp-empty"><p className="panel-empty" role={note==='unread'?'alert':undefined}>{t(note==='unread'?'logOutsideUnread':'logOutsideEmpty')}</p>{note==='unread'&&<a className="btn btn--secondary btn--sm" href={again}>{t('logOutsideTryAgain')}</a>}</div>;
}

// The Activity log's loading frame (#3385): the page's head is drawn by the page, and this stands in for its filters and
// rows while the database is read, as Numbers' placeholder does (#172). The grey blocks are decorative and a screen
// reader hears only the busy line.
export function LogLoading({t}:{t:I18n['t']}) {
 const field=(key:number)=><div className="lgp-sk-field" key={key}><div className="sk sk-line" style={{width:key===0?28:48}}/><div className="sk" style={{height:34,width:key===2?120:190}}/></div>;
 const row=(key:number)=><div className="panel-row lgp-sk-row" key={key}><span className="sk lgp-sk-av"/><span className="panel-row__text"><span className="sk sk-line" style={{width:key===0?'72%':'58%'}}/><span className="sk sk-line" style={{width:'34%'}}/></span></div>;
 return <div className="log-loading sk-hold" aria-busy="true"><span className="sr-only">{t('logLoading')}</span>
  <div className="lgp-tools lgp-sk-hold" aria-hidden="true">{field(0)}{field(1)}{field(2)}</div>
  <div className="lgp-body lgp-sk-hold" aria-hidden="true"><div className="lgp-sk-day"><div className="sk sk-line" style={{width:70}}/><div className="panel-card">{[0,1,2,3].map(row)}</div></div></div>
 </div>;
}
