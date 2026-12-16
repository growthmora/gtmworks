import { facePhotoPath, fileHeaders, profilePhotoName } from '../contract.mjs';
import { bodyOf, id } from './requests.mjs';

// The routes of who is on a board (#1370, #1701): its members, the people they are invited from, its invite link and
// the requests to join it.
/** @typedef {import('./requests.mjs').Route} Route */
/** The types a profile photo is kept as, by its file ending (app/api/profile/photo/route.ts). */
const photoTypes=Object.freeze({png:'image/png',jpg:'image/jpeg',webp:'image/webp'});
/**
 * A face's photo answered (#3514): the gate sends the file the answer names from the install's profile photos
 * (contract.mjs fileHeaders.photo). The browser keeps it but asks again each time it draws it (`no-cache`, its name as the
 * ETag), as gtmworks's own photo route does, so who may see it is asked each time; an unchanged photo is answered 304.
 * @param {string} photo @param {import('node:http').IncomingMessage} request @returns {[number,Buffer,Record<string,string>]}
 */
export function photoAnswer(photo,request) {
 const tag=`"${photo}"`;
 const kept={'Cache-Control':'private, no-cache',ETag:tag,'X-Content-Type-Options':'nosniff'};
 if(request.headers['if-none-match']===tag) return [304,Buffer.alloc(0),kept];
 const ending=/** @type {keyof typeof photoTypes} */(profilePhotoName.exec(photo)?.[2]?.toLowerCase()??'');
 return [200,Buffer.alloc(0),{...kept,[fileHeaders.photo]:photo,'Content-Type':photoTypes[ending]??'application/octet-stream',
  'Content-Security-Policy':"default-src 'none'"}];
}

/** @type {Route[]} */
export const membersRoutes=[
 ['GET',new RegExp(`^/api/boards/${id}/members$`,'i'),async(store,by,[board])=>[200,await store.members(by,board)]],
 ['GET',facePhotoPath,async(store,by,[person],request)=>photoAnswer(await store.facePhoto(by,person),request)],
 ['GET',new RegExp(`^/api/boards/${id}/people$`,'i'),async(store,by,[board],request)=>
  [200,await store.invitable(by,board,new URL(request.url??'/','http://plan-board').searchParams.get('q')?.slice(0,320)??'')]],
 ['POST',new RegExp(`^/api/boards/${id}/members$`,'i'),async(store,by,[board],request)=>[201,await store.addMember(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/boards/${id}/members/${id}$`,'i'),async(store,by,[board,person],request)=>[200,await store.changeMember(by,board,person,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/members/${id}$`,'i'),async(store,by,[board,person])=>[200,await store.removeMember(by,board,person)],true],
 ['PUT',new RegExp(`^/api/boards/${id}/link$`,'i'),async(store,by,[board],request)=>[200,await store.setLink(by,board,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/link$`,'i'),async(store,by,[board])=>[200,await store.deleteLink(by,board)]],
 ['POST',new RegExp(`^/api/boards/${id}/requests$`,'i'),async(store,by,[board])=>[201,await store.ask(by,board)],true],
 ['PUT',new RegExp(`^/api/boards/${id}/requests/${id}$`,'i'),async(store,by,[board,person],request)=>[200,await store.answer(by,board,person,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/boards/${id}/requests/${id}$`,'i'),async(store,by,[board,person])=>[200,await store.answer(by,board,person,null)]],
];
