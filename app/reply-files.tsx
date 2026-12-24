'use client';

import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { ReplyFileChip } from '@/app/reply-file-chip';
import { ReplyMedia, isReplyMedia } from '@/app/reply-media';
import type { MessageFile } from '@/lib/conversations';

// The files an Agent handed over in its reply (#708, ADR 0028), under its bubble on the Agent's side: each the same chip
// a person's message shows (design-reference: filesHTML), opened and downloaded by its own route. An image, a video or a
// sound an Agent made is drawn in the thread itself (app/reply-media.tsx, #2481), not as a chip; any other file is a chip. A file the reply named but could not hand over is one quiet line with its name, never a path.
// A file that cannot be opened, for the work sandbox is stopped (#880, `notNow`), it is gone or too large, is listed and says
// why (app/reply-file-chip.tsx).
export function ReplyFiles({files=[],missed=[],href}:{files?:MessageFile[],missed?:string[],href:(file:MessageFile)=>string}) {
 const {t}=useI18n();
 if(!files.length&&!missed.length) return null;
 const media=files.filter(isReplyMedia); const chips=files.filter(file=>!isReplyMedia(file));
 return <>
  <ReplyMedia files={media} href={href}/>
  {!!chips.length&&<div className="msg-files msg-files--reply">{chips.map(file=><ReplyFileChip key={file.key??file.id} file={file} src={href(file)}/>)}</div>}
  {missed.map((name,index)=><p key={`${index}:${name}`} className="note" role="note" data-outcome="file-missed">{named(t,'replyFileMissed',name)}</p>)}
 </>;
}
