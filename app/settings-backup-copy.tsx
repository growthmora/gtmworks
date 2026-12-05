'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { SettingsIcon } from './settings-icons';
import { writeClipboard } from '@/lib/clipboard';

// Copies one command when its button is pressed (#33): the button says "Copied" for a moment and then offers the
// command again.
export function CopyCommand({command}:{command:string}) {
 const {t}=useI18n();
 const [copied,setCopied]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 return <button type="button" className="btn btn--secondary btn--sm bk-copy" aria-label={t('settingsBackupCopyCommand',command)}
  onClick={async()=>{ if(!await writeClipboard(command)) return; setCopied(true); clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(false),2000); }}>
  <SettingsIcon name="copy"/><span aria-live="polite">{copied?t('settingsBackupCopied'):t('settingsBackupCopy')}</span>
 </button>;
}
