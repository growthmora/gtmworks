'use client';
import { SidebarCompanyMenu } from '@/components/paperclip/SidebarCompanyMenu';
import { useShellPlace } from '@/app/shell-place';
import { switchedSection } from '@/lib/navigation';

// The Company switcher opens the same page in another Company (#789: the page shown comes from app/shell-place); a chat
// opens its Chats (lib/navigation switchedSection).
export default function Switcher({companies,slug}:{companies:{slug:string,name:string}[],slug:string}) {
 const place=useShellPlace();
 return <SidebarCompanyMenu companies={companies} slug={slug} section={switchedSection(place)}/>;
}
