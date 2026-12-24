'use client';
import { useRouter } from 'next/navigation';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useI18n } from '@/lib/i18n-client';
import { companyLogoHref } from '@/lib/company-logo-href';
import { goToWork } from '@/lib/plan-board-open';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu';
// `rail`: the rail's square (#3701, design-reference-layout: rail-co), the Company's logo, or its
// first letter while it has none, named with its name.
export function SidebarCompanyMenu({companies,slug,section,rail=false,initial=''}:{companies:{id?:string,slug:string,name:string,logo?:string|null}[],slug:string,section:string,rail?:boolean,initial?:string}) {
 const {t}=useI18n(); const router=useRouter();
 const shown=companies.find(company=>company.slug===slug); const logo=shown?.id?companyLogoHref(shown.id,shown.logo):null;
 // Work opens the board the person viewed last there, asked now (#4547, lib/plan-board-open): /work itself, which the server sends
 // on, when that Company has no Plan board to say one.
 const open=(to:string)=>{ if(section==='work') void goToWork(to,address=>router.push(address),`/c/${to}/work`); else router.push(`/c/${to}/${section}`); };
 const mark=(letter?:string)=>logo?<img src={logo} alt="" className="co-logo"/>:letter;
 return <DropdownMenu dir="ltr"><DropdownMenuTrigger asChild>
  {rail?<button type="button" className="rail-co" aria-label={t('chooseCompany')} title={shown?.name}>{mark(initial)}</button>:<Button variant="ghost" className="switch w-full justify-start px-2" aria-label={t('chooseCompany')}><span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-muted text-xs">{mark(shown?.name.slice(0,1))}</span><bdi className="min-w-0 flex-1 truncate text-start">{shown?.name}</bdi><ChevronsUpDown className="ms-auto h-3.5 w-3.5 text-muted-foreground"/></Button>}
 </DropdownMenuTrigger><DropdownMenuContent align="start" side={rail?'right':undefined} className="w-64">
  {companies.map(c=><DropdownMenuItem key={c.slug} data-company-slug={c.slug} onSelect={()=>open(c.slug)}><bdi className="flex-1">{c.name}</bdi>{c.slug===slug&&<Check className="h-4 w-4"/>}</DropdownMenuItem>)}
 </DropdownMenuContent></DropdownMenu>;
}
