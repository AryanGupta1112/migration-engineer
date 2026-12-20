#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {resolve} from 'node:path';
import {readFile,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {getMigrationAdapter,listMigrationAdapters} from './src/engine/migration-adapters.mjs';
import * as repository from './src/engine/repository.mjs';
try{
 const {positionals,values}=parseArgs({allowPositionals:true,options:{
   from:{type:'string'},to:{type:'string'},repo:{type:'string'},revision:{type:'string'},entry:{type:'string'},scope:{type:'string'},
   output:{type:'string'},expected:{type:'string'},checks:{type:'string'},'no-model':{type:'boolean'},
   attempts:{type:'string'},budget:{type:'string'},json:{type:'boolean'},human:{type:'boolean'}
 }});
 const [command]=positionals;
 if(command==='ui'||(!command&&process.stdin.isTTY)){
   if(!process.stdin.isTTY)throw Error('The terminal interface requires an interactive terminal.');
   const {terminalUI}=await import('./src/cli/terminal-ui.mjs');
   await terminalUI(listMigrationAdapters());
 }else if(command==='pairs'){
   const pairs=listMigrationAdapters().map(({source,target,maturity})=>({source,target,maturity}));
   if(values.json)console.log(JSON.stringify(pairs));
   else {console.log('Cipher · Migration pairs');console.table(pairs);}
 }
 else if(['plan','run'].includes(command)){
   const adapter=getMigrationAdapter(values.from,values.to);
   if(!adapter)throw Error('Choose a pair from the pairs command.');
   const controller=new AbortController();process.once('SIGINT',()=>controller.abort(Error('Cancelled')));
   if(process.send){
     process.on('message',message=>{if(message==='cancel')controller.abort(Error('Cancelled'))});
     process.channel.unref();
   }
   const checks=values.checks?JSON.parse(await readFile(values.checks,'utf8')):[];
   if(!Array.isArray(checks)||checks.length>25)throw Error('Checks must be an array of up to 25 steps.');
   const attempts=Number(values.attempts??2),budget=Number(values.budget??120);
   if(!Number.isInteger(attempts)||attempts<0||attempts>10||!Number.isInteger(budget)||budget<1||budget>1800)throw Error('Use 0–10 attempts and 1–1800 seconds.');
   const input={directory:resolve(values.repo||'.'),revision:values.revision||'HEAD',entry:values.entry,scope:values.scope,
     sourceTechnology:values.from,targetTechnology:values.to,useModel:!values['no-model'],expectedText:values.expected,
     scenarios:values.to==='fastify'?checks:[],browserSteps:values.to==='fastify'?[]:checks,signal:controller.signal,
     maxRepairAttempts:attempts,repairBudgetSeconds:budget,onProgress:message=>console.error(message),
     report:event=>console.error(values.human?(event.command||event.title||event.error||'')+
       (event.passed===undefined?'':event.passed?' · Passed':' · Failed')+
       (event.error&&event.title?' · '+event.error:'')+
       (event.passed===false&&event.output?'\n'+event.output.slice(-6000):''):JSON.stringify(event))};
   if(command==='plan'){
     const plan=await adapter.plan(repository,input);
     if(values.human)console.table(plan.files.map(({file,state,reason})=>({file,state,reason})));
     else console.log(JSON.stringify(plan,null,2));
   }
   else{
     const result=await adapter.migrate(repository,input);
     const archive=values.output&&result.candidateArchive?resolve(values.output):result.candidateArchive;
     if(values.output&&archive)await copyFile(result.candidateArchive,archive,constants.COPYFILE_EXCL);
     if(values.human){
       console.log('\n'+result.status+(result.error?' · '+result.error:''));
       if(archive)console.log('Candidate ZIP: '+archive);
       for(const check of result.checks||[])console.log((check.passed?'PASS ':'FAIL ')+check.method+' '+check.path+(check.error?' · '+check.error:''));
       for(const failure of result.failures||[])console.log(failure.file+' · '+failure.error);
     }else console.log(JSON.stringify({status:result.status,error:result.error,archive,checks:result.checks,failures:result.failures,steps:result.build?.steps},null,2));
     if(['Failed','Blocked','Partial'].includes(result.status))process.exitCode=1;
   }
 }else console.log('Cipher · Local migration agent\nmigration-engineer ui\nmigration-engineer pairs\nmigration-engineer plan|run --from typescript --to javascript --repo . [--output candidate.zip]');
}catch(error){console.error(error.message);process.exitCode=1}

