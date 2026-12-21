import {registerIntegration} from './src/api/integration.mjs';
import {registerNightShift} from './src/api/night-shift.mjs';
import { registerAndroidRoutes } from './src/runtime/android-emulator.mjs';
import {routes} from './src/shared/routes.mjs';
import {journal} from './src/api/journal.mjs';
import {installChat} from './src/api/agent-chat.mjs';
import Fastify from 'fastify';
import serve from '@fastify/static';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { basename } from 'node:path';
import { createReadStream } from 'node:fs';
import { runMigration } from './src/engine/demo-migration.mjs';
import { planRepository, MAX_SOURCE_FILES } from './src/engine/repository.mjs';
import { clearWorkflowThread, readWorkflowHistory } from './src/workflow/langgraph-workflow.mjs';
import { cleanupAbandonedCandidates, removeCandidateArchive } from './src/runtime/candidate-workspace.mjs';
import { telemetryStatus, shutdownTelemetry } from './src/workflow/telemetry.mjs';
import { getMigrationAdapter, listMigrationAdapters, listTechnologyOptions } from './src/engine/migration-adapters.mjs';

const databasePath = process.env.MIGRATION_DB || fileURLToPath(new URL('./runs.sqlite', import.meta.url));
const checkpointPath = process.env.MIGRATION_CHECKPOINT_DB || databasePath + '.langgraph.sqlite';
const db = new DatabaseSync(databasePath);
db.exec('CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, record TEXT NOT NULL)');
db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const storedSettings=db.prepare('SELECT value FROM app_settings WHERE key=?').get('preferences')?.value;
const settings=storedSettings?JSON.parse(storedSettings):{
  modelProvider:process.env.MIGRATION_MODEL_BASE_URL?'litellm':'ollama',
  ollamaModel:process.env.OLLAMA_MODEL||'qwen2.5-coder:7b',
  ollamaEndpoint:process.env.OLLAMA_BASE_URL||'http://127.0.0.1:11434',
  litellmModel:process.env.MIGRATION_MODEL||'',
  litellmEndpoint:process.env.MIGRATION_MODEL_BASE_URL||'http://127.0.0.1:4000/v1',
  maxRepairAttempts:Number(process.env.MIGRATION_REPAIR_ATTEMPTS||2),
  repairBudgetSeconds:Number(process.env.MIGRATION_REPAIR_BUDGET_SECONDS||120)
};
function safeSettings(){return {...settings,codingAgent:process.env.CIPHER_CODING_AGENT==='tirion'?'tirion':'direct',telemetry:telemetryStatus(),langfuseCredentialsConfigured:Boolean(process.env.LANGFUSE_PUBLIC_KEY&&process.env.LANGFUSE_SECRET_KEY)};}
function loopbackEndpoint(value){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&!url.username&&!url.password&&!url.hash;}catch{return false;}}
if(settings.modelProvider==='ollama'){process.env.OLLAMA_MODEL=settings.ollamaModel;process.env.OLLAMA_BASE_URL=settings.ollamaEndpoint;}
else{process.env.MIGRATION_MODEL=settings.litellmModel;process.env.MIGRATION_MODEL_BASE_URL=settings.litellmEndpoint;}
const app = Fastify({ bodyLimit: 2 * 1024 * 1024 });
await app.register(serve, { root: fileURLToPath(new URL('./dist', import.meta.url)) });
// Serve the dashboard only for known pages. Missing assets and API paths stay 404s.
for (const path of Object.values(routes)) {
  app.get(path, (_, reply) => reply.sendFile('index.html'));
}
app.get('/night-shift',(_,reply)=>reply.redirect('/android-migrations'));
registerIntegration(app);
registerAndroidRoutes(app,registerNightShift(app));
const log=journal(db,app);
installChat(app,db,log,startJob);
const jobs = new Map();
let activeJob = null;
for (const { id, record } of db.prepare('SELECT id,record FROM runs').all()) {
  const job = JSON.parse(record);
  if (job.status === 'Running' || job.status === 'Queued' || job.status === 'Cancelling' || job.status === 'Pausing' || job.status === 'Paused') {
    job.status = 'Interrupted';job.id=id;job.eventId=(job.eventId||0)+1;log(id,'Recovery','Interrupted after restart');
    job.phase = 'Server restarted. Resume this run to continue.';
    job.logs = [...(job.logs || []), { time: Date.now(), text: 'Recovered after server restart.' }];
    db.prepare('UPDATE runs SET record=? WHERE id=?').run(JSON.stringify(job),id);
  }
  jobs.set(id,{...job,id,listeners:new Set()});
}
await cleanupAbandonedCandidates([...jobs.values()].map(job=>job.candidateArchive).filter(Boolean));
function save(job) {
  job.updated = Date.now();
  job.eventId = (job.eventId || 0) + 1;
  const record = { ...job, listeners: undefined };
  delete record.listeners;
  delete record.resumeWaiter;
  delete record.controller;
  if (job.id) {
    const found = db.prepare('SELECT id FROM runs WHERE id = ?').get(job.id);
    if (found) db.prepare('UPDATE runs SET record = ? WHERE id = ?').run(JSON.stringify(record), job.id);
    else db.prepare('INSERT INTO runs(id,record) VALUES (?,?)').run(job.id, JSON.stringify(record));
  } else {
    const inserted = db.prepare('INSERT INTO runs(record) VALUES (?)').run(JSON.stringify(record));
    job.id = Number(inserted.lastInsertRowid);
    db.prepare('UPDATE runs SET record = ? WHERE id = ?').run(JSON.stringify({...record,id:job.id}),job.id);
  }
  log(job.id,'State',job.phase||job.status,{eventId:job.eventId,status:job.status,progress:job.progress,error:job.error});
  const event = JSON.stringify(record);
  for (const listener of job.listeners) { try { listener.write('id: '+job.eventId+'\ndata: '+event+'\n\n'); } catch { job.listeners.delete(listener); } }
}
app.get('/api/health', async () => {
  const gateway=process.env.MIGRATION_MODEL_BASE_URL;
  const model=process.env.MIGRATION_MODEL_BASE_URL?process.env.MIGRATION_MODEL||'local-model':process.env.OLLAMA_MODEL||'qwen2.5-coder:7b';
  try {
    const url=gateway?new URL(gateway.replace(/\/$/,'')+'/models'):new URL('http://127.0.0.1:11434/api/tags');
    const headers={};if(gateway&&process.env.MIGRATION_MODEL_KEY)headers.authorization='Bearer '+process.env.MIGRATION_MODEL_KEY;
    const response=await fetch(url,{headers,signal:AbortSignal.timeout(1500),redirect:'error'});
    if(!response.ok)return {status:'offline',model,engine:gateway?'LiteLLM':'Ollama',message:'Model endpoint returned HTTP '+response.status};
    const data=await response.json();
    const models=gateway?(data.data||[]).map(x=>x.id):(data.models||[]).map(x=>x.name);
    const available=models.some(name=>name===model||name.startsWith(model+':'));
    return {status:available?'ok':'offline',model,engine:gateway?'LiteLLM':'Ollama',message:available?'Model available':'Model is not present on the configured endpoint',telemetry:telemetryStatus()};
  } catch { return {status:'offline',model,engine:gateway?'LiteLLM':'Ollama',message:'Local model endpoint is unavailable',telemetry:telemetryStatus()}; }
});
app.get('/api/migrations/catalog', () => ({ ...listTechnologyOptions(), availableAdapters: listMigrationAdapters() }));
app.get('/api/settings',()=>safeSettings());
app.put('/api/settings',async(req,reply)=>{
  const next=req.body||{};
  const attempts=Number(next.maxRepairAttempts),budget=Number(next.repairBudgetSeconds);
  if(!Number.isInteger(attempts)||attempts<0||attempts>5||!Number.isInteger(budget)||budget<10||budget>600)return reply.code(400).send({message:'Repair attempts must be 0–5 and the time budget 10–600 seconds.'});
  if(!['ollama','litellm'].includes(next.modelProvider))return reply.code(400).send({message:'Choose Ollama or LiteLLM.'});
  const modelName=next.modelProvider==='ollama'?next.ollamaModel:next.litellmModel;
  const endpoint=next.modelProvider==='ollama'?next.ollamaEndpoint:next.litellmEndpoint;
  if(typeof modelName!=='string'||!/[a-z0-9]/i.test(modelName)||modelName.length>120||!/^[\w.:/-]+$/.test(modelName))return reply.code(400).send({message:'Model name contains unsupported characters.'});
  if(typeof endpoint!=='string'||!loopbackEndpoint(endpoint))return reply.code(400).send({message:'Model endpoint must use a loopback HTTP(S) address.'});
  const updated={modelProvider:next.modelProvider,ollamaModel:String(next.ollamaModel||'qwen2.5-coder:7b'),ollamaEndpoint:String(next.ollamaEndpoint||'http://127.0.0.1:11434'),litellmModel:String(next.litellmModel||''),litellmEndpoint:String(next.litellmEndpoint||'http://127.0.0.1:4000/v1'),maxRepairAttempts:attempts,repairBudgetSeconds:budget};
  Object.assign(settings,updated);
  if(settings.modelProvider==='ollama'){process.env.OLLAMA_MODEL=settings.ollamaModel;process.env.OLLAMA_BASE_URL=settings.ollamaEndpoint;delete process.env.MIGRATION_MODEL_BASE_URL;}
  else{process.env.MIGRATION_MODEL=settings.litellmModel;process.env.MIGRATION_MODEL_BASE_URL=settings.litellmEndpoint;}
  db.prepare('INSERT INTO app_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('preferences',JSON.stringify(settings));
  return safeSettings();
});
app.get('/api/runs', () => db.prepare('SELECT id,record FROM runs ORDER BY id DESC LIMIT 50').all().map(({id,record})=>({...JSON.parse(record),id})));
app.get('/api/runs/:id', async (req,reply) => {
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  return row?({...JSON.parse(row.record),id:Number(req.params.id)}):reply.code(404).send({message:'Run not found.'});
});
app.get('/api/runs/:id/trace', async (req,reply) => {
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  if(!row)return reply.code(404).send({message:'Run not found.'});
  const run=JSON.parse(row.record);
  if(!run.workflowThreadId)return reply.code(404).send({message:'This run has no workflow checkpoints.'});
  try{const {readOmegaWorkflowHistory}=await import('./src/workflow/omega-workflow.mjs');return {threadId:run.workflowThreadId,checkpoints:await readWorkflowHistory(run.workflowThreadId,checkpointPath),omegaCheckpoints:await readOmegaWorkflowHistory(run.workflowThreadId,checkpointPath)};}
  catch(error){return reply.code(500).send({message:'Could not read workflow checkpoints: '+error.message});}
});
app.get('/api/runs/:id/events', (req,reply) => {
  const id=Number(req.params.id);
  const job=jobs.get(id);
  if(!job)return reply.code(404).send({message:'Run is not active.'});
  reply.hijack();
  const response=reply.raw;
  response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','connection':'keep-alive','access-control-allow-origin':'*'});
  job.listeners.add(response);
  response.write('id: '+(job.eventId||0)+'\ndata: '+JSON.stringify(job)+'\n\n');
  response.on('close',()=>job.listeners.delete(response));
});
app.get('/api/runs/:id/output', async (req,reply)=>{
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  const run=row&&JSON.parse(row.record);
  if(!run?.output)return reply.code(404).send({message:'No converted file for this run.'});
  return reply.header('Content-Disposition','attachment; filename="'+basename(run.entry||'candidate.mjs')+'"').type('text/plain').send(run.output);
});
app.get('/api/runs/:id/archive', async (req,reply)=>{
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  const run=row&&JSON.parse(row.record);
  if(!run?.candidateArchive)return reply.code(404).send({message:'Candidate archive is unavailable.'});
  return reply.header('Content-Disposition','attachment; filename="migration-candidate.zip"').type('application/zip').send(createReadStream(run.candidateArchive));
});
app.post('/api/runs/:id/cancel', async (req,reply)=>{
  const job=jobs.get(Number(req.params.id));
  if(!job)return reply.code(404).send({message:'Run not found.'});
  job.cancelled=true; job.status='Cancelling';job.controller?.abort(new Error('Run cancelled by user.'));job.resumeWaiter?.(); save(job); return {ok:true};
});
app.post('/api/runs/:id/pause',async(req,reply)=>{
  const job=jobs.get(Number(req.params.id));
  if(!job||activeJob?.id!==job.id)return reply.code(409).send({message:'Only the active run can be paused.'});
  if(job.cancelled)return reply.code(409).send({message:'A stopping run cannot be paused.'});
  job.pauseRequested=true;job.status='Pausing';job.phase='Pause requested; waiting for a safe stage boundary';save(job);return {ok:true};
});
db.exec('CREATE TABLE IF NOT EXISTS revision_sources(run INTEGER PRIMARY KEY,outputs TEXT)');
function restoreEdits(run){
 const row=db.prepare('SELECT outputs FROM revision_sources WHERE run=?').get(run.id);
 return row?{outputs:JSON.parse(row.outputs),parentId:run.parentId}: {};
}
app.post('/api/runs/:id/retry', async (req,reply)=>{
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  if(!row)return reply.code(404).send({message:'Run not found.'});
  const previous=JSON.parse(row.record);
  if(!previous.directory)return reply.code(400).send({message:'Only repository runs can be retried.'});
  return startJob(reply,{...restoreEdits(previous),scope:previous.scope,browserSteps:previous.browserSteps,appRoot:previous.appRoot,expectedText:previous.expectedText,sourceTechnology:previous.sourceTechnology,targetTechnology:previous.targetTechnology,directory:previous.directory,entry:previous.sourceEntry??previous.entry,revision:previous.revision,useModel:previous.useModel,scenarios:previous.scenarios,selectedFiles:previous.selectedFiles});
});
app.post('/api/runs/:id/resume', async (req,reply)=>{
  const active=activeJob?.id===Number(req.params.id)?activeJob:null;
  if(active&&active.pauseRequested){active.pauseRequested=false;active.status='Running';active.phase='Resumed at safe stage boundary';active.resumeWaiter?.();active.resumeWaiter=null;save(active);return {id:active.id,status:active.status};}
  const row=db.prepare('SELECT record FROM runs WHERE id=?').get(Number(req.params.id));
  if(!row)return reply.code(404).send({message:'Run not found.'});
  const previous=JSON.parse(row.record);
  if(!['Interrupted','Paused','Pausing','Failed','Cancelled'].includes(previous.status))return reply.code(409).send({message:'This run is not resumable.'});
  if(!previous.directory)return reply.code(400).send({message:'Only repository runs can be resumed.'});
  const input={...restoreEdits(previous),scope:previous.scope,browserSteps:previous.browserSteps,appRoot:previous.appRoot,expectedText:previous.expectedText,sourceTechnology:previous.sourceTechnology,targetTechnology:previous.targetTechnology,directory:previous.directory,entry:previous.sourceEntry??previous.entry,revision:previous.revision,useModel:previous.useModel,scenarios:previous.scenarios,selectedFiles:previous.selectedFiles};
  if(previous.status==='Interrupted'&&previous.workflowThreadId){
    const existing=jobs.get(Number(req.params.id))||{...previous,id:Number(req.params.id),listeners:new Set()};
    return startJob(reply,input,{existing,resumeGraph:true});
  }
  return startJob(reply,input);
});
app.delete('/api/runs/:id', async (req,reply)=>{
  const id=Number(req.params.id);
  if(activeJob?.id===id)return reply.code(409).send({message:'Stop the active run before clearing it.'});
  const previous=db.prepare('SELECT record FROM runs WHERE id=?').get(id);
  if(previous){const record=JSON.parse(previous.record);if(record.workflowThreadId){const {clearOmegaWorkflowHistory}=await import('./src/workflow/omega-workflow.mjs');clearOmegaWorkflowHistory(record.workflowThreadId,checkpointPath);await clearWorkflowThread(record.workflowThreadId,checkpointPath);}}
  const result=db.prepare('DELETE FROM runs WHERE id=?').run(id);jobs.delete(id);db.prepare('DELETE FROM revision_sources WHERE run=?').run(id);db.prepare('UPDATE proposals SET child=NULL WHERE child=?').run(id);db.prepare('DELETE FROM events WHERE run=?').run(id);
  if(previous){const archive=JSON.parse(previous.record).candidateArchive;const reused=archive&&db.prepare('SELECT 1 FROM runs WHERE record LIKE ? LIMIT 1').get('%'+archive.replaceAll('%','\\%')+'%');if(archive&&!reused)await removeCandidateArchive(archive);}
  return result.changes?{ok:true}:reply.code(404).send({message:'Run not found.'});
});
async function startJob(reply, input, {existing=null,resumeGraph=false}={}) {
  if(activeJob)return reply.code(409).send({message:'Another migration is already running.'});
  const job=existing||{id:null,started:Date.now(),duration:0,progress:0,checks:[],changes:[],logs:[],listeners:new Set()};
  Object.assign(job,{parentId:input.parentId,editId:input.editId,scope:input.scope,browserSteps:input.browserSteps,appRoot:input.appRoot,expectedText:input.expectedText,sourceTechnology:input.sourceTechnology,targetTechnology:input.targetTechnology,sourceEntry:input.entry??'',status:'Queued',phase:resumeGraph?'Resuming saved workflow checkpoint':'Starting',directory:input.directory,entry:input.entry,revision:input.revision,useModel:input.useModel,scenarios:input.scenarios||[],selectedFiles:input.selectedFiles,pauseRequested:false,cancelled:false,controller:new AbortController()});
  if(input.directory)Object.assign(input,{maxRepairAttempts:input.outputs?0:settings.maxRepairAttempts,repairBudgetSeconds:settings.repairBudgetSeconds,runId:job.id});
  async function checkpoint(step){
    if(job.cancelled)throw Error('Run cancelled at a safe stage boundary.');
    if(job.pauseRequested){job.status='Paused';job.phase='Paused before '+step;save(job);await new Promise(resolve=>{job.resumeWaiter=resolve;});if(job.cancelled)throw Error('Run cancelled at a safe stage boundary.');}
    job.status='Running';job.phase=step;job.progress=Math.min(90,job.progress+10);job.logs.push({time:Date.now(),text:step});if(job.logs.length>240)job.logs.shift();save(job);
  }
  checkpoint.report=detail=>log(job.id,detail.command?'Command':detail.method?'Runtime':detail.kind||'Failure',detail.command||detail.method||detail.title||detail.error,detail);
  checkpoint.signal=job.controller.signal;
  checkpoint.onRepairAttempt=async attempt=>{
    const attempts=job.repairAttempts||[];
    const index=attempts.findIndex(item=>item.number===attempt.number);
    if(index<0)attempts.push(attempt);else attempts[index]=attempt;
    log(job.id,'Repair','Attempt '+attempt.number+' · '+attempt.file,attempt);job.repairAttempts=attempts;save(job);
  };
  activeJob=job;
  save(job);
  if(input.outputs)db.prepare('INSERT OR REPLACE INTO revision_sources VALUES(?,?)').run(job.id,JSON.stringify(input.outputs));
  if(input.editId){db.prepare('UPDATE proposals SET child=? WHERE id=?').run(job.id,input.editId);log(input.parentId,'Edit','Created candidate #'+job.id,{proposal:input.editId});}
  log(job.id,'Request',resumeGraph?'Resume':'Start',{...input,outputs:undefined,scenarios:input.scenarios?.map(({method,path})=>({method,path}))});
  if(input.directory&&!job.workflowThreadId)job.workflowThreadId='migration-run-'+job.id;
  save(job);
  jobs.set(job.id,job);
  queueMicrotask(async()=>{
    try {
      if(job.cancelled)throw Error('Run cancelled before execution.');
      job.status='Running';job.phase='Inspecting committed source';job.progress=10;save(job);
      let result;
      if(input.directory){
        const {runOmegaMigrationWorkflow}=await import('./src/workflow/omega-workflow.mjs');
        const state=await runOmegaMigrationWorkflow(input,{threadId:job.workflowThreadId,checkpointPath,onStage:checkpoint,resume:resumeGraph,signal:job.controller.signal});
        result=state.result;
        log(job.id,'Plan',state.plan.commit,state.plan);
        for(const file of result.filePlan||[])log(job.id,'File',file.file,file);
        for(const step of result.build?.steps||[])if(!result.artifacts||step.command.startsWith('Syntax ·'))log(job.id,'Check',step.command,step);
        for(const check of result.checks||[])log(job.id,'Result',check.path,check);
        if(result.candidateArchive)log(job.id,'Archive','Candidate ready',{files:result.artifacts});
        job.workflow={threadId:job.workflowThreadId,omega:state.omega,inspection:state.inspection,plan:state.plan,verification:state.verification,repair:state.repair,finalized:state.finalized};
      }else result=await runMigration();
      if(job.cancelled){job.status='Cancelled';job.phase='Stopped at safe checkpoint';}
      else {Object.assign(job,result);job.status=result.status|| (result.passed?'Passed':'Failed');job.phase=job.status;job.progress=100;}
    } catch(error){job.status=job.cancelled?'Cancelled':'Failed';job.error=error.message;job.phase=job.status;}
    finally {job.duration=Date.now()-job.started;save(job);activeJob=null;}
  });
  return reply.code(202).send({id:job.id,status:job.status});
}
app.post('/api/runs',async(req,reply)=>{
  if(activeJob)return reply.code(409).send({message:'Another migration is already running.'});
  let input={};
  if(req.body&&Object.keys(req.body).length){
    const {directory,scope='',entry='',revision='HEAD',scenarios=[],useModel=true,selectedFiles,sourceTechnology='express',targetTechnology='fastify'}=req.body;
    if(typeof scope!=='string'||scope.length>500||typeof directory!=='string'||typeof entry!=='string'||typeof revision!=='string'||!Array.isArray(scenarios)||scenarios.length>25)
      return reply.code(400).send({message:'Provide a repository folder, entry file, revision, and up to 25 scenarios.'});
    if(typeof sourceTechnology!=='string'||typeof targetTechnology!=='string'||!getMigrationAdapter(sourceTechnology,targetTechnology))
      return reply.code(422).send({message:`No migration adapter is installed for ${sourceTechnology} → ${targetTechnology}.`});
    if(selectedFiles!==undefined&&(!Array.isArray(selectedFiles)||selectedFiles.length>MAX_SOURCE_FILES||selectedFiles.some(file=>typeof file!=='string')))return reply.code(400).send({message:'Plan must contain at most '+MAX_SOURCE_FILES+' file paths.'});
    if(targetTechnology!=='fastify'&&scenarios.length)return reply.code(400).send({message:'HTTP replay requires a server adapter.'});
    const {appRoot='',expectedText=''}=req.body;
    if(typeof appRoot!=='string'||typeof expectedText!=='string'||appRoot.length>500||expectedText.length>500)return reply.code(400).send({message:'Use up to 500 characters per entry or assertion.'});
    const browserSteps=req.body.browserSteps??[];
    if(!Array.isArray(browserSteps)||browserSteps.length>25||browserSteps.some(s=>!s||!['click','fill','expect'].includes(s.action)||typeof s.selector!=='string'||!s.selector.trim()||s.selector.length>300||s.action!=='click'&&(typeof s.value!=='string'||s.value.length>500)))return reply.code(400).send({message:'Use up to 25 browser actions with a selector and a value for fill or expect.'});
    input={scope,browserSteps,appRoot,expectedText,directory,entry,revision,scenarios,useModel,selectedFiles,sourceTechnology,targetTechnology};
  }
  return startJob(reply,input);
});
app.post('/api/plan',async(req,reply)=>{
  const {directory,scope='',entry,revision='HEAD',sourceTechnology='express',targetTechnology='fastify'}=req.body||{};
  if(typeof scope!=='string'||scope.length>500||typeof directory!=='string'||typeof revision!=='string'||(entry!==undefined&&typeof entry!=='string'))return reply.code(400).send({message:'Provide a repository folder, revision, and optional entry file.'});
  if(typeof sourceTechnology!=='string'||typeof targetTechnology!=='string'||!getMigrationAdapter(sourceTechnology,targetTechnology))return reply.code(422).send({message:`No migration adapter is installed for ${sourceTechnology} → ${targetTechnology}.`});
  try{return await getMigrationAdapter(sourceTechnology,targetTechnology).plan({planRepository},{directory,scope,revision,entry,sourceTechnology,targetTechnology});}
  catch(error){return reply.code(400).send({message:error.message});}
});
app.addHook('onClose',async()=>{await shutdownTelemetry();db.close();});
await app.listen({host:'127.0.0.1',port:Number(process.env.PORT||4317)});
console.log('Cipher dashboard at',app.listeningOrigin);
