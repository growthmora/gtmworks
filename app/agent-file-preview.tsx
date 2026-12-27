'use client';
import { useI18n } from '@/lib/i18n-client';
import { fileSize } from '@/lib/agent-details.mjs';
import { FilePreview } from '@/app/file-preview';
import type { Steps } from '@/app/preview-dialog';
import { FeedWhen } from '@/app/c/[slug]/log/log-client';

// One file of an Agent's Library in the read-only preview (#195, app/file-preview.tsx): its name over the Agent's name, when it was
// saved and its size.
export type PreviewFile={name:string,folder:string,size:number|null,time:string|null,root?:'work'|'images'|'videos'};

export function AgentFilePreview({company,slug,agent,agentName,file,steps,onClosed}:{company:string,slug:string;agent:string;agentName:string;file:PreviewFile;steps?:Steps;onClosed:()=>void}) {
 const {t}=useI18n();
 const query=new URLSearchParams({company,agent,name:file.name,...(file.root&&file.root!=='work'?{root:file.root}:{}),...(file.folder?{folder:file.folder}:{})});
 const download=`/c/${encodeURIComponent(slug)}/agent-files/${encodeURIComponent(agent)}?${new URLSearchParams({...(file.root&&file.root!=='work'?{root:file.root}:{}),...(file.folder?{folder:file.folder}:{}),name:file.name})}`;
 return <FilePreview name={file.name} read={`/api/agent-files/preview?${query}`} download={download} readOnly={t('agentFilePreviewReadOnly',agentName)} steps={steps} onClosed={onClosed}
  sub={<p className="modal__sub"><bdi>{agentName}</bdi>{file.time?<>{' · '}<FeedWhen value={file.time}/></>:null}{file.size===null?null:<>{' · '}<bdi dir="ltr">{fileSize(file.size)}</bdi></>}</p>}/>;
}
