import { photoId, photoOf } from '../addons/plan-board/contract.mjs';

// The Plan board's photo library (#1382, spec #1365 stories 19 and 97): photos a board's background is chosen from, found
// in Unsplash with the install owner's own access key. The key is an install-wide setting of the install owner, set once
// on the server in .env.install as PLAN_BOARD_PHOTOS_KEY (docs/plan-board-photo-library.md) and read only here, by
// gtmworks's web server: it never reaches the Add-on, a browser, a log or the database, and no screen shows it. Until it
// is set, the library is not offered (the gate tells the Add-on, contract.mjs gateHeaders.photos).
//
// The gate answers a search itself, and reads a photo chosen for a board from the library before the Add-on keeps it, so
// the Add-on keeps only a photo the library gave, with whom it is by (contract.mjs photoHeaders). As Unsplash's API
// guidelines ask, its images are shown from its own address (hotlinked), every photo is credited to its photographer and
// to Unsplash with links back, and a photo chosen is reported to the library as used (its download_location).
// PLAN_BOARD_PHOTOS_ADDRESS names another address of the library's API, for the browser suite's fake (tests/lane.mjs).

/** The address of the library's API, when the install names none. */
const libraryApi='https://api.unsplash.com';
/** The name links back to the library carry, as its guidelines ask (utm_source, utm_medium=referral). */
const referral='utm_source=gtmworks&utm_medium=referral';
/** How many photos a page of the search holds. */
const photosPerPage=18;
/** The longest search the gate passes on. */
const longestQuery=200;
/** The last page of photos the gate reads. */
const lastPage=50;

/**
 * The install's photo library: where its API answers and the install owner's key; null while no key is set, and then no
 * photo is offered. A key is one line of printable text. @returns {{origin:string,key:string}|null}
 */
export function photoLibrary(env=process.env) {
 const key=env.PLAN_BOARD_PHOTOS_KEY?.trim();
 if(!key||key.length>512||/[\u0000-\u001f\u007f\s]/.test(key)) return null;
 try {
  const url=new URL(env.PLAN_BOARD_PHOTOS_ADDRESS?.trim()||libraryApi);
  // The key goes over HTTPS, or plain HTTP to this machine alone (a test's fake library).
  const loopback=url.hostname==='localhost'||url.hostname==='[::1]'||/^127(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(url.hostname);
  return url.protocol==='https:'||(url.protocol==='http:'&&loopback)?{origin:url.origin,key}:null;
 } catch { return null; }
}

/** An address with the library's referral added. @param {unknown} address */
const referred=address=>{
 if(typeof address!=='string') return null;
 try { const url=new URL(address); for(const [name,value] of new URLSearchParams(referral)) url.searchParams.set(name,value); return url.href; } catch { return null; }
};
/**
 * A photo as the library's API describes it, as the Add-on keeps it (contract.mjs photoOf): its image at a board's size
 * and its thumbnail, its page and its photographer's, with the referral. Null for anything else.
 * @param {any} photo
 */
export function photoFrom(photo) {
 return photoOf({id:photo?.id,image:photo?.urls?.regular,thumb:photo?.urls?.small,link:referred(photo?.links?.html),
  by:photo?.user?.name,byLink:referred(photo?.user?.links?.html)});
}

/** One call of the library's API, with the key; its JSON, or null when it did not answer well. @param {{origin:string,key:string}} library @param {string} path @param {typeof fetch} fetching */
async function asked(library,path,fetching) {
 const url=new URL(path,library.origin);
 if(url.origin!==library.origin) return null;
 try {
  const answer=await fetching(url,{headers:{authorization:`Client-ID ${library.key}`,'accept-version':'v1'},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!answer.ok) { await answer.body?.cancel(); return null; }
  return await answer.json();
 } catch { return null; }
}

/**
 * A page of the library's photos for a board's background: those a search finds (landscape, safe), or the library's
 * newest when the search is empty. Each as photoFrom gives it, and whether a next page follows; null when the library
 * did not answer. @param {{origin:string,key:string}} library @param {string} query @param {number} page
 */
export async function searchPhotos(library,query,page,fetching=fetch) {
 const typed=query.replace(/\s+/g,' ').trim().slice(0,longestQuery);
 const at=Number.isSafeInteger(page)&&page>=1&&page<=lastPage?page:1;
 const found=typed
  ?await asked(library,`/search/photos?${new URLSearchParams({query:typed,page:String(at),per_page:String(photosPerPage),orientation:'landscape',content_filter:'high'})}`,fetching)
  :await asked(library,`/photos?${new URLSearchParams({page:String(at),per_page:String(photosPerPage)})}`,fetching);
 const results=typed?found?.results:found;
 if(!Array.isArray(results)) return null;
 const photos=results.map(photoFrom).filter(photo=>photo!==null);
 return {photos,more:at<lastPage&&(typed?at<Number(found.total_pages??0):results.length===photosPerPage)};
}

/**
 * The photo of that id, read from the library, for a board's background; null when the library has no such photo or did
 * not answer. @param {{origin:string,key:string}} library @param {string} id
 */
export async function photoById(library,id,fetching=fetch) {
 if(!photoId.test(id)) return null;
 const photo=await asked(library,`/photos/${encodeURIComponent(id)}`,fetching);
 const kept=photoFrom(photo);
 return kept?{photo:kept,used:typeof photo?.links?.download_location==='string'?photo.links.download_location:null}:null;
}

/**
 * Tells the library a photo was used, as its guidelines ask, at the address it gave for that (its own API's alone);
 * what it answers changes nothing. @param {{origin:string,key:string}} library @param {string|null} used
 */
export async function photoUsed(library,used,fetching=fetch) {
 if(!used) return;
 try { const url=new URL(used); if(url.origin===library.origin) await asked(library,`${url.pathname}${url.search}`,fetching); } catch { /* not the library's */ }
}
