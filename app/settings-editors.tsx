'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { writeClipboard } from '@/lib/clipboard';
import { SettingsIcon } from './settings-icons';

// Settings › Apps' "Editors and the API" and "Plugins" sections (#3707 closing slice; design-reference-layout
// app/settings-engine.js): the Engine's OpenAI-compatible API address, the ACP command an outside editor runs in the work
// sandbox, and gtmworks's own MCP address, each copyable with one press; plugins are held for every Agent (ADR 0040).
function CopyButton({label,value}:{label:string;value:string}) {
 const {t}=useI18n(); const [copied,setCopied]=useState(false); const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 return <button type="button" className="btn btn--secondary btn--sm" aria-label={label}
  onClick={async()=>{ if(!await writeClipboard(value)) return; setCopied(true); clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(false),2000); }}>
  <SettingsIcon name="copy"/><span aria-live="polite">{copied?t('editorsCopied'):t('editorsCopy')}</span>
 </button>;
}
export function EditorsAndApi({engineApi}:{engineApi:string|null}) {
 const {t}=useI18n();
 const [mcp,setMcp]=useState('/mcp');
 useEffect(()=>{ void (async()=>{ await Promise.resolve(); setMcp(`${window.location.origin}/mcp`); })(); },[]);
 return <>
  <section className="dp-sec" aria-labelledby="ap-h-editors">
   <h4 className="dp-label" id="ap-h-editors"><span>{t('editorsTitle')}</span></h4>
   <p className="set-hint">{t('editorsIntro')}</p>
   <div className="panel-card">
    <div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('editorsApi')}</span>
     <span className="panel-row__d">{engineApi?<code dir="ltr">{engineApi}</code>:t('editorsApiNone')}</span></span>
     {engineApi&&<CopyButton label={t('editorsCopyAddress')} value={engineApi}/>}</div>
    <div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('editorsAcp')}</span>
     <span className="panel-row__d">{t('editorsAcpText')}</span></span>
     <CopyButton label={t('editorsCopyCommand')} value="hermes acp"/></div>
    <div className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('editorsMcp')}</span>
     <span className="panel-row__d"><code dir="ltr">{mcp}</code> · {t('editorsMcpText')}</span></span>
     <CopyButton label={t('editorsCopyAddress')} value={mcp}/></div>
   </div>
  </section>
  <section className="dp-sec" aria-labelledby="ap-h-plugins">
   <h4 className="dp-label" id="ap-h-plugins"><span>{t('pluginsTitle')}</span></h4>
   <div className="panel-card"><p className="panel-empty">{t('pluginsHeld')} {t('pluginsHeldBody')}</p></div>
  </section>
 </>;
}
