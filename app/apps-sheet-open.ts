'use client';
import { createContext, useContext } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { Reader } from './company-apps-read';

// Where the apps sheet is opened from, and at which app's page: a card or a row that cannot finish a sign-in itself
// opens the sheet on that app instead (#458). Kept apart from the sheet so a row need not carry the sheet's modules.
// `agent`: the Agent that asked for the app, picked on its page so a Connect there is for that Agent.
// `after`: the page to go back to once the sheet closes, for a page it was opened from (the ready-made gallery, #3173).
type OpenApps=(opener:HTMLElement|null,app?:string,agent?:string,after?:string)=>void;
// `person`: the signed-in person, whose copy of the apps the browser holds (#552).
// `slug` and `owner`: the Company's address, and whether that person is an Administrator of it, as the Shell drew them.
export type Apps={company:string,person:string,slug?:string,owner?:boolean,open:OpenApps};
export const AppsContext=createContext<Apps|null>(null);
// Whether the sheet is on the page now (#4832): a box that sent its person there waits for it only that long.
export const AppsSheetShown=createContext(false);
export const useAppsSheet=()=>useContext(AppsContext)?.open??null;
export const useAppsCompany=()=>useContext(AppsContext)?.company??null;
// Who may open the Company's own settings, and its address (#5382): a part drawn alone, outside the Shell, is no Administrator's.
export const useAdministrator=()=>useContext(AppsContext)?.owner===true;
export const useCompanySlug=()=>useContext(AppsContext)?.slug??null;
// Whose copy of a Company's apps a part of the page reads: the signed-in person the Shell drew.
// Every page with a Company draws the sheet's provider around it; a part drawn alone (a component test) is no one.
export function useAppsReader(company:string):Reader {
 const person=useContext(AppsContext)?.person??'';  return {company,person};
}
