import {repairProposal} from './ankidroid-repair.mjs';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {loadBatches, migrateTests, editPlan} from './ankidroid-tests.mjs';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, rm, glob, appendFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {runProcess} from '../../src/runtime/subprocess.mjs';
import {adbCommand, listEmulators} from '../../src/runtime/android-emulator.mjs';
import {validateModule} from '../../src/engine/module-migration.mjs';
import {tirionCompletion} from '../../src/agent/tirion.mjs';
import {runOmegaMigrationWorkflow} from '../../src/workflow/omega-workflow.mjs';

const commit = 'b0e6cfe9a4771852b9d763ddf42e53341e02cce3';
const batches = await loadBatches();
const batch = batches.find(item=>item.name===(process.env.CIPHER_ANKIDROID_BATCH || 'input-method'));
if (!batch) throw Error('Unknown AnkiDroid batch');
const {file,unitTask,unitClass} = batch;
const contract = unitTask === ':api:testDebugUnitTest';
const kotlinClass = contract ? unitClass.replace('JavaTest','KotlinTest') : null;
if (!/^[\w/]+\.(?:java|kt)$/.test(file) || (unitClass && !/^[\w.]+$/.test(unitClass)) ||
    (unitTask && ![':api:testDebugUnitTest',':AnkiDroid:testPlayDebugUnitTest'].includes(unitTask)))
  throw Error('Invalid migration target');
const output = (contract ? file.replace('JavaTest.java','KotlinTest.java') : file).replace(/\.java$/, '.kt');
const extraGuidance = batch.name==='input-method' || batch.name==='anr-test-activity'
  ? ' This component runs in the standalone instrumentation APK process, where Kotlin standard-library classes are unavailable. Use explicit loops, Java and Android APIs. Avoid kotlin.collections, kotlin.jvm internal calls, and Kotlin standard-library helper methods. Preserve Binder permission checks and test behavior.' : '';
const inputMethodContract = batch.name === 'input-method'
  ? ' Import android.os.Bundle. Control must be a nested class extending ContentProvider, declared directly in TestInputMethod and outside its companion object. Its override is call(method: String, arg: String?, extras: Bundle?). Put @JvmStatic runOn in the Control companion, using Callable<Bundle>. Each class may declare only one companion. Keep the signature check before dispatching to the main thread.'
  : '';
