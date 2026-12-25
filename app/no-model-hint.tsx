'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { foundRead, partUrl, useSettingsPart } from '@/app/settings-part-read';

// Whether the Company has no model at all, read by the browser once the page is drawn (#4909, #4942, ADR 0030). It is said
// only from this page's own read, never from one kept before, and a read that fails or is slow says nothing. `company` is
// null where the line is never said, which asks for nothing. `readAt` is when the page was drawn. `unknown`: no read has
// said yet, so first run is not told that all is set (app/first-run-toast.tsx). One read that could not tell is asked again;
// when that one cannot either, `unknown` ends (#4971): the workspace is ready though no Engine runs yet or its key space is
// not made, and first run's flag must leave the address. The line still comes if a later read says there is no model.
export function useNoModel(company:string|null,readAt:number) {
 const model=useSettingsPart<{state:string,has?:boolean}>(company===null?null:partUrl(company,'hasModel'),readAt,foundRead,undefined,false,true);
 // Each failed read is a new object, and stays that one while the next is out.
 const [failed,setFailed]=useState<{last:typeof model|null,times:number}>({last:null,times:0});
 if(model.state==='failed'&&failed.last!==model) setFailed({last:model,times:failed.times+1});
 return {noModel:model.state==='read'&&model.data?.has===false,unknown:company!==null&&model.state!=='read'&&failed.times<2};
}

// The Company has no model at all, said above a box nobody has written in yet (#422), with the way to Providers for an
// Administrator (`owner`) and an Administrator to ask for anyone else: on a new chat, and on the empty Conversation first run opens.
export function NoModelHint({owner,slug}:{owner:boolean,slug:string}) {
 const {t}=useI18n();
 return <div className="new-hint" role="note" data-no-model><ShellIcon name="cpu" className="new-hint__ic"/><p className="new-hint__t">{t('noModelLine')}{!owner&&` ${t('noModelAskOwner')}`}</p>
  {owner&&<Link className="link-btn new-hint__alt" href={settingsHref(slug,'models')}>{t('noModelConnect')}</Link>}</div>;
}
// #5096: a throwaway line, taken out before the merge, so that a run of area-specs shows the journeys.
