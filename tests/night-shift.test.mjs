import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readShift,registerNightShift} from '../src/api/night-shift.mjs';
import {isSafeNightShiftId} from '../src/shared/night-shift.mjs';

function routes(){
  const entries=new Map();
  return {entries,get:(path,handler)=>entries.set('GET '+path,handler),post:(path,handler)=>entries.set('POST '+path,handler)};
}
function reply(){
  return {status:200,headers:{},code(value){this.status=value;return this},header(name,value){this.headers[name]=value;return this},
    type(value){this.headers.type=value;return this},send(value){this.body=value;return value}};
}

test('website distinguishes active, interrupted and completed single checks',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'night-view-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const batches=[{name:'one',file:'one.java'}];
  const start={kind:'queue-start',pid:process.pid,batches:['one']};
  const events=async()=>writeFile(join(dir,'events.jsonl'),[start,{kind:'batch-start',name:'one'}].map(x=>JSON.stringify(x)).join('\n'));
  await events();
  await writeFile(join(dir,'one.stages.jsonl'),'{"task":"compile"}\n{"task":');
  const active=await readShift(dir,batches);
  assert.equal(active.running,true);
  assert.equal(active.stages.at(-1).task,'compile');
  start.pid=0;
  await events();
  assert.equal((await readShift(dir,batches)).status,'Interrupted');
  await writeFile(join(dir,'summary.json'),JSON.stringify({passedMs:23,results:[{status:'passed'}]}));
  assert.equal((await readShift(dir,batches)).status,'Check passed');
});

test('dashboard serves bounded run logs, approved Diary artifacts and empty state',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'night-routes-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const id='diary-20261221000000000',dir=join(folder,id);
  await mkdir(dir);
  await writeFile(join(dir,'events.jsonl'),'{"time":"2026-12-21T00:00:00Z","stage":"Started"}\n');
  await writeFile(join(dir,'candidate.stages.jsonl'),'{"time":"2026-12-21T00:00:01Z","task":"compile"}\n');
  await writeFile(join(dir,'comparison.json'),'{}');
  const app=routes();registerNightShift(app,{folder,batches:[{name:'one',file:'one.java'}]});
  const logReply=reply();
  await app.entries.get('GET /api/night-shift/logs/:id')({params:{id}},logReply);
  assert.equal(logReply.status,200);
  assert.match(logReply.body,/"task":"compile"/);
  assert.match(logReply.headers['Content-Disposition'],new RegExp(id));
  const artifactReply=reply();
  const stream=await app.entries.get('GET /api/diary/:id/:file')({params:{id,file:'comparison.json'}},artifactReply);
  let content='';for await(const chunk of stream)content+=chunk;
  assert.equal(content,'{}');
  const missing=reply();
  await app.entries.get('GET /api/diary/:id/:file')({params:{id,file:'secret.txt'}},missing);
  assert.equal(missing.status,404);
  const empty=await app.entries.get('GET /api/night-shift')({},reply());
  assert.equal(empty.diary.status,'Interrupted');
  assert.equal(empty.diary.id,id);
  assert.equal(empty.running,false);
  assert.deepEqual(await app.entries.get('GET /api/night-shift/report')(),{details:[]});
});

test('Dashboard action guard rejects cross site work and unknown migration pairs',async()=>{
  const app=routes();registerNightShift(app,{folder:join(tmpdir(),'night-guard'),batches:[]});
  const handler=app.entries.get('POST /api/night-shift/:action');
  const blocked=reply();
  await handler({headers:{'x-cipher-shift':'0'},params:{action:'start'}},blocked);
  assert.equal(blocked.status,403);
  const identify=await handler({headers:{'x-cipher-shift':'1',host:'localhost:4317',origin:'http://localhost:4317'},
    params:{action:'identify'},body:{sourceTechnology:'typescript',targetTechnology:'kotlin'}},reply());
  assert.equal(identify.match,false);
});

test('log links accept only generated migration identifiers',()=>{
  assert.equal(isSafeNightShiftId('diary-20261221000000000'),true);
  assert.equal(isSafeNightShiftId('ankidroid-queue-20261221000000000'),true);
  assert.equal(isSafeNightShiftId('../secret'),false);
  assert.equal(isSafeNightShiftId(null),false);
});
import {spawnSync} from 'node:child_process';
import {morning,qualityGate} from '../src/api/morning.mjs';
import {runQueue} from '../scripts/ankidroid-queue.mjs';

test('abrupt worker exit resumes the interrupted batch without replaying completed work',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cipher-crash-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=join(dir,'queue');
  const batches=[{name:'one'},{name:'two'}];
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {runQueue} from './scripts/ankidroid-queue.mjs';
    await runQueue({root:process.argv[1],batches:[{name:'one'},{name:'two'}],requiredMs:10000,
      execute:async b=>{if(b.name==='two')process.exit(77);return {strategy:'fixture',workMs:0}}});
  `,root],{windowsHide:true});
  assert.equal(child.status,77);
  const called=[];
  await runQueue({root,batches,resume:true,execute:async b=>{called.push(b.name);return {strategy:'fixture'}}});
  assert.deepEqual(called,['two']);
  const report=await morning(await readShift(root,batches),batches);
  assert.equal(report.restarts,1);
  assert.equal(report.details.length,2);
  assert.equal(report.remaining,0);
});

test('quality gate displays the server result',async t=>{
  const key=process.env.SONAR_PROJECT_KEY;
  t.after(()=>{if(key)process.env.SONAR_PROJECT_KEY=key;else delete process.env.SONAR_PROJECT_KEY});
  process.env.SONAR_PROJECT_KEY='test';
  t.mock.method(globalThis,'fetch',async()=>Response.json({projectStatus:{status:'ERROR'}}));
  assert.equal((await qualityGate()).status,'ERROR');
});
