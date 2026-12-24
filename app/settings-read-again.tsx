'use client';
import { useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useSettingsRedraw } from './settings-redraw';
import { whileSaving } from './while-saving';

// Beside a part the server could not read: one press reads the page again. An installed web app has no reload of its own.
export function SettingsReadAgain() {
 const {t}=useI18n(); const redraw=useSettingsRedraw(); const [reading,start]=useTransition();
 return <button type="button" className="link-btn" onClick={()=>{ if(!reading) start(()=>redraw.inPlace()); }} {...whileSaving(reading)}>{t('tryAgain')}</button>;
}
