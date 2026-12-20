import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {migrateModules,planModules} from '../src/engine/module-migration.mjs';
import {removeCandidateArchive} from '../src/runtime/candidate-workspace.mjs';

test('a scoped 256-module migration preserves imports and executes the candidate',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'scale-chain-'));
 const git=(...args)=>execFileSync('git',args,{cwd:directory,stdio:'ignore'});
 let archive;
 try{
   await mkdir(join(directory,'src'));
   await writeFile(join(directory,'package.json'),JSON.stringify({name:'scale-fixture',type:'module',scripts:{build:'tsc'}}));
   for(let i=0;i<256;i++){
     const code=i===0?'export const total:number=1;':
       "import {total as previous} from './step-"+(i-1)+".ts'; export const total:number=previous+1;";
     await writeFile(join(directory,'src','step-'+i+'.ts'),code);
   }
   await writeFile(join(directory,'src','main.ts'),"import {total} from './step-255.ts';console.log(total);");
   await writeFile(join(directory,'outside.ts'),'export const outside=0;');
   git('init','-q');git('add','.');git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','scale fixture');
   const input={directory,scope:'src',sourceTechnology:'typescript',targetTechnology:'javascript'};
   const plan=await planModules(input);
   assert.equal(plan.selectedFiles.length,257);
   assert.ok(!plan.selectedFiles.includes('outside.ts'));
   // Full conversion includes the external file so the TypeScript build step can be removed.
   const result=await migrateModules({...input,scope:undefined,application:true,appRoot:'src/main.ts',expectedText:'256',useModel:false});
   archive=result.candidateArchive;
   assert.equal(result.convertedCount,258);
   assert.equal(result.checks[0]?.actual,'256');
   assert.equal(result.smokePassed,true,result.error);
   assert.match(await readFile(join(directory,'src','step-255.ts'),'utf8'),/total:number/);
 }finally{
   if(archive)await removeCandidateArchive(archive);
   await rm(directory,{recursive:true,force:true});
 }
});