const hints = {
  'external-storage-shadow': ' Use @Implements(Environment::class), extend ShadowEnvironment(), and put @JvmStatic @Implementation(methodName = "getExternalStoragePublicDirectory") fun missingDirectory(type: String?): File? = null in a companion object. Output only the shadow class, no test harnesses or unrelated imports.',
  'flashcards-java-contract': ' Name the new class FlashCardsContractKotlinTest. Use DEFAULT_COLUMNS instead of getDefaultColumns() for all six comparisons. Keep DEFAULT_PROJECTION, @Config(sdk = [35]), @RunWith and all six assertArrayEquals calls.',
  'constants-java-contract': ' Name the new class ApiConstantsKotlinTest. Use if (BuildConfig.DEBUG) and retain all three assertEquals calls.',
  'anr-test-activity': ' Use val receiver: ResultReceiver? = intent.getParcelableExtra("ready") and receiver?.send(0, ready). Use window?.decorView?.post { deliberatelyBlockMainThread() }.'
};
const test = batch.instrumentation || 'com.ichi2.anki.testutil.TestInputMethodControlTest';
const root = resolve(process.argv[3] || 'ankidroid-pilot');
async function progress(stage,detail={}) {
  const time=new Date().toISOString();
  console.log(time,stage);
  if(process.env.CIPHER_PILOT_EVENTS)await appendFile(process.env.CIPHER_PILOT_EVENTS,JSON.stringify({time,stage,...detail})+'\n');
}
const baseline = join(root,'baseline');
const candidate = join(root,'candidate');
const serial = process.env.MIGRATION_EMULATOR;
// Gradle targets the single attached emulator. Serialize independent CLI invocations
// as well as queue batches. SQLite releases this lock even on process termination.
if(process.env.CIPHER_PILOT_EVENTS) await writeFile(join(root,'..','pilot.pid'),String(process.pid));
const lease = new DatabaseSync(join(tmpdir(),'cipher-ankidroid-emulator.sqlite'));
lease.exec('PRAGMA busy_timeout=1800000; BEGIN IMMEDIATE');
process.once('exit',()=>lease.close());
const started = performance.now();
const emulators = await listEmulators();
if (!emulators.some(device => device.serial === serial && device.status === 'device')) {
  throw Error('Set MIGRATION_EMULATOR to the serial of a running dedicated AVD.');
}
const adb = args => runProcess(adbCommand(), ['-s', serial, ...args], {timeout:15000});
const {stdout: devices} = await runProcess(adbCommand(), ['devices'], {timeout:5000});
const attached = devices.split(/\r?\n/).filter(line=>/^\S+\s+(?:device|offline|unauthorized)\b/.test(line));
if (attached.length !== 1) throw Error('Disconnect other devices before running Gradle instrumentation.');
const {stdout: packages} = await adb(['shell','pm','list','packages','com.ichi2.anki']);
if (/^package:com\.ichi2\.anki/m.test(packages)) throw Error('Start with an AVD that has no AnkiDroid packages.');
const {stdout: abi} = await adb(['shell','getprop','ro.product.cpu.abi']);
if (abi.trim() !== 'x86_64') throw Error('This pilot requires an x86_64 AVD.');
const git = (cwd,args) => runProcess('git',args,{cwd,timeout:300000});
await mkdir(root);
const repo = process.env.CIPHER_ANKIDROID_SOURCE || 'https://github.com/ankidroid/Anki-Android.git';
await git(root,['init',baseline]);
await git(baseline,['fetch','--depth','1',repo,commit]);
await git(baseline,['checkout','--detach','FETCH_HEAD']);
const original = await readFile(join(baseline,file),'utf8');

