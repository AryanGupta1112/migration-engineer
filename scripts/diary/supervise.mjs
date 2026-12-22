import {spawn} from 'node:child_process';
import {mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {change,loadControl} from './control.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const [mode,source,id]=process.argv.slice(2);
if(!/^diary-\d{17}$/.test(id))throw Error('Invalid run ID');
const root=join(process.env.LOCALAPPDATA,'Cipher',id);
const runner=fileURLToPath(new URL('./run.mjs',import.meta.url));
export function alive(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return true}catch{return false}
}
if(mode==='--retry-checks'){
  const previous=loadControl(root);
  if(previous?.status!=='Failed'||!previous.completed['candidate-device']||previous.mode!=='--extended')
    throw Error('Expected a failed extended comparison run');
  await copyFile(join(root,'comparison.json'),join(root,'comparison-before-'+Date.now()+'.json'));
  change(root,s=>{
    if(s.status!=='Failed'||alive(s.devicePid))throw Error('Run is busy');
    for(const [key,value] of Object.entries(s.completed)){
      if((key.startsWith('pair-')&&value.candidate!=='passed')||
         (key.startsWith('case-')&&value.status==='failed'))delete s.completed[key];
    }
    s.status='Running';s.supervisor=process.pid;
    return 'Manual retry of failed comparisons after interruption';
  });
}else if(mode==='--recover'){
  change(root,s=>{
    if(alive(s.supervisor)||alive(s.pid)||alive(s.devicePid)||['Stopped','Finished','Failed','Stopping'].includes(s.status))
      throw Error('Run is not interrupted');
    s.status='Running';s.supervisor=process.pid;
    return 'Manual recovery requested';
  });
}else{
  await mkdir(root);
  change(root,()=> 'Supervisor started',{mode,source,supervisor:process.pid,activeMs:0,status:'Running',completed:{},attempt:0});
}
for(let retry=0;retry<2;retry++){
  const s=loadControl(root);
  const child=spawn(process.execPath,[runner,s.mode,s.source,id,'--managed'],{stdio:'inherit',windowsHide:true});
  const result=await new Promise(resolve=>{
    child.once('error',()=>resolve('spawn error'));
    child.once('exit',(code,signal)=>resolve(signal||code));
  });
  const state=loadControl(root);
  if(['Finished','Stopped','Failed'].includes(state.status))break;
  // The device child can outlive its worker. Let it restore app preferences.
  while(alive(loadControl(root).devicePid))await delay(1000);
  change(root,s=>{
    s.pid=null;
    if(s.status==='Stopping'){s.status='Stopped';return 'Stopped after worker exit'}
    if(retry)s.supervisor=null;
    return 'Unexpected worker exit ('+result+'). '+(retry?'Manual recovery required':'Restarting from checkpoint');
  });
  if(state.status==='Stopping')break;
}
