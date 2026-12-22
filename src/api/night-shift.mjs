import {morning,qualityGate} from './morning.mjs';
import {loadControl,command,change} from '../../scripts/diary/control.mjs';
import {spawn} from 'node:child_process';
import {existsSync,openSync,closeSync} from 'node:fs';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,readdir,mkdir,unlink} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {homedir,tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {adbCommand,listEmulators} from '../runtime/android-emulator.mjs';
import {runProcess} from '../runtime/subprocess.mjs';
import {loadBatches} from '../../scripts/checks/ankidroid-tests.mjs';

const local=process.env.LOCALAPPDATA || homedir();
const folder=join(local,'Cipher');
const diaryRevision='e2c3686bf505ae98ce45222874850869bac40410';
const script=fileURLToPath(new URL('../../scripts/ankidroid-queue.mjs',import.meta.url));
const defaultSource=process.env.CIPHER_ANKIDROID_SOURCE || join(tmpdir(),'cipher-anki-verified-pilot','baseline');
const java=process.env.JAVA_HOME || 'C:/Program Files/Android/Android Studio/jbr';
const pinned='b0e6cfe9a4771852b9d763ddf42e53341e02cce3';
export async function identifyAndroid({directory,revision,sourceTechnology,targetTechnology}={}){
  if(sourceTechnology!=='java'||targetTechnology!=='kotlin')return {match:false};
  if(typeof directory!=='string'||!isAbsolute(directory)||!existsSync(join(directory,'.git'))||
     typeof revision!=='string'||!/^[a-zA-Z0-9_][\w./-]{0,199}$/.test(revision))
    throw Error('Enter a Git repository root and a branch or commit.');
  const git=async ref=>(await runProcess('git',['rev-parse','--verify','--end-of-options',ref+'^{commit}'],
    {cwd:directory,timeout:6000,env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}})).stdout.trim();
  const commit=await git(revision).catch(()=>null);
  if(!commit)throw Error('Cannot resolve this Git revision.');
  if(commit===pinned)return {match:true,commit};
  if(commit===diaryRevision)return {match:true,commit,diary:true};
  const available=await git(pinned).catch(()=>null);
  return {match:false,commit,pinned:available===pinned?pinned:null};
}
const pkg='com.ichi2.anki.debug';
const json=async path=>JSON.parse(await readFile(path,'utf8').catch(()=> 'null'));
const directories=async dir=>(await readdir(dir,{withFileTypes:true}).catch(()=>[]))
  .filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort().reverse();
const rows=async path=>(await readFile(path,'utf8').catch(()=>'')).split('\n').flatMap(line=>{
  try{return [JSON.parse(line)]}catch{return []}
});
function alive(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try {process.kill(pid,0);return true}catch{return false}
}

export async function readShift(dir,batches){
  const events=await rows(join(dir,'events.jsonl'));
  const summary=await json(join(dir,'summary.json'));
  const results=events.filter(e=>e.kind==='batch-finished');
  const last=events.findLast(e=>e.kind==='batch-start');
  const current=batches.find(b=>b.name===last?.name);
  const stages=current ? await rows(join(dir,current.name+'.stages.jsonl')) : [];
  const running=!summary && alive(events.findLast(e=>e.pid)?.pid);
  const passedMs=summary?.passedMs ?? results.at(-1)?.passedMs ?? 0;
  const single=events[0]?.batches?.length===1;
  const status=summary ? single ? summary.results[0]?.status==='passed'?'Check passed':'Check failed' : summary.metDuration ? results.some(r=>r.status==='blocked')?'Needs review':'Completed':'Stopped short'
    :running?'Running':'Interrupted';
  const child=Number(await readFile(join(dir,'pilot.pid'),'utf8').catch(()=>0));
  return {dir,status,single,restarts:events.filter(e=>e.kind==='queue-resumed').length,finishing:!summary&&!running&&alive(child),running,passedMs,results,current,stages:stages.slice(-80),started:events[0]?.time,
    total:events[0]?.batches?.length,requiredMs:summary?.requiredMs || 21600000};
}

// Only use known batches and successful local evidence, never a browser-supplied path.
async function candidate(names,batches,baseFolder=folder){
  for(const name of names){
    const dir=join(baseFolder,name);
    const roots=name.startsWith('verify-four-') ? (await directories(dir)).map(n=>join(dir,n)) : [dir];
    for(const root of roots){
      const summary=await json(join(root,'summary.json'));
      for(const r of (summary?.results||[]).slice().reverse()){
        if(r.status!=='passed'||!batches.some(b=>b.name===r.name))continue;
        const apk=join(root,r.name,'candidate','AnkiDroid/build/outputs/apk/play/debug/AnkiDroid-play-x86_64-debug.apk');
        if(existsSync(apk))return {apk,name:r.name};
      }
    }
  }
}

