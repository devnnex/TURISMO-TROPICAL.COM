'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const {createServer}=require('../server.cjs');
(async()=>{
 const server=createServer({root:path.resolve(__dirname,'..'),gateway:{handle:async(req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,data:{connected:false,demo:true}}));}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  for(const width of [320,390,760]){
   const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
   await page.goto('http://127.0.0.1:'+server.address().port+'/?demo=1');
   await page.locator('#openSidebar').click();
   const brand=page.locator('#travelSidebar .brand'),title=brand.locator('.brand-name'),logo=brand.locator('img');
   assert(await title.isVisible());assert.match(await title.textContent(),/turismo.*tropical/i);
   assert.equal(await title.evaluate(el=>getComputedStyle(el).color),'rgb(245, 252, 255)');
   assert(await logo.evaluate(el=>el.complete&&el.naturalWidth>0));
   const rect=await brand.boundingBox();assert(rect.y>=0&&rect.y+rect.height<844&&rect.x>=0&&rect.x+rect.width<=width,'Agency identity must fit the open mobile menu');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(width===390)await page.screenshot({path:path.join(__dirname,'../.runtime/menu-mobile-fixed.png')});
   await page.locator('#closeSidebar').click();assert.equal(await page.locator('#openSidebar').getAttribute('aria-expanded'),'false');
   await page.close();
  }
  console.log('PASS Agency logo and title are loaded, visible and light against the mobile drawer at 320, 390 and 760px, without overflow or broken navigation.');
  for(const width of [1024,1440]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   await page.goto('http://127.0.0.1:'+server.address().port+'/?demo=1');
   const sidebar=page.locator('#travelSidebar .site-header');
   for(const selector of ['.brand-name','.top-nav button[data-action="how"]','.top-nav button[data-action="my-requests"]','.admin-link']){
    const item=sidebar.locator(selector);
    assert(await item.isVisible());
    assert.equal(await item.evaluate(el=>getComputedStyle(el).color),'rgb(245, 252, 255)');
   }
   assert.equal(await sidebar.locator('.brand-tagline').evaluate(el=>getComputedStyle(el).color),'rgb(212, 234, 245)');
   assert.equal(await sidebar.locator('#requestCount').evaluate(el=>getComputedStyle(el).color),'rgb(19, 60, 82)');
   await page.close();
  }
  console.log('PASS Desktop agency identity, navigation links and request counter use high-contrast colors.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
