import {appendFileSync} from 'node:fs';
import {mkdir,readFile,writeFile,copyFile,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runProcess} from '../src/runtime/subprocess.mjs';
import {runOmegaMigrationWorkflow} from '../src/workflow/omega-workflow.mjs';

const revision='e2c3686bf505ae98ce45222874850869bac40410';
const [mode,arg,id]=process.argv.slice(2);
const base=join(process.env.LOCALAPPDATA,'Cipher');
const script=fileURLToPath(import.meta.url);
const log=(dir,kind,data={})=>{
  const event={time:new Date().toISOString(),kind,...data};
  appendFileSync(join(dir,'events.jsonl'),JSON.stringify(event)+'\n');
  console.log(event.time,kind,data.file||data.stage||'');
};

async function supervise(){
  if(!arg||!['--reviewed','--recovery-demo'].includes(mode))
    throw Error('Use --reviewed or --recovery-demo followed by the reviewed Diary checkout');
  const name='diary-'+new Date().toISOString().replace(/\D/g,'');
  const dir=join(base,name);
  await mkdir(dir);
  console.log(dir);
  log(dir,'reviewed-migration-start',{revision,recoveryDemo:mode==='--recovery-demo'});
  const launch=phase=>runProcess(process.execPath,[script,phase,resolve(arg),name],{
      timeout:1800000,onOutput:(chunk,stream)=>process[stream].write(chunk)
    });
  try{
    await launch(mode==='--recovery-demo'?'--interrupt':'--worker').catch(async error=>{
      if(mode!=='--recovery-demo'||error.code!==86)throw error;
      log(dir,'supervisor-detected-exit',{exitCode:error.code,planned:true});
      await launch('--restore');
    });
  }catch(error){
    log(dir,'reviewed-migration-failed',{exitCode:error.code});
    throw error;
  }
  log(dir,'reviewed-migration-finished');
}

async function worker(){
  if(!/^diary-\d{17}$/.test(id))throw Error('Invalid rehearsal ID');
  const dir=join(base,id),project=join(dir,'project'),resume=mode==='--restore';
  const git=async (cwd,...args)=>(await runProcess('git',args,{cwd})).stdout.trim();
  const events=(await readFile(join(dir,'events.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  const completed=new Set(events.filter(e=>e.kind==='file-integrated').map(e=>e.file));
  log(dir,resume?'checkpoint-restored':'worker-start',{completed:completed.size,pid:process.pid});
  const listFiles=async()=> (await git(arg,'ls-tree','-r','--name-only',revision,'src'))
    .split('\n').filter(f=>f.endsWith('.java'));
  const operations={
    async inspect(){
      if(await git(arg,'rev-parse','HEAD')!==revision)throw Error('Wrong Diary revision');
      const files=await listFiles();
      if(files.length!==11)throw Error('Unexpected file count');
      return {files,commit:revision};
    },
    async plan(){
      return {selectedFiles:await listFiles()};
    },
    async migrate({selectedFiles}){
      if(!resume){
        await git(dir,'clone','--no-hardlinks','--',arg,project);
        await git(project,'checkout','--detach',revision);
        await copyFile(join(arg,'build.gradle'),join(project,'build.gradle'));
      }
      for(const file of selectedFiles){
        const target=file.replace(/\.java$/,'.kt');
        const source=await readFile(join(arg,target),'utf8');
        if(completed.has(file)){
          if(await readFile(join(project,target),'utf8')!==source)throw Error('Checkpoint content changed');
          continue;
        }
        await writeFile(join(project,target),source,{flag:'wx'});
        await unlink(join(project,file));
        log(dir,'file-integrated',{file,target,strategy:'reviewed Kotlin source'});
        completed.add(file);
        if(mode==='--interrupt'&&completed.size===5){
          log(dir,'planned-worker-interruption',{completed:5,exitCode:86});
          process.exit(86);
        }
      }
      await git(project,'add','--','src','build.gradle');
      const tree=await git(project,'write-tree');
      await git(project,'archive','--format=zip','-o',join(dir,'source.zip'),tree);
      log(dir,'gradle-start',{tree});
      const logPath=join(dir,'gradle.log');
      await runProcess(process.env.ComSpec||'cmd.exe',['/d','/c','gradlew.bat','assembleDebug','--max-workers=2'],{
        cwd:project,timeout:1200000,onOutput:chunk=>appendFileSync(logPath,chunk)
      });
      const apkDir=join(project,'build/outputs/apk/debug');
      const meta=JSON.parse(await readFile(join(apkDir,'output-metadata.json'),'utf8'));
      if(meta.applicationId!=='org.billthefarmer.diary')throw Error('Unexpected application');
      await copyFile(join(apkDir,meta.elements[0].outputFile),join(dir,'Diary-debug.apk'));
      log(dir,'gradle-passed');
      return {status:'Needs verification',build:{passed:true,steps:[]},checks:[],passed:false};
    }
  };
  const state=await runOmegaMigrationWorkflow({directory:arg,revision},{
    threadId:id,checkpointPath:join(dir,'workflow.sqlite'),resume,operations,
    onStage:async stage=>log(dir,'stage',{stage})
  });
  if(!state.verification.buildPassed)throw Error('Build did not pass');
  log(dir,'build-complete',{omega:state.omega,emulator:'pending'});
}
if(['--worker','--interrupt','--restore'].includes(mode))await worker();
else await supervise();
