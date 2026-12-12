import { test, expect } from './fresh-seed';
import { hydrated } from './hydrated';
import { seededPassword } from './sign-in';

// #2814: the sign-in form is drawn on the server, and React gives it its submit handler only as the page hydrates. A
// press on Sign in before that was the browser's own form submission, a GET that put the email and the password in the
// address, the history and the server's request log, and came back with both fields empty. With the page's scripts held,
// a press (a click, or Enter in the password field) sends nothing and keeps what was typed; once the scripts arrive the
// same fields sign in.
test('Sign in pressed before the page hydrates keeps the password out of the address and keeps what was typed',async({page})=>{
 let release=()=>{};
 const scripts=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/_next/static/chunks/**',async route=>{await scripts;await route.continue();});
 // A form's submission starts with its submit event, in the same task as the press: counted from before the page's
 // first script (an init script is not held with them), and kept across the page a submission would load, a press that
 // fired none sent nothing.
 await page.addInitScript(()=>{document.addEventListener('submit',()=>{sessionStorage.submits=String(Number(sessionStorage.submits||0)+1);},true);});
 const submits=()=>page.evaluate(()=>Number(sessionStorage.submits||0));
 const addresses:string[]=[];
 page.on('request',request=>{if(request.isNavigationRequest()) addresses.push(request.url());});
 await page.goto('/sign-in',{waitUntil:'domcontentloaded'});
 const email=page.getByLabel('Email',{exact:true}),password=page.getByLabel('Password',{exact:true});
 const button=page.getByRole('button',{name:'Sign in',exact:true});
 await email.fill('omar@example.com');
 await password.fill(seededPassword);
 await button.click({force:true});
 await password.press('Enter');
 expect(await submits()).toBe(0);
 expect(addresses.filter(address=>/[?&](email|password)=/.test(address))).toEqual([]);
 expect(page.url()).not.toMatch(/email=|password=/);
 await expect(email).toHaveValue('omar@example.com');
 await expect(password).toHaveValue(seededPassword);

 release();
 await hydrated(page.locator('form').filter({has:button}));
 await expect(email).toHaveValue('omar@example.com');
 await expect(password).toHaveValue(seededPassword);
 await button.click();
 await expect(page).not.toHaveURL(/\/sign-in/,{timeout:15000});
 expect(addresses.filter(address=>/[?&](email|password)=/.test(address))).toEqual([]);
});
