'use strict';

const {randomUUID}=require('node:crypto');
const {normalizeCustomerText:fold}=require('./customer-details.cjs');

const storeKey='commercial-catalog:v1';
const refreshEvery=30000;
const retryAfter=12000;
const inventoryAge=90000;
const catalogAge=300000;
const bogotaDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
const matchesDestination=(offer,target)=>!target||[offer.trip.name,offer.destination_name].some(value=>fold(value||'').includes(target));

function createCatalogCache({store,api,clock=Date.now}) {
 let snapshot=store.get(storeKey),pending,timer,running=false,refreshAgain=false;

 function schedule(delay) {
  if(!running)return;
  clearTimeout(timer);
  timer=setTimeout(()=>void refresh().catch(()=>{}),delay);
  timer.unref();
 }

 async function refresh() {
  if(pending)return pending;
  const started=clock();
  pending=(async()=>{
   const offers=[];
   let cursor=0;
   while(true) {
    const {data}=await api('availability.search',{travelers:1,limit:30,include_full:true,cursor},'catalog-'+randomUUID());
    offers.push(...data.results);
    if(!data.has_more)break;
    if(!Number.isSafeInteger(data.next_cursor)||data.next_cursor<=cursor)throw Error('Invalid catalog cursor');
    cursor=data.next_cursor;
   }
   const current=new Map(snapshot?.offers.map(offer=>[offer.departure.id,offer]));
   snapshot=store.set(storeKey,{at:started,offers:offers.map(offer=>{
    const newer=current.get(offer.departure.id);
    if(!newer)return offer;
    if(Number(newer.departure.version)>Number(offer.departure.version)){
     return {...offer,available:newer.available,inventoryAt:newer.inventoryAt,invalidatedAt:newer.invalidatedAt,
      departure:{...offer.departure,version:newer.departure.version,status:newer.departure.status}};
    }
    if(newer.invalidatedAt>=started)return {...offer,invalidatedAt:newer.invalidatedAt};
    return offer;
   })});
  })();
  let delay=refreshEvery;
  try{await pending;}
  catch(error){delay=retryAfter;throw error;}
  finally{
   pending=null;
   if(refreshAgain){refreshAgain=false;schedule(0);}else schedule(delay);
  }
 }

 function list({section,destination,include_full}) {
  const time=clock();
  if(!snapshot||time-snapshot.at>catalogAge)return null;
  const date=bogotaDay.format(new Date(time)), timestamp=new Date(time).toISOString();
  const target=fold(destination||'');
  return snapshot.offers.filter(offer=>{
   const d=offer.departure;
   return d.departure_date>=date&&(!d.sales_close_at||d.sales_close_at>timestamp)&&
    (include_full||offer.available>0||offer.invalidatedAt)&&(!section||offer.trip.section===section)&&
    matchesDestination(offer,target);
  }).map(offer=>({...offer,fares:offer.fares.filter(fare=>!fare.valid_until||fare.valid_until>timestamp),
   inventory_recent:!offer.invalidatedAt&&time-(offer.inventoryAt??snapshot.at)<=inventoryAge}));
 }

 function updateInventory(id,inventory) {
  if(inventory?.departure_id!==id)inventory=undefined;
  const existing=snapshot?.offers.find(offer=>offer.departure.id===id);
  if(existing){
   const version=Number(existing.departure.version);
   if(inventory&&inventory.version<=version)return;
   const updated=inventory?{...existing,available:inventory.available,inventoryAt:Date.parse(inventory.checked_at),
    invalidatedAt:0,departure:{...existing.departure,version:inventory.version,status:inventory.status}}
    :{...existing,invalidatedAt:clock()};
   snapshot=store.set(storeKey,{...snapshot,offers:snapshot.offers.map(offer=>offer===existing?updated:offer)});
  }
  if(!inventory&&running){
   if(pending)refreshAgain=true;else schedule(0);
  }
 }

 return {
  list,refresh,updateInventory,
  invalidate(){
   if(snapshot)snapshot=store.set(storeKey,{...snapshot,offers:snapshot.offers.map(offer=>({...offer,invalidatedAt:clock()}))});
   if(running){
    if(pending)refreshAgain=true;else schedule(0);
   }
  },
  start(){running=true;schedule(snapshot?Math.max(0,refreshEvery-(clock()-snapshot.at)):0);},
  close(){running=false;clearTimeout(timer);},
 };
}

module.exports={createCatalogCache,matchesDestination};
