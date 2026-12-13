'use client';
import { saveTheme } from './theme-actions';
import { saveLanguage } from './language-actions';
import { setAgentVisible } from './agent-visibility-actions';
import { makeInviteLink, cancelInviteLink } from './invite-link-actions';
import { addMemberFromCompany } from './add-member-actions';
import { teamChoices } from './team-actions';
import { makePasswordLink } from './password-link-actions';
import { changeMember } from './member-actions';
import type { MemberChange } from './team-table';
import { useRedrawnSave } from './settings-redraw';
import AccountMenuView, { ThemeToggleView, type AccountMenuProps } from './account-menu-view';

// The account menu's saves and its Team dialog's reads and writes come from the server actions here, so the view itself
// imports none and its component test can render it (app/account-menu-view.tsx, #218). A language or look kept is drawn
// by the page again (#3121): the saves revalidate nothing.

export default function AccountMenu({slug,company,canManage,...props}:AccountMenuProps) {
 const team=canManage&&company&&slug?{load:teamChoices,save:setAgentVisible,makeLink:(label:string,role:string,agents:string[])=>makeInviteLink(company,label,role,agents),cancelLink:(link:string)=>cancelInviteLink(company,link),add:(person:string,role:string,agents:string[])=>addMemberFromCompany(company,person,role,agents),makePasswordLink:(person:string)=>makePasswordLink(company,person),change:(person:string,change:MemberChange)=>changeMember(company,person,change)}:undefined;
 return <AccountMenuView {...props} slug={slug} company={company} canManage={canManage} team={team} saveLanguage={useRedrawnSave(saveLanguage)} saveTheme={useRedrawnSave(saveTheme)}/>;
}

export function ThemeToggle({theme}:{theme:string}) {
 return <ThemeToggleView theme={theme} saveTheme={useRedrawnSave(saveTheme)}/>;
}
