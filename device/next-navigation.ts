import { createContext, useContext } from 'react';
import { router } from './router';

// The names of next/navigation that gtmworks's components use, answered by the Device app's own router (#5783): the build
// (device/vite.config.mts) gives a component this module where it asks for Next's, so it imports the same in both.

/** Where the page is: its address, its Company and the parts of its path under the Company, from what is drawn. */
export type Address={pathname:string,search:URLSearchParams,params:Record<string,string>,segments:string[]};
export const AddressContext=createContext<Address|null>(null);
function useAddress() { const at=useContext(AddressContext); if(!at) throw new Error('An address is read outside the Device app'); return at; }

export const useRouter=()=>router;
export const usePathname=()=>useAddress().pathname;
export const useSearchParams=()=>useAddress().search;
export const useParams=()=>useAddress().params;
export const useSelectedLayoutSegments=()=>useAddress().segments;

/** A page drawn as "not found" (device/app.tsx). */
export class NotFoundError extends Error {}
export function notFound():never { throw new NotFoundError('not found'); }

/** An action the running build does not know, as these files are of an older one (app/api/actions/[name]/route.ts). */
export class UnrecognizedActionError extends Error {}
export const unstable_isUnrecognizedActionError=(error:unknown)=>error instanceof UnrecognizedActionError;
