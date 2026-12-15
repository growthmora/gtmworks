'use client';
import Link from '@/lib/link';
import { useI18n } from '@/lib/i18n-client';

// What a person removed from the Company while a page that reads its board is open is told (#3403, #3423): they are no
// longer a member of it, with the way to the Companies they still have. The board, Home and an Agent's Tasks say it alike
// when the board read answers `gone` (app/board-read.ts).
export function BoardNotMember({name,className}:{name:string,className?:string}) {
 const {t}=useI18n();
 return <p role="alert" className={className}>{t('boardNotMember',name)} <Link href="/">{t('boardNotMemberHome')}</Link></p>;
}
