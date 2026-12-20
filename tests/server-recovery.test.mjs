import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile}from'node:fs/promises';
import {join}from'node:path';
import {tmpdir}from'node:os';
import {execFileSync}from'node:child_process';
import {inspectRepository,planRepository}from'../src/engine/repository.mjs';
import {runMigrationWorkflow}from'../src/workflow/langgraph-workflow.mjs';

test('server recovers an interrupted job and resumes the last LangGraph checkpoint',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'migration-server-'));
 const db=join(directory,'runs.sqlite');
 const repository=join(directory,'source');await (await import('node:fs/promises')).mkdir(repository);
 const appSource=await (await import('node:fs/promises')).readFile(new URL('../fixture/app.mjs',import.meta.url),'utf8');await writeFile(join(repository,'app.mjs'),appSource);
 const git=(...args)=>execFileSync('git',args,{cwd:repository,stdio:'ignore'});git('init','--quiet');git('add','app.mjs');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','fixture');
 const threadId='migration-run-77',checkpointPath=db+'.langgraph.sqlite';
 await assert.rejects(runMigrationWorkflow({runId:77,directory:repository,entry:'app.mjs',revision:'HEAD',selectedFiles:['app.mjs'],useModel:false,scenarios:[]},{threadId,checkpointPath,operations:{inspect:inspectRepository,plan:planRepository,migrate:async()=>{throw Error('simulated server interruption')}}}),/simulated server interruption/);
 const Database=(await import('node:sqlite')).DatabaseSync;
 const store=new Database(db);
 store.exec('CREATE TABLE runs (id INTEGER PRIMARY KEY, record TEXT NOT NULL)');
 store.prepare('INSERT INTO runs(id,record) VALUES (?,?)').run(77,JSON.stringify({id:77,status:'Running',phase:'Migrating',directory:repository,entry:'app.mjs',revision:'HEAD',selectedFiles:['app.mjs'],useModel:false,scenarios:[],workflowThreadId:threadId,logs:[]}));
 store.close();
 const {spawn}=await import('node:child_process');
 const port=Number(45000+Math.floor(Math.random()*1000));
 const server=spawn(process.execPath,['server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),MIGRATION_DB:db},stdio:'ignore',windowsHide:true});
 t.after(async()=>{if(server.exitCode===null){server.kill();await new Promise(resolve=>server.once('exit',resolve));}await rm(directory,{recursive:true,force:true});});
 let response;
 for(let i=0;i<150;i++){try{response=await fetch('http://127.0.0.1:'+port+'/api/runs');break}catch{await new Promise(r=>setTimeout(r,100))}}
 assert.ok(response,'server should start');
 const runs=await response.json();
 assert.equal(runs[0].status,'Interrupted');
 const resumed=await fetch('http://127.0.0.1:'+port+'/api/runs/77/resume',{method:'POST'});assert.equal(resumed.status,202);assert.equal((await resumed.json()).id,77);
 let terminal;
 for(let i=0;i<150;i++){terminal=await(await fetch('http://127.0.0.1:'+port+'/api/runs/77')).json();if(['Needs verification','Passed','Partial','Failed','Blocked'].includes(terminal.status))break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(terminal.status,'Needs verification');assert.equal(terminal.workflowThreadId,threadId);
 const trace=await(await fetch('http://127.0.0.1:'+port+'/api/runs/77/trace')).json();assert.ok(trace.checkpoints.length>0);assert.ok(trace.omegaCheckpoints.length>0);
 assert.equal((await fetch('http://127.0.0.1:'+port+'/api/runs/77',{method:'DELETE'})).status,200);
});
