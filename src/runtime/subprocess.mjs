import {spawn} from 'node:child_process';

export function runProcess(command,args,options={}){
 return new Promise((resolve,reject)=>{
  const {signal,input,onOutput,timeout=120000,maxBuffer=8*1024*1024,encoding='utf8',...spawnOptions}=options;
  const child=spawn(command,args,{...spawnOptions,stdio:[input===undefined?'ignore':'pipe','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'});
  if(child.stdin){child.stdin.on('error',()=>{});child.stdin.end(input);}
  const stdout=[],stderr=[];let outBytes=0,errBytes=0,closed=false,terminationError=null;
  const capture=(list,which,chunk)=>{onOutput?.(chunk,which);const current=which==='stdout'?outBytes:errBytes;const room=Math.max(0,maxBuffer-current);if(room){list.push(chunk.subarray(0,room));if(which==='stdout')outBytes+=Math.min(room,chunk.length);else errBytes+=Math.min(room,chunk.length);}if(chunk.length>room&&!terminationError){terminationError=new Error('Command output exceeded '+maxBuffer+' bytes.');terminate();}};
  child.stdout.on('data',chunk=>capture(stdout,'stdout',chunk));child.stderr.on('data',chunk=>capture(stderr,'stderr',chunk));
  const toBuffer=chunks=>Buffer.concat(chunks);const format=chunks=>{const value=toBuffer(chunks);if(encoding==='buffer')return value;let text=value.toString(encoding||'utf8');for(const [key,secret]of Object.entries(process.env))if(/(?:API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)/i.test(key)&&secret&&secret.length>=4)text=text.replaceAll(secret,'[REDACTED]');return text;};
  const terminate=()=>{if(closed)return;if(process.platform==='win32'&&child.pid){const killer=spawn('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true});killer.on('error',()=>{});child.kill();}else if(child.pid){try{process.kill(-child.pid,'SIGKILL')}catch{child.kill('SIGKILL')}}};
  const timer=timeout>0?setTimeout(()=>{terminationError=new Error('Command timed out after '+timeout+' ms.');terminationError.code='ETIMEDOUT';terminate()},timeout):null;
  const abort=()=>{terminationError=signal?.reason instanceof Error?signal.reason:new Error('Command cancelled.');terminationError.code='ABORT_ERR';terminate()};
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  child.once('error',error=>{closed=true;if(timer)clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(error)});
  child.once('close',(code,signalName)=>{closed=true;if(timer)clearTimeout(timer);signal?.removeEventListener('abort',abort);const result={stdout:format(stdout),stderr:format(stderr)};if(terminationError){Object.assign(terminationError,result);reject(terminationError)}else if(code!==0){const error=new Error(command+' exited with code '+code+(signalName?' ('+signalName+')':''));error.code=code;Object.assign(error,result);reject(error)}else resolve(result)});
 });
}
