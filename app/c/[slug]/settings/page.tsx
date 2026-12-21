import SettingsLayer, { type SettingsQuery } from '@/app/settings-layer';

// Settings, a page of the Company's frame (#3812; design-reference-layout: Settings as a page, spec #3698 story 29): the
// rail and the top bar stay in reach, no context panel is drawn beside it (app/frame.tsx), and its section list and the
// open section fill the page. Every way in (the rail's gear, the account menu, an Agent's gear, a link, a reload) opens
// this same page at its address.
export default async function SettingsPage({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<SettingsQuery>}) {
 return <SettingsLayer slug={(await params).slug} query={await searchParams}/>;
}
