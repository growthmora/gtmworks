// What a command in the work sandbox can do with the Screen's page: it runs a script there over the browser's debugging
// port, as the Agent's own user. The vault probe (run.sh) puts it in the Agent's work folder.
import {readFileSync} from 'node:fs';
const [port]=readFileSync(`${process.env.HOME}/.hermes/bot-desktop/browser-profile/DevToolsActivePort`,'utf8').split('\n');
const page=(await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(one=>one.type==='page');
const what={read:'document.querySelector("[type=password],[name=otp]").value',encoded:'btoa(document.querySelector("[type=password],[name=otp]").value)',submit:'document.querySelector("button").click()'}[process.argv[2]];
const socket=new WebSocket(page.webSocketDebuggerUrl);
socket.onopen=()=>socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:what}}));
socket.onmessage=message=>{ console.log(`the page says ${JSON.parse(message.data).result.result.value}`); socket.close(); };
