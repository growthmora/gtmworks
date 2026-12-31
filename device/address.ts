import { movedScreen, movedScreens, type MovedScreen } from '@/lib/device-screens.mjs';

/** A screen of the Device app at an address: what is asked for it and for the frame around it. */
export type Place={screen:MovedScreen,slug:string,pathname:string,href:string,frame:string,ask:string};

/** The place at an address of this site; null for one the server answers. */
export function placeAt({pathname,search,searchParams}:URL):Place|null {
 const moved=movedScreen(pathname);
 if(!moved) return null;
 const slug=decodeURIComponent(moved.slug), asked=new URLSearchParams({slug});
 for(const name of movedScreens[moved.screen].asks) for(const value of searchParams.getAll(name)) asked.append(name,value);
 return {screen:moved.screen,slug,pathname,href:pathname+search,frame:`/api/screens/frame?${new URLSearchParams({slug})}`,ask:`/api/screens/${moved.screen}?${asked}`};
}
