// Optional visual review. Requires Playwright in NODE_PATH or installed locally.
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1040},deviceScaleFactor:1,reducedMotion:'reduce'});
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
 const dir=path.join(__dirname,'../preview');fs.mkdirSync(dir,{recursive:true});
 await page.goto('http://127.0.0.1:4173');await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(dir,'client-desktop.png'),fullPage:true});
 await page.setViewportSize({width:1366,height:768});await page.screenshot({path:path.join(dir,'client-laptop.png'),fullPage:true});
 await page.setViewportSize({width:1440,height:1040});
 await page.goto('http://127.0.0.1:4173/admin.html');await page.screenshot({path:path.join(dir,'login-desktop.png'),fullPage:true});
 await page.locator('#demoLogin').click();await page.screenshot({path:path.join(dir,'admin-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(dir,'admin-mobile.png'),fullPage:true});
 await page.goto('http://127.0.0.1:4173');await page.screenshot({path:path.join(dir,'client-mobile.png'),fullPage:true});
 console.log(JSON.stringify({errors,screenshots:fs.readdirSync(dir)},null,2));await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
