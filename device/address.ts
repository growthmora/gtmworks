import { movedScreen, movedScreens, type MovedScreen } from '@/lib/device-screens.mjs';

/** A screen of the Device app at an address: what is asked for it, for what stands around it (Settings' own frame; null for a screen
 * with none) and for the Company's frame. */
export type Place={screen:MovedScreen,slug:string,pathname:string,href:string,frame:string,around:string|null,ask:string};

/** The place at an address of this site; null for one the server answers. */
export function placeAt({pathname,search,searchParams}:URL):Place|null {
 const moved=movedScreen(pathname);
 if(!moved) return null;
 const {screen,values}=moved, listed:{asks:readonly string[],around?:string}=movedScreens[screen];
 const slug=decodeURIComponent(moved.slug), ofCompany=new URLSearchParams({slug}), asked=new URLSearchParams({slug});
 for(const [name,value] of Object.entries(values)) if(value!==undefined) asked.append(name,decodeURIComponent(value));
 for(const name of listed.asks) for(const value of searchParams.getAll(name)) asked.append(name,value);
 return {screen,slug,pathname,href:pathname+search,frame:`/api/screens/frame?${ofCompany}`,around:listed.around?`/api/screens/${listed.around}?${ofCompany}`:null,ask:`/api/screens/${screen}?${asked}`};
}
