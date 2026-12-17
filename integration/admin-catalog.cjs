'use strict';

const {randomUUID}=require('node:crypto');

function createAdminCatalog({store,controller}) {
 const key='admin:catalog:v2';
 let snapshot=store.get(key),pending,revision=0;
 function read(force=false){
  if(pending){
   if(snapshot&&!force)return Promise.resolve(snapshot.catalog);
   return pending;
  }
  const age=Date.now()-(snapshot?.at||0);
  if(snapshot&&!force&&age<60000)return Promise.resolve(snapshot.catalog);
  const started=revision;
  pending=controller.api('catalog.admin',{},'catalog-admin-'+randomUUID(),'admin')
   .then(({data})=>{
    if(started===revision)snapshot=store.set(key,{at:Date.now(),catalog:data});
    return snapshot?.catalog||data;
   }).finally(()=>{pending=null;});
  if(snapshot&&!force){void pending.catch(()=>{});return Promise.resolve(snapshot.catalog);}
  return pending;
 }
 async function save({id,entity,record,expected_version,copy_from}){
  if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))
   throw Object.assign(Error('No se pudo identificar este cambio.'),{code:'INVALID_ID',status:400});
  const input={...record};
  if(entity==='policies')input.policy_version='COND-'+id.slice(0,12).toUpperCase();
  const {data}=await controller.api('catalog.manage',{entity,record:input,expected_version,copy_from},'catalog-save-'+id,'admin');
  revision++;
  if(snapshot){
   const update=(item)=>item?.id===data.record?.id?data.record:item;
   const packages=snapshot.catalog.packages.map(item=>({
    trip:update(item.trip),destination:update(item.destination),policy:update(item.policy),
    departures:item.departures.map(departure=>({departure:update(departure.departure),fares:departure.fares.map(update)})),
   }));
   const destinations=snapshot.catalog.destinations.map(update);
   if(data.package&&!packages.some(item=>item.trip.id===data.package.trip.id)){
    packages.push(data.package);
    destinations.push(data.package.destination);
   }
   if(data.departure){
    const plan=packages.find(item=>item.trip.id===data.departure.departure.trip_id);
    if(plan&&!plan.departures.some(item=>item.departure.id===data.departure.departure.id))plan.departures.push(data.departure);
   }
   snapshot=store.set(key,{...snapshot,catalog:{packages,destinations}});
  }
  controller.catalog.invalidate();
  return {change:data,...snapshot?.catalog};
 }
 return {read,save,invalidate(){revision++;if(snapshot)snapshot.at=0;}};
}

module.exports={createAdminCatalog};
