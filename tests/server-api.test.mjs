import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';

test('local API streams a repository run and serves output and candidate archive',async t=>{
 const root=await mkdtemp(join(tmpdir(),'migration-api-'));
 const repo=join(root,'source');await (await import('node:fs/promises')).mkdir(repo);
 const source=await readFile(new URL('../fixture/app.mjs',import.meta.url),'utf8');
 await writeFile(join(repo,'app.mjs'),source);
 const git=(...args)=>execFileSync('git',args,{cwd:repo,stdio:'ignore'});
 git('init','--quiet');git('add','app.mjs');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture');
 const port=46000+Math.floor(Math.random()*1000),db=join(root,'runs.sqlite');
 const server=spawn(process.execPath,['server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),MIGRATION_DB:db},stdio:['ignore','ignore','pipe'],windowsHide:true});
 let startupError='';server.stderr.on('data',chunk=>{startupError=(startupError+chunk).slice(-2000)});
 t.after(async()=>{if(server.exitCode===null){server.kill();await new Promise(resolve=>server.once('exit',resolve));}await rm(root,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+port;let ready=false;
 const deadline=Date.now()+45000;
 while(Date.now()<deadline&&server.exitCode===null){try{ready=(await fetch(base+'/api/runs',{signal:AbortSignal.timeout(1000)})).ok;if(ready)break}catch{}await new Promise(r=>setTimeout(r,100))}
 assert.ok(ready,'API server should start. '+startupError);
 const catalogResponse=await fetch(base+'/api/migrations/catalog');assert.equal(catalogResponse.status,200);const catalog=await catalogResponse.json();assert.equal(catalog.availableAdapters[0].id,'express->fastify');
 const settingsResponse=await fetch(base+'/api/settings');assert.equal(settingsResponse.status,200);const settings=await settingsResponse.json();
 const savedSettings=await fetch(base+'/api/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(settings)});assert.equal(savedSettings.status,200);
 const rejectedSettings=await fetch(base+'/api/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({...settings,ollamaEndpoint:'https://example.com'})});assert.equal(rejectedSettings.status,400);
 const planResponse=await fetch(base+'/api/plan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:repo,entry:'app.mjs',revision:'HEAD'})});
 assert.equal(planResponse.status,200);const plan=await planResponse.json();assert.deepEqual(plan.selectedFiles,['app.mjs']);assert.equal(plan.files[0].state,'Supported');
 const unsupportedPair=await fetch(base+'/api/plan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:repo,entry:'app.mjs',sourceTechnology:'django',targetTechnology:'fastify'})});assert.equal(unsupportedPair.status,422);
 const created=await fetch(base+'/api/runs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:repo,entry:'app.mjs',revision:'HEAD',useModel:false,scenarios:[]})});
 assert.equal(created.status,202);const {id}=await created.json();
 const pauseResponse=await fetch(base+'/api/runs/'+id+'/pause',{method:'POST'});assert.equal(pauseResponse.status,200);
 let paused;for(let i=0;i<300;i++){paused=await(await fetch(base+'/api/runs/'+id)).json();if(paused.status==='Paused')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(paused.status,'Paused');const resumedActive=await fetch(base+'/api/runs/'+id+'/resume',{method:'POST'});assert.equal(resumedActive.status,200);
 const events=await fetch(base+'/api/runs/'+id+'/events');assert.equal(events.status,200);
 const reader=events.body.getReader();let buffer='',lastEventId=0,terminal;
 for(let i=0;i<40&&!terminal;i++){
  const {value,done}=await reader.read();if(done)break;buffer+=new TextDecoder().decode(value);
  const blocks=buffer.split(/\r?\n\r?\n/);buffer=blocks.pop()||'';
  for(const block of blocks){const eventId=Number(/^id: (\d+)/m.exec(block)?.[1]||0);lastEventId=Math.max(lastEventId,eventId);const data=/^data: (.+)$/m.exec(block)?.[1];if(data){const snapshot=JSON.parse(data);if(['Passed','Failed','Partial','Blocked','Needs verification'].includes(snapshot.status))terminal=snapshot;}}
 }
  await reader.cancel();
 assert.ok(terminal,'SSE should deliver a terminal run snapshot');assert.ok(lastEventId>0,'SSE events should carry monotonic IDs');assert.equal(terminal.workflow.omega.status,'succeeded','Omega should execute and checkpoint the job');
 const traceResponse=await fetch(base+'/api/runs/'+id+'/trace');assert.equal(traceResponse.status,200);const trace=await traceResponse.json();assert.ok(trace.checkpoints.length>0,'LangGraph stage checkpoints should be available');assert.ok(trace.omegaCheckpoints.length>0,'Omega durable checkpoints should be available');
 const output=await fetch(base+'/api/runs/'+id+'/output');assert.equal(output.status,200);assert.match(await output.text(),/fastify/);
 const archive=await fetch(base+'/api/runs/'+id+'/archive');assert.equal(archive.status,200);assert.ok((await archive.arrayBuffer()).byteLength>100);
 const second=await fetch(base+'/api/runs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:repo,entry:'app.mjs',revision:'HEAD',useModel:false,scenarios:[]})});assert.equal(second.status,202);const cancelled=await second.json();
 await fetch(base+'/api/runs/'+cancelled.id+'/cancel',{method:'POST'});let stopped;
 for(let i=0;i<80;i++){stopped=await(await fetch(base+'/api/runs/'+cancelled.id)).json();if(stopped.status==='Cancelled')break;await new Promise(r=>setTimeout(r,50));}
 assert.equal(stopped.status,'Cancelled');
 const resumedResponse=await fetch(base+'/api/runs/'+cancelled.id+'/resume',{method:'POST'});assert.equal(resumedResponse.status,202);const resumed=await resumedResponse.json();let resumedRun;
 for(let i=0;i<120;i++){resumedRun=await(await fetch(base+'/api/runs/'+resumed.id)).json();if(['Needs verification','Passed','Partial','Failed','Blocked'].includes(resumedRun.status))break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(resumedRun.status,'Needs verification');
 await fetch(base+'/api/runs/'+resumed.id,{method:'DELETE'});await fetch(base+'/api/runs/'+cancelled.id,{method:'DELETE'});
 const cleared=await fetch(base+'/api/runs/'+id,{method:'DELETE'});assert.equal(cleared.status,200);
 assert.equal((await fetch(base+'/api/runs/'+id)).status,404);
});
