import { appendFile, rename, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess } from '../src/runtime/subprocess.mjs';

import {loadBatches} from './checks/ankidroid-tests.mjs';
const launcher = fileURLToPath(new URL('./tirion.mjs',import.meta.url));

export function queueRoot(directory,env=process.env){
  const root=resolve(directory);
  const allowedRoots=[env.TEMP,env.LOCALAPPDATA&&join(env.LOCALAPPDATA,'Cipher')]
    .filter(Boolean).map(path=>resolve(path));
  if(!allowedRoots.some(parent=>{
    const rel=relative(parent,root);
    return rel&&rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel);
  }))throw Error('Queue output must be a new folder under the system temp folder or LocalAppData/Cipher.');
  return root;
}

export async function runQueue({root,batches,execute,resume=false,requiredMs=6*60*60*1000,now=Date.now}) {
  if(!resume) await mkdir(root);
  if(!resume && process.env.CIPHER_QUEUE_SELECTION)await writeFile(join(root,'selection.json'),process.env.CIPHER_QUEUE_SELECTION);
  const ledger=join(root,'events.jsonl');
  const prior=resume ? (await readFile(ledger,'utf8')).split('\n').flatMap(line=>{
    try{return [JSON.parse(line)]}catch{return []}
  }) : [];
  const saved=prior[0];
  if(resume){
    if(!saved || prior.some(e=>e.kind==='queue-finished')) throw Error('No interrupted checkpoint');
    requiredMs=saved.requiredMs;
    batches=saved.batches.map(name=>batches.find(b=>b.name===name));
    if(batches.some(b=>!b)) throw Error('Queue definition changed');
    await appendFile(ledger,'\n');
  }
  const start=now(), results=[];
  results.push(...prior.filter(e=>e.kind==='batch-finished'));
  let passedMs=results.at(-1)?.passedMs||0;
  async function event(kind,data={}) {
    const row={time:new Date(now()).toISOString(),kind,...data};
    await appendFile(join(root,'events.jsonl'),JSON.stringify(row)+'\n');
    console.log(row.time,kind,data.name||'');
  }
  await event(resume?'queue-resumed':'queue-start',{pid:process.pid,batches:batches.map(batch=>batch.name),requiredMs});
  for(const batch of batches){
    if(results.some(r=>r.name===batch.name)) continue;
    if (passedMs>=requiredMs) break;
    if (results.length>=3 && results.slice(-3).every(r=>r.status==='blocked')) break;
    const dest=join(root,batch.name);
    let previous;
    if(resume && prior.some(e=>e.kind==='batch-start' && e.name===batch.name)){
      const work=await readFile(join(dest,'work.json'),'utf8').then(JSON.parse).catch(()=>null);
      if(work?.strategy && Number.isFinite(work.workMs)){
        passedMs+=work.workMs;
        const recovered={name:batch.name,status:'passed',...work,elapsedMs:work.workMs,passedMs};
        results.push(recovered);
        await event('batch-finished',recovered);
        continue;
      }
      previous=dest+'.interrupted-'+Date.now();
      await rename(dest,previous).catch(e=>{if(e.code!=='ENOENT')throw e});
    }
    await event('batch-start',{name:batch.name,file:batch.file});
    const started=now();
    let result;
    try {
      const work=await execute(batch,dest,previous);
      result={name:batch.name,status:'passed',strategy:work?.strategy,workMs:work?.workMs};
    } catch(error){
      result={name:batch.name,status:'blocked',message:error.message};
    }
    result.elapsedMs=now()-started;
    if (result.status==='passed') passedMs+=Math.min(result.workMs ?? result.elapsedMs,result.elapsedMs);
    results.push(result);
    await event('batch-finished',{...result,passedMs});
  }
  const activeMs=results.reduce((total,batch)=>total+batch.elapsedMs,0);
  const summary={activeMs,passedMs,elapsedMs:now()-start,requiredMs,metDuration:passedMs>=requiredMs,results};
  await writeFile(join(root,'summary.tmp'),JSON.stringify(summary,null,2)+'\n');
  await rename(join(root,'summary.tmp'),join(root,'summary.json'));
  await event('queue-finished',summary);
  return summary;
}