export function registerNightShift(app,options={}){
  let busy=false,worker;
  const runFolder=options.folder||folder;
  const marker=join(runFolder,'manual-preview.json');
  const manifest=options.batches?Promise.resolve(options.batches):loadBatches();
  const adb=async(serial,...args)=>(await runProcess(adbCommand(),['-s',serial,...args],{timeout:90000})).stdout.trim();
  async function snapshot(){
    const batches=await manifest;
    const folders=await directories(runFolder);
    const names=folders.filter(n=>/^(ankidroid-queue-|verify-four-)[\d-]+$/.test(n));
    const queues=names.filter(n=>n.startsWith('ankidroid-queue-'));
    const latest=queues[0] && await readShift(join(runFolder,queues[0]),batches);
    const preview=await candidate([...queues,...names.filter(n=>n.startsWith('verify-four-'))],batches,runFolder);
    const logs=folders.filter(name=>/^(?:ankidroid-queue|diary)-\d{14,17}$/.test(name));
    const ids=logs.filter(n=>n.startsWith('diary-'));
    const id=ids.find(n=>existsSync(join(runFolder,n,'control.sqlite')))||ids[0];
    const control=id&&loadControl(join(runFolder,id));
    const timeline=id?await rows(join(runFolder,id,'events.jsonl')):[];
    const start=timeline.find(e=>e.stage==='Started');
    const ended=timeline.findLast(e=>['Finished','Failed'].includes(e.stage));
    const live=control?!['Finished','Failed','Stopped'].includes(control.status)&&
      (alive(control.supervisor)||alive(control.pid)||alive(control.devicePid)):!!start&&!ended&&alive(start.pid);
    const diary=start?{id,started:start.time,mode:start.mode,events:timeline.slice(-40),
      comparison:timeline.findLast(e=>e.stage==='Comparison recorded'),
      verified:timeline.some(e=>e.variant==='candidate'&&e.stage==='Settings and About passed'),
      controlled:!!control,activeMs:control?.activeMs,
      status:control?(live||['Finished','Failed','Stopped'].includes(control.status)?control.status:'Interrupted')
        :ended?.stage||(live?'Running':'Interrupted'),ended:ended?.time}:null;
    return {latest,logs,diary,preview,total:batches.length,manual:await json(marker),running:Boolean(worker||live||latest?.running)};
  }
  app.get('/api/night-shift/logs/:id',async(req,reply)=>{
    const {id}=req.params;
    if(!/^(?:ankidroid-queue|diary)-\d{14,17}$/.test(id) || !(await directories(runFolder)).includes(id))
      return reply.code(404).send();
    const dir=join(runFolder,id);
    const events=await rows(join(dir,'events.jsonl'));
    for(const file of await readdir(dir,{withFileTypes:true})){
      if(file.isFile() && file.name.endsWith('.stages.jsonl'))
        for(const row of await rows(join(dir,file.name))) events.push(row);
    }
    const log=events.sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))
      .map(event=>JSON.stringify(event)).join('\n');
    return reply.header('Cache-Control','no-store')
      .header('Content-Disposition','attachment; filename="'+id+'.jsonl"')
      .type('application/x-ndjson').send(log+'\n');
  });
  app.get('/api/diary/:id/:file',async(req,reply)=>{
    const {id,file}=req.params;
    if(!/^diary-\d{17}$/.test(id)||!['Diary-debug.apk','source.zip','comparison.json'].includes(file)
      ||!(await directories(runFolder)).includes(id))return reply.code(404).send();
    const dir=join(runFolder,id);
    const files=await readdir(dir,{withFileTypes:true});
    if(!files.some(f=>f.name===file&&f.isFile()))return reply.code(404).send();
    return reply.header('Content-Disposition','attachment; filename="'+file+'"')
      .type('application/octet-stream').send(createReadStream(join(dir,file)));
  });
  app.get('/api/night-shift/sonar',qualityGate);
  app.get('/api/night-shift/report',async()=>{
    const {latest}=await snapshot();
    return latest ? morning(latest,await manifest) : {details:[]};
  });
  app.get('/api/night-shift',async(_,reply)=>{
    reply.header('Cache-Control','no-store');
    const state=await snapshot();
    return {...state,integrationApi:true,preview:state.preview?.name};
  });
  app.post('/api/night-shift/:action',async(req,reply)=>{
    if(req.headers['x-cipher-shift']!=='1'||req.headers['sec-fetch-site']==='cross-site'||
       !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host||'')||
       (req.headers.origin && req.headers.origin!=='http://'+req.headers.host))
      return reply.code(403).send({message:'Use the local Cipher dashboard.'});
    if(busy)return reply.code(409).send({message:'Device operation in progress.'});
    busy=true;
    try{
      const {action}=req.params;
      if(action==='identify')return await identifyAndroid(req.body);
      const {running,manual,preview,latest,diary}=await snapshot();
      if(['diary-pause','diary-resume','diary-stop'].includes(action)){
        if(!diary?.controlled||req.body.id!==diary.id)throw Error('Refresh the active Diary run');
        const dir=join(runFolder,diary.id);
        if(diary.status!=='Interrupted'){
          return {status:command(dir,action.slice(6)).status};
        }
        if(action==='diary-stop'&&!running){
          change(dir,s=>{s.status='Stopped';return 'User stopped interrupted run'});
          return {status:'Stopped'};
        }
        if(action!=='diary-resume'||running||manual)throw Error('Recovery unavailable');
      }
      if(running||latest?.finishing)throw Error('The queue is using the emulator.');
      const devices=await listEmulators();
      if(devices.length!==1||devices[0].status!=='device')throw Error('Start one dedicated emulator first.');
      const {serial}=devices[0];
      const avd=(await adb(serial,'emu','avd','name')).split(/[\r\n]/)[0];
      if(avd!==(process.env.CIPHER_REVIEW_AVD||'MigrationEngineerReview35'))throw Error('Use the dedicated Cipher review AVD.');
      await mkdir(runFolder,{recursive:true});
      if(action==='diary'||action==='diary-resume'){
        const {selection,confirm}=req.body;
        const recover=action==='diary-resume';
        if(!recover&&(!(await identifyAndroid(selection)).diary||!['pilot','extended'].includes(confirm)))
          throw Error('Select the pinned Diary revision and confirm the verification scope.');
        if(!recover&&diary?.controlled&&diary.status==='Interrupted')throw Error('Resume the interrupted Diary run first.');
        if(manual||serial!=='emulator-5554'||avd!=='MigrationEngineerReview35')
          throw Error('Remove the manual preview and use MigrationEngineerReview35 on emulator-5554.');
        const id=recover?diary.id:'diary-'+new Date().toISOString().replace(/\D/g,'');
        const fd=openSync(join(runFolder,id+'.log'),recover?'a':'wx');
        try{
          const runner=fileURLToPath(new URL('../../scripts/diary/supervise.mjs',import.meta.url));
          const args=recover?['--recover','-',id]:['--'+confirm,selection.directory,id];
          worker=spawn(process.execPath,[runner,...args],
            {detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
          worker.once('exit',()=>{worker=null});
          await new Promise((ok,fail)=>{worker.once('spawn',ok);worker.once('error',err=>{worker=null;fail(err)})});
          worker.unref();
        }finally{closeSync(fd)}
        return {id};
      }
      const packages=await adb(serial,'shell','pm','list','packages','com.ichi2.anki');
      if(action==='remove'){
        if(manual?.serial!==serial||manual?.avd!==avd)throw Error('No Cipher preview on this AVD.');
        if(packages.split(/\s+/).includes('package:'+pkg))await adb(serial,'uninstall',pkg);
        await unlink(marker);
        return {removed:true};
      }
      if(manual||packages.includes('package:com.ichi2.anki'))throw Error('Remove the manual preview or use a clean review AVD first.');
      if(action==='preview'){
        if(!preview)throw Error('No verified APK available.');
        const result=await adb(serial,'install',preview.apk);
        if(!result.includes('Success'))throw Error('APK install failed.');
        await writeFile(marker,JSON.stringify({serial,avd,name:preview.name}));
        const launched=await adb(serial,'shell','monkey','-p',pkg,'-c','android.intent.category.LAUNCHER','1');
        if(!launched.includes('Events injected: 1'))throw Error('App installed. Start AnkiDroid from the phone.');
        return {installed:true};
      }
      const resume=action==='resume';
      if(resume && latest?.status!=='Interrupted')throw Error('No interrupted queue.');
      if(!resume && action!=='check' && (action!=='start'||req.body?.confirm!=='six-hours'))return reply.code(400).send({message:'Confirm the six-hour run.'});
      const selection=resume ? await json(join(latest.dir,'selection.json')) : req.body?.selection;
      if((!resume || selection) && (await identifyAndroid(selection)).commit!==pinned)throw Error('Select the verified AnkiDroid revision and Java to Kotlin.');
      const source=selection?.directory||defaultSource;
      if(!existsSync(join(source,'.git'))||!existsSync(join(java,'bin','java.exe')))throw Error('Check the AnkiDroid baseline and JAVA_HOME.');
      const dir=resume?latest.dir:join(runFolder,'ankidroid-queue-'+new Date().toISOString().replace(/\D/g,''));
      const fd=openSync(dir+'.log',resume?'a':'wx');
      try{
        const args=resume?['--resume',dir]:action==='check'?['--batch',dir,'anr-test-activity']:['--run',dir];
        worker=spawn(process.execPath,[script,...args],{detached:true,windowsHide:true,stdio:['ignore',fd,fd],
          env:{...process.env,JAVA_HOME:java,CIPHER_ANKIDROID_SOURCE:source,CIPHER_QUEUE_SELECTION:selection?JSON.stringify({...selection,revision:pinned}):"",MIGRATION_EMULATOR:serial}});
        worker.once('exit',()=>{worker=null});
        await new Promise((ok,fail)=>{worker.once('spawn',ok);worker.once('error',err=>{worker=null;fail(err)})});
        worker.unref();
      }finally{closeSync(fd)}
      return {dir};
    }catch(error){return reply.code(409).send({message:error.message})}
    finally{busy=false}
  });
  return async()=>Boolean(worker)||(await snapshot()).running;
}
