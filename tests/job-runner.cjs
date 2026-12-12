'use strict';
const assert=require('node:assert/strict');const {runAgentJob}=require('../integration/job-runner.cjs');
(async()=>{
 const alive=setInterval(()=>{},100);
 try{
  let status='running',calls=0,aborted=false;const kv=new Map([['prepared:probe',{exploring:true}]]),store={get:k=>kv.get(k),set:(k,v)=>kv.set(k,v),job:()=>({status})},job={id:'probe',ticket:'test-ticket'},inflight=new Map();
  const controller={complete:async()=>{calls++;status='completed';return {ok:true,data:{committed:true}};}};
  const result=await runAgentJob({job,store,controller,config:()=>({n8nUrl:'test'}),inflight,budgetMs:20,fetchWorkflow:async(url,opts)=>new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>{aborted=true;reject(Error('cancelled'));},{once:true}))});
  assert(result.ok);assert.equal(calls,1);assert(aborted);assert.equal(kv.get('inference:probe').reason,'exploration_time_budget');assert.equal(inflight.size,0);
  console.log('PASS A slow free provider cannot indefinitely block contextual travel assistance; guided completion is committed once');
  status='completed';calls=0;const fast=await runAgentJob({job,store,controller,config:()=>({n8nUrl:'test'}),inflight,budgetMs:20,fetchWorkflow:async()=>({ok:true,json:async()=>({ok:true})})});assert(fast.ok);assert.equal(calls,0);
  console.log('PASS Completed workflow replies do not run the fallback or duplicate assistant messages');
 }finally{clearInterval(alive);}
})().catch(e=>{console.error(e);process.exitCode=1;});
