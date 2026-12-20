import {runProcess} from './subprocess.mjs';
import {tmpdir} from 'node:os';
import {join,resolve,sep,basename,dirname} from 'node:path';
import {mkdtemp,writeFile,mkdir,lstat,realpath,rm,readdir,stat} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { ZipArchive }=require('archiver');

const exec=runProcess;
export async function buildCandidate({repository,commit,entry,output,changes=[],signal,generated=false,deferArchive=false}) {
  const root=await mkdtemp(join(tmpdir(),'nightshift-candidate-'));
  try {
  const tar=join(root,'source.tar');
  await exec('git',['--no-replace-objects','archive','--format=tar','--output='+tar,commit],{cwd:repository,timeout:120000,signal});
  if((await stat(tar)).size>1024*1024*1024)throw Error('Committed checkout exceeds the 1 GiB workspace limit.');
  const project=join(root,'project');
  await mkdir(project);
  const tree=await exec('git',['--no-replace-objects','ls-tree','-r','-z',commit],{cwd:repository,timeout:60000,maxBuffer:16*1024*1024,signal});
  const links=tree.stdout.split('\0').filter(row=>row.startsWith('120000 blob ')).map(row=>row.slice(row.indexOf('\t')+1));
  const exclude=[];
  if(links.length){
    if(links.some(path=>!/^[\w./ @()-]+$/.test(path)))throw Error('Repository contains a symbolic link with an unsupported path.');
    const list=join(root,'archive-excludes.txt');
    await writeFile(list,links.join('\n')+'\n');
    exclude.push('-X',list);
  }
  try{await exec('tar',[...exclude,'-xf',tar,'-C',project],{timeout:120000,signal});}
  catch(error){
    signal?.throwIfAborted();
    throw Error('Could not extract committed source: '+(error.stderr?.trim().slice(0,1800)||error.message),{cause:error});
  }
  const safeRoot=await realpath(project);
  async function safeTarget(relative) {
    const path=resolve(project,relative);
    if(!path.startsWith(project+sep))throw Error('Candidate path escapes its workspace.');
    const parent=await realpath(join(path,'..'));
    if(parent!==safeRoot&&!parent.startsWith(safeRoot+sep))throw Error('Candidate parent escapes its workspace through a symlink.');
    try{if((await lstat(path)).isSymbolicLink())throw Error('Refusing to overwrite a candidate symlink.');}catch(error){if(error.code!=='ENOENT')throw error;}
    return path;
  }
  if(generated){
    const folder=join(project,'migration-output');
    await mkdir(folder);
    for(const {file} of changes){
      if(!/^migration-output\/(?:[\w .@()-]+\/)*[\w .@()-]+$/.test(file)||file.split('/').some(x=>x==='.'||x==='..'))throw Error('Invalid generated path.');
      await mkdir(dirname(join(project,file)),{recursive:true});
    }
  }
  const target=await safeTarget(entry);
  await writeFile(target,output);
  for(const change of changes){
    const path=await safeTarget(change.file);
    await writeFile(path,change.output);
  }
  const archive=join(root,basename(repository)+(generated?'-modules.zip':'-fastify.zip'));
  if(deferArchive)return {candidatePath:project,candidateArchive:archive,omittedLinks:links};
  await new Promise((resolveZip,reject)=>{
    const file=createWriteStream(archive),zip=new ZipArchive({zlib:{level:6}});let bytes=0,settled=false;
    const fail=error=>{if(settled)return;settled=true;zip.abort();file.destroy();reject(error)};
    file.on('close',()=>{if(!settled){settled=true;resolveZip()}});file.on('error',fail);zip.on('error',fail);
    zip.on('data',chunk=>{bytes+=chunk.length;if(bytes>100*1024*1024)fail(new Error('Candidate archive exceeds the 100 MiB limit.'))});
    zip.pipe(file);zip.glob('**/*',{cwd:project,dot:true,ignore:['node_modules/**','**/node_modules/**']});zip.finalize();
  });
  return {candidatePath:project,candidateArchive:archive,omittedLinks:links};
  } catch(error) { await rm(root,{recursive:true,force:true}); throw error; }
}

function rootFromArtifact(path) {
  const root=resolve(dirname(path));
  if(!basename(root).startsWith('nightshift-candidate-')||!root.startsWith(resolve(tmpdir())+sep))return null;
  return root;
}
export async function finishCandidate(candidatePath) {
  const root=rootFromArtifact(candidatePath);
  if(!root)return false;
  await rm(candidatePath,{recursive:true,force:true});
  await rm(join(root,'source.tar'),{force:true});
  return true;
}
export async function removeCandidateArchive(archivePath) {
  const root=rootFromArtifact(archivePath);
  if(!root||!basename(archivePath).match(/-(fastify|modules)\.zip$/))return false;
  await rm(root,{recursive:true,force:true});
  return true;
}
export async function cleanupAbandonedCandidates(referencedArchives,olderThanMs=24*60*60*1000) {
  void referencedArchives;
  const now=Date.now();
  for(const name of await readdir(tmpdir())) {
    if(!name.startsWith('nightshift-candidate-'))continue;
    const root=join(tmpdir(),name);
    let info;try{info=await stat(root);}catch{continue;}
    if(!info.isDirectory()||now-info.mtimeMs<olderThanMs)continue;
    const archive=(await readdir(root)).find(file=>file.match(/-(fastify|modules)\.zip$/));
    if(archive){
      await rm(join(root,'application'),{recursive:true,force:true});
      await rm(join(root,'project'),{recursive:true,force:true});
      await rm(join(root,'source.tar'),{force:true});
    } else await rm(root,{recursive:true,force:true});
  }
}


