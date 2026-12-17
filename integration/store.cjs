'use strict';
const fs=require('node:fs');const path=require('node:path');const {DatabaseSync}=require('node:sqlite');const crypto=require('node:crypto');
class Store{
 constructor(filename){fs.mkdirSync(path.dirname(filename),{recursive:true});this.db=new DatabaseSync(filename);this.db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,role TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS records(owner TEXT NOT NULL,collection TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(owner,collection,id));
 CREATE TABLE IF NOT EXISTS mutations(id TEXT PRIMARY KEY,owner TEXT NOT NULL,hash TEXT NOT NULL,result TEXT);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,conversation_id TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,ticket TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_run INTEGER NOT NULL DEFAULT 0,error TEXT,result TEXT);
 CREATE INDEX IF NOT EXISTS jobs_pending_idx ON jobs(status,next_run,owner);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL,admin_only INTEGER NOT NULL,type TEXT NOT NULL,data TEXT NOT NULL,dedupe TEXT UNIQUE NOT NULL,at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY,owner TEXT NOT NULL,device_id TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS pushes(k TEXT PRIMARY KEY,at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS push_jobs(k TEXT PRIMARY KEY,data TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_run INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending');
 CREATE TABLE IF NOT EXISTS whatsapp_inbox(event_id TEXT PRIMARY KEY,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_run INTEGER NOT NULL DEFAULT 0,error TEXT,job_id TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS whatsapp_outbox(id TEXT PRIMARY KEY,recipient TEXT NOT NULL,phone_number_id TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_run INTEGER NOT NULL DEFAULT 0,error TEXT,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS chat_sync(id TEXT PRIMARY KEY,owner TEXT NOT NULL,job_id TEXT NOT NULL,next_run INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS knowledge(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS booking_intent_examples(id TEXT PRIMARY KEY,learned_at INTEGER NOT NULL);
 `);this.db.prepare("UPDATE jobs SET status='pending' WHERE status='running'").run();}
 get(k,fallback=null){const r=this.db.prepare('SELECT v FROM kv WHERE k=?').get(k);try{return r?JSON.parse(r.v):fallback;}catch{return fallback;}}
 set(k,v){this.db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v));return v;}
 session(id){return this.db.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').get(id,Date.now());}
 createSession(role='client'){const id=crypto.randomBytes(24).toString('base64url');this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(id,role,Date.now()+30*86400000);return this.session(id);}
 deleteSession(id){this.db.prepare('DELETE FROM sessions WHERE id=?').run(id);}
 record(owner,collection,id){const r=this.db.prepare('SELECT data FROM records WHERE owner=? AND collection=? AND id=?').get(owner,collection,id);return r?JSON.parse(r.data):null;}
 recordAny(collection,id){const r=this.db.prepare('SELECT owner,data FROM records WHERE collection=? AND id=? LIMIT 1').get(collection,id);return r?{owner:r.owner,record:JSON.parse(r.data)}:null;}
 saveRecord(owner,collection,record,version){const v=Number(version||record.serverVersion||1);this.db.prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(owner,collection,id) DO UPDATE SET version=excluded.version,data=excluded.data').run(owner,collection,record.id,v,JSON.stringify({...record,serverVersion:v}));return {...record,serverVersion:v};}
 list(owner,collection,admin=false){const rows=this.db.prepare(admin?'SELECT data FROM records WHERE collection=? ORDER BY rowid DESC LIMIT 500':'SELECT data FROM records WHERE collection=? AND owner=? ORDER BY rowid DESC LIMIT 500').all(...(admin?[collection]:[collection,owner])).map(r=>JSON.parse(r.data));const unique=new Map();for(const r of rows)if(!unique.has(r.id)||Number(unique.get(r.id).serverVersion)<Number(r.serverVersion))unique.set(r.id,r);return [...unique.values()];}
 emit(owner,type,data,dedupe,adminOnly=false){const r=this.db.prepare('INSERT OR IGNORE INTO events(owner,admin_only,type,data,dedupe,at) VALUES(?,?,?,?,?,?)').run(owner,adminOnly?1:0,type,JSON.stringify(data),dedupe,new Date().toISOString());return r.changes>0;}
 events(session,cursor=0){return this.db.prepare('SELECT * FROM events WHERE seq>? AND (owner=? OR (?=1 AND admin_only=1)) ORDER BY seq LIMIT 100').all(cursor,session.id,session.role==='admin'?1:0).map(r=>({...r,data:JSON.parse(r.data)}));}
 cursor(){return Number(this.db.prepare('SELECT MAX(seq) AS n FROM events').get().n||0);}
 mutation(id){return this.db.prepare('SELECT * FROM mutations WHERE id=?').get(id);}
 startMutation(id,owner,hash){this.db.prepare('INSERT OR IGNORE INTO mutations VALUES(?,?,?,NULL)').run(id,owner,hash);}
 finishMutation(id,result){this.db.prepare('UPDATE mutations SET result=? WHERE id=?').run(JSON.stringify(result),id);}
 addJob(id,owner,conversationId,body){const ticket=crypto.randomBytes(32).toString('base64url');this.db.prepare("INSERT OR IGNORE INTO jobs(id,owner,conversation_id,body,status,ticket) VALUES(?,?,?,?,'pending',?)").run(id,owner,conversationId,JSON.stringify(body),ticket);return this.job(id);}
 job(id){const r=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);return r?{...r,body:JSON.parse(r.body),result:r.result?JSON.parse(r.result):null}:null;}
 ticket(ticket){if(typeof ticket!=='string'||ticket.length<32||ticket.length>100)return null;const r=this.db.prepare('SELECT id FROM jobs WHERE ticket=?').get(ticket);return r?this.job(r.id):null;}
 pendingJobs(limit=6,excludedOwners=[]){
  const now=Date.now(),owners=[...new Set((Array.isArray(excludedOwners)?excludedOwners:[]).filter(v=>typeof v==='string'&&v))];
  const exclusion=owners.length?' AND owner NOT IN ('+owners.map(()=>'?').join(',')+')':'';
  const max=Math.max(1,Math.min(12,Math.trunc(Number(limit)||6)));
  const rows=this.db.prepare(`SELECT j.id FROM jobs j JOIN (SELECT owner,MIN(rowid) AS first_rowid FROM jobs WHERE status='pending' AND next_run<=?${exclusion} GROUP BY owner) ready ON ready.first_rowid=j.rowid ORDER BY j.rowid LIMIT ?`).all(now,...owners,max);
  return rows.map(row=>this.job(row.id));
 }
 runJob(id){return this.db.prepare("UPDATE jobs SET status='running',attempts=attempts+1 WHERE id=? AND status='pending'").run(id).changes===1;}
 retryJob(id,error){const job=this.job(id);if(!job)return;const attempts=Number(job.attempts)||1;this.db.prepare("UPDATE jobs SET status='pending',next_run=?,error=? WHERE id=?").run(Date.now()+Math.min(300000,1000*2**Math.min(attempts,8)),String(error).slice(0,300),id);}
 finishJob(id,result){this.db.prepare("UPDATE jobs SET status='completed',result=?,error=NULL WHERE id=?").run(JSON.stringify(result),id);}
 listSubscriptions(){return this.db.prepare("SELECT subscriptions.* FROM subscriptions JOIN sessions ON subscriptions.owner=sessions.id WHERE sessions.role='admin' AND sessions.expires>?").all(Date.now()).map(r=>({...JSON.parse(r.data),owner_id:r.owner}));}
 saveSubscription(v){this.db.prepare('INSERT INTO subscriptions VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET owner=excluded.owner,device_id=excluded.device_id,data=excluded.data').run(v.endpoint,v.owner_id,v.device_id,JSON.stringify(v));}
 removeSubscription(endpoint,owner){if(owner)this.db.prepare('DELETE FROM subscriptions WHERE endpoint=? AND owner=?').run(endpoint,owner);else this.db.prepare('DELETE FROM subscriptions WHERE endpoint=?').run(endpoint);}
 pushWasSent(key){return !!this.db.prepare('SELECT k FROM pushes WHERE k=?').get(key);}
 markPushSent(key){this.db.prepare('INSERT OR IGNORE INTO pushes VALUES(?,?)').run(key,new Date().toISOString());}
 queuePush(detail){const key=detail.change_request?'change:'+detail.change_request.id:detail.request?'request:'+detail.request.id:detail.booking.id+':'+detail.booking.version;this.db.prepare('INSERT OR IGNORE INTO push_jobs(k,data) VALUES(?,?)').run(key,JSON.stringify(detail));}
 pendingPush(){return this.db.prepare("SELECT * FROM push_jobs WHERE status='pending' AND next_run<=? ORDER BY rowid LIMIT 2").all(Date.now()).map(r=>({...r,data:JSON.parse(r.data)}));}
 finishPush(key,failed){if(!failed)this.db.prepare("UPDATE push_jobs SET status='completed' WHERE k=?").run(key);else this.db.prepare("UPDATE push_jobs SET attempts=attempts+1,next_run=?,status=CASE WHEN attempts>=7 THEN 'failed' ELSE 'pending' END WHERE k=?").run(Date.now()+30000,key);}
 enqueueWhatsApp(eventId,payload){return this.db.prepare("INSERT OR IGNORE INTO whatsapp_inbox(event_id,payload,created_at) VALUES(?,?,?)").run(eventId,JSON.stringify(payload),new Date().toISOString()).changes>0;}
 pendingWhatsApp(){return this.db.prepare("SELECT * FROM whatsapp_inbox WHERE status='pending' AND next_run<=? ORDER BY created_at LIMIT 10").all(Date.now()).map(r=>({...r,payload:JSON.parse(r.payload)}));}
 failedWhatsAppInbounds(){return this.db.prepare("SELECT event_id,payload FROM whatsapp_inbox WHERE status='failed'").all().map(r=>({...r,payload:JSON.parse(r.payload)}));}
 retryWhatsApp(eventId,error){this.db.prepare("UPDATE whatsapp_inbox SET status=CASE WHEN attempts>=8 THEN 'failed' ELSE 'pending' END,attempts=attempts+1,next_run=?,error=? WHERE event_id=?").run(Date.now()+Math.min(3600000,2000*2**this.db.prepare('SELECT attempts FROM whatsapp_inbox WHERE event_id=?').get(eventId).attempts),String(error).slice(0,160),eventId);}
 finishWhatsApp(eventId,status='routed',jobId=null){this.db.prepare('UPDATE whatsapp_inbox SET status=?,job_id=?,error=NULL WHERE event_id=?').run(status,jobId,eventId);}
 queueWhatsAppReply(id,recipient,phoneNumberId,body){this.db.prepare("INSERT OR IGNORE INTO whatsapp_outbox(id,recipient,phone_number_id,body,created_at) VALUES(?,?,?,?,?)").run(id,recipient,phoneNumberId,body,new Date().toISOString());}
 pendingWhatsAppReplies(){return this.db.prepare("SELECT * FROM whatsapp_outbox WHERE status='pending' AND next_run<=? ORDER BY created_at LIMIT 10").all(Date.now());}
 completedWhatsAppJobs(){return this.db.prepare("SELECT j.id,j.owner,j.conversation_id,j.body,j.result FROM jobs j WHERE j.status='completed' AND j.body LIKE '%\"channel\":\"whatsapp\"%' AND NOT EXISTS(SELECT 1 FROM whatsapp_outbox w WHERE w.id=j.id)").all().map(r=>({...r,body:JSON.parse(r.body),result:r.result?JSON.parse(r.result):null}));}
 failedWhatsAppJobs(){return this.db.prepare("SELECT j.id,j.body FROM jobs j WHERE j.status='failed' AND j.body LIKE '%\"channel\":\"whatsapp\"%' AND NOT EXISTS(SELECT 1 FROM whatsapp_outbox w WHERE w.id=j.id)").all().map(r=>({...r,body:JSON.parse(r.body)}));}
 finishWhatsAppReply(id){this.db.prepare("UPDATE whatsapp_outbox SET status='sent',error=NULL WHERE id=?").run(id);}
 retryWhatsAppReply(id,error,retryable=true){const row=this.db.prepare('SELECT attempts FROM whatsapp_outbox WHERE id=?').get(id);if(!row)return;this.db.prepare("UPDATE whatsapp_outbox SET status=?,attempts=attempts+1,next_run=?,error=? WHERE id=?").run(retryable&&row.attempts<8?'pending':'failed',Date.now()+Math.min(3600000,2000*2**row.attempts),String(error).slice(0,160),id);}
 claimWhatsAppInbox(eventId){return this.db.prepare("UPDATE whatsapp_inbox SET status='processing' WHERE event_id=? AND status='pending'").run(eventId).changes===1;}
 claimWhatsAppReply(id){return this.db.prepare("UPDATE whatsapp_outbox SET status='sending' WHERE id=? AND status='pending'").run(id).changes===1;}
 recoverWhatsAppQueues(){this.db.prepare("UPDATE whatsapp_inbox SET status='pending' WHERE status='processing'").run();this.db.prepare("UPDATE whatsapp_outbox SET status='pending' WHERE status='sending'").run();}
 close(){this.db.close();}
}
module.exports={Store};
