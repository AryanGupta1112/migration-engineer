import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readShift} from '../src/api/night-shift.mjs';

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
