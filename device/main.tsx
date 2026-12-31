import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/reduce-motion.css';
import '@/app/print.css';
import { createRoot } from 'react-dom/client';
import { DeviceApp } from './app';
import { opened } from './router';

// The Device app starts (#5783): app/device/route.ts answers an address of a moved screen with a page that holds this script
// alone. The page is drawn once what it shows has come, whole, as the server sends one.
const first=opened();
if(!first) location.replace('/');
else {
 await Promise.allSettled([first.reads.frame,first.reads.screen,first.reads.draw]);
 // In the body itself, where the root layout draws the server's pages, so one stylesheet fits both.
 createRoot(document.body).render(<DeviceApp first={first} at={Date.now()}/>);
}
