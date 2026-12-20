import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {migrateModules} from '../../src/engine/module-migration.mjs';
import {removeCandidateArchive} from '../../src/runtime/candidate-workspace.mjs';
import assert from 'node:assert/strict';
const directory=await mkdtemp(join(tmpdir(),'migration-interactions-'));
const git=(...args)=>execFileSync('git',args,{cwd:directory});
let archive;
try{
 await writeFile(join(directory,'package.json'),JSON.stringify({name:'example',type:'module',scripts:{build:'tsc && vite build'},devDependencies:{typescript:'^5.9.0',vite:'^7.0.0'}}));
 await writeFile(join(directory,'tsconfig.json'),JSON.stringify({include:['*.ts']}));
 await writeFile(join(directory,'index.html'),'<input><button>Save</button><output></output><script type="module" src="./app.ts"></script>');
 await writeFile(join(directory,'app.ts'),"import {hello} from './hello.ts';document.querySelector('button')!.onclick=()=>document.querySelector('output')!.textContent=hello(document.querySelector('input')!.value);");
 await writeFile(join(directory,'hello.ts'),"export const hello=(name:string)=>'Hello '+name;");
 git('init','-q');git('add','.');git('-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','fixture');
 const events=[];
 const result=await migrateModules({directory,application:true,appRoot:'app.ts',sourceTechnology:'typescript',targetTechnology:'javascript',expectedText:'Hello Ada',browserSteps:[{action:'fill',selector:'input',value:'Ada'},{action:'click',selector:'button'},{action:'expect',selector:'output',value:'Hello Ada'}],report:event=>events.push(event)});
 archive=result.candidateArchive;
 console.log(result.checks,events.filter(e=>e.kind==='Browser'));
 assert.ok(result.smokePassed,result.error||'Interaction failed');
 assert.equal(JSON.parse(result.artifacts.find(a=>a.file==='package.json').preview).scripts.build,'vite build');
 assert.equal(events.filter(e=>e.kind==='Browser'&&e.passed).length,3);
}finally{if(archive)await removeCandidateArchive(archive);await rm(directory,{recursive:true,force:true})}
