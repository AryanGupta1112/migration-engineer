import { adbCommand } from '../runtime/android-emulator.mjs';
import {join,dirname,resolve,sep,basename,posix} from 'node:path';
import {homedir} from 'node:os';
import {existsSync,globSync} from 'node:fs';
import {mkdir,readFile,writeFile,cp,readdir,lstat,unlink} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {buildCandidate,finishCandidate,removeCandidateArchive} from '../runtime/candidate-workspace.mjs';
import {archiveCandidate,verifyProject} from './repository.mjs';
import {webProject,gradleProject,relocate} from './target-templates.mjs';
import {runProcess} from '../runtime/subprocess.mjs';
import {diffLines} from 'diff';
import {repairProject} from '../agent/project-repair.mjs';

async function browserCheck(dir,expected,signal,actions=[],report){
 const server=createServer(async(req,res)=>{
   try{
     let path=resolve(dir,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
     if(path!==dir&&!path.startsWith(dir+sep))throw Error();
     if((await lstat(path)).isDirectory())path=join(path,'index.html');
     const mime={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml'};
     res.setHeader('Content-Type',mime[path.split('.').pop()]||'application/octet-stream');
     res.end(await readFile(path));
   }catch{res.writeHead(404);res.end()}
 });
 let browser;
 try{
   await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
   browser=await chromium.launch().catch(()=>chromium.launch({channel:'msedge'}));
   const stop=()=>browser.close().catch(()=>{});
   signal?.addEventListener('abort',stop,{once:true});
   signal?.throwIfAborted();
   const page=await browser.newPage();
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle',timeout:30000});
   for(const step of actions){
     signal?.throwIfAborted();
     const locator=page.locator(step.selector);
     const detail={kind:'Browser',title:step.action+' '+step.selector};
     try{
       if(step.action==='click')await locator.click({timeout:8000});
       if(step.action==='fill')await locator.fill(step.value,{timeout:8000});
       if(step.action==='expect')await locator.filter({hasText:step.value}).first().waitFor({state:'visible',timeout:8000});
       await report({...detail,passed:true});
     }catch(error){await report({...detail,passed:false,error:error.message});throw error}
   }
   const text=(await page.locator('body').innerText()).trim().slice(0,4000);
   if(errors.length||!text||expected&&!text.includes(expected))throw Error(errors.join('\n')||'Unexpected page text: '+text);
   return text;
 }finally{await browser?.close();server.closeAllConnections();server.close()}
}

async function copyTree(from,to){
 await cp(from,to,{recursive:true,filter:async path=>{
   if((await lstat(path)).isSymbolicLink())throw Error('Symlink in application tree');
   return !['node_modules','.git','.gradle','build','dist','.next'].includes(basename(path));
 }});
}
const optional=async path=>{try{return await readFile(path,'utf8')}catch(e){if(e.code!=='ENOENT')throw e;return ''}};
function gradle(){
 const home=process.env.GRADLE_HOME;
 const base=join(homedir(),'.gradle','wrapper','dists');
 const dirs=globSync('gradle-*/*/gradle-*',{cwd:base}).map(p=>resolve(base,p));
 const dir=home||dirs.sort().reverse().find(p=>existsSync(join(p,'lib')));
 if(!dir)return ['gradle'];
 const javaHome=process.env.MIGRATION_JAVA_HOME||[join(process.env.ProgramFiles||'/opt','Java','jdk-17'),process.env.JAVA_HOME].find(p=>p&&existsSync(join(p,'bin','java.exe')));
 return [javaHome?join(javaHome,'bin','java'):'java','-cp',join(dir,'lib','*'),'org.gradle.launcher.GradleMain'];
}

export async function assemble(input,plan,result,changes){
 const {targetTechnology:target,signal,onProgress=async()=>{},report=()=>{},expectedText=''}=input;
 const language=['javascript','typescript'].includes(target);
 const jvm=['java','kotlin','android'].includes(target);
 const sourceEntry=input.appRoot||changes.find(c=>/\bmain\s*\(/.test(c.output)||/\/(app|page|index|main)\.\w+$/i.test(c.file))?.file||changes[0].file;
 const index=changes.findIndex((c,i)=>c.file===sourceEntry||result.fileOutputs[i].file===sourceEntry);
 if(index<0)throw Error('Application root must be a selected, converted source file');
 const primary=changes[index];
 const candidate=await buildCandidate({repository:plan.directory,commit:plan.commit,entry:primary.file,output:primary.output,changes,generated:true,deferArchive:true,signal});
 const source=candidate.candidatePath,dir=join(dirname(source),'application');
 const steps=result.build.steps,checks=[],artifacts=[];
 const planRows=new Map(result.filePlan.map(row=>[row.file,row]));
 const record=async step=>{steps.push(step);await report(step)};
 async function run(label,args,extra={}){
   await onProgress(label);
   const started=Date.now();
   try{
     const res=await runProcess(args[0],args.slice(1),{cwd:dir,signal,timeout:300000,maxBuffer:1024*1024,...extra});
     const output=(res.stdout+'\n'+res.stderr).trim();
     await record({command:label,passed:true,output:output.slice(-16000),duration:Date.now()-started});
     return res.stdout.trim();
   }catch(e){
     signal?.throwIfAborted();
     await record({command:label,passed:false,output:((e.stdout||'')+(e.stderr||e.message)).slice(-32000),duration:Date.now()-started});
     throw Error(label+' failed');
   }
 }
 async function put(file,output){
   const path=resolve(dir,file);
   if(!path.startsWith(dir+sep))throw Error('Invalid application path');
   await mkdir(dirname(path),{recursive:true});
   await writeFile(path,output);
   artifacts.push({file,bytes:Buffer.byteLength(output),preview:output.slice(0,16000)});
   await report({kind:'Write',title:file,bytes:Buffer.byteLength(output)});
 }
 let pkg,entry,output,problem;
 try{
   await mkdir(dir);
   if(candidate.omittedLinks.length)await report({kind:'Configuration',title:'Omitted symbolic links from candidate',files:candidate.omittedLinks});
   await onProgress('Assembling '+target+' application');
   const original=JSON.parse(await optional(join(source,'package.json'))||'{}');
   const files=language?changes.map(c=>({...c,file:c.file.slice('migration-output/'.length)})):relocate(changes,target);
   entry=files[index].file;output=files[index].output;
   if(language){
     for(const name of await readdir(source))if(name!=='migration-output')await copyTree(join(source,name),join(dir,name));
     const destinations=new Map(result.fileOutputs.map((item,i)=>[item.file,files[i].file]));
     for(const file of files){
       if(existsSync(join(dir,file.file)))throw Error('Output would replace an existing project file: '+file.file);
       file.output=file.output.replace(/((?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)['"])(\.\.?\/[^'"\n]+)(['"])/g,(match,start,ref,end)=>{
         const key=posix.join(posix.dirname(file.file),ref);
         const next=destinations.get(key)||destinations.get(key.replace(/\.js$/,'.ts'))||destinations.get(key.replace(/\.mjs$/,'.mts'));
         if(!next)return match;
         return start+'./'+posix.relative(posix.dirname(file.file),next)+end;
       });
     }
     output=files[index].output;
     for(const item of result.fileOutputs)await unlink(join(dir,item.file));
     pkg={name:'candidate',private:true,...original};
     const replacePaths=text=>result.fileOutputs.reduce((value,f,i)=>value.replaceAll(f.file,files[i].file),text);
     for(const key of ['main','module','scripts','exports','bin'])if(pkg[key])pkg[key]=JSON.parse(replacePaths(JSON.stringify(pkg[key])));
     const html=join(dir,'index.html');
     if(existsSync(html))await writeFile(html,replacePaths(await readFile(html,'utf8')));
     if(target==='typescript'){
       pkg.devDependencies={...pkg.devDependencies,typescript:'^5.9.0','@types/node':'^24.0.0'};
       if(!existsSync(join(dir,'tsconfig.json')))await put('tsconfig.json',JSON.stringify({compilerOptions:{target:'ES2022',module:'NodeNext',allowImportingTsExtensions:true,allowJs:true,skipLibCheck:true,jsx:'react-jsx',noEmit:true}}));
       pkg.scripts={...pkg.scripts,build:'tsc --noEmit'+(pkg.scripts?.build?' && '+pkg.scripts.build:'')};
     }else if(typeof pkg.scripts?.build==='string'){
       // A partial migration still needs the compiler for the remaining sources.
       const remaining=globSync('**/*.{ts,tsx,mts,cts}',{cwd:dir}).some(path=>!/\.d\.[cm]?ts$/.test(path));
       if(!remaining){
         const build=pkg.scripts.build;
         const updated=build.replace(/^\s*tsc(?:\s+(?:-b|--build|--noEmit))*\s*&&\s*(?=vite\s+build\b)/,'');
         if(updated!==build){
           pkg.scripts.build=updated;
           await report({kind:'Configuration',title:'Updated JavaScript build',before:build,after:updated});
         }else if(build.trim()==='tsc')pkg.scripts.build='node --check '+JSON.stringify('./'+entry);
       }
     }
   }else if(jvm){
     const build=await optional(join(source,'build.gradle'))||await optional(join(source,'build.gradle.kts'));
     const scaffold=gradleProject(target,files[index],build);
     for(const [name,text] of Object.entries(scaffold))await put(name,text);
     result.dependencies={before:{},after:Object.fromEntries([...scaffold['build.gradle'].matchAll(/'([\w.-]+:[\w.-]+):([\w.-]+)'/g)].map(m=>[m[1],m[2]]))};
     if(existsSync(join(source,'src/main/resources')))await copyTree(join(source,'src/main/resources'),join(dir,'src/main/resources'));
   }else{
     const project=webProject(target,files[index]);pkg=project.pkg;
     for(const [name,text] of Object.entries(project.files))await put(name,text);
     if(existsSync(join(source,'public')))await copyTree(join(source,'public'),join(dir,'public'));
     const scopePrefix=input.scope?input.scope.replace(/\/+$/,'')+'/':'';
     const selectedSources=new Set(plan.selectedFiles);
     for(const file of globSync(scopePrefix+'**/*.{css,png,svg,jpg,webp,woff2,json,js,ts,mjs}',{cwd:source,exclude:['migration-output/**','node_modules/**','public/**']})){
       if(/(^|\/)(package(-lock)?\.json|tsconfig.json)$/.test(file)||selectedSources.has(file))continue;
       const path=join(source,file);
       if((await lstat(path)).isFile())await copyTree(path,join(dir,'converted',file));
     }
     for(const [name,version] of Object.entries(original.dependencies||{})){
       if(!Object.hasOwn(pkg.dependencies,name)&&files.some(f=>[...f.output.matchAll(/(?:from\s*|import\s*|require\(\s*)['"]([^'"]+)['"]/g)].some(m=>m[1]===name||m[1].startsWith(name+'/'))))pkg.dependencies[name]=version;
     }
   }
   for(const [i,f] of files.entries()){
     await put(f.file,f.output);
     const item=result.fileOutputs[i];item.outputFile=f.file;
     const row=planRows.get(item.file);
     row.outputFile=f.file;row.reason='Application → '+f.file;
     item.changes=diffLines(await readFile(join(source,item.file),'utf8'),f.output);
   }
   if(pkg){
     await put('package.json',JSON.stringify(pkg,null,2));
     result.dependencies={before:original.dependencies||{},after:pkg.dependencies||{},development:pkg.devDependencies||{}};
   }
   const verifyBuild=async buildSignal=>{
     if(pkg){
       pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));
       result.dependencies.after=pkg.dependencies||{};
       result.dependencies.development=pkg.devDependencies||{};
       const build=await verifyProject(dir,pkg,onProgress,{signal:buildSignal,report});
       steps.push(...build.steps);
       return build.passed?null:build.steps.find(step=>!step.passed)?.output||'Candidate build failed';
     }
     try{
       await run('Gradle build',[...gradle(),'--max-workers=2','-Pkotlin.compiler.execution.strategy=in-process','--no-daemon',target==='android'?'assembleDebug':'build'],{signal:buildSignal});
       return null;
     }catch(error){
       buildSignal?.throwIfAborted();
       return steps.at(-1)?.output||error.message;
     }
   };
   let failure=await verifyBuild(signal);
   const deadline=Date.now()+1000*(input.repairBudgetSeconds??120);
   for(let attempt=0;failure&&input.useModel!==false&&attempt<(input.maxRepairAttempts??2)&&Date.now()<deadline;attempt++){
     await onProgress('Inspecting and repairing candidate project');
     const timeout=AbortSignal.timeout(Math.max(1,deadline-Date.now()));
     const repairSignal=signal?AbortSignal.any([signal,timeout]):timeout;
     try{
       const edits=await repairProject(dir,failure,repairSignal,[entry,pkg?'package.json':'build.gradle']);
       await report({kind:'Repair',title:'Applied project edits',edits});
       for(const {file,removed} of edits){
         const index=artifacts.findIndex(a=>a.file===file);
         const item=result.fileOutputs.find(f=>f.outputFile===file);
         const updated=removed?'':await readFile(join(dir,file),'utf8');
         if(removed){if(index>=0)artifacts.splice(index,1);}
         else{
           const artifact={file,bytes:Buffer.byteLength(updated),preview:updated.slice(0,16000)};
           if(index>=0)artifacts[index]=artifact;else artifacts.push(artifact);
         }
         if(item)item.changes=diffLines(await readFile(join(source,item.file),'utf8'),updated);
         if(file===entry)output=updated;
       }
       failure=await verifyBuild(repairSignal);
     }catch(error){
       signal?.throwIfAborted();
       await report({kind:'Repair',title:'Project repair stopped',error:error.message});
       break;
     }
   }
   if(failure)throw Error(pkg?'Candidate installation or build failed':'Gradle build failed');
   if(language&&target==='javascript')for(const f of files.filter(f=>!f.file.endsWith('.jsx')&&artifacts.some(a=>a.file===f.file)))await run('Syntax '+f.file,[process.execPath,'--check',f.file]);
   let actual,method;
   if(target==='android'){
     method='Android emulator';
     const devices=await run('Find emulator',[adbCommand(),'devices']);
     const serial=devices.split(/\r?\n/).find(line=>/^emulator-\d+\s+device/.test(line)&&(!process.env.MIGRATION_EMULATOR||line.split(/\s/)[0]===process.env.MIGRATION_EMULATOR))?.split(/\s/)[0];
     if(!serial)throw Error('No running Android emulator');
     const adb=[adbCommand(),'-s',serial];
     const id='local.migration.candidate';
     if((await run('Check emulator package',[...adb,'shell','pm','list','packages',id])).includes(id))throw Error('Candidate package already exists on emulator');
     const apk=globSync('build/outputs/apk/debug/*.apk',{cwd:dir})[0];
     if(!apk)throw Error('Missing debug APK');
     await run('Install debug APK',[...adb,'install',apk]);
     try{
       actual=await run('Launch activity',[...adb,'shell','am','start','-W','-n',id+'/.MainActivity']);
       if(!actual.includes('Status: ok'))throw Error(actual);
       if(expectedText){
         await new Promise(resolve=>setTimeout(resolve,1500));
         actual=await run('Inspect Android UI',[...adb,'exec-out','uiautomator','dump','/dev/tty'],{timeout:30000});
       }
     }finally{await runProcess(adbCommand(),['-s',serial,'uninstall',id],{timeout:30000})}
   }else if(jvm){
     method='JVM';
     actual=await run('Run JVM application',[...gradle(),'--max-workers=2','-Pkotlin.compiler.execution.strategy=in-process','--no-daemon','-q','run'],{timeout:90000});
   }else if(language){
     if(existsSync(join(dir,'dist','index.html'))){
       method='Chromium';
       await onProgress('Opening built application in Chromium');
       actual=await browserCheck(join(dir,'dist'),expectedText,signal,input.browserSteps,report);
     }else{
       method='Node';
       actual=await run('Launch '+entry,[process.execPath,'./'+entry],{timeout:30000});
     }
   }else{
     method=target==='react-native'?'Expo web':'Chromium';
     await onProgress('Opening built application in Chromium');
     actual=await browserCheck(join(dir,target==='nextjs'?'out':'dist'),expectedText,signal,input.browserSteps,report);
   }
   if(input.browserSteps?.length&&!['Chromium','Expo web'].includes(method))throw Error('Browser actions require a web application build');
   const passed=!expectedText||actual.includes(expectedText);
   checks.push({path:entry,method,actual:actual.slice(-4000),expected:expectedText||'Launch smoke check',passed});
   await report(checks[0]);
   if(!passed)throw Error('Expected text missing');
 }catch(e){
   signal?.throwIfAborted();problem=e.message;
   if(!checks.length)checks.push({path:entry||'project',method:'Application',passed:false,error:problem});
   await report({error:problem});
 }finally{
   try{if(!signal?.aborted)await archiveCandidate(dir,candidate.candidateArchive)}
   finally{await finishCandidate(source);await finishCandidate(dir);if(signal?.aborted)await removeCandidateArchive(candidate.candidateArchive)}
 }
 const incomplete=Boolean(input.scope)||result.failures.length||candidate.omittedLinks.length||result.filePlan.some(f=>f.state==='Not selected');
 const smokePassed=!problem&&!incomplete&&checks.every(check=>check.passed);
 return {...result,artifacts,entry,output,checks,smokePassed,passed:false,error:problem,changes:result.fileOutputs[index].changes,
   build:{steps,passed:!!entry&&steps.some(s=>/build|install|ci/.test(s.command))&&
     [...new Map(steps.map(step=>[step.command,step])).values()].every(step=>step.passed)},
   candidateArchive:candidate.candidateArchive,status:problem?'Failed':incomplete?'Partial':'Needs verification'};
}
