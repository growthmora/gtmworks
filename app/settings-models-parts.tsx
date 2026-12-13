'use client';
import type { ComponentProps, ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { CompanyProviders } from './settings-providers';
import { SpeechToText, DefaultModel, FallbackModel, ImagesMadeWith, SideJobs, EachAgent, DefaultEffort } from './settings-models';
import type { CompanyKeysOut, CompanySignIns } from '@/lib/company-sign-in.mjs';
import { goodInShape } from '@/lib/settings-part-good.mjs';
import type { ModelsData, SpeechData } from './settings-models';
import type { ProviderKeysData, ProviderModelsData } from './settings-providers';
import { partUrl, useSettingsPart, type PartRead } from './settings-part-read';

type Part='signIns'|'keysOut'|'models'|'keys'|'providers'|'speech';
type Read<T>=PartRead<T>;
// What each part reads. Whether a read of it is good is asked of the one definition the web process asks too
// (lib/settings-part-good.mjs, #2997): the shape a part comes back in when the Engine did not answer is a failed read,
// never a value to keep.
type Parts={signIns:CompanySignIns,keysOut:CompanyKeysOut,models:{models:ModelsData|null},keys:ProviderKeysData|null,providers:ProviderModelsData|null,speech:SpeechData};
const good=<P extends Part>(part:P)=>(data:Parts[P])=>goodInShape(part,data);

// One part, read by the browser after the section is drawn (app/settings-part-read.ts). `asked` is when the overlay was
// last drawn on the server: a save that draws it again (router.refresh) reads every part again.
const usePart=<P extends Part>(company:string,part:P,asked:number):Read<Parts[P]>=>useSettingsPart(partUrl(company,part),asked,good(part));

const Line=({children}:{children:ReactNode})=><div className="panel-card"><p className="panel-empty">{children}</p></div>;

// Settings → Models (#791, ADR 0030): drawn at once with what gtmworks stores (the Providers' names and order), and
// each part the Engine backs filled in by its own read, the Fallback model each Agent holds among them (#937). A part still on its first read says so;
// one whose read fails keeps its last good read and says it is being read again, or with none shows its own line, and the
// other parts stay as they are.
export function ModelsParts({company,companyName,owner,names,order,asked}:{company:string,companyName:string,owner:boolean,names:Record<string,string>,order:ComponentProps<typeof CompanyProviders>['order'],asked:number}) {
 const {t}=useI18n();
 const signIns=usePart(company,'signIns',asked);
 const keys=usePart(company,'keys',asked);
 const providers=usePart(company,'providers',asked);
 const models=usePart(company,'models',asked);
 const speech=usePart(company,'speech',asked);
 // The keys' quota comes with the sign-ins; a sign-in read whose pool could not be read is still a whole read, and only the
 // quota is then read again, on its own (#2997): the sign-ins show while it is, and no read is asked for it otherwise.
 const subs=signIns.data;
 const poolUnread=!!subs&&!subs.noEngine&&subs.signIns!=null&&subs.keysOut==null;
 const quota=useSettingsPart<CompanyKeysOut>(poolUnread?partUrl(company,'keysOut'):null,asked,good('keysOut'));
 const keysOut=subs?.keysOut??(poolUnread?quota.data?.keysOut??null:null);
 const again=(read:Read<unknown>)=>read.state==='failed'&&read.kept?<p className="set-hint" role="status">{t('settingsPartReadAgain')}</p>:null;
 // The list needs the sign-ins and the keys; each Provider's models fill in its details when they arrive.
 const listed=signIns.data!==undefined&&keys.data!==undefined||signIns.state==='failed'||keys.state==='failed';
 const list=listed?<CompanyProviders company={company} companyName={companyName} owner={owner} keys={keys.data??null} models={providers.data??null} names={names} order={order}
  subscriptions={{available:subs?.profiles!=null,signIns:subs?.signIns??null,accounts:subs&&'accounts' in subs?subs.accounts??null:null,keysOut,noEngine:subs?.noEngine===true}}/>:<Line>{t('settingsPartReading')}</Line>;
 const choices=models.kept?models.data?.models??null:null;
 return <>
  {/* A Company whose Engine is made says, even before any read was good, that it is being read again (#2610). */}
  {list}{again(signIns)??(listed&&(signIns.state==='failed'||poolUnread&&keysOut===null)&&!subs?.noEngine?<p className="set-hint" role="status" id="pv-read-again">{t('settingsPartReadAgain')}</p>:null)??again(keys)??again(providers)}
  {choices?<DefaultModel company={company} owner={owner} agents={choices.agents} options={choices.default.options} readAt={models.readAt}/>:<Line>{t(models.state==='reading'?'settingsPartReading':'settingsModelsUnread')}</Line>}
  {again(models)}
  {choices?<FallbackModel company={company} owner={owner} agents={choices.agents} options={choices.default.options} readAt={models.readAt}/>:null}
  {choices?<ImagesMadeWith company={company} owner={owner} agents={choices.agents} options={choices.images?.options??null} readAt={models.readAt}/>:null}
  {choices?<SideJobs company={company} owner={owner} agents={choices.agents} jobs={choices.sideJobs?.jobs??null} options={choices.default.options} readAt={models.readAt}/>:null}
  <DefaultEffort/>
  {choices?<EachAgent company={company} owner={owner} models={choices} readAt={models.readAt} asked={asked}/>:null}
  {speech.data!==undefined||speech.state==='failed'?<SpeechToText company={company} owner={owner} data={speech.data??{provider:null,keys:null,missing:null}} readAt={speech.readAt}/>:<Line>{t('settingsPartReading')}</Line>}
  {again(speech)}
 </>;
}
