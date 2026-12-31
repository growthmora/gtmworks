'use client';
import { useTransition } from 'react';
import { useSettingsRedraw } from './settings-redraw';
import { TryAgain } from './try-again';

// Beside a part the server could not read: one press reads the page again. An installed web app has no reload of its own.
export function SettingsReadAgain() {
 const redraw=useSettingsRedraw(); const [reading,start]=useTransition();
 return <TryAgain asking={reading} again={()=>start(()=>redraw.inPlace())}/>;
}
