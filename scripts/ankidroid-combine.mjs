import {readFile,writeFile,mkdir,rm,glob,copyFile,appendFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {runProcess} from '../src/runtime/subprocess.mjs';
import {adbCommand} from '../src/runtime/android-emulator.mjs';
import {loadBatches} from './checks/ankidroid-tests.mjs';

const [mode,path]=process.argv.slice(2);
if(!path||!['--inspect','--wait','--build','--stage'].includes(mode))throw Error('Use --inspect, --wait or --build followed by the queue directory');
const root=resolve(path),out=root+(mode==='--stage'?'-snapshot':'-combined'),project=join(out,'project');
const revision='b0e6cfe9a4771852b9d763ddf42e53341e02cce3';
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const selection=await json(join(root,'selection.json'));
if(selection.revision!==revision)throw Error('Unexpected baseline revision');
const batches=await loadBatches();
const baseline=selection.directory;
const git=(cwd,...args)=>runProcess('git',args,{cwd,timeout:300000});
const log=async stage=>{
  const line=new Date().toISOString()+' '+stage;
  console.log(line);
  await appendFile(join(out,'integration.log'),line+'\n');
};
const readEvents=async()=> (await readFile(join(root,'events.jsonl'),'utf8')).split('\n').flatMap(line=>{
  try{return [JSON.parse(line)]}catch{return []}
});
function checkXml(xml){
  const count=xml.match(/<testcase\b/g)?.length||0;
  if(!count||/<(?:failure|error|skipped)\b/.test(xml))throw Error('Missing or failing tests');
  return count;
}
async function prepare(result){
  const b=batches.find(x=>x.name===result.name);
  if(!b||!/^\w+[\w/]*\.(java|kt)$/.test(b.file))throw Error('Unknown migration');
  const dir=join(root,b.name);
  const saved=await json(join(dir,'baseline.json'));
  if(saved.commit!==revision||saved.batch!==b.name||saved.serial!=='emulator-5554')throw Error('Baseline mismatch '+b.name);
  const android=b.instrumentation||'com.ichi2.anki.testutil.TestInputMethodControlTest';
  if(saved.test!==android)throw Error('Test mismatch');
  const androidCount=checkXml(await readFile(join(dir,'baseline-android.xml'),'utf8'));
  const contract=b.unitTask===':api:testDebugUnitTest';
  const target=contract?b.file.replace('JavaTest.java','KotlinTest.kt'):b.file.replace(/\.java$/,'.kt');
  const code=await readFile(b.kind?join(dir,'migrated.kt'):join(dir,'candidate',target),'utf8');
  const original=await readFile(join(baseline,b.file),'utf8');
  const normalize=text=>text.replaceAll('\r\n','\n');
  if(!code.trim()||normalize(code)===normalize(original))throw Error('Empty change '+b.name);
  if(b.kind && normalize(await readFile(join(dir,'original.kt'),'utf8'))!==normalize(original))throw Error('Source mismatch '+b.name);
  const units=[];
  if(b.unitTask){
    const count=checkXml(await readFile(join(dir,'baseline-'+b.unitClass+'.xml'),'utf8'));
    units.push([b.unitClass,count]);
    if(contract)units.push([b.unitClass.replace('JavaTest','KotlinTest'),count]);
  }
  const gradle=b.instrumentation?await readFile(join(dir,'candidate','build.gradle.kts'),'utf8'):null;
  return {b,target,code,contract,units,android,androidCount,gradle};
}

async function integrate(){
  let events=await readEvents();
  if(mode==='--stage')await mkdir(out);
  if(mode==='--wait'||mode==='--build'){
    if(mode==='--build'&&!events.some(e=>e.kind==='queue-finished'))throw Error('Queue is unfinished');
    await mkdir(out);
    await log('Waiting for queue completion. No Gradle or emulator access yet.');
    while(!events.some(e=>e.kind==='queue-finished')){
      const done=events.filter(e=>e.kind==='batch-finished');
      const verified=done.at(-1)?.passedMs||0;
      const elapsed=done.reduce((n,r)=>n+r.elapsedMs,0);
      const remaining=events[0].requiredMs-verified;
      const estimate=verified?new Date(Date.parse(done.at(-1).time)+remaining*elapsed/verified).toISOString():null;
      await writeFile(join(out,'progress.json'),JSON.stringify({updated:new Date(),verified,estimatedQueueFinish:estimate,completed:done.length},null,2));
      await sleep(30000);
      events=await readEvents();
    }
  }
  const passed=events.filter(e=>e.kind==='batch-finished'&&e.status==='passed');
  if(!passed.length)throw Error('No passing batches');
  const changes=await Promise.all(passed.map(prepare));
  if(new Set(changes.map(c=>c.target)).size!==changes.length)throw Error('Overlapping files');
  const configs=new Set(changes.map(c=>c.gradle).filter(Boolean));
  if(configs.size>1)throw Error('Conflicting Gradle edits');
  const tests=new Map(),android=new Map();
  for(const c of changes){
    android.set(c.android,c.androidCount);
    if(c.units.length)tests.set(c.b.unitTask,[...(tests.get(c.b.unitTask)||[]),...c.units]);
  }
  const plan={revision,changes:changes.map(c=>c.target),android:[...android],tests:[...tests]};
  if(mode==='--inspect'){console.log(JSON.stringify(plan));return}
  await writeFile(join(out,'plan.json'),JSON.stringify(plan,null,2));
  await log('Combining '+changes.length+' verified changes');
  await git(out,'clone','--no-hardlinks','--no-checkout',baseline,project);
  await git(project,'checkout','--detach',revision);
  for(const c of changes){
    if(c.gradle)await writeFile(join(project,'build.gradle.kts'),c.gradle);
    if(!c.contract&&c.target!==c.b.file)await rm(join(project,c.b.file));
    await writeFile(join(project,c.target),c.code);
    await git(project,'add','--',c.b.file,c.target,'build.gradle.kts');
    await git(project,'-c','user.name=Cipher','-c','user.email=cipher@localhost','commit','-m','Integrate '+c.b.name);
  }
  await git(project,'archive','--format=zip','-o',join(out,'source.zip'),'HEAD');
  if(mode==='--stage')return log('Snapshot only. No build or emulator access.');
  const lease=new DatabaseSync(join(tmpdir(),'cipher-ankidroid-emulator.sqlite'));
  lease.exec('BEGIN IMMEDIATE');
  try{
    const adb=async(...args)=>(await runProcess(adbCommand(),args,{timeout:15000})).stdout;
    const serial='emulator-5554';
    const device=(...args)=>adb('-s',serial,...args);
    const attached=(await adb('devices')).trim().split(/\r?\n/).slice(1);
    if(attached.length!==1||!/^emulator-5554\s+device$/.test(attached[0])||
       (await device('emu','avd','name')).split(/[\r\n]/)[0]!=='MigrationEngineerReview35'||
       (await device('shell','pm','list','packages','com.ichi2.anki')).includes('package:'))throw Error('Dedicated clean AVD unavailable');
    const tasks=[':AnkiDroid:assemblePlayDebug','-PabiFilter=x86_64','--build-cache','--parallel','--max-workers=2','--no-daemon'];
    for(const [task,classes] of tests){
      tasks.push(task);
      for(const [name] of classes)tasks.push('--tests',name);
    }
    tasks.push(':AnkiDroid:connectedPlayDebugAndroidTest','-Pandroid.testInstrumentationRunnerArguments.class='+[...android.keys()].join(','));
    if(tasks.some(t=>!/^[\w:.,=-]+$/.test(t)))throw Error('Invalid test selector');
    await log('Building combined APK and verifying affected classes');
    try{
      const r=await runProcess(process.env.ComSpec||'cmd.exe',['/d','/c','gradlew.bat',...tasks.map(t=>'"'+t+'"')],{cwd:project,windowsVerbatimArguments:true,timeout:5400000,maxBuffer:16777216});
      await writeFile(join(out,'gradle.log'),r.stdout+'\n'+r.stderr);
    }catch(e){
      await writeFile(join(out,'gradle.log'),[e.message,e.stdout,e.stderr].join('\n'));
      throw e;
    }
    const reports=await Array.fromAsync(glob('AnkiDroid/build/outputs/androidTest-results/**/*.xml',{cwd:project}));
    const xml=(await Promise.all(reports.map(f=>readFile(join(project,f),'utf8')))).join('\n');
    checkXml(xml);
    for(const [name,count] of android){
      if(xml.split('classname="'+name+'"').length-1!==count)throw Error('Emulator count mismatch '+name);
    }
    for(const [task,classes] of tests){
      const [,module,variant]=task.split(':');
      for(const [name,count] of classes){
        const unit=await readFile(join(project,module,'build/test-results',variant,'TEST-'+name+'.xml'),'utf8');
        if(checkXml(unit)!==count)throw Error('JVM count mismatch '+name);
      }
    }
    await copyFile(join(project,'AnkiDroid/build/outputs/apk/play/debug/AnkiDroid-play-x86_64-debug.apk'),join(out,'verified.apk'));
    await log('Passed combined verification. Source and APK ready.');
  }finally{lease.close()}
}
integrate().catch(async e=>{
  if(mode!=='--inspect')await log('Stopped: '+e.message).catch(()=>{});
  console.error(e.message);process.exitCode=1;
});
