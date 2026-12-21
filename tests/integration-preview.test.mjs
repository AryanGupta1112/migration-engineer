import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openCombined} from '../src/api/integration.mjs';

test('manual test waits for final verification and launches only the combined APK',async t=>{
  const root=await mkdtemp(join(tmpdir(),'cipher-open-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const id='ankidroid-queue-20261221074516772',dir=join(root,id+'-combined');
  await mkdir(join(root,id));
  await mkdir(join(dir,'project','.git','logs'),{recursive:true});
  await writeFile(join(dir,'project','.git','logs','HEAD'),'entry\tcommit: Integrate example\n');
  await writeFile(join(dir,'verified.apk'),'fixture');
  const calls=[];
  const adb=async(...args)=>{
    calls.push(args);
    if(args[0]==='devices')return 'List of devices attached\nemulator-5554 device';
    if(args[2]==='emu')return 'MigrationEngineerReview35\nOK';
    if(args[2]==='install')return 'Success';
    return args.includes('monkey')?'Events injected: 1':'';
  };
  const open=()=>openCombined(root,id,adb);
  await assert.rejects(open,/not verified/);
  await writeFile(join(dir,'integration.log'),'Combining 1 verified changes\nPassed combined verification. Source and APK ready.');
  await assert.rejects(open,/finish/);
  assert.equal(calls.length,0);
  await writeFile(join(root,id,'summary.json'),'{}');
  await open();
  assert.equal(calls.find(a=>a.includes('install')).at(-1),join(dir,'verified.apk'));
  assert.equal(JSON.parse(await readFile(join(root,'manual-preview.json'))).queue,id);
  await assert.rejects(open,/Remove/);
});
