import { test, expect } from './fresh-seed';
import { seededPassword } from './sign-in';

// The page's scripts only: Turbopack writes its stylesheets beside them (#2886), and a held stylesheet holds every frame.
const scripts=/\/_next\/static\/chunks\/[^?]*\.js(\?|$)/;

// #2814: the sign-in form is drawn on the server, and React gives it its submit handler only as the page hydrates. A
// press on Sign in before that was the browser's own form submission, a GET that put the email and the password in the
// address, the history and the server's request log, and came back with both fields empty. With the page's scripts held,
// a press (a click, or Enter in the password field) sends nothing and keeps what was typed; once the scripts arrive,
// Sign in is pressable with both fields as typed. Signing in itself is every spec's tests/sign-in.ts, which waits out the
// auth service's rate limit. The presses here are made before the page is wired, on purpose: they do not wait for it
// (tests/wired.ts), and the test waits for the form itself once the scripts are let go.
test.use({actBeforeWired:true});
test('Sign in pressed before the page hydrates keeps the password out of the address and keeps what was typed',async({page})=>{
 let release=()=>{};
 const arrived=new Promise<void>(resolve=>{release=resolve;});
 await page.route(scripts,async route=>{await arrived;await route.continue();});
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
 await expect(button).toBeDisabled();
 await button.click({force:true});
 await password.press('Enter');
 expect(await submits()).toBe(0);
 expect(addresses.filter(address=>/[?&](email|password)=/.test(address))).toEqual([]);
 expect(page.url()).not.toMatch(/email=|password=/);
 await expect(email).toHaveValue('omar@example.com');
 await expect(password).toHaveValue(seededPassword);

 release();
 await expect(page.locator('form').filter({has:button})).toBeWired();
 await expect(button).toBeEnabled();
 await expect(email).toHaveValue('omar@example.com');
 await expect(password).toHaveValue(seededPassword);
});

// A script that submits the form itself before the page hydrates, as a password manager may (form.submit() passes over a
// disabled button), posts it: the password is in the request's body, never in an address.
test('a form submitted by a script before the page hydrates puts the password in no address',async({page})=>{
 await page.route(scripts,()=>{});
 const addresses:string[]=[];
 page.on('request',request=>{if(request.isNavigationRequest()) addresses.push(request.url());});
 await page.goto('/sign-in',{waitUntil:'domcontentloaded'});
 await page.getByLabel('Email',{exact:true}).fill('omar@example.com');
 await page.getByLabel('Password',{exact:true}).fill(seededPassword);
 const answer=page.waitForResponse(response=>response.request().isNavigationRequest()&&response.request().method()==='POST');
 await page.locator('form').filter({has:page.getByRole('button',{name:'Sign in',exact:true})}).evaluate(form=>(form as HTMLFormElement).submit());
 const posted=await answer;
 expect(posted.url()).not.toMatch(/email=|password=/);
 // The server answers by drawing the sign-in page again.
 expect(posted.status()).toBe(200);
 await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
 expect(addresses.filter(address=>/[?&](email|password)=/.test(address))).toEqual([]);
 expect(page.url()).not.toMatch(/email=|password=/);
});
