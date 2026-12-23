import {appendFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {adbCommand} from '../../src/runtime/android-emulator.mjs';
import {runProcess} from '../../src/runtime/subprocess.mjs';
import {change,loadControl} from '../diary/control.mjs';
import {cases} from '../diary/cases.mjs';
import {captureScreen} from '../diary/screen.mjs';

const id=process.argv[2];
if(!/^diary-\d{17}$/.test(id))throw Error('Supply the Diary rehearsal folder name');
const dir=join(process.env.LOCALAPPDATA,'Cipher',id);
const variant=process.argv[3]==='baseline'?'baseline':'candidate';
const index=process.argv[4]===undefined?null:Number(process.argv[4]);
const scenario=cases[index];
if(index!==null&&!scenario)throw Error('Unknown Diary scenario');
const apk=join(dir,variant==='baseline'?'baseline.apk':'Diary-debug.apk');
const pkg='org.billthefarmer.diary';
const adb=async (...args)=>(await runProcess(adbCommand(),['-s','emulator-5554',...args],{timeout:60000})).stdout.trim();
async function record(stage,data={}){
  const time=new Date().toISOString();
  console.log(time,stage);
  await appendFile(join(dir,'events.jsonl'),JSON.stringify({time,kind:'emulator',variant,index,stage,...data})+'\n');
}
async function screen(){
  return captureScreen(adb,record);
}
async function tap(xml,attribute){
  const tag=xml.split('<node ').find(row=>row.includes(attribute));
  const bounds=tag?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if(!bounds)throw Error('Missing control '+attribute);
  const [,x,y,r,b]=bounds.map(Number);
  await adb('shell','input','tap',String((x+r)>>1),String((y+b)>>1));
}
async function launch(expected=''){
  await adb('shell','am','force-stop',pkg);
  await adb('shell','sleep','2');
  await adb('shell','am','start','-W','-f','0x10008000','-n',pkg+'/.Diary');
  await adb('shell','sleep','3');
  for(let attempt=0;attempt<10;attempt++){
    const xml=await screen();
    if(xml.includes('com.android.launcher3:id/')&&attempt<3){
      await adb('shell','am','start','-W','-f','0x10008000','-n',pkg+'/.Diary');
      continue;
    }
    if(xml.includes('package="com.android.permissioncontroller"')&&xml.includes('permission_deny')){
      await tap(xml,'permission_deny');
      continue;
    }else if(xml.includes('Access all files')&&xml.includes(pkg)){
      await adb('shell','input','keyevent','BACK');
    }else if(xml.includes(pkg+':id/edit"')){
      await tap(xml,pkg+':id/edit"');
    }else if(xml.includes('android.widget.EditText')&&xml.includes(pkg)&&xml.includes(expected))return xml;
  }
  throw Error('Diary editor did not open');
}
async function check(){
  if((await adb('emu','avd','name')).split(/\s/)[0]!=='MigrationEngineerReview35')throw Error('Wrong AVD');
  const sha256=createHash('sha256').update(await readFile(apk)).digest('hex');
  await record('Installing debug APK',{sha256,scenario});
  if(!(await adb('install','-r',apk)).includes('Success'))throw Error('Installation failed');
  await adb('shell','sleep','4');
  // Only the debug app's own storage is used. No shared-storage permission.
  const token='Cipher'+Date.now();
  const folder='/data/user/0/'+pkg+'/files/'+token;
  const prefs='shared_prefs/'+pkg+'_preferences.xml';
  const privateShell=cmd=>adb('shell',"run-as "+pkg+" sh -c '"+cmd+"'");
  await adb('shell','am','force-stop',pkg);
  await privateShell('mkdir -p shared_prefs '+folder+' && if test -f '+prefs+
    '; then cp '+prefs+' '+folder+'/original.xml; fi');
  try{
    const settings=scenario?'<boolean name="pref_markdown" value="'+scenario.markdown+'" />':'';
    const config='<map><string name="pref_folder">'+folder+'</string>'+settings+'</map>';
    await privateShell('echo "'+config.replaceAll('"','\\"')+'" > '+prefs);
    if(scenario){
      const {day,layout,payload,expected}=scenario;
      const prefix=folder+'/'+day;
      await privateShell('mkdir -p '+prefix.slice(0,-3));
      for(const ext of layout==='both'?['md','txt']:[layout]){
        const content=Buffer.from(ext+'Entry '+payload).toString('base64');
        await privateShell('echo '+content+' | base64 -d > '+prefix+'.'+ext);
      }
      const page=await launch();
      await tap(page,pkg+':id/prevEntry"');
      for(let attempt=0;attempt<6;attempt++){
        const xml=await screen();
        if(xml.includes(pkg+':id/edit"'))await tap(xml,pkg+':id/edit"');
        else if(xml.includes('android.widget.EditText')&&
          xml.replace(/&#(\d+);/g,(_,point)=>String.fromCodePoint(Number(point))).includes(expected+'Entry '+payload)){
          await record('Historical entry and format selection passed',{day,expected});
          return;
        }
      }
      throw Error('Historical entry mismatch at '+day+' for '+layout);
    }
    const initial=await launch();
    await tap(initial,'class="android.widget.EditText"');
    for(const character of token){
      await adb('shell','input','text',character);
      await adb('shell','sleep','0.15');
    }
    await adb('shell','sleep','1');
    const edited=await screen();
    const visible=edited.replace(/&#(\d+);/g,(_,point)=>String.fromCodePoint(Number(point)));
    if(!visible.includes(token))throw Error('Diary editor did not receive typed text');
    await tap(edited,pkg+':id/accept"');
    let saved='';
    for(let attempt=0;attempt<8&&!saved.includes(token);attempt++){
      await adb('shell','sleep',String(Math.min(attempt+1,3)));
      saved=await privateShell('find '+folder+' -type f ! -name original.xml -exec cat {} \\;')
        .catch(()=> '');
    }
    if(!saved.includes(token))
      throw Error('Diary did not persist the typed entry');
    await record('Entry saved to private test directory');
    await launch(token);
    await record('Saved rehearsal entry restored after cold launch');
    await checkSettings(sha256);
  }finally{
    await adb('shell','am','force-stop',pkg);
    await privateShell('if test -f '+folder+'/original.xml; then cp '+folder+
      '/original.xml '+prefs+'; else rm -f '+prefs+'; fi');
    await record('Original preferences restored');
  }
}
async function checkSettings(sha256){
  await adb('shell','input','keyevent','MENU');
  await tap(await screen(),'text="Settings"');
  for(let i=0;i<6;i++){
    const page=await screen();
    if(page.includes('Version 1.106')){
      await tap(page,'text="Version 1.106');
      const dialog=await screen();
      if(!dialog.includes('GPLv3')||!dialog.includes('Version 1.106'))throw Error('About screen mismatch');
      await record('Settings and About passed',{sha256});
      return;
    }
    if(!page.includes(pkg))throw Error('Settings no longer visible');
    await adb('shell','input','swipe','180','550','180','70','120');
  }
  throw Error('About preference not found');
}
const managed=!!loadControl(dir);
if(managed)change(dir,s=>{s.devicePid=process.pid});
try{await check()}catch(error){await record('Verification failed',{message:error.message});throw error}
finally{if(managed)change(dir,s=>{s.devicePid=null})}

