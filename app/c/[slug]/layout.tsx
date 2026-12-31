import type { ReactNode } from 'react';
import { CompanyFrame } from '@/app/company-frame';
import { frameScreen } from './frame-read';

// Every Company page (#612, #3812: Settings among them, a page of the frame). The Shell (the rail, the context panel and
// the frame) is drawn here once (#789): moving between the Company's pages draws only the page, which draws its own top
// bar and content (app/page-frame), and a press paints the page's loading frame inside the Shell at once (app/frame.tsx,
// #771). Signed out, or in a Company the person is not a Member of, there is no Shell: the page sends them to sign in, or
// answers "not found". What it is drawn from is one read, which GET /api/screens/frame answers too (#5783).
export default async function CompanyLayout({children,params}:{children:ReactNode,params:Promise<{slug:string}>}) {
 const read=await frameScreen({slug:(await params).slug});
 return read.kind==='screen'?<CompanyFrame person={read.person} frame={read.data}>{children}</CompanyFrame>:children;
}
