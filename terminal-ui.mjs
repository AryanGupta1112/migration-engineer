import {execFileSync} from 'node:child_process';
import {stat,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {emitKeypressEvents} from 'node:readline';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const input=process.stdin, out=process.stdout;
const color=(code,text)=>process.env.NO_COLOR?text:'\x1b['+code+'m'+text+'\x1b[0m';
const red=text=>color('1;31',text);
const faint=text=>color('2',text);
const cats=[
 [' /\\_/\\  ','( o.o ) ',' / > \\~ '],
 [' /\\_/\\  ','( o.o ) ',' / > \\_ '],
 [' /\\_/\\  ','( -.- ) ',' / > \\_ '],
 [' /\\_/\\  ','( ^.^ ) ',' / > \\~ '],
 [' /\\_/\\  ','( o.o ) ',' / > \\~ ']
];
const reduced=process.env.MIGRATION_REDUCE_MOTION==='1';
const pick=items=>items[Math.floor(Math.random()*items.length)];
const dialogue={
 source:['What did we start with? My whiskers are ready.','Pick our starting point. I brought a tiny map.'],
 target:['Where shall we land? I always land on my paws.','New home, same favorite sunbeam. Pick a target.'],
 action:['We can peek at the plan or get our paws to work.','Want a look around first? Inspecting is free of cat naps.'],
 review:['One last look. Even cats measure before a big jump.','Everything packed? I counted the checklist twice.'],
 work:['I am supervising from a very important cardboard box.','Paws off the keyboard. Whiskers on the build.','If a build trips, we get back up and check the logs.'],
 done:['A little victory stretch. You earned it.','That calls for a celebratory tail wiggle.'],
 failed:['Take a breath. The logs show where we landed.','Even cats miss a jump. Let’s look at what happened.']
};
const limit=(text,width)=>text.length>width?text.slice(0,width-1)+'…':text;
const safe=text=>String(text).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'');

function choose(title,options,stage,details=[]){
 emitKeypressEvents(input);
 return new Promise(resolve=>{
   let selected=0,frame=0,drawn=false,query='',filtering=false;
   const line=pick(dialogue[stage]);
   const matches=()=>options.filter(option=>option.toLowerCase().includes(query.toLowerCase()));
   const redraw=()=>{
     const width=Math.max(20,Math.min(76,(out.columns||80)-1));
     const visible=matches();
     const summary=details.slice(0,Math.max(0,(out.rows||24)-16));
     const size=Math.min(visible.length,8,Math.max(1,(out.rows||24)-12-summary.length));
     const start=Math.max(0,Math.min(selected-Math.floor(size/2),visible.length-size));
     const cat=cats[reduced?0:frame%cats.length];
     const speech=limit(reduced?line:line.slice(0,12+frame++*12),width);
     const lines=[red(cat[0])+'  '+red('MIGRATION ENGINEER'),red(cat[1])+'  '+faint('Local migration console'),red(cat[2]),
       color('3;31',speech),faint('─'.repeat(width)),color('1',limit(title,width)),...summary.map(s=>faint(limit(s,width))),
       ...(filtering||query?[faint('Filter  ')+limit(query+'_',width-8)]:[]),
       ...(!visible.length?[faint('  No matches')]:visible.slice(start,start+size).map((label,i)=>start+i===selected?red('  > '+limit(label,width-4)):'    '+limit(label,width-4))),
       '',faint(limit('↑ ↓ Move · / Filter · Enter Select · Esc Exit',width))];
     out.write((drawn?'\x1b[H':'\x1b[?1049h\x1b[?25l')+lines.join('\x1b[K\n')+'\x1b[J');
     drawn=true;
   };
   const raw=input.isRaw;
   const finish=value=>{
     clearInterval(timer);input.off('keypress',key);out.off('resize',redraw);
     input.setRawMode(raw);input.pause();out.write('\x1b[?25h\x1b[?1049l');
     resolve(value);
   };
   const key=(typed,k={})=>{
     if(k.ctrl&&k.name==='c')return finish(null);
     if(k.name==='escape'){
       if(filtering||query){filtering=false;query='';selected=0;redraw();return}
       return finish(null);
     }
     const visible=matches();
     if(k.name==='return'&&visible.length)return finish(visible[selected]);
     if(k.name==='up'&&visible.length)selected=(selected+visible.length-1)%visible.length;
     else if(k.name==='down'&&visible.length)selected=(selected+1)%visible.length;
     else if(k.name==='home')selected=0;
     else if(k.name==='end')selected=Math.max(0,visible.length-1);
     else if(typed==='/'&&!filtering)filtering=true;
     else if(filtering&&k.name==='backspace'){query=query.slice(0,-1);selected=0;}
     else if(filtering&&typed&&/^[\w -]+$/.test(typed)){query=(query+typed).slice(0,40);selected=0;}
     else return;
     redraw();
   };
   input.setRawMode(true);input.resume();
   input.on('keypress',key);out.on('resize',redraw);
   const timer=reduced?undefined:setInterval(redraw,185);
   redraw();
 });
}

