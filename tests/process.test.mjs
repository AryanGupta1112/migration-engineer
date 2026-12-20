import {test}from'node:test';
import assert from'node:assert/strict';
import{mkdtemp,rm,access}from'node:fs/promises';
import{join}from'node:path';
import{tmpdir}from'node:os';
import{runProcess}from'../src/runtime/subprocess.mjs';

test('aborting a command terminates its descendant process tree',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'migration-process-')),marker=join(directory,'survived.txt');
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const childScript='setTimeout(()=>require(\"node:fs\").writeFileSync('+JSON.stringify(marker)+',\"alive\"),1200)';
 const parentScript='const {spawn}=require(\"node:child_process\");spawn('+JSON.stringify(process.execPath)+',[\"-e\",'+JSON.stringify(childScript)+'],{stdio:\"ignore\",windowsHide:true});setInterval(()=>{},1000)';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(new Error('test cancellation')),100);
 await assert.rejects(runProcess(process.execPath,['-e',parentScript],{timeout:5000,signal:controller.signal}),error=>error.code==='ABORT_ERR');
 clearTimeout(timer);await new Promise(resolve=>setTimeout(resolve,1500));
 await assert.rejects(access(marker));
});

test('subprocess output redacts environment secrets',async()=>{
 const key='MIGRATION_TEST_SECRET',old=process.env[key];process.env[key]='migration-test-secret-value';
 try{const result=await runProcess(process.execPath,['-e','console.log('+JSON.stringify(process.env[key])+')']);assert.equal(result.stdout.trim(),'[REDACTED]');}
 finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
});
