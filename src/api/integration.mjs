import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {writeFile,readdir} from 'node:fs/promises';
import {adbCommand} from '../runtime/android-emulator.mjs';
import {runProcess} from '../runtime/subprocess.mjs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {readFile,stat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';

const base=join(process.env.LOCALAPPDATA||homedir(),'Cipher');
const read=path=>readFile(path,'utf8').catch(()=> '');
const size=async path=>(await stat(path).catch(()=>null))?.size||0;

export async function integrationStatus(dir){
  const log=(await read(join(dir,'integration.log'))).trim().split(/\r?\n/).filter(Boolean);
  const last=log.at(-1)||'';
  const passed=last.includes('Passed combined verification.');
  const failed=last.includes('Stopped:');
  const building=log.some(line=>line.includes('Building combined APK'));
  const total=Number(log.join('\n').match(/Combining (\d+) verified changes/)?.[1]||0);
  const history=await read(join(dir,'project','.git','logs','HEAD'));
  const commits=history.split('\n').filter(line=>line.includes('\tcommit: Integrate '));
  const merged=commits.length;
  const status=passed?'Verified':failed?'Stopped':building?'Building and testing':total?'Combining changes':last?'Waiting for queue':'No integration scheduled';
  const apk=passed?await size(join(dir,'verified.apk')):0;
  const zip=passed||building?await size(join(dir,'source.zip')):0;
  const lines=commits.map(line=>{
    const [,stamp,name]=line.match(/ (\d+) [+-]\d+\tcommit: Integrate (.*)/)||[];
    return stamp?new Date(Number(stamp)*1000).toISOString()+' Merged '+name:'';
  });
  const tail=failed?(await read(join(dir,'gradle.log'))).trim().split('\n').slice(-15):[];
  return {status,total,merged,apk,zip,log:[...[...log,...lines.filter(Boolean)].sort(),...tail]};
}

async function adb(...args){
  return (await runProcess(adbCommand(),args,{timeout:90000})).stdout.trim();
}

export async function openCombined(folder,queue,command=adb){
  const dir=join(folder,queue+'-combined');
  const state=await integrationStatus(dir);
  if(!state.apk||!state.total||state.total!==state.merged)throw Error('Combined APK is not verified yet.');
  const queues=(await readdir(folder)).filter(n=>/^ankidroid-queue-\d{14,17}$/.test(n)).sort();
  if(queues.at(-1)!==queue||!await size(join(folder,queue,'summary.json')))throw Error('Wait for the current queue to finish.');
  const apk=join(dir,'verified.apk');
  if(await realpath(apk)!==join(await realpath(folder),queue+'-combined','verified.apk'))throw Error('Unexpected APK location.');
  const marker=join(folder,'manual-preview.json');
  if(await size(marker))throw Error('Remove the current manual preview first.');
  const serial='emulator-5554',avd='MigrationEngineerReview35';
  const device=(...args)=>command('-s',serial,...args);
  const devices=(await command('devices')).trim().split(/\r?\n/).slice(1);
  if(devices.length!==1||!/^emulator-5554\s+device$/.test(devices[0])||
     (await device('emu','avd','name')).split(/[\r\n]/)[0]!==avd)throw Error('Connect the dedicated review emulator.');
  if((await device('shell','pm','list','packages','com.ichi2.anki')).includes('package:'))throw Error('AnkiDroid is already installed. Use a clean review emulator.');
  if(!(await device('install',apk)).includes('Success'))throw Error('Combined APK install failed.');
  await writeFile(marker,JSON.stringify({serial,avd,name:'Cumulative AnkiDroid',queue}),{flag:'wx'});
  const result=await device('shell','monkey','-p','com.ichi2.anki.debug','-c','android.intent.category.LAUNCHER','1');
  if(!result.includes('Events injected: 1'))throw Error('Installed. Open AnkiDroid from the emulator home screen.');
  return {installed:true};
}

export function registerIntegration(app){
  app.post('/api/integration/:queue/open',async(req,reply)=>{
    if(!/^http:\/\/(localhost|127\.0\.0\.1):4317$/.test(req.headers.origin||'')||
       req.headers['x-cipher-final']!=='1'||!/^ankidroid-queue-\d{14,17}$/.test(req.params.queue))
      return reply.code(403).send();
    const lock=new DatabaseSync(join(tmpdir(),'cipher-ankidroid-emulator.sqlite'));
    try{
      lock.exec('BEGIN IMMEDIATE');
      return await openCombined(base,req.params.queue);
    }catch(e){return reply.code(409).send({message:e.code==='ERR_SQLITE_ERROR'?'Emulator busy. Try again after verification.':e.message})}
    finally{lock.close()}
  });
  app.get('/api/integration/:queue/:item',async(req,reply)=>{
    const {queue,item}=req.params;
    if(!/^ankidroid-queue-\d{14,17}$/.test(queue))return reply.code(404).send();
    const dir=join(base,queue+'-combined');
    reply.header('Cache-Control','no-store');
    const state=await integrationStatus(dir);
    if(item==='status')return state;
    const name=item==='apk'?'verified.apk':item==='zip'?'source.zip':null;
    if(!name||!state[item])return reply.code(404).send();
    const file=join(dir,name);
    if(await realpath(file)!==join(await realpath(base),queue+'-combined',name))return reply.code(403).send();
    return reply.header('Content-Disposition','attachment; filename="AnkiDroid-'+name+'"')
      .header('Content-Length',state[item]).type('application/octet-stream').send(createReadStream(file));
  });
}
