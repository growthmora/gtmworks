import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/reduce-motion.css';
import '@/app/print.css';
import { createRoot } from 'react-dom/client';
import { DeviceApp } from './app';
import { bring } from './apart';
import { keepReads } from './kept';
import { countWrites } from './leaving';
import { keepFiles } from './release';
import { opened } from './router';
import { keptWordsHold } from '@/lib/quiet-moment';

// The Device app starts (#5783): app/device/route.ts answers an address of a moved screen with a page that holds this script
// alone. The page is drawn once what it shows has come, whole, as the server sends one.
keepReads(); countWrites(); keptWordsHold(60*60_000);
const first=opened();
if(!first) location.replace('/');
// Never awaited at the top of this file: a screen's code that comes apart imports what starts the app, and would wait for this
// file to end while this file waited for it.
else void Promise.allSettled([first.reads.frame,first.reads.around,first.reads.screen,bring(first.place.screen)]).then(()=>{
 // In the body itself, where the root layout draws the server's pages, so one stylesheet fits both.
 createRoot(document.body).render(<DeviceApp first={first} at={Date.now()}/>);
 keepFiles();
});
