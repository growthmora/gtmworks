'use client';
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import { noChange } from '@/lib/hydrated';
import { useI18n } from '@/lib/i18n-client';
import { longestRecordings, sameVoicePreferences, turnEnds, type VoicePreferences } from '@/lib/voice-preferences.mjs';
import { Label } from './settings-page-parts';
import { ShellIcon } from '@/components/shell-icon';
import { toast } from './toast';
import { playThinkingSound } from '@/lib/thinking-sound';

// Your voice (#1481, design-reference-conversation/4-voice.html minePage): a Member's own voice preferences, saved as each
// is made. Hermes keeps each of them per profile, an Agent many people share; a choice here is the person's own
// override, kept on their row in `people` and never written to the profile (Omar, 2026-12-05). "Each Agent's own" is no
// override, so the Agent profile's value holds. The longest recording governs the person's dictation; the turn's end and
// the thinking sound are kept for their live voice conversations. The shortcut is shown as keys; it is not a choice.
type Save=(state:string,form:FormData)=>Promise<string>;
const limitWords:Record<number,string>={30:'yourVoiceLimit30',60:'yourVoiceLimit60',120:'yourVoiceLimit120',300:'yourVoiceLimit300'};
const sounds=[['none','yourVoiceSoundNone'],['tick','yourVoiceSoundTick'],['hum','yourVoiceSoundHum']] as const;
const pauseText=(value:number)=>`${value}s`;
const isMac=()=>typeof navigator!=='undefined'&&/Mac|iPhone|iPad|iPod/.test(navigator.userAgent||'');
// Listen plays the chosen sound for three seconds, made in the page (the reference's preview does the same).
const LISTEN_MS=3000;

