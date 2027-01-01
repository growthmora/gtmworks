import { movedScreen, movedScreens, type MovedScreen } from '@/lib/device-screens.mjs';

/** A screen of the Device app at an address: what is asked for it, for what stands around it (Settings' own frame; null for a screen
 * with none) and for the Company's frame, and the parts of its path. */
export type Place={screen:MovedScreen,slug:string,pathname:string,href:string,frame:string,around:string|null,ask:string,path:string,params:Record<string,string>};

/** The place at an address of this site; null for one the server answers. */
export function placeAt({pathname,search,searchParams}:URL):Place|null {
 const moved=movedScreen(pathname);
 if(!moved) return null;
 let slug:string, params:Record<string,string>;
 try {
  slug=decodeURIComponent(moved.slug);
  params=Object.fromEntries(Object.entries(moved.parts).flatMap(([name,part])=>part===undefined?[]:[[name,decodeURIComponent(part)]]));
 } catch { return null; } // An address no page has: its letters are no words.
 const {asks=[],query,given={},around}=movedScreens[moved.screen];
 const ofCompany=new URLSearchParams({slug}), asked=new URLSearchParams({slug,...given,...params});
 for(const [name,value] of searchParams) if(name!=='slug'&&(asks==='all'||asks.includes(name))) asked.append(name,value);
 if(query&&search) asked.set(query,search.slice(1));
 return {screen:moved.screen,slug,pathname,href:pathname+search,frame:`/api/screens/frame?${ofCompany}`,around:around?`/api/screens/${around}?${ofCompany}`:null,ask:`/api/screens/${moved.screen}?${asked}`,path:moved.path,params};
}
