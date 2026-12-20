const vscode=require('vscode');
const logo=require('node:fs').readFileSync(require('node:path').join(__dirname,'cipher.svg'),'utf8');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');

exports.open=async function open(){
 const folder=await vscode.window.showWorkspaceFolderPick();
 if(!folder)return;
 const config=vscode.workspace.getConfiguration('migrationEngineer',folder.uri);
 const path=config.get('cliPath')||await vscode.window.showInputBox({prompt:'Absolute path to Cipher cli.mjs'});
 if(!path)return;
 await config.update('cliPath',path,vscode.ConfigurationTarget.Global);
 const panel=vscode.window.createWebviewPanel('migrationEngineer','Cipher',vscode.ViewColumn.One,{enableScripts:true,retainContextWhenHidden:true});
 const nonce=randomBytes(16).toString('hex');
 let child,checks;
 panel.onDidDispose(()=>child?.kill());
 const send=(type,value)=>panel.webview.postMessage({type,value});
 panel.webview.onDidReceiveMessage(async message=>{
   if(message.type==='checks'){
     const selected=await vscode.window.showOpenDialog({filters:{JSON:['json']},canSelectMany:false});
     if(selected?.[0]){checks=selected[0].fsPath;send('checks',checks)}
     return;
   }
   if(child||!['pairs','plan','run'].includes(message.type))return;
   const args=[path,message.type];
   if(message.type==='pairs')args.push('--json');
   else{
     if(!/^[a-z][a-z0-9-]*$/.test(message.from)||!/^[a-z][a-z0-9-]*$/.test(message.to)||typeof message.revision!=='string')return;
     args.push('--from',message.from,'--to',message.to,'--revision',message.revision);
     if(message.type==='run'){
       const archive=await vscode.window.showSaveDialog({filters:{ZIP:['zip']},defaultUri:vscode.Uri.joinPath(folder.uri,'candidate.zip')});
       if(!archive)return;
       if(child)return;
       args.push('--output',archive.fsPath);
       if(checks)args.push('--checks',checks);
       if(message.noModel)args.push('--no-model');
     }
   }
   let output='';
   child=spawn('node',args,{cwd:folder.uri.fsPath,windowsHide:true});
   send('busy',true);
   child.stdout.on('data',chunk=>{if(output.length<4000000)output+=chunk});
   child.stderr.on('data',chunk=>send('log',chunk.toString()));
   child.once('error',error=>send('log',error.message));
   child.once('close',code=>{
     child=null;
     try{send(message.type,JSON.parse(output));}catch{if(output)send('log',output)}
     send('log','\nProcess exit: '+code+'\n');send('busy',false);
   });
 });
 panel.webview.html=html(nonce);
};

function html(nonce){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style nonce="${nonce}">
body{margin:0;padding:32px;font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background)}
main{max-width:900px;margin:auto}h1 svg{width:34px;height:34px}h1{display:flex;align-items:center;gap:12px;font-size:28px;margin-bottom:6px}p{color:var(--vscode-descriptionForeground)}fieldset{border:1px solid var(--vscode-panel-border);padding:18px;margin:24px 0}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:12px}label{display:block}select,input:not([type=checkbox]){display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:8px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-panel-border)}
button{padding:8px 14px;margin:8px 8px 0 0;border:0;cursor:pointer;color:var(--vscode-button-foreground);background:var(--vscode-button-background)}button:disabled{opacity:.55;cursor:wait}.options{margin-top:16px;overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:240px;overflow:auto;padding:14px;background:var(--vscode-textCodeBlock-background)}li{margin:8px 0;overflow-wrap:anywhere}
</style></head><body><main><h1>${logo} Cipher</h1><p>Preview changes at a committed revision and build a candidate archive.</p>
<fieldset><legend>Migration setup</legend><div class="fields">
<label>Source<select id="from"></select></label><label>Target<select id="to"></select></label><label>Git revision<input id="revision" value="HEAD"></label></div>
<div class="options"><label><input id="noModel" type="checkbox"> Disable model conversion and repair</label><button id="checks">Choose verification JSON</button><p id="checkFile"></p></div>
<button id="plan" disabled>Inspect plan</button><button id="run" disabled>Run migration</button><p id="status" role="status">Loading migration pairs…</p></fieldset>
<section aria-label="Migration results"><h2>Results</h2><p id="summary">Inspect a plan or launch a migration.</p><ul id="rows"></ul><details open><summary>Process output</summary><pre id="log"></pre></details></section>
</main><script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}

function client(){
 const api=acquireVsCodeApi();
 const el=id=>document.getElementById(id);
 let pairs=[];
 function options(id,values){el(id).replaceChildren(...values.map(value=>new Option(value,value)))}
 function targets(){options('to',pairs.filter(p=>p.source===el('from').value).map(p=>p.target))}
 el('from').addEventListener('change',targets);
 el('checks').onclick=()=>api.postMessage({type:'checks'});
 for(const type of ['plan','run'])el(type).onclick=()=>{
   el('log').textContent='';el('rows').replaceChildren();el('summary').textContent='';
   api.postMessage({type,from:el('from').value,to:el('to').value,revision:el('revision').value.trim()||'HEAD',noModel:el('noModel').checked});
 };
 function rows(values){el('rows').replaceChildren(...values.map(value=>{const li=document.createElement('li');li.textContent=value;return li}))}
 window.addEventListener('message',({data:{type,value}})=>{
   if(type==='pairs'){pairs=value;options('from',[...new Set(pairs.map(p=>p.source))]);targets()}
   if(type==='checks')el('checkFile').textContent=value;
   if(type==='busy'){el('plan').disabled=el('run').disabled=value||!pairs.length;el('status').textContent=value?'Working…':pairs.length?'Ready':'Could not load migration pairs';}
   if(type==='log'){const log=el('log');log.textContent=(log.textContent+value).slice(-60000);log.scrollTop=log.scrollHeight}
   if(type==='plan'){el('summary').textContent='Commit '+value.commit;rows((value.files||[]).map(f=>f.file+' · '+f.state+' · '+f.reason))}
   if(type==='run'){el('summary').textContent=[value.status,value.error,value.archive].filter(Boolean).join(' · ');rows([...(value.checks||[]).map(c=>(c.passed?'Pass':'Fail')+' · '+c.method+' '+c.path+(c.error?' · '+c.error:'')),...(value.failures||[]).map(f=>f.file+' · '+f.error)])}
 });
 api.postMessage({type:'pairs'});
}

