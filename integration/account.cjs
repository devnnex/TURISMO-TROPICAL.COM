'use strict';
const crypto = require('node:crypto');
const {promisify} = require('node:util');
const {createCommand,postCommand} = require('./backend-client.cjs');
const scrypt = promisify(crypto.scrypt);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const email = value => typeof value==='string' ? value.trim().toLowerCase() : '';
const validEmail = value => value.length <= 180 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);
const derive = (password,salt) => scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});
const resetKey = 'admin:reset';
const setupKey = 'admin:setup-token';
const accessKey = 'admin:temporary-access';
function reject(code,message,status=400) {throw Object.assign(Error(message),{code,status,retryable:false});}

function createAccount({store,config,backendCall}) {
  const db=store.db;
  db.exec('CREATE TABLE IF NOT EXISTS booking_mail(id TEXT PRIMARY KEY, attempts INTEGER DEFAULT 0, next_run INTEGER DEFAULT 0, sent INTEGER DEFAULT 0, confirmation_id TEXT)');
  if(!db.prepare('PRAGMA table_info(booking_mail)').all().some(column=>column.name==='confirmation_id'))
    db.exec('ALTER TABLE booking_mail ADD COLUMN confirmation_id TEXT');
  const address=()=>store.get('admin:email') || email(config().adminEmail);
  const setupRequired=()=>store.get('admin:setup-required')===true;
  const username=()=>store.get('admin:username') || config().adminUser || 'admin';
  const clearSessions=()=>db.exec("DELETE FROM subscriptions WHERE owner IN (SELECT id FROM sessions WHERE role='admin'); DELETE FROM sessions WHERE role='admin';");
  async function replaceWithTemporaryAccess(password) {
    const to=address();
    if(!validEmail(to))reject('INVALID_EMAIL','Vincula primero el correo de recuperación del jefe.');
    const token=crypto.randomBytes(32).toString('base64url'),salt=crypto.randomBytes(24).toString('hex');
    const digest=(await derive(password,salt)).toString('hex');
    db.exec('BEGIN IMMEDIATE');
    try {
      store.set('admin:username','admin');
      store.set('admin:email',to);
      store.set('admin:setup-required',false);
      store.set('admin:password',{salt,digest,temporary:true});
      store.set(accessKey,{digest:hash(token),expires:Date.now()+24*3600000});
      store.set(resetKey,null);
      store.set(setupKey,null);
      clearSessions();
      db.exec('COMMIT');
      return token;
    } catch(error){db.exec('ROLLBACK');throw error;}
  }
  const temporary=()=>store.get('admin:password')?.temporary===true;
  function validAccess(token) {
    const pending=store.get(accessKey);
    return typeof token==='string'&&/^[-_\w]{43}$/.test(token)&&pending?.expires>Date.now()&&
      crypto.timingSafeEqual(Buffer.from(pending.digest),Buffer.from(hash(token)));
  }
  function consumeAccess(token) {
    const next=crypto.randomBytes(32).toString('base64url'),now=Date.now();
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!temporary()||!validAccess(token))reject('LINK_INVALID','Abre el enlace privado de acceso vigente.',403);
      store.set(resetKey,{digest:hash(next),created:now,expires:now+15*60000});
      store.set(accessKey,null);
      db.exec('COMMIT');
      return next;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function beginSetup() {
    const to=address();
    if(!validEmail(to))reject('INVALID_EMAIL','Vincula primero el correo de recuperación del jefe.');
    db.exec('BEGIN IMMEDIATE');
    try {
      store.set('admin:email',to);
      store.set('admin:setup-required',true);
      db.prepare("DELETE FROM kv WHERE k IN ('admin:username','admin:password',?,?)").run(resetKey,setupKey);
      clearSessions();
      db.exec('COMMIT');
    } catch(error){db.exec('ROLLBACK');throw error;}
  }
  function issueSetupToken() {
    const token=crypto.randomBytes(32).toString('base64url');
    db.exec('BEGIN IMMEDIATE');
    try {
      if(!setupRequired())reject('SETUP_UNAVAILABLE','El jefe ya está configurado.',409);
      store.set(setupKey,{digest:hash(token),expires:Date.now()+2*3600000});
      db.exec('COMMIT');
      return token;
    } catch(error){db.exec('ROLLBACK');throw error;}
  }
  let hashing=false, delivering=false;
  async function verify(password) {
    if (setupRequired() || typeof password!=='string' || password.length>256 || !password) return false;
    const saved=store.get('admin:password');
    if (!saved) {
      const initial=config().adminPassword;
      return !!initial && crypto.timingSafeEqual(Buffer.from(hash(password)),Buffer.from(hash(initial)));
    }
    if(hashing)reject('BUSY','Espera un momento y vuelve a intentarlo.',429);
    hashing=true;
    try {
      const candidate=await derive(password,saved.salt);
      return store.get('admin:password')?.salt===saved.salt && crypto.timingSafeEqual(candidate,Buffer.from(saved.digest,'hex'));
    } finally {hashing=false;}
  }
  async function mail(action,payload,id) {
    const cfg=config();
    const result=backendCall ? await backendCall(action,payload,id,'workflow') :
      await postCommand(cfg.appsScriptUrl,createCommand(action,payload,id),cfg.hmacKey);
    if(!result.ok || !result.data?.sent)throw Error('MAIL_UNAVAILABLE');
  }
  async function register(payload) {
    const to=email(payload.email);
    if(!validEmail(to))reject('INVALID_EMAIL','Escribe un correo válido.');
    if(!await verify(payload.password))reject('DENIED','Comprueba la contraseña actual.',403);
    store.set('admin:email',to);
    store.set(resetKey,null);
    return {email:to};
  }
  function forgot(payload) {
    const to=email(payload.email);
    const now=Date.now();
    const prior=store.get(resetKey);
    if(!setupRequired() && validEmail(to) && to===address() && (!prior || prior.created+60000<=now)) {
      const token=crypto.randomBytes(32).toString('base64url');
      const digest=hash(token);
      store.set(resetKey,{digest,created:now,expires:now+15*60000});
      mail('mail.reset',{email:to,token,site:config().adminSite},'reset-'+crypto.randomUUID()).then(()=>{
        store.set('admin:last-recovery-delivery',{accepted:true,at:Date.now()});
      }).catch(()=>{
        if(store.get(resetKey)?.digest===digest)store.set(resetKey,null);
        store.set('admin:mail-error',Date.now());
      });
    }
    return {accepted:true};
  }
  async function savePassword(payload, setup) {
    const {token,password}=payload;
    const key=setup?setupKey:resetKey;
    const nextEmail=setup?email(payload.email):'';
    function validate() {
      const pending=store.get(key);
      if(typeof token!=='string'||!/^[-_\w]{43}$/.test(token)||!pending||pending.expires<=Date.now()||pending.setup===true||setupRequired()!==setup||
         !crypto.timingSafeEqual(Buffer.from(pending.digest),Buffer.from(hash(token)))) {
        reject('LINK_INVALID',setup?'El enlace de activación no es válido. Abre el enlace privado vigente.':'Este enlace venció o ya se usó. Solicita uno nuevo.');
      }
    }
    validate();
    if(typeof password!=='string'||password.length<12||password.length>256||!password.trim())
      reject('WEAK_PASSWORD','Elige una contraseña de 12 a 256 caracteres.');
    if(password!==payload.confirm)
      reject('PASSWORD_MISMATCH','Las contraseñas no coinciden.');
    if(setup&&!validEmail(nextEmail))
      reject('INVALID_EMAIL','Escribe un correo válido.');
    if(hashing)reject('BUSY','Espera un momento y vuelve a intentarlo.',429);
    hashing=true;
    try {
      const salt=crypto.randomBytes(24).toString('hex');
      const digest=(await derive(password,salt)).toString('hex');
      db.exec('BEGIN IMMEDIATE');
      try {
        validate();
        store.set('admin:password',{salt,digest});
        store.set(accessKey,null);
        if(setup){
          store.set('admin:email',nextEmail);
          store.set('admin:username',nextEmail);
          store.set('admin:setup-required',false);
        }
        store.set(key,null);
        clearSessions();
        db.exec('COMMIT');
      } catch(error){db.exec('ROLLBACK');throw error;}
    } finally {hashing=false;}
    return {changed:true,username:username()};
  }
  function queue(booking,confirmationId) {
    if(booking.status!=='confirmed')return {queued:false,status:'not_confirmed'};
    db.prepare('INSERT OR IGNORE INTO booking_mail(id,confirmation_id) VALUES(?,?)').run(booking.id,confirmationId||null);
    const row=db.prepare('SELECT sent FROM booking_mail WHERE id=?').get(booking.id);
    return {queued:true,sent:row?.sent===1};
  }
  async function flush() {
    if(delivering)return;
    const row=db.prepare('SELECT id,attempts,confirmation_id FROM booking_mail WHERE sent=0 AND next_run<=? ORDER BY next_run LIMIT 1').get(Date.now());
    if(!row)return;
    delivering=true;
    try {
      await mail('mail.booking',{booking_id:row.id,...(row.confirmation_id?{confirmation_id:row.confirmation_id}:{})},'receipt-'+hash(row.id).slice(0,40));
      db.prepare('UPDATE booking_mail SET sent=1 WHERE id=?').run(row.id);
    } catch {
      db.prepare('UPDATE booking_mail SET attempts=attempts+1,next_run=? WHERE id=?')
        .run(Date.now()+Math.min(3600000,30000*2**row.attempts),row.id);
    } finally {delivering=false;}
  }
  return {
    address,username,setupRequired,beginSetup,issueSetupToken,verify,register,forgot,queue,flush,
    replaceWithTemporaryAccess,temporary,validAccess,consumeAccess,
    setup:payload=>savePassword(payload,true),
    reset:payload=>savePassword(payload,false)
  };
}
module.exports={createAccount};
