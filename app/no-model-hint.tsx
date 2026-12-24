'use client';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { settingsHref } from '@/lib/settings-sections.mjs';
import { ShellIcon } from '@/components/shell-icon';

// The Company has no model at all, said above a box nobody has written in yet (#422), with the way to Providers for an
// Administrator (`owner`) and an Administrator to ask for anyone else: on a new chat, and on the empty Conversation first run opens.
export function NoModelHint({owner,slug}:{owner:boolean,slug:string}) {
 const {t}=useI18n();
 return <div className="new-hint" role="note" data-no-model><ShellIcon name="cpu" className="new-hint__ic"/><p className="new-hint__t">{t('noModelLine')}{!owner&&` ${t('noModelAskOwner')}`}</p>
  {owner&&<Link className="link-btn new-hint__alt" href={settingsHref(slug,'models')}>{t('noModelConnect')}</Link>}</div>;
}
