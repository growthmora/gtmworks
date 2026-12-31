'use client';
import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type PointerEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { longestPhoto } from '@/lib/person-profile.mjs';
import { saveFormKey } from '@/lib/save-key';
import { useSettingsRedraw } from './settings-redraw';
import { PersonFace } from './person-face';
import { toast } from './toast';
import { focusBack, useFocusNext, whileSaving } from './while-saving';
import { useKeptField } from './kept-text';

// Settings › Your profile (#3418, GLOSSARY: Your profile): the person's own name, username, bio and photo, changed by them
// alone. The name, username and bio are sent to app/api/profile/route.ts (the name alone when only it changed, so a person
// with no username yet can still rename themselves); the photo is cropped square here and sent to
// app/api/profile/photo/route.ts as the bytes of a JPEG. Each request names whose page sent it (`person`), so a page left
// open while someone else signed in on this browser changes nobody's. A kept change draws the page again in place
// (app/settings-redraw), so the sidebar, the chats and Members read the new name and face.
export type OwnProfile={person:string,name:string,username:string|null,bio:string|null,photo:string|null};
type Crop={image:ImageBitmap,zoom:number,x:number,y:number};
// The square the photo is placed in on the page, and the square it is kept at.
const shownSide=240, keptSide=512;
const photoTypes=['image/png','image/jpeg','image/webp'];

/** How large the photo is drawn in a square of `side` at `zoom`, and where its top left corner may go there. */
function placed(image:{width:number,height:number},side:number,zoom:number) {
 const scale=side/Math.min(image.width,image.height)*zoom;
 const width=image.width*scale, height=image.height*scale;
 return {width,height,clampX:(x:number)=>Math.min(0,Math.max(side-width,x)),clampY:(y:number)=>Math.min(0,Math.max(side-height,y))};
}
/** The photo drawn into a square of `side`, from the crop as placed in the square the page shows. */
function draw(canvas:HTMLCanvasElement,crop:Crop,side:number) {
 const context=canvas.getContext('2d'); if(!context) return;
 const {width,height}=placed(crop.image,side,crop.zoom), ratio=side/shownSide;
 context.clearRect(0,0,side,side);
 context.drawImage(crop.image,crop.x*ratio,crop.y*ratio,width,height);
}

