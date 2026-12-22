import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {audit} from '../scripts/diary/audit.mjs';
import {cases} from '../scripts/diary/cases.mjs';
import {identifyAndroid} from '../src/api/night-shift.mjs';

test('calendar suite has no duplicate inputs and schedules every index once',()=>{
  assert.equal(new Set(cases.map(c=>JSON.stringify(c))).size,cases.length);
  assert.equal(new Set(cases.map((_,i)=>i*73%cases.length)).size,cases.length);
});
test('duration boundary finishes a pair and fails closed on repeated errors',async t=>{
  const root=await mkdtemp(join(tmpdir(),'cipher-case-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const calls=[];
  let clock=0;
  const options={root,log:()=>{},start:0,now:()=>clock,verify:async (v,i)=>{
    calls.push([v,i]);clock+=8000000;
  }};
  assert.equal(await audit(options),2);
  assert.deepEqual(calls,[['baseline',0],['candidate',0],['baseline',73],['candidate',73]]);
  clock=0;
  let attempts=0;
  await assert.rejects(audit({...options,verify:async()=>{
    clock+=5400000;
    if(++attempts<=3)throw Error('offline');
  }}),/failed cases/);
  assert.equal(attempts,5);
});
import {captureScreen} from '../scripts/diary/screen.mjs';
test('killed UI dump recovers complete output and retries partial frames',async()=>{
  let dumps=0;
  const xml='<hierarchy><node/></hierarchy>';
  const adb=async(_,cmd)=>{
    if(cmd==='uiautomator'){dumps++;throw Object.assign(Error('Killed'),{code:137})}
    if(cmd.startsWith('if test'))return dumps===1?'<hierarchy>':xml;
  };
  assert.equal(await captureScreen(adb,()=>{}),xml);
  assert.equal(dumps,2);
});
test('unrelated Android sources cannot select Diary',async()=>{
  assert.equal((await identifyAndroid({directory:process.cwd(),revision:'HEAD',sourceTechnology:'java',targetTechnology:'kotlin'})).match,false);
});
import {change,loadControl,checkpoint,command} from '../scripts/diary/control.mjs';
import {copyFile,writeFile,readFile,mkdir} from 'node:fs/promises';
import {runProcess} from '../src/runtime/subprocess.mjs';

test('pause excludes idle time, resume retains work and stop is terminal',async t=>{
  const root=await mkdtemp(join(tmpdir(),'diary-pause-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  change(root,()=>null,{activeMs:0,completed:{},status:'Running'});
  let now=0;
  const cp=checkpoint(root,()=>now);
  const work=cp.step('baseline',async()=>{
    now=100;
    command(root,'pause');
    return 'passed';
  });
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(loadControl(root).status,'Paused');
  now=70000;
  command(root,'resume');
  assert.equal(await work,'passed');
  assert.equal(cp.active(),100);
  command(root,'stop');
  await assert.rejects(cp.step('candidate',()=>assert.fail()),/Stopped/);
  assert.equal(loadControl(root).status,'Stopped');
  assert.throws(()=>command(root,'resume'));
});

test('real supervisor replaces a crashed worker and skips checkpointed verification',async t=>{
  const base=await mkdtemp(join(tmpdir(),'diary-supervisor-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const id='diary-20261221000000000';
  const root=join(base,'Cipher',id);
  await mkdir(join(base,'Cipher'));
  for(const file of ['control.mjs','supervise.mjs'])
    await copyFile(join('scripts','diary',file),join(base,file));
  await writeFile(join(base,'run.mjs'),`
    import {checkpoint,change} from './control.mjs';
    import {join} from 'node:path';
    import {appendFileSync} from 'node:fs';
    const root=join(process.env.LOCALAPPDATA,'Cipher',process.argv[4]);
    const {step}=checkpoint(root);
    const s=change(root,s=>{s.attempt++;s.pid=process.pid});
    for(const variant of ['baseline','candidate']){
      await step(variant,async()=>appendFileSync(join(root,'order'),variant+' '));
      if(s.attempt===1)process.exit(86);
    }
    change(root,s=>{s.status='Finished'});
  `);
  await runProcess(process.execPath,[join(base,'supervise.mjs'),'--pilot','-',id],{env:{...process.env,LOCALAPPDATA:base}});
  assert.equal(await readFile(join(root,'order'),'utf8'),'baseline candidate ');
  assert.equal(loadControl(root).attempt,2);
  assert.equal(loadControl(root).status,'Finished');
});
