'use client';

import { useRef, useState } from 'react';
import { ReplyFileChip } from '@/app/reply-file-chip';
import { useI18n } from '@/lib/i18n-client';
import { useConversationText } from '@/app/conversation/text';
import { ownDirection } from '@/lib/bidi';
import { FilePreview } from '@/app/file-preview';
import { stepsIn } from '@/app/preview-dialog';
import type { MessageFile } from '@/lib/conversations';

// The images, videos and sounds an Agent made, drawn in the Conversation itself under its reply (#2481), as Hermes Desktop
// draws a reply's `MEDIA:` files. Each is the file's own route, read where it lies and kept nowhere: an image whole at the
// reply's width, up to 480 px, with its name under it, pressed to open it large in the preview a file of the Library opens in, with
// its Download and the reply's other pictures a press away (#5393); a video as a player and a sound as a player, each with its name, both loading only their first part until
// played, since the route answers a Range. Several sit in a row that wraps. Every other file is a chip (app/reply-files.tsx).
// A voice note (#4567) is a sound with the words it says folded under it, which stay to be read when the sound cannot be
// played; Hermes's own name for its file says nothing to a person, so it is not shown.
// A file the work sandbox cannot give now is not drawn here: it is listed with its quiet line, as any file is. One the route
// will not give (over 25 MB, or gone since) fails to load in its element, and is then a chip that says why; one the browser
// cannot play is a chip to download.
export const isReplyMedia=(file:MessageFile)=>file.state!=='notNow'&&!!file.key&&(!!file.image||!!file.media);

export function ReplyMedia({files,href}:{files:MessageFile[],href:(file:MessageFile)=>string}) {
 const [open,setOpen]=useState<string|undefined>(undefined); const row=useRef<HTMLDivElement>(null);
 if(!files.length) return null;
 const pictures=files.filter(file=>!file.media); const show=(file:MessageFile)=>setOpen(file.key);
 const shown=open===undefined?undefined:pictures.find(file=>file.key===open);
 // The keyboard goes back to the picture last shown, which brings it in sight.
 const closed=()=>{ setOpen(undefined); row.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(open??'')}"] .reply-media__open`)?.focus(); };
 return <><div ref={row} className="reply-media" data-testid="reply-media">{files.map(file=>file.said!==undefined?<VoiceNote key={file.key} file={file} src={href(file)}/>:<ReplyMediaItem key={file.key} file={file} src={href(file)} onOpen={()=>show(file)}/>)}</div>
  {shown&&<FilePreview name={shown.name} picture={href(shown)} download={href(shown)} saveAs={shown.name} steps={stepsIn(pictures,pictures.indexOf(shown),show)} onClosed={closed}/>}</>;
}

function VoiceNote({file,src}:{file:MessageFile,src:string}) {
 const {c}=useConversationText(); const [failed,setFailed]=useState(false);
 return <figure className="reply-media__item reply-media__item--audio" data-file={file.key} data-voice-note>
  {failed?<ReplyFileChip file={{...file,name:c('voiceNote')+file.name.slice(file.name.lastIndexOf('.'))}} src={src}/>
   :<audio className="reply-media__audio" src={src} controls preload="metadata" aria-label={c('voiceNote')} onError={()=>setFailed(true)}/>}
  {file.said&&<details className="reply-media__said"><summary className="link-btn">{c('voiceNoteWords')}</summary><p dir={ownDirection(file.said)}>{file.said}</p></details>}
 </figure>;
}

function ReplyMediaItem({file,src,onOpen}:{file:MessageFile,src:string,onOpen:()=>void}) {
 const {t}=useI18n(); const [failed,setFailed]=useState(false);
 if(failed) return <ReplyFileChip file={file} src={src}/>;
 const name=<figcaption className="reply-media__name"><bdi dir="auto">{file.name}</bdi></figcaption>;
 if(file.media==='video') return <figure className="reply-media__item reply-media__item--video" data-file={file.key}>
  <video className="reply-media__video" src={src} controls preload="metadata" aria-label={file.name} onError={()=>setFailed(true)}/>{name}</figure>;
 if(file.media==='audio') return <figure className="reply-media__item reply-media__item--audio" data-file={file.key}>
  <audio className="reply-media__audio" src={src} controls preload="metadata" aria-label={file.name} onError={()=>setFailed(true)}/>{name}</figure>;
 return <figure className="reply-media__item reply-media__item--image" data-file={file.key}>
  <button type="button" className="reply-media__open" aria-label={t('attachPreview',file.name)} onClick={onOpen}>
   {/* eslint-disable-next-line @next/next/no-img-element -- the file's own private route, never an optimised image */}
   <img className="reply-media__image" src={src} alt="" loading="lazy" onError={()=>setFailed(true)}/>
  </button>{name}
 </figure>;
}
