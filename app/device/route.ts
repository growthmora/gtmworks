import type { NextRequest } from 'next/server';
import { deviceStart } from '@/lib/device-files.mjs';
import { documentMarks, themeColor } from '@/lib/document-marks.mjs';
import { phoneViewport } from '@/lib/phone-viewport.mjs';
import { earlyEnterScript } from '@/lib/early-enter';
import { earlyErrorsScript } from '@/lib/early-errors';
import { earlyFrameScript } from '@/lib/early-frame';

// A browser spells a viewport's own name so (Next's own tag does the same).
const viewportNames:Record<string,string>={initialScale:'initial-scale',maximumScale:'maximum-scale',interactiveWidget:'interactive-widget'};

/** The page that starts the Device app (#5783): the document app/layout.tsx draws, with the app's files in the place of a page.
 * proxy.ts answers an address of a moved screen with it, on a device that turned the app on. It holds nothing of anyone's, and it
 * is never kept, since it names the files of the build now served; those are kept for good. */
export async function GET(request:NextRequest) {
 const {script,modules,styles}=await deviceStart();
 const marks=Object.entries(documentMarks(name=>request.cookies.get(name)?.value)).flatMap(([name,value])=>value?[` ${name}="${value}"`]:[]).join('');
 const viewport=Object.entries(phoneViewport(request.headers.get('user-agent'))).map(([name,value])=>`${viewportNames[name]??name}=${value}`).join(', ');
 const page=`<!DOCTYPE html><html lang="en" dir="ltr" data-wired="false"${marks}><head><meta charset="utf-8"/><meta name="viewport" content="${viewport}"/><meta name="theme-color" content="${themeColor}"/><title>gtmworks</title>`
  +'<link rel="manifest" href="/manifest.webmanifest"/><link rel="icon" href="/favicon.ico" sizes="48x48" type="image/x-icon"/><link rel="apple-touch-icon" href="/apple-icon.png" sizes="180x180" type="image/png"/>'
  +styles.map(href=>`<link rel="stylesheet" href="${href}"/>`).join('')+modules.map(href=>`<link rel="modulepreload" href="${href}"/>`).join('')
  +`<script>${earlyFrameScript}</script><script type="module" src="${script}"></script></head><body><script>${earlyErrorsScript}</script><script>${earlyEnterScript}</script></body></html>`;
 return new Response(page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-cache, no-store, max-age=0, must-revalidate'}});
}
