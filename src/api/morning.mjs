import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';

export async function morning(run,batches){
  const details=[];
  for(const result of run.results){
    const b=batches.find(item=>item.name===result.name);
    if(!b)continue;
    const dir=join(run.dir,b.name);
    const files=await readdir(dir).catch(()=>[]);
    const reports=files.filter(f=>f.endsWith('.xml'));
    const final=reports.filter(f=>f.startsWith('candidate-')).sort().at(-1)?.split('-')[1];
    let baseline=0,candidate=0;
    for(const f of reports){
      const xml=await readFile(join(dir,f),'utf8');
      const count=xml.match(/<testcase\b/g)?.length||0;
      if(f.startsWith('baseline-'))baseline+=count;
      if(final&&f.startsWith('candidate-'+final+'-'))candidate+=count;
    }
    details.push({...result,file:b.file,baseline,candidate,repairs:files.filter(f=>/^failure-|^proposal-error/.test(f)).length});
  }
  return {status:run.status,started:run.started,passedMs:run.passedMs,dir:run.dir,details,
    remaining:run.total-details.length,restarts:run.restarts};
}

export async function qualityGate(){
  const key=process.env.SONAR_PROJECT_KEY;
  if(!key)return {status:'Not configured'};
  const query=new URLSearchParams({projectKey:key,branch:'main'});
  const headers=process.env.SONAR_TOKEN?{Authorization:'Bearer '+process.env.SONAR_TOKEN}:{};
  const link='https://sonarcloud.io/dashboard?id='+encodeURIComponent(key);
  try{
    const res=await fetch('https://sonarcloud.io/api/qualitygates/project_status?'+query,{headers,signal:AbortSignal.timeout(7000)});
    if(!res.ok)return {status:'Unavailable (HTTP '+res.status+')',link};
    const {projectStatus}=await res.json();
    return {status:projectStatus.status,link,conditions:projectStatus.conditions};
  }catch{return {status:'Unavailable',link}}
}