export default function YourVoice({preferences,save,asked}:{preferences:VoicePreferences,save:Save,asked:number}) {
 const {t}=useI18n();
 const [current,setCurrent]=useState(preferences);
 const [pending,startTransition]=useTransition();
 // The page can be drawn again with other preferences: a section reached again shows the router's older copy first and
 // the fresh read of it after (app/settings-redraw.ts, #3121). Each new value is shown, but never while a save is on its
 // way, and after a kept save only a read drawn after it (`asked`, the server's time for the drawing) and not one of the
 // values it replaced: a read from before it would put older choices back, and the next save sends all three (#3160).
 // A change made elsewhere after the save is a newer drawing too, and is shown rather than held out for an exact match.
 const [given,setGiven]=useState(preferences);
 const [unread,setUnread]=useState<{was:VoicePreferences,since:number}|null>(null);
 if(!pending&&!sameVoicePreferences(preferences,given)&&(unread===null||(asked>unread.since&&!sameVoicePreferences(preferences,unread.was)))) {
  setGiven(preferences); setCurrent(preferences); setUnread(null);
 }
 const [error,setError]=useState('');
 const [playing,setPlaying]=useState(false);
 const stopSound=useRef<(()=>void)|null>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const mac=useSyncExternalStore(noChange,isMac,()=>false);
 const keys=[mac?'⌘':'Ctrl','Shift','Space'];
 const quiet=()=>{ stopSound.current?.(); stopSound.current=null; if(timer.current) { clearTimeout(timer.current); timer.current=null; } setPlaying(false); };
 useEffect(()=>()=>{ stopSound.current?.(); if(timer.current) clearTimeout(timer.current); },[]);
 // One save at a time, all three values together; a refused save puts back what was there and says so.
 const change=(next:Partial<VoicePreferences>,said:string)=>{ if(pending) return;
  const was=current, chosen={...current,...next};
  setCurrent(chosen); setError('');
  startTransition(async()=>{
   const form=new FormData();
   form.set('longestRecording',chosen.longestRecording===null?'':String(chosen.longestRecording));
   form.set('turnEnd',chosen.turnEnd===null?'':String(chosen.turnEnd));
   form.set('thinkingSound',chosen.thinkingSound??'');
   const failed=await save('',form).catch(()=>t('memberNotSent'));
   if(failed) { setCurrent(was); setError(failed); return; }
   setUnread({was,since:asked});
   toast(said);
  });
 };
 const listen=()=>{
  if(playing) { quiet(); return; }
  if(current.thinkingSound!=='tick'&&current.thinkingSound!=='hum') return;
  stopSound.current=playThinkingSound(current.thinkingSound); setPlaying(true);
  timer.current=setTimeout(quiet,LISTEN_MS);
 };
 const row=(id:string,title:string,hint:string,control:ReactNode,more?:ReactNode)=><li className="panel-row" id={`yv-${id}-row`}>
  <span className="panel-row__text"><span className="panel-row__t" id={`yv-${id}-t`}>{title}</span><span className="panel-row__d" id={`yv-${id}-d`}>{hint}</span>{more}</span>{control}</li>;
 const ownOption=<option value="">{t('yourVoiceAgentOwn')}</option>;
 const sound=current.thinkingSound;
 return <>
  <section className="dp-sec" aria-labelledby="yv-dictation"><Label id="yv-dictation">{t('yourVoiceDictation')}</Label>
   <ul className="panel-card" aria-busy={pending||undefined}>
    {row('key',t('yourVoiceShortcut'),t('yourVoiceShortcutSub'),<span className="panel-row__meta"><span className="kbds" aria-hidden="true">{keys.map(name=><kbd key={name} className="kbd">{name}</kbd>)}</span><span className="sr-only">{keys.join('+')}</span></span>)}
    {row('limit',t('yourVoiceLimit'),t('yourVoiceLimitSub'),
     <select className="set-input vsel" id="yv-limit" value={current.longestRecording??''} aria-labelledby="yv-limit-t" aria-describedby="yv-limit-d" aria-disabled={pending||undefined}
      onChange={event=>{ const value=event.target.value?Number(event.target.value):null; change({longestRecording:value},t('yourVoiceSavedLimit',value===null?t('yourVoiceAgentOwn'):t(limitWords[value]))); }}>
      {ownOption}{longestRecordings.map(value=><option key={value} value={value}>{t(limitWords[value])}</option>)}</select>)}
   </ul></section>
  <section className="dp-sec" aria-labelledby="yv-live"><Label id="yv-live">{t('yourVoiceLive')}</Label>
   <ul className="panel-card" aria-busy={pending||undefined}>
    {row('pause',t('yourVoiceTurnEnd'),t('yourVoiceTurnEndSub'),
     <select className="set-input vsel" id="yv-pause" value={current.turnEnd??''} aria-labelledby="yv-pause-t" aria-describedby="yv-pause-d" aria-disabled={pending||undefined}
      onChange={event=>{ const value=event.target.value?Number(event.target.value):null; change({turnEnd:value},value===null?t('yourVoiceSavedTurnOwn'):t('yourVoiceSavedTurn',pauseText(value))); }}>
      {ownOption}{turnEnds.map(value=><option key={value} value={value}>{pauseText(value)}</option>)}</select>)}
    {row('sound',t('yourVoiceSound'),t('yourVoiceSoundSub'),
     <span className="vctl"><select className="set-input vsel" id="yv-sound" value={sound??''} aria-labelledby="yv-sound-t" aria-describedby="yv-sound-d" aria-disabled={pending||undefined}
       onChange={event=>{ quiet(); const value=(event.target.value||null) as VoicePreferences['thinkingSound']; change({thinkingSound:value},t('yourVoiceSavedSound')); }}>
       {ownOption}{sounds.map(([value,word])=><option key={value} value={value}>{t(word)}</option>)}</select>
      {(sound==='tick'||sound==='hum')&&<button type="button" className="link-btn" id="yv-listen" aria-label={t(playing?'yourVoiceStopLabel':'yourVoiceListenLabel')} onClick={listen}>
       <ShellIcon name={playing?'stop':'play'}/>{t(playing?'yourVoiceStop':'yourVoiceListen')}</button>}</span>,
     playing&&(sound==='tick'||sound==='hum')?<span className="panel-row__d vplay" role="status"><span className="sbars" aria-hidden="true"><i/><i/><i/></span><span>{t(sound==='tick'?'yourVoicePlayingTick':'yourVoicePlayingHum')}</span></span>:null)}
   </ul>
  </section>
  {error&&<p className="set-err" role="alert">{error}</p>}
 </>;
}
