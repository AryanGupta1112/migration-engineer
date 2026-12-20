import {dirname,join} from 'node:path';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {convertRepository} from '../src/engine/repository.mjs';
import {runProcess} from '../src/runtime/subprocess.mjs';

const directory=await mkdtemp(join(tmpdir(),'migration-demo-repo-'));
try{
const source=fileURLToPath(new URL('../demo-repository',import.meta.url));
await cp(source,directory,{recursive:true,filter:path=>!path.split(/[\\/]/).some(part=>part==='.git'||part==='node_modules')});
const git=(...args)=>runProcess('git',args,{cwd:directory,timeout:15000});
await git('init','-q');
await git('add','.');
await git('-c','user.name=Migration demo','-c','user.email=demo@example.invalid','commit','-qm','Demo fixture');
const result=await convertRepository({
  directory,
  revision:'HEAD',
  useModel:false,
  scenarios:[
    {method:'GET',path:'/health'},
    {method:'GET',path:'/items/42'},
    {method:'GET',path:'/users/1',headers:{authorization:'Bearer demo-token'}},
    {method:'POST',path:'/items',headers:{'content-type':'application/json'},body:{name:'Grace'}}
  ],
  onProgress:step=>console.log('STEP',step)
});
console.log('RESULT',result.status);
console.log('Converted:',result.files.join(', ')||'none');
console.log('Unsupported:',result.failures.map(item=>item.file).join(', ')||'none');
console.log('Build checks:',result.build.steps.map(step=>(step.passed?'PASS ':'FAIL ')+step.command).join('; ')||'skipped');
console.log('HTTP scenarios:',result.checks.map(check=>(check.passed?'PASS ':'FAIL ')+check.method+' '+check.path).join('; ')||'none');
if(result.candidateArchive){const {stdout}=await runProcess('tar',['-tf',result.candidateArchive],{timeout:30000,maxBuffer:8*1024*1024});if(/(^|\/)node_modules\//.test(stdout))throw Error('Candidate archive unexpectedly contains installed node_modules.');console.log('Archive entries:',stdout.split(/\r?\n/).filter(Boolean).length,'(dependency directories excluded)');}
if(result.candidateArchive)await rm(dirname(result.candidateArchive),{recursive:true,force:true});
if(!result.build.passed||result.checks.some(check=>!check.passed))process.exitCode=1;
}finally{await rm(directory,{recursive:true,force:true})}
