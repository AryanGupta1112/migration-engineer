import {appendFileSync} from 'node:fs';
import {mkdir,readFile,writeFile,copyFile,rename,unlink} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runProcess} from '../../src/runtime/subprocess.mjs';
import {runOmegaMigrationWorkflow} from '../../src/workflow/omega-workflow.mjs';
import {tirionCompletion,withCodingEvents} from '../../src/agent/tirion.mjs';
import {change,loadControl,checkpoint} from './control.mjs';

const [mode,source,id]=process.argv.slice(2);
if(!['--pilot','--extended'].includes(mode)||!/^diary-\d{17}$/.test(id))throw Error('Invalid Diary request');
const root=join(process.env.LOCALAPPDATA,'Cipher',id),project=join(root,'project');
const revision='e2c3686bf505ae98ce45222874850869bac40410';
const studio=process.env.CIPHER_STUDIO||'C:\\Program Files\\Android\\Android Studio';
process.env.JAVA_HOME=join(studio,'jbr');
process.env.ANDROID_HOME||=join(process.env.LOCALAPPDATA,'Android','Sdk');
if(!process.env.CIPHER_TIRION_BIN){
  process.env.CIPHER_TIRION_BIN=join(process.env.LOCALAPPDATA,'Programs','Cipher-Tirion','0.5.0.983','tirion.exe');
  process.env.TIRION_HOME||=join(process.env.LOCALAPPDATA,'Cipher','tirion');
}
const managed=process.argv[5]==='--managed';
if(!managed)await mkdir(root);
const session=change(root,s=>{
  s.pid=process.pid;
  s.attempt++;
  return s.attempt>1?'Worker restored from checkpoint':'Worker initialized';
},managed?undefined:{mode,source,status:'Running',attempt:0,completed:{},activeMs:0});
const {step,boundary,active}=checkpoint(root);
function log(stage,extra={}){
  const time=new Date().toISOString();
  appendFileSync(join(root,'events.jsonl'),JSON.stringify({time,kind:'diary',stage,...extra})+'\n');
  console.log(time,stage);
}
const git=async(cwd,...args)=>(await runProcess('git',['--no-replace-objects',...args],{cwd})).stdout.trim();
const read=file=>readFile(join(project,file),'utf8');
async function build(label){
  log('Gradle '+label);
  const path=join(root,label+(session.attempt===1?'':'-'+session.attempt)+'.log');
  try{
    await runProcess(process.env.ComSpec,['/d','/c','gradlew.bat','assembleDebug','--max-workers=2'],
      {cwd:project,timeout:1200000,onOutput:chunk=>appendFileSync(path,chunk)});
    log(label+' built');
    return '';
  }catch(e){
    const diagnostics=(await readFile(path,'utf8')).split(/\r?\n/).filter(l=>l.startsWith('e: '));
    if(!diagnostics.length)throw e;
    log('Kotlin diagnostics',{count:diagnostics.length});
    return diagnostics.join('\n');
  }
}
async function propose(prompt){
  const result=await withCodingEvents(e=>log(e.title,e),()=>tirionCompletion([{content:prompt}],AbortSignal.timeout(180000)));
  const lines=result.message.content.trim().split(/\r?\n/);
  if(/^\x60{3}[\w-]*$/.test(lines[0]))lines.shift();
  if(lines.at(-1)==='\x60\x60\x60')lines.pop();
  return lines.join('\n').trim();
}
async function verify(label,index){
  log('Emulator '+label);
  const script=fileURLToPath(new URL('../checks/diary-emulator.mjs',import.meta.url));
  await runProcess(process.execPath,[script,id,label,...(index===undefined?[]:[String(index)])],{timeout:360000,onOutput:chunk=>appendFileSync(join(root,label+'-device.log'),chunk)});
}
const operations={
  async inspect(){
    await boundary();
    if(session.completed.package)return session.completed.inventory;
    if(session.attempt>1){
      await rename(project,join(root,'interrupted-'+session.attempt)).catch(e=>{if(e.code!=='ENOENT')throw e});
    }
    await git(root,'clone','--no-hardlinks','--no-checkout','--',source,project);
    await git(project,'checkout','--detach',revision);
    const files=(await git(project,'ls-files','src')).split('\n').filter(f=>f.endsWith('.java'));
    if(files.length!==11||await git(project,'rev-parse','HEAD')!==revision)throw Error('Unexpected Diary revision');
    await boundary('inventory',{commit:revision,files});
    return {commit:revision,files};
  },
  async plan(){
    const selectedFiles=loadControl(root).completed.inventory.files;
    log('Java inventory',{selectedFiles});
    return {selectedFiles};
  },
  async migrate({selectedFiles}){
    const apk=join(project,'build/outputs/apk/debug/project-debug.apk');
    await step('baseline-build',async()=>{
      if(await build('baseline'))throw Error('Baseline build failed');
      await copyFile(apk,join(root,'baseline.apk'));
    });
    await step('baseline-device',()=>verify('baseline'));
    await step('package',async()=>{
    const about=selectedFiles.find(f=>f.endsWith('/AboutPreference.java'));
    const java=await read(about);
    const proposal=await step('proposal',()=>propose('Convert the complete Android Java class to idiomatic Kotlin preserving its package, constructor, resource IDs, copyright and behavior. Use Android framework APIs only. Use class AboutPreference(context: Context, attrs: AttributeSet) : DialogPreference(context, attrs).\n'+java));
    await writeFile(join(root,'proposal.kt'),proposal);
    if(!proposal.includes('package org.billthefarmer.diary')||!proposal.includes('class AboutPreference')||!proposal.includes('onBindDialogView'))throw Error('Incomplete class proposal');
    await writeFile(join(project,about.replace('.java','.kt')),java.split('package org')[0]+proposal.slice(proposal.indexOf('package org'))+'\n');
    await unlink(join(project,about));
    const others=selectedFiles.filter(f=>f!==about);
    log('Studio PSI translation',{files:others});
    const {translate}=await import('./studio.mjs');
    await translate(studio,root,others.map(f=>join(project,f)));
    await boundary();
    for(const file of others){
      await rename(join(project,file+'.kt'),join(project,file.replace('.java','.kt')));
      await unlink(join(project,file));
    }
    const gradle=(await read('build.gradle')).replace("classpath 'com","classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.21'\n        classpath 'com")
      .replace("apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'\napply plugin: 'org.jetbrains.kotlin.android'\nkotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_11 } }");
    await writeFile(join(project,'build.gradle'),gradle);
    const diagnostics=await build('translation');
    await boundary();
    const {repair}=await import('./repair.mjs');
    for(const file of others){
      const target=file.replace('.java','.kt');
      const result=repair(await read(target),basename(target),diagnostics);
      await writeFile(join(project,target),result);
      log('Applied Kotlin interop rules',{file});
    }
    let failures=await build('candidate');
    await boundary();
    const aboutTarget=about.replace('.java','.kt');
    for(let attempt=1;failures&&attempt<=2;attempt++){
      if(!failures.includes('AboutPreference.kt'))break;
      const before=await read(aboutTarget);
      log('Repairing AboutPreference',{attempt});
      const after=before.replace(/class AboutPreference\s*:\s*DialogPreference\(\)\s*\{\s*constructor\(context: Context, attrs: AttributeSet\)\s*:\s*super\(context, attrs\)/,
        'class AboutPreference(context: Context, attrs: AttributeSet) : DialogPreference(context, attrs) {');
      const corrected=after!==before?after:await propose('Repair this Kotlin class using the compiler output. Keep the complete class and package.\n'+failures.slice(0,2500)+'\n'+before);
      await writeFile(join(root,'repair-'+attempt+'.kt'),corrected);
      if(!corrected.includes('class AboutPreference')||!corrected.includes('onBindDialogView'))continue;
      await writeFile(join(project,aboutTarget),corrected);
      failures=await build('repair-'+attempt);
    }
    if(failures)throw Error('Review candidate diagnostics');
    await copyFile(apk,join(root,'Diary-debug.apk'));
    await git(project,'add','--','src','build.gradle');
    const tree=await git(project,'write-tree');
    await git(project,'archive','--format=zip','-o',join(root,'source.zip'),tree);
    });
    await step('candidate-device',()=>verify('candidate'));
    if(mode==='--extended'){
      const {audit}=await import('./audit.mjs');
      try{
        await audit({verify,log,root,start:0,now:active,step,saved:session.completed});
      }catch(error){
        log('Comparison ended',{message:error.message});
        throw error;
      }
    }
    return {status:'Verified',passed:true,build:{passed:true,steps:[]},checks:[{passed:true},{passed:true}]};
  }
};
log(session.attempt===1?'Started':'Resumed',{revision,mode,pid:process.pid});
try{
 const state=await runOmegaMigrationWorkflow({directory:source,revision},{threadId:id+'-'+session.attempt,checkpointPath:join(root,'workflow.sqlite'),operations,onStage:async stage=>log(stage)});
 if(!state.verification.passed)throw Error('Verification failed');
 await boundary();
 change(root,s=>{s.status='Finished'});
 log('Finished',{omega:state.omega,elapsedMs:active()});
}catch(e){
 if(loadControl(root).status==='Stopped')process.exit(0);
 change(root,s=>{s.status='Failed'});
 await writeFile(join(root,'failure.log'),[e.stack,e.stderr,e.stdout].join('\n'));
 log('Failed',{message:e.message});process.exitCode=1;
}
