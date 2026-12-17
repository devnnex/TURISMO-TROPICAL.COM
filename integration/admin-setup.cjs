'use strict';
// Run on the gateway host with its existing private environment and SQLite volume.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const {createAccount}=require('./account.cjs');

const file=path.resolve(process.argv[2] || '.runtime/turismo.sqlite');
if(!fs.statSync(file).isFile())throw Error('No se encontró la base del gateway.');
const db=new DatabaseSync(file);
try {
  db.exec('PRAGMA busy_timeout=5000');
  const select=db.prepare('SELECT v FROM kv WHERE k=?');
  const write=db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  const store={db,get(key){return JSON.parse(select.get(key)?.v??'null');},set(key,value){write.run(key,JSON.stringify(value));}};
  const account=createAccount({store,config:()=>({adminEmail:process.env.TT_ADMIN_EMAIL})});
  if(!account.setupRequired())account.beginSetup();
  console.log('Creación del jefe habilitada para el correo de recuperación registrado.');
} finally {db.close();}