export function YourProfile({profile}:{profile:OwnProfile}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [name,setName]=useState(profile.name); const [username,setUsername]=useState(profile.username??'');
 const [kept,setKept]=useState(profile);
 // Typed over the one saved, it is kept in the person's browser until it is saved (#5222).
 const about=useKeptField(profile.person,'bio',kept.bio??''); const bio=about.value;
 const [error,setError]=useState(''); const [photoError,setPhotoError]=useState('');
 const [photo,setPhoto]=useState(profile.photo);
 const [crop,setCrop]=useState<Crop|null>(null);
 const [pending,startTransition]=useTransition(); const [photoPending,startPhoto]=useTransition();
 const file=useRef<HTMLInputElement>(null); const saveButton=useRef<HTMLButtonElement>(null); const shown=useRef<HTMLCanvasElement>(null);
 const drag=useRef<{x:number,y:number,at:{x:number,y:number}}|null>(null);
 // The crop, and Remove, take their buttons away: the keyboard goes to Upload or Change, once it can have it.
 const focusNext=useFocusNext(); const changeButton=useRef<HTMLButtonElement>(null);
 const change=()=>changeButton.current&&!changeButton.current.disabled?changeButton.current:null;
 useEffect(()=>{ if(crop&&shown.current) draw(shown.current,crop,shownSide); },[crop]);
 const nameChanged=name.trim()!==kept.name.trim(), aboutChanged=username.trim()!==(kept.username??'')||bio.trim()!==(kept.bio??'').trim();

 // Save keeps the keyboard focus while it is sent (whileSaving, #3518); saved, it has nothing left to save, so the focus
 // goes back to the name.
 const save=()=>{ if(!pending) startTransition(async()=>{
  // Only what changed is sent: a name alone is a name alone, and a username or bio goes with both of them, as the About
  // form sends them. The fields are read-only while it is sent, so the answer that fills them never drops a later edit.
  const body={person:profile.person,...(nameChanged?{name}:{}),...(aboutChanged?{username,bio}:{})};
  try {
   const response=await fetch('/api/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const answer=await response.json() as {name?:string,username?:string,bio?:string|null,error?:string};
   if(!response.ok) { setError(answer.error||'profileSaveFailed'); return; }
   const now={...kept,...('name' in answer?{name:answer.name!}:{}),...('username' in answer?{username:answer.username!,bio:answer.bio??null}:{})};
   setKept(now); setName(now.name); setUsername(now.username??''); about.saved(bio); setError('');
   focusBack(document.getElementById('pf-name'),saveButton.current); toast(t('profileSaved')); redraw.inPlace();
  } catch { setError('profileSaveFailed'); }
 }); };

 // A photo is checked here before it is drawn, so the refusal is said at once; the route checks the bytes again.
 const chosen=async(picked:File|undefined)=>{
  if(file.current) file.current.value='';
  if(!picked) return;
  setPhotoError('');
  if(!photoTypes.includes(picked.type)) { setPhotoError('photoNotImage'); return; }
  if(picked.size>longestPhoto) { setPhotoError('photoTooLarge'); return; }
  try {
   const image=await createImageBitmap(picked);
   const {width,height}=placed(image,shownSide,1);
   setCrop({image,zoom:1,x:(shownSide-width)/2,y:(shownSide-height)/2});
  } catch { setPhotoError('photoNotImage'); }
 };
 // The photo placed at x, y in the square, kept covering it.
 // While the cropped photo is being sent the square holds still, so what is saved is what the page shows.
 const placeAt=(at:(now:Crop)=>{x:number,y:number})=>setCrop(now=>{ if(!now||photoPending) return now; const {clampX,clampY}=placed(now.image,shownSide,now.zoom); const {x,y}=at(now); return {...now,x:clampX(x),y:clampY(y)}; });
 const move=(dx:number,dy:number)=>placeAt(now=>({x:now.x+dx,y:now.y+dy}));
 // A new zoom keeps the middle of the square where it was.
 const zoomTo=(zoom:number)=>setCrop(now=>{ if(photoPending) return now;
  if(!now) return now;
  const before=placed(now.image,shownSide,now.zoom), after=placed(now.image,shownSide,zoom), ratio=after.width/before.width, middle=shownSide/2;
  return {...now,zoom,x:after.clampX(middle-(middle-now.x)*ratio),y:after.clampY(middle-(middle-now.y)*ratio)};
 });
 const keys:Record<string,[number,number]>={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]};
 const sendPhoto=()=>startPhoto(async()=>{
  if(!crop) return;
  const canvas=document.createElement('canvas'); canvas.width=keptSide; canvas.height=keptSide;
  draw(canvas,crop,keptSide);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
  if(!blob) { setPhotoError('photoSaveFailed'); return; }
  try {
   const response=await fetch(`/api/profile/photo?person=${encodeURIComponent(profile.person)}`,{method:'PUT',headers:{'Content-Type':'image/jpeg'},body:blob});
   const answer=await response.json() as {photo?:string|null,error?:string};
   if(!response.ok) { setPhotoError(answer.error||'photoSaveFailed'); return; }
   focusNext(change); crop.image.close(); setCrop(null); setPhoto(answer.photo??null); setPhotoError('');
   toast(t('profilePhotoSaved')); redraw.inPlace();
  } catch { setPhotoError('photoSaveFailed'); }
 });
 const removePhoto=()=>startPhoto(async()=>{
  try {
   const response=await fetch(`/api/profile/photo?person=${encodeURIComponent(profile.person)}`,{method:'DELETE'});
   const answer=await response.json() as {error?:string};
   if(!response.ok) { setPhotoError(answer.error||'photoSaveFailed'); return; }
   focusNext(change); setPhoto(null); setPhotoError(''); toast(t('profilePhotoRemoved')); redraw.inPlace();
  } catch { setPhotoError('photoSaveFailed'); }
 });

 return <>
  <section className="dp-sec pf-photo" aria-labelledby="pf-photo-h">
   <h4 className="dp-label" id="pf-photo-h">{t('profilePhoto')}</h4>
   <div className="panel-card"><div className="panel-row pf-photo__row">
    <PersonFace person={profile.person} name={kept.name} photo={photo} className="me__av pf-av"/>
    <span className="panel-row__text"><span className="sr-only" id="pf-photo-hint">{t('profilePhotoHint')}</span></span>
    <span className="pf-photo__acts">
     <input ref={file} type="file" id="pf-photo-file" className="sr-only" accept={photoTypes.join(',')} aria-describedby="pf-photo-hint" tabIndex={-1} aria-hidden="true" onChange={event=>void chosen(event.target.files?.[0])}/>
     <button ref={changeButton} type="button" className="btn btn--secondary btn--sm" disabled={photoPending} onClick={()=>file.current?.click()}>{t(photo?'profilePhotoChange':'profilePhotoUpload')}</button>
     {photo&&<button type="button" className="btn btn--secondary btn--sm" disabled={photoPending} onClick={removePhoto}>{t('profilePhotoRemove')}</button>}
    </span>
   </div>
   {crop&&<div className="pf-crop" role="group" aria-labelledby="pf-crop-h">
    <h5 className="dp-label" id="pf-crop-h">{t('profileCropTitle')}</h5>
    <span className="sr-only" id="pf-crop-hint">{t('profileCropHint')}</span>
    <canvas ref={shown} className="pf-crop__area" width={shownSide} height={shownSide} tabIndex={0} role="img" aria-label={t('profileCropArea')} aria-describedby="pf-crop-hint"
     onKeyDown={(event:KeyboardEvent)=>{ const step=keys[event.key]; if(!step) return; event.preventDefault(); move(-step[0],-step[1]); }}
     onPointerDown={(event:PointerEvent<HTMLCanvasElement>)=>{ event.currentTarget.setPointerCapture(event.pointerId); drag.current={x:event.clientX,y:event.clientY,at:{x:crop.x,y:crop.y}}; }}
     onPointerMove={(event:PointerEvent<HTMLCanvasElement>)=>{ const from=drag.current; if(!from) return; const scale=shownSide/event.currentTarget.getBoundingClientRect().width;
      placeAt(()=>({x:from.at.x+(event.clientX-from.x)*scale,y:from.at.y+(event.clientY-from.y)*scale})); }}
     onPointerUp={()=>{ drag.current=null; }} onPointerCancel={()=>{ drag.current=null; }}/>
    <label className="pf-crop__zoom"><span className="set-label">{t('profileCropZoom')}</span><input type="range" min={1} max={4} step={0.05} value={crop.zoom} disabled={photoPending} onChange={event=>zoomTo(Number(event.target.value))}/></label>
    <div className="pf-crop__acts">
     <button type="button" className="btn btn--primary btn--sm" disabled={photoPending} onClick={sendPhoto}>{photoPending?t('profilePhotoSaving'):t('profilePhotoSave')}</button>
     <button type="button" className="btn btn--secondary btn--sm" disabled={photoPending} onClick={()=>{ changeButton.current?.focus(); crop.image.close(); setCrop(null); }}>{t('cancel')}</button>
    </div>
   </div>}
   {photoError&&<p className="set-err pf-err" role="alert">{t(`profileError.${photoError}`)}</p>}
   </div>
  </section>
  <form className="dp-sec pf-form" aria-labelledby="pf-about-h" onSubmit={event=>{ event.preventDefault(); save(); }}>
   <h4 className="sr-only" id="pf-about-h">{t('settingsProfile')}</h4>
   <div className="panel-card pf-fields">
    <div className="set-field"><label className="set-label" htmlFor="pf-name">{t('profileName')}</label>
     <input className="set-input" id="pf-name" name="name" type="text" dir="auto" maxLength={80} required autoComplete="name" readOnly={pending} value={name} onChange={event=>{ setName(event.target.value); setError(''); }}/>
     </div>
    <div className="set-field"><label className="set-label" htmlFor="pf-username">{t('profileUsername')}</label>
     <input className="set-input" id="pf-username" name="username" type="text" dir="ltr" maxLength={30} autoComplete="username" spellCheck={false} readOnly={pending} value={username} onChange={event=>{ setUsername(event.target.value); setError(''); }}/>
     </div>
    <label className="set-field"><span className="set-label">{t('profileBio')}</span>
     <textarea className="set-input set-textarea" id="pf-bio" name="bio" dir="auto" rows={3} maxLength={500} readOnly={pending} value={bio} onChange={event=>{ about.type(event.target.value); setError(''); }} onKeyDown={saveFormKey}/></label>
    {about.restored&&<p className="set-hint" role="status">{t('settingsSaveBar')}</p>}
    {error&&<p className="set-err" role="alert">{t(`profileError.${error}`)}</p>}
    <div><button type="submit" className="btn btn--primary btn--sm" ref={saveButton} disabled={!pending&&(!name.trim()||!(nameChanged||aboutChanged))} {...whileSaving(pending)}>{t('profileSave')}</button></div>
   </div>
  </form>
 </>;
}
