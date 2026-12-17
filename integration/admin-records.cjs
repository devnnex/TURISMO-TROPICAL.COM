'use strict';

const contactFields=['name','email','phone','city'];
const stages={Nuevo:'new',Contactado:'contacted',Calificado:'qualified',Cotizado:'quoted',Perdido:'lost'};
const roles={'Asesor de viajes':'advisor',Administrador:'admin',Coordinador:'coordinator'};
const statusMap={'Nueva':'new','En gestión':'in_progress','Confirmada':'booked','Cancelada':'cancelled'};
const pick=(record,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(record,key)).map(key=>[key,record[key]]));
const archiveCollections=['requests','bookings','customers','prospects','conversations','team'];
const hiddenKey=(entity,id)=>'admin:hidden:'+entity+':'+id;
function contactDetails(patch) {
 const fields=pick(patch,contactFields);
 if(fields.phone){
  const normalized=String(fields.phone).replace(/[ ()-]/g,'');
  fields.phone=/^3\d{9}$/.test(normalized)?'+57'+normalized:normalized;
 }
 return fields;
}

function createAdminRecords({store,controller,publish}) {
 const api=(action,payload,id,step)=>controller.api(action,payload,controller.op(id,step),'admin');
 const hidden=(entity,id)=>!!store.get(hiddenKey(entity,id));

 async function archive(intent,requestId) {
  const {collection,id}=intent;
  if(!archiveCollections.includes(collection))return null;
  const payload={entity:collection,id};
  if(Object.hasOwn(intent,'booking_id'))payload.booking_id=intent.booking_id;
  const saved=(await api('records.hide',payload,requestId,'archive')).data;
  const updates=saved.hidden.map(({entity,id:recordId})=>{
   store.set(hiddenKey(entity,recordId),true);
   const current=store.recordAny(entity,recordId);
   const version=entity==='requests'?saved.cancelled?.request_version:entity==='bookings'?saved.cancelled?.version:1;
   return {collection:entity,version:Math.max(current?.record.serverVersion||1,version||1),record:{id:recordId,deleted:true}};
  });
  if(saved.cancelled){
   const current=store.recordAny('bookings',saved.cancelled.booking_id);
   if(current)controller.record(current.owner,'bookings',{...current.record,status:'cancelled',
    cancelled_at:new Date().toISOString(),credit_minor:saved.cancelled.credit_minor},saved.cancelled.version,requestId);
   const linkedRequestId=updates.find(item=>item.collection==='requests')?.record.id;
   const request=linkedRequestId&&store.recordAny('requests',linkedRequestId);
   if(request&&saved.cancelled.request_version)controller.record(request.owner,'requests',{...request.record,status:'Cancelada'},saved.cancelled.request_version,requestId);
   controller.catalog.invalidate();
  }
  const detail={updates};
  if(store.emit('__owners__','update',detail,'admin-hidden:'+requestId,true))publish('__owners__','update',detail);
  return updates;
 }

 async function contact(session,intent,target,requestId) {
  const {collection,id,patch={}}=intent;
  if(!['prospects','customers','team'].includes(collection))return null;
  const current=target?.record, expected=current?{expected_version:Number(current.serverVersion)}:{};
  const fields=contactDetails(patch);
  if(collection==='prospects'&&stages[patch.status]&&current?.status!=='Ganado')fields.status=stages[patch.status];
  const saved=collection==='team'
   ? await api('catalog.upsert',{entity:'team',record:{id,...pick(patch,['name','email','active']),...(roles[patch.role]?{role:roles[patch.role]}:{})},...expected},requestId,'save-team')
   : await api(collection+'.upsert',{id,...fields,...expected},requestId,'save-contact');
  return [controller.record(target?.owner||session.id,collection,{...current,...pick(patch,['name','email','phone','city','status','role','active']),id},
   saved.data.version,requestId)];
 }

 async function request(session,intent,target,requestId) {
  const {id,patch={}}=intent;
  const current=target?.record;
  if(patch.status==='Confirmada'&&current?.status!=='Confirmada')return null;
  const mapped=pick(patch,['destination','origin','notes']);
  if(Object.hasOwn(patch,'date'))mapped.departure_date=patch.date;
  if(Object.hasOwn(patch,'travelers'))mapped.adults=Number(patch.travelers);
  let saved;
  if(current){
   const remote=await controller.read('requests',id,requestId);
   if((remote.booking_id||current.bookingId)&&patch.status==='Cancelada'){
    const bookingId=remote.booking_id||current.bookingId;
    const booking=await controller.read('bookings',bookingId,requestId);
    if(['pending','confirmed'].includes(booking.status)){
     const result=await api('bookings.cancel',{booking_id:bookingId,expected_version:Number(booking.version),reason:'Cancelada desde el panel'},requestId,'cancel');
     const previous=store.recordAny('bookings',bookingId);
     if(previous)controller.record(previous.owner,'bookings',{...previous.record,status:'cancelled',credit_minor:result.data.credit_minor},result.data.version,requestId);
     controller.catalog.invalidate();
    }
   }
   if(remote.booking_id)for(const key of Object.keys(mapped))if(key!=='notes')delete mapped[key];
   const status=statusMap[patch.status];
   saved=await api('requests.upsert',{id,expected_version:Number(remote.version),...mapped,...(status?{status}:{})},requestId,'edit-request');
  }else{
   const prospectId='prospect-admin-'+controller.op(id,'contact').slice(4,36);
   const prospect=await api('prospects.upsert',{id:prospectId,session_id:prospectId,isolate_contact:true,
    section:patch.section||'inspiration',source:'admin',...contactDetails(patch)},requestId,'request-contact');
   saved=await api('requests.upsert',{id,prospect_id:prospect.data.prospect_id,section:patch.section||'inspiration',
    ...mapped,status:statusMap[patch.status]||'new'},requestId,'create-request');
  }
  const visible=pick(patch,['destination','date','origin','notes','travelers','status']);
  store.set('commercial-request:'+id,saved.data.version);
  if(current?.bookingId){delete visible.destination;delete visible.date;delete visible.origin;delete visible.travelers;}
  return [controller.record(target?.owner||session.id,'requests',{...current,...(!current?pick(patch,contactFields.concat('section')):{}),...visible,
   id,createdAt:current?.createdAt||new Date().toISOString(),status:visible.status||current?.status||'Nueva'},saved.data.version,requestId)];
 }
 return {archive,contact,request,hidden};
}
module.exports={createAdminRecords};
