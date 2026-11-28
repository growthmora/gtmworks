import { redirect } from 'next/navigation';

// Channels are switched off (#922, spec #921): an old address of a Channel, a bookmark or a link from before, opens the
// Company's Conversations page, which asks for sign-in and membership as it always does. Its query is dropped with it,
// so the address that opened the New channel dialog opens nothing over the page.
export default async function OldChannel({params}:{params:Promise<{slug:string}>}) {
 const {slug}=await params;
 redirect(`/c/${encodeURIComponent(slug)}/conversations`);
}
