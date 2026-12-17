/* Generates a static SDK graph; runtime code lives inside Code nodes only. */
const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..');
const localEnv=(()=>{try{return Object.fromEntries(fs.readFileSync(path.join(root,'.env'),'utf8').split(/\r?\n/).filter(s=>/^\s*[A-Z][A-Z0-9_]*\s*=/.test(s)).map(s=>{const i=s.indexOf('=');return[s.slice(0,i).trim(),s.slice(i+1).trim().replace(/^(['"])(.*)\1$/,'$2')];}));}catch{return {};}})();
const gatewayInternalUrl=String(process.env.TT_GATEWAY_INTERNAL_URL||localEnv.TT_GATEWAY_INTERNAL_URL||'http://127.0.0.1:4173').replace(/\/+$/,'');
const schema=JSON.parse(fs.readFileSync(path.join(root,'agent/behavior-contract.json'),'utf8'));
const languageSource=fs.readFileSync(path.join(root,'agent/customer-language.cjs'),'utf8');
const policySource=fs.readFileSync(path.join(root,'agent/policy.cjs'),'utf8').replace(/const schema = require\('\.\/behavior-contract\.json'\);/,`const schema = ${JSON.stringify(schema)};`).replace(/const \{acceptanceIntent\} = require\('\.\/customer-language\.cjs'\);/,`const {acceptanceIntent}=(()=>{const module={exports:{}};${languageSource}\nreturn module.exports;})();`);
if(/require\(/.test(policySource))throw new Error('Unexpected external dependency in workflow guard.');
const adapterSource=fs.readFileSync(path.join(root,'agent/model-adapter.cjs'),'utf8').replace(/const \{parseDecision,emptySlots\}=require\('\.\/policy\.cjs'\);/, 'const {parseDecision,emptySlots}=policy;');
const parse=`const policy=(()=>{const module={exports:{}};${policySource}\nreturn module.exports;})();
const adapter=(()=>{const module={exports:{}};${adapterSource}\nreturn module.exports;})();
const context=$('Verificar ticket y cargar contexto').first().json;
const content=$json.choices?.[0]?.message?.content;
const parsed=context.exploration===true?policy.parseDecision({schema_version:'tt-agent-v1',section:context.section,intent:'search',confidence:0.85,next_step:'ask',slots:policy.emptySlots(),missing_fields:[],acceptance_candidate:'none',reply:typeof content==='string'?content:''},context.section):adapter.parseModelDecision(typeof content==='string'?content:'',context.section);
if(context.exploration===true&&(!content||!String(content).trim())){parsed.ok=false;parsed.errors=['response:empty'];}
if(parsed.ok&&context.context_version!==2){delete parsed.value.interpretation_review;delete parsed.value.slots.children_count;}
return [{json:{planner:parsed.ok?parsed.value:null,valid:parsed.ok,model:$json.model||null,validation_errors:parsed.ok?[]:parsed.errors}}];`;
const definitions=[];
const q=JSON.stringify;
function add(variable,factory,type,version,name,params,extra={},output={}){
 const config=q({name,parameters:params,...extra}).replace(/"@@EXPR:(.*?)@@"/g,(all,encoded)=>`expr(${q(JSON.parse('"'+encoded+'"'))})`);
 definitions.push(`const ${variable}=${factory}({type:${q(type)},version:${version},config:${config},output:${q([output])}});`);
}
const ex=s=>'@@EXPR:'+s+'@@';
const condition=expression=>({conditions:{options:{caseSensitive:true,leftValue:'',typeValidation:'strict'},conditions:[{leftValue:ex(expression),rightValue:true,operator:{type:'boolean',operation:'true',singleValue:true}}],combinator:'and'},options:{}});
add('entry','trigger','n8n-nodes-base.webhook',2.2,'Entrada web Turismo Tropical',{httpMethod:'POST',path:'turismo-tropical-agent-v1',authentication:'none',responseMode:'responseNode',options:{}},{},{body:{ticket:'test-ticket'}});
add('normalize','node','n8n-nodes-base.set',3.5,'Normalizar ticket del gateway',{mode:'manual',assignments:{assignments:[{id:'ticket',name:'ticket',value:ex('{{ $json.body?.ticket ?? $json.ticket ?? "" }}'),type:'string'}]},options:{}},{},{ticket:'test-ticket'});
add('prepare','node','n8n-nodes-base.httpRequest',4.5,'Verificar ticket y cargar contexto',{method:'POST',url:`${gatewayInternalUrl}/internal/agent/prepare`,sendBody:true,specifyBody:'json',jsonBody:ex('{{ JSON.stringify({ticket:$json.ticket}) }}'),options:{timeout:12000}},{onError:'continueRegularOutput'},{ok:true,requires_model:true,section:'national',body:{},fallback_body:{}});
add('authorized','ifElse','n8n-nodes-base.if',2.4,'Contexto autorizado',condition('{{ $json.ok === true }}'),{},{ok:true});
add('needsModel','ifElse','n8n-nodes-base.if',2.4,'Necesita interpretacion del modelo',condition('{{ $json.requires_model === true }}'),{},{requires_model:true});
const credential={openAiApi:{name:'OpenAI account'}};
add('primary','node','n8n-nodes-base.httpRequest',4.5,'GPT-4o mini - Clasificar y redactar',{method:'POST',url:'https://api.openai.com/v1/chat/completions',authentication:'predefinedCredentialType',nodeCredentialType:'openAiApi',sendBody:true,specifyBody:'json',jsonBody:ex('{{ JSON.stringify($("Verificar ticket y cargar contexto").first().json.body) }}'),options:{timeout:14000}},{credentials:credential,onError:'continueRegularOutput'},{choices:[{message:{content:'{}'}}]});
add('parsePrimary','node','n8n-nodes-base.code',2,'Validar contrato independiente del modelo',{mode:'runOnceForAllItems',language:'javaScript',jsCode:parse},{},{valid:false,planner:null});
add('validPrimary','ifElse','n8n-nodes-base.if',2.4,'Salida primaria utilizable',condition('{{ $json.valid === true }}'),{},{valid:true});
add('deterministic','node','n8n-nodes-base.set',3.5,'Conservar decision determinista',{mode:'raw',jsonOutput:'{"planner":null,"deterministic":true}',options:{}},{},{planner:null,deterministic:true});
add('apply','node','n8n-nodes-base.httpRequest',4.5,'Aplicar reglas y registrar con Apps Script',{method:'POST',url:`${gatewayInternalUrl}/internal/agent/complete`,sendBody:true,specifyBody:'json',jsonBody:ex('{{ JSON.stringify({ticket:$("Normalizar ticket del gateway").first().json.ticket,planner:$json.planner ?? null,model:$json.model ?? null}) }}'),options:{timeout:90000}},{onError:'continueRegularOutput'},{ok:true,data:{committed:true}});
add('reply','node','n8n-nodes-base.respondToWebhook',1.5,'Responder al gateway',{respondWith:'json',responseBody:ex('{{ $json }}'),options:{responseCode:200}},{},{ok:true});
add('reject','node','n8n-nodes-base.respondToWebhook',1.5,'Rechazar ticket sin exponer datos',{respondWith:'json',responseBody:'{"ok":false,"error":{"code":"UNAUTHORIZED","message":"Ticket no valido o vencido.","retryable":false}}',options:{responseCode:401}},{},{ok:false});
add("voiceEntry","trigger","n8n-nodes-base.webhook",2.2,"Entrada de voz",{"httpMethod":"POST","path":"turismo-tropical-voz-v1","responseMode":"lastNode","options":{}},{});
add("voiceFile","node","n8n-nodes-base.httpRequest",4.5,"Recuperar audio autorizado",{"method":"POST","url":`${gatewayInternalUrl}/internal/voice/file`,"sendBody":true,"specifyBody":"json","jsonBody":ex("{{ JSON.stringify({ticket:$json.body.ticket}) }}"),"options":{"response":{"response":{"responseFormat":"file","outputPropertyName":"data"}}}},{});
add("transcribe","node","n8n-nodes-base.httpRequest",4.5,"Transcribir mensaje de voz",{"method":"POST","url":"https://api.openai.com/v1/audio/transcriptions","authentication":"predefinedCredentialType","nodeCredentialType":"openAiApi","sendBody":true,"contentType":"multipart-form-data","bodyParameters":{"parameters":[{"parameterType":"formBinaryData","name":"file","inputDataFieldName":"data"},{"name":"model","value":"gpt-4o-mini-transcribe"},{"name":"language","value":"es"}]},"options":{"timeout":35000}},{credentials:credential});
const noteText=`## Turismo Tropical · Agente web\n\nUsa OpenAI GPT-4o mini con la credencial configurada en n8n. Una respuesta invalida activa el respaldo determinista del gateway, sin una segunda llamada de modelo.\n\n1. El navegador nunca recibe claves Apps Script.\n2. Ticket corto y contexto aislado por seccion.\n3. El modelo propone; el controlador valida y registra.\n4. Reservas, alertas y confeti solo tras confirmacion real.\n5. Base de experiencia revisada; no entrena pesos ni autopublica datos.\n\nGateway privado: ${gatewayInternalUrl}. Configuracion privada y guia en el proyecto Turismo Tropical.`;
const note=`const guide=sticky(${q(noteText)},[],{width:620,height:430});`;
const code=`import {workflow,node,trigger,ifElse,sticky,expr} from '@n8n/workflow-sdk';\n${definitions.join('\n')}\n${note}\nexport default workflow('turismo-tropical-agent-v1','Turismo Tropical - Agente de viajes IA',{settings:{timezone:'America/Bogota',executionTimeout:150,saveDataErrorExecution:'none',saveDataSuccessExecution:'none',saveManualExecutions:false,executionOrder:'v1'}})
.add(entry).to(normalize).to(prepare).to(authorized.onTrue(needsModel.onTrue(primary.to(parsePrimary).to(validPrimary.onTrue(apply).onFalse(deterministic.to(apply)))).onFalse(deterministic.to(apply))).onFalse(reject))
.add(apply).to(reply)
.add(voiceEntry).to(voiceFile).to(transcribe)
.add(guide)
.group('Transcripción de voz',[voiceFile,transcribe],{description:'Recupera el archivo autorizado y transcribe el mensaje en español.'})
.group('Entrada verificada',[normalize,prepare],{description:'Valida un ticket privado, recupera memoria por seccion y prepara contexto anonimo.'})
.group('Atencion y registro comprobado',[needsModel,primary,parsePrimary,validPrimary,deterministic,apply,reply],{description:'OpenAI GPT-4o mini, validacion, respaldo determinista y registro autorizado.'});\n`;
fs.writeFileSync(path.join(__dirname,'turismo-tropical.sdk.js'),code);
const exportPath=path.join(__dirname,'turismo-tropical.workflow.json');
const exported=JSON.parse(fs.readFileSync(exportPath,'utf8'));
for(const item of exported.nodes)if(item.name==='Validar contrato independiente del modelo')item.parameters.jsCode=parse;
fs.writeFileSync(exportPath,JSON.stringify(exported,null,2)+'\n');
console.log('Static workflow SDK generated.');
