import SettingsLayer, { type SettingsQuery } from '@/app/settings-layer';

// Settings reached at their own address (a link, a reload, a sign-in that returns here), over the Company's frame
// (app/c/[slug]/default.tsx). The mark says this page draws them (app/settings-redraw.ts): the first read of an address
// made in the browser is drawn by app/c/[slug]/@settings/(.)settings instead, and Next draws the whole overlay anew (#3144).
export default async function SettingsAtAddress({params,searchParams}:{params:Promise<{slug:string}>,searchParams:Promise<SettingsQuery>}) {
 return <><span hidden data-settings-at-address=""/><SettingsLayer slug={(await params).slug} query={await searchParams}/></>;
}
