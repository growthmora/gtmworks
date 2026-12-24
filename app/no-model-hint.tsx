'use client';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { ShellIcon } from '@/components/shell-icon';
import { foundRead, partUrl, useSettingsPart } from '@/app/settings-part-read';

// Whether the Company has no model at all, read by the browser once the page is drawn (#4909, #4942, ADR 0030). It is said
// only from this page's own read, never from one kept before, and a read that fails or is slow says nothing. `company` is
// null where the line is never said, which asks for nothing. `readAt` is when the page was drawn. `reading`: it is not known
// yet, so first run is not told that all is set (app/first-run-toast.tsx).
export function useNoModel(company:string|null,readAt:number) {
 const model=useSettingsPart<{state:string,has?:boolean}>(company===null?null:partUrl(company,'hasModel'),readAt,foundRead,undefined,false,true);
 return {noModel:model.state==='read'&&model.data?.has===false,reading:company!==null&&model.state==='reading'};
}

// The Company has no model at all, said above a box nobody has written in yet (#422), with the way to Providers for an
// Administrator (`owner`) and an Administrator to ask for anyone else: on a new chat, and on the empty Conversation first run opens.
export function NoModelHint({owner,slug}:{owner:boolean,slug:string}) {
 const {t}=useI18n();
 return <div className="new-hint" role="note" data-no-model><ShellIcon name="cpu" className="new-hint__ic"/><p className="new-hint__t">{t('noModelLine')}{!owner&&` ${t('noModelAskOwner')}`}</p>
  {owner&&<Link className="link-btn new-hint__alt" href={settingsHref(slug,'models')}>{t('noModelConnect')}</Link>}</div>;
}
