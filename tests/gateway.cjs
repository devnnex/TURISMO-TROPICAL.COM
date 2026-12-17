/* Isolated HTTP/browser integration. Runs actual Apps Script in memory; no real bookings or pushes. */
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {createRuntime}=require('./apps-script-mock.cjs');const {createGateway,reportedModel}=require('../integration/gateway.cjs');const {createServer}=require('../server.cjs');
(async()=>{
 const deliveries=[];
 const models={model:'gpt-4o-mini'};
 assert.equal(reportedModel('gpt-4o-mini-2024-07-18',models),'gpt-4o-mini-2024-07-18');
 assert.equal(reportedModel('gpt-4o-mini-unexpected',models),null);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tt-http-')),runtime=createRuntime();runtime.state.clock=Date.now();runtime.call('instalarTurismoTropical');runtime.context.MailApp={getRemainingDailyQuota:()=>80,sendEmail:m=>deliveries.push(m)};
 fs.writeFileSync(path.join(root,'.env'),'TT_SESSION_SECRET=test-session-secret-for-isolated-tests-only\nTT_ADMIN_USER=owner\nTT_ADMIN_PASSWORD=test-owner-password\n');
 let gateway;gateway=createGateway({root,backendCall:(a,p,id,role)=>{runtime.state.clock=Date.now();return runtime.post(a,p,{id,role});},fetchWorkflow:async(url,options)=>{const job=gateway.store.ticket(JSON.parse(options.body).ticket);if(url.endsWith('turismo-tropical-stream-v1')){
    const response=await fetch(base+'/internal/agent/advice',{method:'POST',body:options.body});
    assert(response.ok);
    const {input}=await response.json();
    assert.equal(JSON.parse(input).message,'Quiero conocer la montaña');
    assert.equal((await fetch(base+'/internal/agent/advice',{method:'POST',body:options.body})).status,401);
    const stream=new ReadableStream({start(ctrl){
      const frame=(type,content)=>ctrl.enqueue(Buffer.from(JSON.stringify({type,content})+'\n'));
      frame('begin');frame('item','En la montaña');
      setTimeout(()=>{frame('item',' puedes caminar.');frame('end');ctrl.close();},350);
    }});
    return new Response(stream);
   }
   await gateway.controller.prepare(job);const result=await gateway.controller.complete(job,null);return {ok:true,json:async()=>result};}});
 const server=createServer({root:path.resolve(__dirname,'..'),gateway});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const {chromium}=require('playwright');const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const client=await browser.newContext({reducedMotion:'reduce'}),owners=await browser.newContext();const page=await client.newPage(),admin=await owners.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));admin.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.waitForFunction(()=>window.TT_REMOTE?.enabled);await admin.goto(base+'/admin.html');await admin.waitForFunction(()=>window.TT_REMOTE?.enabled);assert(await admin.locator('#demoLogin').isHidden());
  await admin.locator('[name="username"]').fill('owner');await admin.locator('#pinInput').fill('test-owner-password');await admin.locator('#loginForm').evaluate(f=>f.requestSubmit());await admin.locator('#adminShell').waitFor({state:'visible'});
  assert.equal((await owners.request.get(base+'/api/session')).status(),200);assert.equal((await client.request.post(base+'/api/admin/login',{data:{username:'owner',password:'wrong'}})).status(),401);
  const denied=await client.request.post(base+'/api/gateway',{data:{protocol:'tt-gateway-v1',action:'push.subscribe',payload:{}}});assert.equal(denied.status(),403);
  const unknown=await client.request.post(base+'/internal/agent/prepare',{data:{ticket:'untrusted-ticket-without-real-access'}});assert.equal(unknown.status(),401);
  const csrf=await client.request.post(base+'/api/admin/logout',{headers:{Origin:'https://attacker.example'},data:{}});assert.equal(csrf.status(),403);
  for(const file of ['/.env','/code.gs','/integration/gateway.cjs','/.runtime/turismo.sqlite'])assert.equal((await client.request.get(base+file)).status(),404);
  console.log('PASS Real admin login, owner-only push, ticket validation, CSRF and private static files');
  await page.bringToFront();
  await page.evaluate(()=>window.addEventListener('tt:chat-delta',()=>{window.partial=document.querySelector('.assistant .message-bubble')?.textContent;},{once:true}));
  await page.locator('#chatInput').fill('Quiero conocer la montaña');
  await page.locator('#chatForm').evaluate(f=>f.requestSubmit());
  await page.waitForFunction(()=>window.partial==='En la montaña');
  await page.waitForFunction(()=>TT.read().conversations.some(c=>c.messages.at(-1)?.text==='En la montaña puedes caminar.'));
  assert.equal(await page.locator('.assistant .message-bubble').count(),1);
  assert.equal(await page.locator('.assistant .message-bubble').textContent(),'En la montaña puedes caminar.');
  console.log('PASS Stream renders before completion, consumes the ticket once and saves one answer');
  await page.locator('[data-section="national"]').click();
  async function say(text,expected){await page.locator('#chatInput').fill(text);await page.locator('#chatForm').evaluate(f=>f.requestSubmit());try{await page.waitForFunction(t=>document.querySelector('#messages').textContent.includes(t),expected,{timeout:15000});}catch(e){console.error('EXPECTED',expected,'UI',await page.locator('#messages').textContent(),'JOBS',gateway.store.db.prepare('SELECT id,status,error FROM jobs').all(),'SYNC',await page.evaluate(()=>TT.sync.getStatus()));throw e;}await page.waitForFunction(()=>document.querySelector('#typingIndicator').hidden);}
  await say('Quiero viajar a Cartagena','Cuántos adultos');await say('Somos dos adultos y sin menores','nombre');await say('Me llamo Ana Ejemplo, mi correo es ana-gateway@example.com','Autorizas');await say('Sí autorizo','Total final de ejemplo');
  assert.equal(runtime.records('customers').length,0);await say('Me interesa','aceptes su resumen');assert.equal(runtime.records('bookings').filter(b=>b.status==='confirmed').length,0);
  await say('Acepto las condiciones y confirmo la reserva','se realizó con éxito');assert.equal(runtime.records('bookings').filter(b=>b.status==='confirmed').length,1);
  await admin.waitForFunction(()=>TT.read().bookings?.some(b=>b.status==='confirmed'));await page.waitForFunction(()=>document.querySelector('.booking-success-card')||document.querySelector('[role="status"]')?.textContent.includes('reserva'));
  await admin.locator('#notificationsButton').click();
  await admin.locator('[data-request-notice]:not([data-request-notice=""])').waitFor();
  assert.equal(await admin.locator('[data-request-notice]:not([data-request-notice=""])').count(),1);
  await admin.locator('[data-request-notice]:not([data-request-notice=""])').click();
  assert.equal(await admin.locator('#modalBody .payment-badge').textContent(),'Pendiente');
  await admin.locator('[data-close-modal]').first().click();
  await admin.locator('a[href="#customers"]').first().click();
  await admin.locator('.trip-summary .payment-badge').waitFor();
  assert((await admin.locator('.trip-summary').first().textContent()).includes('Cartagena'));
  const cid=await page.evaluate(()=>TurismoTropicalChat.getContext().conversation_id);const outsider=await browser.newContext();await outsider.request.get(base+'/api/session');const stolen=await outsider.request.post(base+'/api/gateway',{data:{protocol:'tt-gateway-v1',action:'sync.push',request_id:'stolen-conversation-001',payload:{intent:{type:'chat.reply.request',conversation_id:cid,section:'national'}}}});assert.equal(stolen.status(),403);await outsider.close();
  assert.equal(runtime.records('customers').length,1);assert.deepEqual(errors,[]);console.log('PASS Browser chat → actual backend mock → accepted booking → owner live update → success UI; other client isolated');
  await new Promise(resolve=>setTimeout(resolve,1650));
  assert.equal(deliveries.length,1);
  assert.equal(deliveries[0].to,'ana-gateway@example.com');
  const reference=runtime.records('bookings')[0].reference;
  assert(deliveries[0].htmlBody.includes(reference));
  await admin.locator('a[href="#requests"]').first().click();
  await admin.locator('#requestSearch').fill(reference);
  assert(await admin.locator('#requestTable').innerText().then(t=>t.includes('Ana Ejemplo')));
  await admin.locator('a[href="#brand"]').first().click();
  const recovery=admin.locator('.recovery-settings');
  await recovery.locator('[name=email]').fill('owner@example.test');
  await recovery.locator('[name=password]').fill('test-owner-password');
  await recovery.locator('button').click();
  await admin.getByText('Correo de recuperación actualizado.').waitFor();
  const forgot=await client.newPage();await forgot.goto(base+'/admin.html');
  await forgot.locator('#loginHelp').click();
  await forgot.locator('.account-recovery input').fill('owner@example.test');
  await forgot.locator('.account-recovery button[type=submit]').click();
  await forgot.getByText(/Si el correo está vinculado/).waitFor();
  assert.equal(deliveries.length,2);
  const token=deliveries[1].body.match(/#reset=([\w-]+)/)[1];
  await forgot.goto(base+'/admin.html?open=1#reset='+token);
  await forgot.locator('.account-recovery input[name=password]').fill('correct-pass-new!');
  await forgot.locator('.account-recovery input[name=confirm]').fill('correct-pass-new!');
  await forgot.locator('.account-recovery button[type=submit]').click();
  await forgot.locator('#loginForm').waitFor({state:'visible'});
  assert.equal((await owners.request.get(base+'/api/session/check?panel=1')).status(),401);
  assert.equal((await owners.request.post(base+'/api/admin/reset',{data:{token,password:'different-password'}})).status(),400);
  for(const [password,status] of [['test-owner-password',401],['correct-pass-new!',200]])
   assert.equal((await client.request.post(base+'/api/admin/login?panel=1',{data:{username:'owner',password}})).status(),status);
  console.log('PASS MailApp mock, booking lookup, reset link, revocation and single use');
  await client.close();await owners.close();
 }finally{await browser.close();gateway.close();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
