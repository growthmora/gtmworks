'use client';
import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from 'react';

// A person's face (#3418): their photo where they set one on Your profile, else the first letter of their name, as every
// place drew it before. The one face drawn wherever a person's initial was: the sidebar, Settings, the Members and the Team
// table, a Task's comments, runs and review, and Company knowledge's last edit. The photos a reader may see are read once
// with the Company's page (lib/company-reader.ts) and given here, so no face asks for its own.
//
// `person` names whose face it is. A place that knows a person only by the name the Engine keeps with what they wrote (a
// Task's comment, its run, its review) gives no id: their photo is found by that name when exactly one Member of the
// Company has it, with a photo or not, and the initial is drawn otherwise, never another person's photo.
export type PersonPhoto={id:string,name:string,photo:string|null};
type Faces={byId:ReadonlyMap<string,string>,byName:ReadonlyMap<string,string>,names:ReadonlyMap<string,string>};
const none:Faces={byId:new Map(),byName:new Map(),names:new Map()};
const FacesContext=createContext<Faces>(none);

export function PeopleFacesProvider({faces,children}:{faces:readonly PersonPhoto[],children:ReactNode}) {
 const value=useMemo(()=>{
  const named=new Map<string,string|null>();
  for(const face of faces) { const key=face.name.trim(); named.set(key,named.has(key)?null:face.photo); }
  return {byId:new Map(faces.flatMap(face=>face.photo?[[face.id,face.photo] as const]:[])),byName:new Map([...named].filter((entry):entry is [string,string]=>entry[1]!==null)),names:new Map(faces.map(face=>[face.id,face.name] as const))};
 },[faces]);
 return <FacesContext.Provider value={value}>{children}</FacesContext.Provider>;
}

/** A Member's name by their id, as the Company's page read it; empty for anyone else. */
export const usePersonName=(person:string)=>useContext(FacesContext).names.get(person)??'';

/** The first letter of a name, as the faces drew it, or "?" for none. */
const initialOf=(name:string)=>(Array.from(name.trim())[0]??'?').toUpperCase();

/** The photo a person's face shows: the one given, else the one read for the Company's page, by id or by a name only one person has. */
function usePersonPhoto({person,name,photo}:{person?:string|null,name:string,photo?:string|null}) {
 const faces=useContext(FacesContext);
 if(photo!==undefined) return photo;
 return person?faces.byId.get(person)??null:faces.byName.get(name.trim())??null;
}

/**
 * `photo` given (null for none) draws that, for a page that has just changed it; otherwise the Company's read decides.
 * `size` sets the face's `--av`, which a place that draws faces of several sizes reads (the Task window's).
 */
export function PersonFace({person,name,photo,size,className='me__av'}:{person?:string|null,name:string,photo?:string|null,size?:number,className?:string}) {
 const shown=usePersonPhoto({person,name,photo});
 const style=size?{'--av':`${size}px`} as CSSProperties:undefined;
 return shown?<img className={`${className} me__av--photo`} src={shown} alt="" aria-hidden="true" style={style} decoding="async"/>
  :<span className={className} aria-hidden="true" style={style}>{initialOf(name)}</span>;
}
