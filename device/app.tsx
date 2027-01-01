import { Component, Fragment, use, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { CompanyFrame } from '@/app/company-frame';
import ErrorPage from '@/app/error';
import NotFound from '@/app/not-found';
import { WindowParts } from '@/app/window-parts';
import { ReachLine } from '@/app/reach-line';
import { useKeptAt } from './kept';
import { useRelease } from './release';
import { AddressContext, NotFoundError, type Address } from './next-navigation';
import { never } from './reads';
import { committed, follow, followSteps, written, type State } from './router';
import { screens } from './screens';

/** What Next draws in a page's place when it throws: "not found", or the error page, until the person goes to another page or
 * tries again. */
class Boundary extends Component<{at:string,children:ReactNode},{error:Error|null,at:string}> {
 state={error:null as Error|null,at:this.props.at};
 static getDerivedStateFromError(error:Error) { return {error}; }
 static getDerivedStateFromProps({at}:{at:string},state:{error:Error|null,at:string}) { return state.at===at?null:{at,error:null}; }
 render() {
  const {error}=this.state;
  if(!error) return this.props.children;
  return error instanceof NotFoundError?<NotFound/>:<ErrorPage error={error} reset={()=>this.setState({error:null})}/>;
 }
}

function Drawn({place,reads,gone}:State) {
 const screen=use(reads.screen);
 if(!screen) return <NotFound/>;
 const frame=use(reads.frame), around=reads.around&&use(reads.around);
 if(!frame&&!screen.alone||reads.around&&!around) return <NotFound/>;
 const Screen=screens[place.screen];
 const page=<Fragment key={place.pathname}>{!gone&&<Screen slug={place.slug} params={place.params} person={screen.person} data={screen.data} around={around?.data}/>}</Fragment>;
 // A Company's frame stays from page to page of it, as its layout on the server does; a page is its own at each path.
 return frame?<CompanyFrame key={place.slug} person={frame.person} frame={frame.data}>{page}</CompanyFrame>:page;
}

export function DeviceApp({first,at}:{first:State,at:number}) {
 const [state,setState]=useState(first);
 if(state.leaving) use(never);
 // In the order Next does it: the browser's address first, so an effect of the page reads the new one.
 useInsertionEffect(()=>{ committed(state); written(state); },[state]);
 useLayoutEffect(()=>follow(setState),[]);
 useEffect(followSteps,[]);
 useEffect(()=>{
  if(!state.scroll) return;
  const named=state.hash&&document.getElementById(decodeURIComponent(state.hash.slice(1)));
  if(named) named.scrollIntoView(); else window.scrollTo(0,0);
 },[state]);
 const {pathname,search,place}=state;
 const address=useMemo<Address>(()=>({pathname,search:new URLSearchParams(search),params:{slug:place.slug,...place.params},segments:place.path.split('/')}),[pathname,search,place]);
 const readAt=useKeptAt(place.ask), take=useRelease();
 return <AddressContext value={address}><WindowParts at={at} line={<ReachLine readAt={readAt} take={take}/>}><Boundary at={place.pathname}><Drawn {...state}/></Boundary></WindowParts></AddressContext>;
}