export async function terminalUI(pairs){
 const sources=[...new Set(pairs.map(pair=>pair.source))];
 const answers={repo:process.cwd(),revision:'HEAD',archive:'',checks:'',model:true};
 let args,action;
 let step=0;
 const chooseSetting=(title,options,details)=>choose(title,options,'review',details);
 async function field(title,hint,initial,validate){
   const prompt=createInterface({input,output:out});
   const controller=new AbortController();
   prompt.once('SIGINT',()=>controller.abort());
   try{
     console.log('\n'+red('MIGRATION ENGINEER')+'  '+title);
     console.log(faint(hint+'\nEnter accepts the default ? /back returns to the previous step.'));
     let current=initial;
     for(;;){
       const answer=await prompt.question('> '+(current?'['+current+'] ':''),{signal:controller.signal});
       if(answer.trim()==='/back')return null;
       current=answer.trim().replace(/^"([^"]*)"$/,'$1')||current;
       try{return await validate(current)}
       catch(error){console.log(red(error.message))}
     }
   }catch(error){if(error.name==='AbortError'||error.code==='ERR_USE_AFTER_CLOSE')return null;throw error}
   finally{prompt.close()}
 }
 async function zip(path){
   if(!path)throw Error('Enter a path ending in .zip.');
   const destination=resolve(path);
   if(!/\.zip$/i.test(destination))throw Error('The archive name must end in .zip.');
   if(!(await stat(dirname(destination)).catch(()=>null))?.isDirectory())throw Error('The destination folder does not exist.');
   if(await stat(destination).catch(()=>null))throw Error('That file already exists. Choose another name.');
   return destination;
 }
 async function checkFile(path){
   if(!path)throw Error('Enter the path to a JSON file.');
   let checks;
   try{checks=JSON.parse(await readFile(path,'utf8'))}catch{throw Error('Could not read a valid JSON file at that path.')}
   if(!Array.isArray(checks)||checks.length>25||checks.some(check=>!check||typeof check!=='object'||(answers.target==='fastify'?typeof check.path!=='string':!['fill','click','expect'].includes(check.action)||typeof check.selector!=='string'||check.action!=='click'&&typeof check.value!=='string')))throw Error('Use an array of up to 25 valid verification steps.');
   return resolve(path);
 }
 for(;;){
   if(step===0){
     const value=await choose('01  Source technology',sources,'source');
     if(!value)return;
     if(value!==answers.source)answers.target=undefined;
     answers.source=value;step++;
   }else if(step===1){
     const value=await choose('02  Target technology',pairs.filter(pair=>pair.source===answers.source).map(pair=>pair.target),'target',[answers.source+' ? ?']);
     if(!value){step--;continue}
     if(value!==answers.target)answers.checks='';
     answers.target=value;step++;
   }else if(step===2){
     const value=await choose('03  Choose an action',['Inspect plan','Run migration'],'action',[answers.source+' ? '+answers.target]);
     if(!value){step--;continue}
     action=value;step++;
   }else if(step===3){
     const value=await field('04  Source repository','Use this folder or paste the full path to another Git repository.',answers.repo,path=>{
       try{execFileSync('git',['rev-parse','--show-toplevel'],{cwd:path,stdio:'pipe',timeout:5000})}catch{throw Error('Enter an existing Git working folder.')}
       return resolve(path);
     });
     if(value===null){step--;continue}
     answers.repo=value;step++;
   }else if(step===4){
     const value=await field('05  Git revision','HEAD uses the current commit. You can also enter a branch, tag, or commit ID.',answers.revision,revision=>{
       if(!/^[a-zA-Z0-9_][a-zA-Z0-9._/-]*$/.test(revision))throw Error('Enter a supported branch, tag, or commit ID.');
       try{execFileSync('git',['rev-parse','--verify','--end-of-options',revision+'^{commit}'],{cwd:answers.repo,stdio:'pipe',timeout:5000})}catch{throw Error('Git could not find that committed revision.')}
       return revision;
     });
     if(value===null){step--;continue}
     answers.revision=value;step=9;
   }else if(step===9){
     const value=await chooseSetting('Source scope',['Entire repository','Choose a source folder'],['For large repositories, start with one package or source folder.']);
     if(!value){step=4;continue}
     const scope=value==='Choose a source folder'?await field('Source folder','Use a path relative to the repository, such as packages/app/src.',answers.scope||'',path=>{
       const relative=path.replace(/\/+$/,'');
       if(!/^[\w./-]+$/.test(relative)||relative.startsWith('/')||relative.split('/').some(part=>part==='.'||part==='..'))throw Error('Enter a repository-relative folder.');
       try{
         const type=execFileSync('git',['cat-file','-t',answers.revision+':'+relative],{cwd:answers.repo,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:5000});
         if(type.trim()!=='tree')throw Error();
       }catch{throw Error('The folder is not present at that revision.')}
       return relative;
     }):'';
     if(scope===null)continue;
     answers.scope=scope;
     step=action==='Run migration'?5:8;
   }else if(step===5){
     const value=await chooseSetting('06  Candidate archive',['Let the engine choose','Save to a ZIP path'],['The engine prints the resulting ZIP path when the run finishes.']);
     if(!value){step=9;continue}
     answers.archive=value==='Save to a ZIP path'?await field('Save candidate ZIP','Relative paths resolve from the terminal?s current folder.',answers.archive,zip):'';
     if(answers.archive===null){answers.archive='';continue}
     step++;
   }else if(step===6){
     const value=await chooseSetting('07  Runtime verification',['Use default checks','Load verification JSON'],[answers.target==='fastify'?'Attach HTTP scenarios to compare responses.':'Attach browser actions to check a specific interaction.']);
     if(!value){step--;continue}
     answers.checks=value==='Load verification JSON'?await field('Verification file','Paste a path to a JSON array of verification steps.',answers.checks,checkFile):'';
     if(answers.checks===null){answers.checks='';continue}
     step++;
   }else if(step===7){
     const value=await chooseSetting('08  Model assistance',['Enable conversion and repairs','Disable model'],['Some migration pairs require a model to convert source files.']);
     if(!value){step--;continue}
     answers.model=value==='Enable conversion and repairs';step++;
   }else{
     const running=action==='Run migration';
     const summary=[answers.source+' ? '+answers.target,'Repository  '+answers.repo,'Revision    '+answers.revision];
     summary.push('Scope       '+(answers.scope||'Entire repository'));
     if(running)summary.push('Archive     '+(answers.archive||'Engine location'),'Checks      '+(answers.checks||'Defaults'),'Model       '+(answers.model?'Enabled':'Disabled'));
     const value=await chooseSetting('Review '+action.toLowerCase(),['Continue','Go back','Exit to terminal'],summary);
     if(value==='Exit to terminal')return;
     if(value!=='Continue'){step=running?7:9;continue}
     args=[running?'run':'plan','--from',answers.source,'--to',answers.target,'--repo',answers.repo,'--revision',answers.revision];
     if(answers.scope)args.push('--scope',answers.scope);
     if(running){
       if(answers.archive)args.push('--output',answers.archive);
       if(answers.checks)args.push('--checks',answers.checks);
       if(!answers.model)args.push('--no-model');
     }
     break;
   }
 }
 const running=action==='Run migration';
 console.log('\n'+red('ACTIVITY')+'\n'+color('3;31',pick(dialogue.work))+'\n'+faint('─'.repeat(Math.min(60,(out.columns||80)-1))));
 await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[fileURLToPath(new URL('./cli.mjs',import.meta.url)),...args,'--human'],{stdio:['ignore','pipe','pipe','ipc']});
   let tick=0,phase=action;
   const started=Date.now();
   const clear=()=>out.write('\r\x1b[2K');
   const animate=()=>{
     clear();
     const time=Math.floor((Date.now()-started)/1000)+'s';
     out.write(red(['( o.o )','( -.- )','( o.o )','( ^.^ )'][reduced?0:tick++%4])+'  '+limit(phase,Math.max(8,(out.columns||80)-time.length-13))+'  '+faint(time));
   };
   const timer=reduced?undefined:setInterval(animate,240);
   for(const stream of [child.stdout,child.stderr]){
     stream.setEncoding('utf8');
     stream.on('data',chunk=>{
       clear();
       const log=safe(chunk);
       const last=log.trim().split('\n').at(-1);
       if(last)phase=last;
       out.write(log.endsWith('\n')?log:log+'\n');
       animate();
     });
   }
   const interrupt=()=>{phase='Cancelling…';if(child.connected)child.send('cancel',()=>{})};
   process.on('SIGINT',interrupt);
   const cleanup=()=>{clearInterval(timer);process.off('SIGINT',interrupt);clear()};
   child.once('error',error=>{cleanup();reject(error)});
   child.once('close',code=>{
     cleanup();
     console.log(code===0?red('( ^.^ )')+'  '+(running?'Migration finished':'Plan ready'):red('( >.< )')+'  Migration stopped · Review the output above');
     console.log(color('3;31',pick(code===0?dialogue.done:dialogue.failed)));
     process.exitCode=code??130;
     resolve();
   });
   animate();
 });
}

