import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/reduce-motion.css';
import '@/app/print.css';
import { createRoot } from 'react-dom/client';
import { DeviceApp } from './app';
import { countWrites } from './leaving';
import { drawWith } from './reads';
import { opened } from './router';
import { drawingOf } from './screens';

// The Device app starts (#5783): app/device/route.ts answers an address of a moved screen with a page that holds this script
// alone. The page is drawn once what it shows has come, whole, as the server sends one.
countWrites(); drawWith(drawingOf);
const first=opened();
if(!first) location.replace('/');
else {
 // Never awaited at the top of this module: a screen's code imports the file this one is in, and would wait on it for ever.
 void Promise.allSettled([first.reads.frame,first.reads.screen,first.reads.draw]).then(()=>{
  // In the body itself, where the root layout draws the server's pages, so one stylesheet fits both.
  createRoot(document.body).render(<DeviceApp first={first} at={Date.now()}/>);
 });
}
