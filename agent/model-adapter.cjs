'use strict';
const {parseDecision,emptySlots}=require('./policy.cjs');
function parseModelDecision(raw,section){
 const full=parseDecision(raw,section);if(full.ok)return full;
 let value;try{value=JSON.parse(raw);}catch{return full;}
 const keys=['intent','destination','origin','adults','child_ages','selection_index','reply'];
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||!keys.every(k=>Object.prototype.hasOwnProperty.call(value,k)))return full;
 if(!['search','provide_details','handoff','out_of_scope','payment_claim'].includes(value.intent))return full;
 return parseDecision(JSON.stringify({schema_version:'tt-agent-v1',section,intent:value.intent,confidence:0.85,next_step:value.intent==='handoff'?'handoff':value.intent==='out_of_scope'?'answer':'ask',slots:{...emptySlots(),destination:value.destination,origin:value.origin,adults:value.adults,child_ages:value.child_ages,selection_index:value.selection_index},missing_fields:[],acceptance_candidate:'none',reply:value.reply}),section);
}
module.exports={parseModelDecision};
