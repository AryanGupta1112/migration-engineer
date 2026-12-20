import {isDeepStrictEqual} from 'node:util';
import {runProcess} from '../runtime/subprocess.mjs';
import {basename,isAbsolute,join,resolve,sep,dirname}from'node:path';
import{mkdtemp,realpath,rm,writeFile,mkdir,readFile,lstat}from'node:fs/promises';
import{tmpdir}from'node:os';
import{pathToFileURL,fileURLToPath}from'node:url';
import{diffLines}from'diff';
import{migrate}from'./express-to-fastify.mjs';
import{proposeMigration,proposeTechnologyMigration,proposeRepair}from'../agent/model.mjs';
import{buildCandidate,finishCandidate}from'../runtime/candidate-workspace.mjs';
const exec=runProcess;
const isExpressModule=content=>content.includes('express')||(/\bfunction\s+\w+\s*\([^)]*\breq\s*,\s*res\s*,\s*next\s*\)/.test(content)&&/\bres\.(?:status|json|send)\s*\(/.test(content));
const frameworkPatterns={koa:/from\s*['"]koa['"]|require\s*\(\s*['"]koa['"]\s*\)|from\s*['"]@koa\/router['"]|require\s*\(\s*['"]@koa\/router['"]\s*\)/,hapi:/from\s*['"]@hapi\/hapi['"]|require\s*\(\s*['"]@hapi\/hapi['"]\s*\)/};
function isSourceModule(content,technology='express'){return technology==='express'?isExpressModule(content):Boolean(frameworkPatterns[technology]?.test(content));}
export const MAX_SOURCE_FILES=12000;
export async function inspectSource({directory,revision='HEAD',entry,scope,signal,extensions=/\.(?:js|mjs)$/}){
 if(!isAbsolute(directory))throw Error('Enter an absolute repository path.');
 const cwd=await realpath(directory);
 const git=async(...args)=>(await exec('git',['--no-replace-objects',...args],{cwd,signal,timeout:60000,maxBuffer:16*1024*1024,windowsHide:true})).stdout;
 if(!/^[a-zA-Z0-9_][a-zA-Z0-9._/-]*$/.test(revision))throw Error('Invalid revision.');
 const commit=(await git('rev-parse','--verify','--end-of-options',revision+'^{commit}')).trim();
 if(scope&&(!/^[\w./-]+$/.test(scope)||scope.startsWith('/')||scope.split('/').some(part=>part==='..'||part==='.')))throw Error('Scope must be a repository-relative folder.');
 const prefix=scope?scope.replace(/\/+$/,'')+'/':'';
 const blobs=new Map();
 for(const row of (await git('ls-tree','-r','-l','-z',commit)).split('\0')){
   const match=/^100[67][45][45] blob ([a-f0-9]+)\s+(\d+)\t([\s\S]+)$/.exec(row);
   if(!match)continue;
   const [,oid,size,name]=match;
   if(extensions.test(name)&&name.startsWith(prefix)&&!/(^|\/)(node_modules|dist|build|vendor)\//.test(name))blobs.set(name,{oid,size:Number(size)});
 }
 const names=[...blobs.keys()];
 if(entry){if(!names.includes(entry))throw Error('Entry is not a committed source file for this pair.');}
 const sourceFiles=entry?[entry]:names;
 if(sourceFiles.length>MAX_SOURCE_FILES)throw Error('Repo exceeds '+MAX_SOURCE_FILES+' matching files. Set a package folder with --scope.');
 async function* readSources(files,limit=256*1024){
   for(let i=0;i<files.length;i+=64){
     signal?.throwIfAborted();
     const batch=files.slice(i,i+64);
     const selected=batch.filter(file=>blobs.get(file).size<=limit);
     let bytes=Buffer.alloc(0);
     if(selected.length)({stdout:bytes}=await exec('git',['--no-replace-objects','cat-file','--batch'],{
       cwd,signal,encoding:'buffer',input:selected.map(file=>blobs.get(file).oid).join('\n')+'\n',timeout:60000,maxBuffer:64*(limit+128)
     }));
     let offset=0;
     for(const file of batch){
       const {oid,size}=blobs.get(file);
       if(size>limit){yield [file,null];continue}
       const end=bytes.indexOf(10,offset);
       if(end<0||bytes.toString('ascii',offset,end)!==oid+' blob '+size||bytes[end+1+size]!==10)throw Error('Invalid Git blob response for '+file);
       yield [file,bytes.toString('utf8',end+1,end+1+size)];
       offset=end+2+size;
     }
   }
 }
 return {cwd,git,commit,names,sourceFiles,revision,readSources};
}
export async function inspectRepository(options){
 const {cwd,commit,names,sourceFiles,revision}=await inspectSource(options);
 return {directory:cwd,revision,commit,files:sourceFiles,repositoryFiles:names.length};
}
export async function planRepository(options){
 const sourceTechnology=options.sourceTechnology||'express',targetTechnology=options.targetTechnology||'fastify';
 if(targetTechnology!=='fastify'||!['express','koa','hapi'].includes(sourceTechnology))throw Error(`No repository workflow is installed for ${sourceTechnology} → ${targetTechnology}.`);
 const {cwd,readSources,commit,sourceFiles,revision}=await inspectSource(options),files=[];
 for await(const [name,content] of readSources(sourceFiles)){
  if(content===null){files.push({file:name,state:'Unsupported',reason:'File exceeds 256 KiB',selected:false});continue;}
  if(!isSourceModule(content,sourceTechnology)){files.push({file:name,state:'Skipped',reason:`No ${sourceTechnology} import found`,selected:false});continue;}
  try{if(sourceTechnology==='express')migrate(content);files.push({file:name,state:sourceTechnology==='express'?'Supported':'Experimental',reason:sourceTechnology==='express'?'Deterministic converter can translate this module':'Local model conversion; review output and verify behavior',selected:true});}
  catch(error){files.push({file:name,state:'Unsupported',reason:error.message,selected:false});}
 }
 return {directory:cwd,revision,commit,files,selectedFiles:files.filter(f=>f.selected).map(f=>f.file)};
}
export async function convertRepository({outputs,directory,revision='HEAD',entry,scope,useModel=true,scenarios=[],selectedFiles,maxRepairAttempts=2,repairBudgetSeconds=120,onProgress=()=>{},report,onRepairAttempt=async()=>{},signal,sourceTechnology='express',targetTechnology='fastify'}){
 const {cwd,readSources,commit,names,sourceFiles}=await inspectSource({directory,revision,entry,scope,signal});
 const chosen=selectedFiles===undefined?sourceFiles:selectedFiles;
 const eligible=new Set(sourceFiles);
 if(!Array.isArray(chosen)||chosen.length>MAX_SOURCE_FILES||chosen.some(file=>!eligible.has(file)))throw Error('Migration plan contains files outside the selected committed scope.');
 const selection=new Set(chosen);
 const plan=await planRepository({directory,revision:commit,entry,scope,signal,sourceTechnology,targetTechnology}),filePlan=plan.files.map(file=>({...file,selected:selection.has(file.file)}));
 const converted=[],failures=[],repairAttempts=[];let sourceStillUsed=false;
 let total=0;
 for await(const [name,content] of readSources(selection.size===chosen.length?chosen:[...selection])){
  if(content===null){failures.push({file:name,error:'File exceeds 256 KiB'});continue;}
  if(!isSourceModule(content,sourceTechnology))continue;
  total++;
  await onProgress('Converting '+name);
  const saved=outputs?.find(f=>f.file===name);
  if(saved){converted.push({file:name,source:content,output:saved.output,worker:'candidate'});continue;}
  try{if(sourceTechnology!=='express')throw Error(`${sourceTechnology} conversion requires the model worker.`);converted.push({file:name,source:content,output:migrate(content),worker:'rules'});}
  catch(error){
   if(!useModel){failures.push({file:name,error:error.message});sourceStillUsed ||= frameworkPatterns[sourceTechnology]?.test(content)||/(?:from\s*|require\s*\(\s*)['"]express['"]/.test(content);continue;}
   try{const output=sourceTechnology==='express'?await proposeMigration(content,error.message,{signal}):await proposeTechnologyMigration(content,{sourceTechnology,targetTechnology,file:name,reason:error.message,signal});converted.push({file:name,source:content,output,worker:'model'});}
   catch(modelError){if(signal?.aborted)throw modelError;failures.push({file:name,error:modelError.message});sourceStillUsed ||= frameworkPatterns[sourceTechnology]?.test(content)||/(?:from\s*|require\s*\(\s*)['"]express['"]/.test(content);}
  }
 }
 if(!converted.length)return {repository:basename(cwd),directory:cwd,revision,commit,entry:entry||null,sourceTechnology,targetTechnology,files:[],fileOutputs:[],filePlan,worker:'Rules',failures,convertedCount:0,scannedCount:total,checks:[],passed:false,error:`No ${sourceTechnology} files converted.`,status:'Blocked'};
 const primary=converted.find(file=>/\bconst\s+\w+\s*=\s*\w+\s*\(\s*\)/.test(file.source)&&/export\s+default\s+\w+/.test(file.source))||converted[0];
 await onProgress('Preparing isolated candidate');
 const candidate=await buildCandidate({repository:cwd,commit,entry:primary.file,output:primary.output,changes:converted,signal});
 const project=candidate.candidatePath;
 try {
 const packagePath=join(project,'package.json');
 let pkg=null;
 try{pkg=JSON.parse(await readFile(packagePath,'utf8'));}catch{}
 if(pkg){
  pkg.dependencies??={};pkg.devDependencies??={};
  const before={...pkg.dependencies};
  const sourcePackage=sourceTechnology==='express'?'express':sourceTechnology==='koa'?'koa':'@hapi/hapi';
  const covered=new Set([...converted.map(c=>c.file),...filePlan.filter(f=>f.state==='Skipped').map(f=>f.file)]);
  const sourceUsed=Boolean(scope)||sourceStillUsed||names.some(name=>!covered.has(name))||converted.some(x=>frameworkPatterns[sourceTechnology]?.test(x.output)||new RegExp(`(?:from\\s*|require\\s*\\(\\s*)['"]${sourcePackage.replace('/','\\/')}['"]`).test(x.output));
  if(!sourceUsed){delete pkg.dependencies[sourcePackage];delete pkg.devDependencies[sourcePackage];}
  pkg.dependencies[targetTechnology]??='^5.0.0';
  candidate.dependencies={before,after:pkg.dependencies,development:pkg.devDependencies};
  await writeFile(packagePath,JSON.stringify(pkg,null,2)+'\n');
  candidate.candidateArchive=await archiveCandidate(project,candidate.candidateArchive);
 }
 if(candidate.omittedLinks.length)await report?.({kind:'Configuration',title:'Omitted symbolic links from candidate',files:candidate.omittedLinks});
 let build=await verifyProject(project,pkg,onProgress,{signal,report});
 candidate.candidateArchive=await archiveCandidate(project,candidate.candidateArchive);
  let checks=[];
  if(scenarios.length){await onProgress('Preparing baseline HTTP replay');const verification=await verifyCandidate({cwd,commit,entry:primary.file,output:primary.output,scenarios,candidatePath:project,signal});checks=verification.checks;if(verification.installStep){build.steps.unshift(verification.installStep);build.passed=build.passed&&verification.installStep.passed;candidate.candidateArchive=await archiveCandidate(project,candidate.candidateArchive);}}
  const repairLimit=Math.max(0,Math.min(5,Number(maxRepairAttempts)||0)),deadline=Date.now()+Math.max(0,Math.min(600,Number(repairBudgetSeconds)||0))*1000;
  while(useModel&&repairAttempts.length<repairLimit&&Date.now()<deadline){
   const failedBuild=build.steps.find(step=>!step.passed),failedChecks=checks.filter(check=>!check.passed);
   if(!failedBuild&&!failedChecks.length)break;
   if(failedBuild&&!/\b(run|test)\b/i.test(failedBuild.command))break;
   const diagnostics=(failedBuild?JSON.stringify({stage:failedBuild.command,output:failedBuild.output}):JSON.stringify(failedChecks.map(check=>({path:check.path,method:check.method,expected:check.expected,actual:check.actual,error:check.error})))).slice(-16000);
   const attempt={number:repairAttempts.length+1,file:primary.file,startedAt:Date.now(),diagnostics,accepted:false};repairAttempts.push(attempt);
   await onRepairAttempt({...attempt});
   try{
    await onProgress('Repair attempt '+attempt.number+' for '+primary.file);
    const repaired=await proposeRepair(primary.output,diagnostics,{signal}),target=resolve(project,primary.file),rootPath=resolve(project),parent=await realpath(dirname(target));
    if(!target.startsWith(rootPath+sep)||(parent!==rootPath&&!parent.startsWith(rootPath+sep)))throw Error('Repair target escapes the candidate workspace.');
    try{if((await lstat(target)).isSymbolicLink())throw Error('Repair target is a symlink.');}catch(error){if(error.code!=='ENOENT')throw error;}
    await writeFile(target,repaired);attempt.diff=diffLines(primary.output,repaired);primary.output=repaired;attempt.accepted=true;attempt.duration=Date.now()-attempt.startedAt;
    candidate.candidateArchive=await archiveCandidate(project,candidate.candidateArchive);
    if(failedBuild){build=await verifyProject(project,pkg,onProgress,{rerunFromCommand:failedBuild.command,previous:build,signal});}
    else if(pkg?.scripts){build=await verifyProject(project,pkg,onProgress,{skipInstall:true,signal});}
    if(scenarios.length){await onProgress('Replaying HTTP scenarios after repair');const verification=await verifyCandidate({cwd,commit,entry:primary.file,output:primary.output,scenarios,candidatePath:project,signal});checks=verification.checks;}
    attempt.passed=build.passed&&(!checks.length||checks.every(check=>check.passed));
    await onRepairAttempt({...attempt});
   }catch(error){if(signal?.aborted)throw error;attempt.error=error.message;attempt.duration=Date.now()-attempt.startedAt;await onRepairAttempt({...attempt});break;}
  }
  const fileOutputs=converted.map(x=>({file:x.file,changes:diffLines(x.source,x.output),worker:x.worker}));
  for(const row of filePlan){if(converted.some(file=>file.file===row.file)){row.state='Converted';row.reason='Candidate output produced; verify behavior before adoption';}else if(failures.some(item=>item.file===row.file)){row.state='Unsupported';row.reason=failures.find(item=>item.file===row.file).error;}else if(!row.selected&&['Supported','Experimental'].includes(row.state)){row.state='Not selected';}}
  const hasUnsupported=Boolean(scope)||candidate.omittedLinks.length>0||filePlan.some(row=>row.state==='Unsupported'||row.state==='Not selected');
  return {repository:basename(cwd),directory:cwd,revision,commit,entry:primary.file,files:converted.map(x=>x.file),fileOutputs,filePlan,worker:converted.some(x=>x.worker==='model')?'Model':'Rules',failures,repairAttempts,convertedCount:converted.length,scannedCount:total,checks,build,passed:build.passed&&(!checks.length||checks.every(c=>c.passed)),dependencies:candidate.dependencies,candidateArchive:candidate.candidateArchive,output:primary.output,changes:fileOutputs.find(f=>f.file===primary.file)?.changes||[],status:failures.length||hasUnsupported?'Partial':!build.passed?'Failed':checks.length?(checks.every(c=>c.passed)?'Passed':'Failed'):'Needs verification'};
 } finally { await finishCandidate(project); }
}
export async function archiveCandidate(project, existing){
 const {createWriteStream}=await import('node:fs');const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);const {ZipArchive}=require('archiver');const archive=existing||join(project,'..','candidate.zip');const maxBytes=100*1024*1024;
 await new Promise((resolve,reject)=>{const out=createWriteStream(archive),zip=new ZipArchive({zlib:{level:6}});let bytes=0,settled=false;const fail=error=>{if(settled)return;settled=true;zip.abort();out.destroy();reject(error)};out.on('close',()=>{if(!settled){settled=true;resolve()}});out.on('error',fail);zip.on('error',fail);zip.on('data',chunk=>{bytes+=chunk.length;if(bytes>maxBytes)fail(new Error('Candidate archive exceeds the 100 MiB limit.'))});zip.pipe(out);zip.glob('**/*',{cwd:project,dot:true,ignore:['node_modules/**','**/node_modules/**','.gradle/**','**/build/**','.next/**','dist/**','.expo/**']});zip.finalize();});return archive;
}
export async function verifyProject(cwd,pkg,onProgress=()=>{},options={}){
 if(!pkg) return {steps:[],passed:true,error:'No package manifest. Dependency and script verification skipped.',skipped:true};
 const packageManager=await selectPackageManager(cwd,pkg);
 const commands=[];
 const hasNpmLock=await import('node:fs/promises').then(fs=>fs.access(join(cwd,'package-lock.json')).then(()=>true,()=>false));
 if(packageManager==='npm'&&hasNpmLock){commands.push(['npm','install','--package-lock-only','--ignore-scripts']);commands.push(['npm','ci','--ignore-scripts']);}
 else commands.push(installCommand(packageManager,pkg.packageManager));
 if(pkg.scripts?.build)commands.push([packageManager,'run','build']);
 if(pkg.scripts?.lint)commands.push([packageManager,'run','lint']);
 if(pkg.scripts?.test)commands.push([packageManager,'test']);
 const commandName=args=>args.join(' ');
 const filtered=options.skipInstall?commands.filter(args=>!['install','ci'].includes(args[1])):commands;
 let startAt=0;
 if(options.rerunFromCommand){const found=filtered.findIndex(args=>commandName(args)===options.rerunFromCommand);if(found>=0)startAt=found;}
 const steps=(options.previous?.steps||[]).filter(step=>step.passed&&filtered.findIndex(args=>commandName(args)===step.command)<startAt);
 for(const args of filtered.slice(startAt)){await onProgress('Running '+args.join(' '));try{const execOptions={cwd,env:{...process.env,npm_config_prefer_offline:'true',npm_config_audit:'false',NEXT_TELEMETRY_DISABLED:'1',EXPO_NO_TELEMETRY:'1'},timeout:600000,maxBuffer:6*1024*1024,signal:options.signal};const npmCli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');const result=process.platform==='win32'&&args[0]==='npm'?await exec(process.execPath,[npmCli,...args.slice(1)],execOptions):await exec(args[0],args.slice(1),execOptions);steps.push({command:args.join(' '),passed:true,output:result.stdout.slice(-6000)+'\n'+result.stderr.slice(-2000)});}catch(error){if(error.code==='ABORT_ERR')throw error;steps.push({command:args.join(' '),passed:false,output:(error.stdout||'')+'\n'+(error.stderr||error.message)});await options.report?.(steps.at(-1));break;}await options.report?.(steps.at(-1));}
 return {steps,passed:steps.every(s=>s.passed)&&steps.length>0};
}
async function selectPackageManager(cwd,pkg){
 const explicit=pkg.packageManager?.split('@')[0];if(['npm','pnpm','yarn','bun'].includes(explicit))return explicit;
 const fs=await import('node:fs/promises');
 for(const [manager,files] of [['pnpm',['pnpm-lock.yaml']],['yarn',['yarn.lock']],['bun',['bun.lock','bun.lockb']],['npm',['package-lock.json','npm-shrinkwrap.json']]])
  for(const file of files)if(await fs.access(join(cwd,file)).then(()=>true,()=>false))return manager;
 return 'npm';
}
function installCommand(manager,packageManager){
 if(manager==='npm')return ['npm','install','--ignore-scripts'];
 if(manager==='pnpm')return ['pnpm','install','--no-frozen-lockfile','--ignore-scripts'];
 if(manager==='yarn')return packageManager?.startsWith('yarn@1.')?['yarn','install','--ignore-scripts']:['yarn','install','--mode=skip-builds'];
 return ['bun','install','--ignore-scripts'];
}
async function verifyCandidate({cwd,commit,entry,output,scenarios,candidatePath,signal}){
 const scratch=await mkdtemp(join(tmpdir(),'migration-http-'));let baseline,candidate,server;const checks=[];let baselineInstall={command:'baseline dependency setup',passed:true,output:'No baseline package manifest; using the local project dependency cache.'};
 try{
  const baseRoot=join(scratch,'baseline');await mkdir(baseRoot);const tar=join(scratch,'baseline.tar');const archive=await exec('git',['--no-replace-objects','archive','--format=tar',commit],{cwd,encoding:'buffer',maxBuffer:100*1024*1024,timeout:30000,signal});await writeFile(tar,archive.stdout);await exec('tar',['-xf',tar,'-C',baseRoot],{timeout:30000,signal});
  const fs=await import('node:fs/promises');
  try{const originalPkg=JSON.parse(await readFile(join(baseRoot,'package.json'),'utf8'));const candidatePkg=JSON.parse(await readFile(join(candidatePath,'package.json'),'utf8'));const originalDeps={...originalPkg.dependencies,...originalPkg.devDependencies},candidateDeps={...candidatePkg.dependencies,...candidatePkg.devDependencies};const candidateModules=join(candidatePath,'node_modules');let modulesReady=false;try{await fs.access(candidateModules);modulesReady=true;}catch{}
   if(modulesReady&&Object.entries(originalDeps).every(([name])=>name in candidateDeps)){await fs.symlink(candidateModules,join(baseRoot,'node_modules'),'junction');baselineInstall.output='Reused the isolated candidate dependency set, which contains every baseline dependency.';}
   else {const manager=await selectPackageManager(baseRoot,originalPkg),install=installCommand(manager,originalPkg.packageManager),args=install.slice(1),npmCli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');const installed=process.platform==='win32'&&manager==='npm'?await exec(process.execPath,[npmCli,...args],{cwd:baseRoot,timeout:600000,maxBuffer:6*1024*1024,signal}):await exec(manager,args,{cwd:baseRoot,timeout:600000,maxBuffer:6*1024*1024,signal});baselineInstall={command:'baseline '+manager+' '+args.join(' '),passed:true,output:installed.stdout.slice(-6000)};}
  }catch(error){baselineInstall={command:'baseline dependency install',passed:false,output:(error.stdout||'')+'\n'+(error.stderr||error.message)};return {checks:[{path:entry,method:'BASELINE',passed:false,error:'Baseline dependency install failed.'}],installStep:baselineInstall};}
  let dependencyRoot=join(candidatePath,'node_modules');try{await fs.access(dependencyRoot);}catch{dependencyRoot=join(dirname(fileURLToPath(import.meta.url)), '../../node_modules');}if(!await fs.access(join(baseRoot,'node_modules')).then(()=>true,()=>false))await fs.symlink(dependencyRoot,join(baseRoot,'node_modules'),'junction');await fs.symlink(dependencyRoot,join(scratch,'node_modules'),'junction');
  baseline=(await import(pathToFileURL(resolve(baseRoot,entry)).href+'?run='+Date.now())).default;candidate=(await import(pathToFileURL(resolve(candidatePath,entry)).href+'?run='+Date.now())).default;
  if((!baseline?.listen&&!baseline?.inject)||!candidate?.inject)throw Error('The source app must export an injectable server or an app with listen(), and the candidate must export a Fastify app.');
  if(!baseline.inject&&baseline.listen)server=await new Promise((ok,no)=>{const s=baseline.listen(0,'127.0.0.1',()=>ok(s));s.once('error',no)});
  for(const s of scenarios){const method=String(s.method||'GET').toUpperCase();if(!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(method)||typeof s.path!=='string'||!s.path.startsWith('/')||s.path.startsWith('//')){checks.push({path:s.path,method,passed:false,error:'Invalid HTTP scenario.'});continue;}try{const body=s.body===undefined?undefined:JSON.stringify(s.body);let status,raw,sourceHeaders;if(baseline.inject){const result=await baseline.inject({method,url:s.path,headers:s.headers,payload:body});status=result.statusCode;raw=result.payload??result.body;sourceHeaders=result.headers||{};}else{const response=await fetch('http://127.0.0.1:'+server.address().port+s.path,{method,headers:s.headers,body});status=response.status;raw=await response.text();sourceHeaders=Object.fromEntries(response.headers.entries());}const b=await candidate.inject({method,url:s.path,headers:s.headers,payload:body});let x=raw,y=b.body;try{x=JSON.parse(raw)}catch{}try{y=JSON.parse(y)}catch{}const headers=['content-type','location','www-authenticate'];const expectedHeaders=Object.fromEntries(headers.filter(h=>sourceHeaders[h]).map(h=>[h,sourceHeaders[h]]));const actualHeaders=Object.fromEntries(headers.filter(h=>b.headers[h]).map(h=>[h,b.headers[h]]));const expected={status,headers:expectedHeaders,body:x},actual={status:b.statusCode,headers:actualHeaders,body:y};checks.push({path:s.path,method,expected,actual,passed:status===b.statusCode&&isDeepStrictEqual(expected,actual)});}catch(error){checks.push({path:s.path,method,passed:false,error:error.message});}}
 }catch(error){checks.push({path:entry,method:'IMPORT',passed:false,error:(error.stack||error.message).slice(0,6000)});}
 finally{if(server)await new Promise(r=>server.close(r));await baseline?.stop?.();await candidate?.close();await rm(scratch,{recursive:true,force:true})}
 return {checks,installStep:baselineInstall};
}

