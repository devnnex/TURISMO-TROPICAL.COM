'use strict';
/* Bound exploratory inference independently of provider socket keepalives.
 * Operational/booking steps keep their existing durable transaction flow. */
async function runAgentJob({job,store,controller,config,fetchWorkflow,inflight,budgetMs=18000}){
 if (job.body?.section === 'inspiration') {
  const prepared = store.get('prepared:' + job.id) || await controller.prepare(job);
  if (prepared.requires_model === false && (prepared.exploration || prepared.exploring)) {
   return controller.complete(job, null);
  }
 }
 const abort=new AbortController();let timer;let fallbackUsed=false;
 const request=(async()=>{const response=await fetchWorkflow(config().n8nUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:job.ticket}),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(120000)])});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error?.code||'N8N_EXECUTION');if(store.job(job.id).status!=='completed')throw Error('N8N_NOT_COMMITTED');return result;})();
 const fallback=new Promise((resolve,reject)=>{timer=setTimeout(async()=>{
  const prepared=store.get('prepared:'+job.id);if(!prepared?.exploring||store.job(job.id).status==='completed')return;
  try{
   let task=inflight.get(job.id);if(!task){fallbackUsed=true;store.set('inference:'+job.id,{model:null,valid:false,reason:'exploration_time_budget',at:new Date().toISOString()});task=controller.complete(job,null).finally(()=>inflight.delete(job.id));inflight.set(job.id,task);}
   resolve(await task);
  }catch(error){reject(error);}
 },budgetMs);timer.unref?.();});
 try{return await Promise.race([request,fallback]);}finally{clearTimeout(timer);if(fallbackUsed)abort.abort();}
}
module.exports={runAgentJob};
