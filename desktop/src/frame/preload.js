// The one door between the program and its own page (src/frame/); no install's page is given it.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a sandboxed page's preload is loaded as CommonJS
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('program', {
  ask: (act, about) => ipcRenderer.invoke('ask', act, about),
  onState: draw => { ipcRenderer.on('state', (_event, state) => draw(state)); },
});