const counts = new Map();
async function verify(cwd,label){
  const tasks = [':AnkiDroid:assemblePlayDebug', ':AnkiDroid:connectedPlayDebugAndroidTest',
    '-PabiFilter=x86_64', '-Pandroid.testInstrumentationRunnerArguments.class='+test, '--no-daemon','--max-workers=2'];
  if(unitTask)tasks.push(unitTask,'--tests',unitClass);
  const classes = unitTask ? [unitClass] : [];
  if (contract && cwd === candidate) {
    classes.push(kotlinClass);
    tasks.push('--tests',kotlinClass);
  }
  const windows = process.platform === 'win32';
  // cmd passes equals signs inside quoted arguments through to the batch wrapper.
  const command = windows ? process.env.ComSpec || 'cmd.exe' : './gradlew';
  const args = windows ? ['/d','/c','gradlew.bat',...tasks.map(task=>'"'+task+'"')] : tasks;
  await progress("Gradle verification started",{label,test,unitClass});
  try{
    let partial='';
    const onOutput=(chunk,stream)=>{
      if(stream!=='stdout')return;
      const lines=(partial+chunk.toString()).split(/\r?\n/);
      partial=lines.pop().slice(-1024);
      for (const line of lines) {
        const task=line.match(/^> Task (:[\w:-]+)(?: (FAILED|UP-TO-DATE|FROM-CACHE|SKIPPED|NO-SOURCE))?$/);
        if(task)progress('Gradle task',{label,task:task[1],failed:task[2]==='FAILED',outcome:task[2]}).catch(console.error);
      }
    };
    const result = await runProcess(command,args,{cwd,onOutput,windowsVerbatimArguments:windows,env:{...process.env,ANDROID_SERIAL:serial},timeout:1800000,maxBuffer:8*1024*1024});
    await writeFile(join(root,label+'.log'),result.stdout+'\n'+result.stderr);
    const reports = await Array.fromAsync(glob('AnkiDroid/build/outputs/androidTest-results/**/*.xml',{cwd}));
    const xml = (await Promise.all(reports.map(path=>readFile(join(cwd,path),'utf8')))).join('\n');
    await writeFile(join(root,label+'-android.xml'),xml);
    if (!xml.includes(test) || !/<testcase\b/.test(xml) || /<(?:failure|error|skipped)\b/.test(xml)) {
      throw Error('No passing instrumentation result found for '+test);
    }
    for (const target of classes) {
      const module = unitTask.split(':')[1];
      const reports = await Array.fromAsync(glob(module+'/build/test-results/**/TEST-'+target+'.xml',{cwd}));
      const unitXml = (await Promise.all(reports.map(path=>readFile(join(cwd,path),'utf8')))).join('\n');
      await writeFile(join(root,label+'-'+target+'.xml'),unitXml);
      const count = unitXml.match(/<testcase\b/g)?.length || 0;
      if (cwd === baseline) counts.set(target,count);
      else if (counts.get(target===kotlinClass ? unitClass : target) !== count) throw Error('Test count changed for '+target);
      if (!/<testcase\b/.test(unitXml) || /<(?:failure|error|skipped)\b/.test(unitXml)) {
        throw Error('Missing or failing targeted unit test '+target);
      }
    }
    await progress('Gradle verification passed',{label,test,unitClass});
    return {passed:true,path:test,method:'Android instrumentation'};
  }catch(error){
    if(error.stdout!==undefined || error.stderr!==undefined)await writeFile(join(root,label+'.log'),[error.message,error.stdout,error.stderr].join('\n'));
    throw error;
  }finally{
    for(const pkg of ['com.ichi2.anki.tests','com.ichi2.anki.debug'])await adb(['uninstall',pkg]).catch(()=>{});
  }
}
const previous=process.env.CIPHER_PREVIOUS_BATCH;
const checkpoint=previous && await readFile(join(previous,'baseline.json'),'utf8').then(JSON.parse).catch(()=>null);
const evidence=['baseline.log','baseline-android.xml',...(unitClass?['baseline-'+unitClass+'.xml']:[])];
if(checkpoint?.commit===commit && checkpoint.batch===batch.name && checkpoint.serial===serial && checkpoint.test===test){
  for(const f of evidence)await writeFile(join(root,f),await readFile(join(previous,f)));
  for(const [name,count] of checkpoint.counts)counts.set(name,count);
  await progress('Restored verified baseline',{commit,batch:batch.name});
}else{
  await progress('Building and testing baseline',{commit,batch:batch.name});
  await verify(baseline,'baseline');
}
await writeFile(join(root,'baseline.json'),JSON.stringify({commit,batch:batch.name,serial,test,counts:[...counts]}));
await git(root,['clone','--no-hardlinks',baseline,candidate]);
// The test service runs outside the app process without the Kotlin runtime.
if (batch.name === 'input-method' || batch.name === 'anr-test-activity') {
  const gradle = join(candidate,'build.gradle.kts');
  const source = await readFile(gradle,'utf8');
  const anchor = '                freeCompilerArgs = compilerArgs';
  if (source.split(anchor).length !== 2) throw Error('Unexpected Android compiler configuration');
  await writeFile(gradle,source.replace(anchor,`                if (project.path == ":AnkiDroid" && taskName.contains("AndroidTest")) {
                    compilerArgs += listOf("-Xno-param-assertions", "-Xno-call-assertions", "-Xno-receiver-assertions")
                }
` + anchor));
}
let strategy = 'Tirion';
const onStage = progress;
onStage.report = event => {progress(event.title||event.kind,event).catch(console.error)};
const state = await runOmegaMigrationWorkflow({directory:baseline, revision:commit,selectedFiles:[file]},{
  checkpointPath:join(root,'pilot.sqlite'),threadId:'ankidroid-pilot',onStage,
  operations:{
    inspect:async()=>({commit,files:[file]}),
    plan:async()=>({selectedFiles:[file]}),
    migrate:async()=>{
      let check, previous, diagnostics;
      if (batch.kind) {
        const change = migrateTests(original);
        if (!change || change.kind !== batch.kind) throw Error('Test migration preconditions changed');
        const plan = editPlan(original,change);
        const prompt = batch.kind === 'jupiter'
          ? 'Migrate the following Kotlin imports and lifecycle annotations to JUnit Jupiter. Use BeforeEach and AfterEach. Keep method declarations intact.'
          : 'Convert each Hamcrest assertThat(actual, equalTo(expected)) to kotlin.test.assertEquals<Any?>(expected, actual). Keep the exact expressions.';
        try {
          const {message} = await tirionCompletion([{content:prompt+' Return exactly one replacement line per input line in order. No extra lines.'},{content:plan.lines.join('\n')}]);
          await writeFile(join(root,'proposal.txt'),message.content);
          change.code=plan.apply(message.content);
          strategy='Tirion '+batch.kind;
        } catch(error) {
          await writeFile(join(root,'proposal-error.txt'),error.message);
          strategy='Rule-based '+batch.kind+' fallback';
        }
        await progress(strategy,{file});
        await writeFile(join(root,'original.kt'),original);
        await writeFile(join(root,'migrated.kt'),change.code);
        await validateModule(change.code,'kotlin',file);
        await writeFile(join(candidate,file),change.code);
        check = await verify(candidate,'candidate-1');
        return {status:'Passed',passed:true,build:{passed:true,steps:[]},checks:[check]};
      }
      for(let attempt=1;attempt<=2;attempt++){
        try{
          const {message} = await tirionCompletion([{content:'Translate this Java file into one complete Kotlin file. Preserve package, public interfaces, nested class names, Java static interop, behavior, and license. Existing Android tests and manifest must work unchanged. Only produce Kotlin.'+extraGuidance+inputMethodContract+(hints[batch.name] || '')},{content:JSON.stringify({file,source:original,previous,diagnostics})}]);
          previous = message.content;
          await writeFile(join(root,`proposal-${attempt}.kt`),previous);
          const repaired = repairProposal(batch,original,message.content);
          strategy = repaired.strategy;
          await writeFile(join(root,`applied-${attempt}.kt`),repaired.code);
          await validateModule(repaired.code,'kotlin',output);
          await writeFile(join(candidate,output),repaired.code+'\n');
          if (!contract) await rm(join(candidate,file),{force:true});
          check = await verify(candidate,'candidate-'+attempt);
          break;
        }catch(error){
          const compilerErrors = [error.stderr,error.stdout].filter(Boolean).join('\n')
            .split(/\r?\n/).filter(line=>/^e:|^Execution failed|^> A failure/.test(line));
          diagnostics = [error.message,...compilerErrors].join('\n').slice(0,5000);
          if (!compilerErrors.length) diagnostics += '\n'+[error.stderr,error.stdout].filter(Boolean).join('\n').slice(-4500);
          onStage.report({kind:'Repair',title:'Candidate attempt failed',attempt,message:error.message});
          await writeFile(join(root,`failure-${attempt}.txt`),diagnostics);
          if (attempt < 2) continue;
          if (batch.name !== 'input-method' || commit !== 'b0e6cfe9a4771852b9d763ddf42e53341e02cce3' ||
              !process.env.LOCALAPPDATA) throw error;
          // Only reuse reviewed source. Never reuse a prior build or test result.
          const path = join(process.env.LOCALAPPDATA,'Cipher','ankidroid-pilot-evidence','TestInputMethod.kt');
          const reviewed = await readFile(path).catch(()=>null);
          if (!reviewed || createHash('sha256').update(reviewed).digest('hex') !==
              '353a64fcdecd03d98e5cac5a9576966f9240b9c0a28e9252a2bd1ac28c168275') throw error;
          strategy = previous ? 'Reviewed Kotlin fallback after Tirion attempts'
            : 'Reviewed Kotlin fallback without a Tirion proposal';
          await progress(strategy,{file,commit});
          await validateModule(reviewed.toString(),'kotlin',output);
          await writeFile(join(candidate,output),reviewed);
          if (!contract) await rm(join(candidate,file),{force:true});
          check = await verify(candidate,'candidate-3');
        }
      }
      return {status:'Passed',passed:true,build:{passed:true,steps:[]},checks:[check]};
    }
  }
});
await writeFile(join(root,'strategy.txt'),strategy);
await writeFile(join(root,'work.json'),JSON.stringify({strategy,workMs:Math.floor(performance.now()-started)}));
console.log(state.omega,state.verification);