async function main(){
  const [, , mode, directory]=process.argv;
  if (!['--smoke','--run','--batch','--resume'].includes(mode)||!directory) throw Error('Usage: node scripts/ankidroid-queue.mjs --smoke|--run|--batch NEW_OUTPUT_DIRECTORY [BATCH_NAME]');
  if (!process.env.MIGRATION_EMULATOR) throw Error('Set MIGRATION_EMULATOR to your dedicated x86_64 emulator.');
  const root=queueRoot(directory);
  const all=await loadBatches();
  if(mode==='--resume'){
    const {DatabaseSync}=await import('node:sqlite');
    const lock=new DatabaseSync(join(root,'resume.sqlite'));
    lock.exec('BEGIN IMMEDIATE');
    process.once('exit',()=>lock.close());
    const events=(await readFile(join(root,'events.jsonl'),'utf8')).split('\n').flatMap(line=>{
      try{return [JSON.parse(line)]}catch{return []}
    });
    for(const pid of [events.findLast(e=>e.pid)?.pid,Number(await readFile(join(root,'pilot.pid'),'utf8').catch(()=>0))]){
      if(!pid)continue;
      try{process.kill(pid,0)}catch(e){if(e.code==='ESRCH')continue;throw e}
      throw Error('Queue or pilot still active');
    }
  }
  const batches=mode==='--batch' ? all.filter(b=>b.name===process.argv[4]) : all;
  if(!batches.length) throw Error('Unknown batch name');
  const summary=await runQueue({
    root,resume:mode==='--resume',batches:mode==='--smoke'?batches.slice(0,1):batches,
    async execute(batch,destination,previous){
      const env={...process.env,CIPHER_PREVIOUS_BATCH:previous||'',CIPHER_ANKIDROID_BATCH:batch.name,CIPHER_PILOT_EVENTS:join(root,batch.name+'.stages.jsonl')};
      const log=join(root,batch.name+'.console.log');
      try {
        const {stdout,stderr}=await runProcess(process.execPath,[launcher,'--ankidroid',destination],{
          env,timeout:105*60*1000,maxBuffer:8*1024*1024
        });
        await writeFile(log,stdout+'\n'+stderr);
        const work=JSON.parse(await readFile(join(destination,'work.json'),'utf8'));
        if (batch.kind && ['--run','--resume'].includes(mode)) {
          // Keep source pairs, XML, checkpoints and logs. Drop disposable build trees.
          for (const tree of ['baseline','candidate']) {
            await rm(join(destination,tree),{recursive:true,force:true,maxRetries:3});
          }
        }
        return work;
      }catch(error){
        await writeFile(log,[error.message,error.stdout,error.stderr].filter(Boolean).join('\n'));
        const files = await readdir(destination).catch(()=>[]);
        const attempt = files.filter(file=>/^candidate-\d+\.log$/.test(file)).sort().at(-1);
        const diagnostic = attempt && (await readFile(join(destination,attempt),'utf8'))
          .split(/\r?\n/).find(line=>line.startsWith('e:'));
        if (diagnostic) throw Error(diagnostic);
        if (files.includes('baseline.log') && !files.includes('candidate')) {
          const lines=(await readFile(join(destination,'baseline.log'),'utf8')).split(/\r?\n/);
          const reason=lines.findIndex(line=>line.startsWith('* What went wrong:'));
          if (reason>=0) throw Error(lines.slice(reason+1,reason+5).join(' '));
        }
        const failure = error.stderr?.split(/\r?\n/).find(line=>line.startsWith('Error: '));
        if (failure) throw Error(failure.slice(7));
        throw error;
      }
    },
  });
  if(summary.results.some(r=>r.status==='blocked') || (mode==='--run'&&!summary.metDuration))process.exitCode=1;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
