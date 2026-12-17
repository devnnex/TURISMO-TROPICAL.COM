'use strict';
// Run on the gateway host with its existing private environment and SQLite volume.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const {createAccount}=require('./account.cjs');

const args=process.argv.slice(2);
const file=path.resolve(args.find(arg=>!arg.startsWith('--')) || '.runtime/turismo.sqlite');
const site=process.env.TT_PAGES_ORIGIN
  ? new URL('/TURISMO-TROPICAL.COM/admin.html',process.env.TT_PAGES_ORIGIN)
  : new URL('admin.html',process.env.TT_PUBLIC_ORIGIN||'http://127.0.0.1:4173/');
if(!fs.statSync(file).isFile())throw Error('No se encontró la base del gateway.');
const db=new DatabaseSync(file);
async function main() {
 try {
  db.exec('PRAGMA busy_timeout=5000');
  const select=db.prepare('SELECT v FROM kv WHERE k=?');
  const write=db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  const store={db,get(key){return JSON.parse(select.get(key)?.v??'null');},set(key,value){write.run(key,JSON.stringify(value));}};
  const account=createAccount({store,config:()=>({adminEmail:process.env.TT_ADMIN_EMAIL})});
  if(args.includes('--temporary')){
    const password=fs.readFileSync(0,'utf8').trim();
    if(!password||password.length>256)throw Error('Escribe una contraseña temporal por entrada estándar.');
    site.hash='access='+await account.replaceWithTemporaryAccess(password);
  }else{
    if(args.includes('--replace')&&!account.setupRequired())account.beginSetup();
    site.hash='setup='+account.issueSetupToken();
  }
  console.log(site.href);
 } finally {db.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
