import { app, BaseWindow } from 'electron'; import { appendFileSync } from 'node:fs';
const log = t => appendFileSync(process.env.OUT, `${process.pid} ${t}\n`);
const real = app.requestSingleInstanceLock.bind(app); app.requestSingleInstanceLock = (...a) => { const r = real(...a); log(`lock ${r} ${app.getPath('userData')}`); return r; };
app.on('second-instance', () => log(`TOLD ${BaseWindow.getAllWindows().map(w => w.isVisible())}`));
app.whenReady().then(() => log('ready'));
await import('../src/main.mjs');
