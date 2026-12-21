const vscode=require('vscode');
const logo=require('node:fs').readFileSync(require('node:path').join(__dirname,'cipher.svg'),'utf8');
const styles=require('node:fs').readFileSync(require('node:path').join(__dirname,'panel.css'),'utf8').trim();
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
   if(message.type==='workspace'){send('workspace',folder.name);return}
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
   send('busy',message.type);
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
<style nonce="${nonce}">${styles}</style></head>
<body>
<header>
  <div class="brand">${logo}<div>Cipher<small>Migration agent</small></div></div>
  <span id="workspace"></span>
  <span id="status" role="status">Loading pairs…</span>
</header>
<main>
  <div class="heading">
    <div><div class="crumb">Cipher &nbsp;/&nbsp; <span>Migrations</span></div>
    <h1>Migration workspace</h1>
    <p>Inspect a committed revision and build a separate candidate ZIP.</p></div>
    <span id="pairCount"></span>
  </div>
  <section>
    <h2>Migration pipeline</h2>
    <div class="flow" aria-hidden="true">
      <div><small>Source</small><b id="sourceName">—</b></div>
      <i></i><div><small>Revision</small><b id="refName">HEAD</b></div>
      <i></i><div><small>Target</small><b id="targetName">—</b></div>
      <i></i><div><small>Output</small><b>Candidate ZIP</b></div>
    </div>
    <fieldset id="setup" disabled aria-label="Migration setup">
      <div class="fields">
        <label>Source<select id="from"></select></label>
        <label>Target<select id="to"></select></label>
        <label>Git revision<input id="revision" value="HEAD" spellcheck="false" placeholder="HEAD"></label>
      </div>
      <div class="options">
        <label><input id="noModel" type="checkbox"> Disable model conversion and repair</label>
        <button id="checks">Choose verification JSON</button>
      </div>
      <p id="checkFile"></p>
      <div class="actions">
        <button id="plan">Inspect plan</button>
        <button id="run">Run migration &nbsp;↗</button>
      </div>
    </fieldset>
  </section>
  <section class="results" aria-label="Migration results">
    <div class="tabs">
      <button id="resultsTab" aria-pressed="true" aria-controls="results">Results <span id="count">0</span></button>
      <button id="outputTab" aria-pressed="false" aria-controls="log">Process output</button>
    </div>
    <div id="results"><p id="summary">Inspect a plan to see file decisions here.</p><ul id="rows"></ul></div>
    <pre id="log" tabindex="0" hidden></pre>
  </section>
</main>
<script nonce="${nonce}">(${client.toString()})();</script></body></html>`;
}

function client(){
 const api=acquireVsCodeApi();
 const el=id=>document.getElementById(id);
 let pairs=[],received=false;
 function showOutput(show){
   el('log').hidden=!show;
   el('results').hidden=show;
   el('resultsTab').setAttribute('aria-pressed',String(!show));
   el('outputTab').setAttribute('aria-pressed',String(show));
 }
 el('outputTab').onclick=()=>showOutput(true);
 el('resultsTab').onclick=()=>showOutput(false);
 function options(id,values){el(id).replaceChildren(...values.map(value=>new Option(value,value)))}
 function preview(){
   el('sourceName').textContent=el('from').value||'—';
   el('targetName').textContent=el('to').value||'—';
   el('refName').textContent=el('revision').value.trim()||'HEAD';
 }
 function targets(){
   options('to',pairs.filter(p=>p.source===el('from').value).map(p=>p.target));
   preview();
 }
 el('from').onchange=targets;
 el('to').onchange=preview;
 el('revision').oninput=preview;
 el('checks').onclick=()=>api.postMessage({type:'checks'});
 for(const type of ['plan','run'])el(type).onclick=()=>{
   api.postMessage({type,from:el('from').value,to:el('to').value,revision:el('revision').value.trim()||'HEAD',noModel:el('noModel').checked});
 };
 function rows(values){
   el('count').textContent=values.length;
   el('rows').replaceChildren(...values.map(([state,name,detail])=>{
     const li=document.createElement('li');
     const tag=document.createElement('span');
     tag.textContent=state;tag.dataset.state=state;
     const text=document.createElement('div');text.textContent=name;
     if(detail){const p=document.createElement('p');p.textContent=detail;text.append(p)}
     li.append(tag,text);return li;
   }));
 }
 window.addEventListener('message',({data:{type,value}})=>{
   if(type==='workspace')el('workspace').textContent=el('workspace').title=value;
   if(type==='pairs'){
     pairs=value;options('from',[...new Set(pairs.map(p=>p.source))]);targets();
     el('pairCount').textContent=pairs.length+' migration pairs';
   }
   if(type==='checks')el('checkFile').textContent=value;
   if(type==='busy'){
     document.body.toggleAttribute('data-busy',!!value);
     el('setup').disabled=!!value||!pairs.length;
     el('status').textContent=value?({pairs:'Loading pairs…',plan:'Inspecting…',run:'Migrating…'})[value]:pairs.length?'Ready':'CLI unavailable';
     if(value==='plan'||value==='run'){
       received=false;rows([]);el('summary').textContent=el('status').textContent;
       el('log').textContent='';showOutput(true);
     }else if(!value&&(!pairs.length||!received)){
       el('summary').textContent='No result returned. Check process output for details.';
       showOutput(true);
     }
   }
   if(type==='log'){
     const log=el('log');log.textContent=(log.textContent+value).slice(-60000);log.scrollTop=log.scrollHeight;
   }
   if(type==='plan'||type==='run'){
     received=true;showOutput(false);
     if(type==='plan'){
       el('summary').textContent=value.commit?'Commit '+value.commit:'Migration plan';
       rows((value.files||[]).map(f=>[f.state,f.file,f.reason]));
     }else{
       el('summary').textContent=[value.status,value.error,value.archive].filter(Boolean).join(' · ');
       rows([...(value.steps||[]).map(s=>[s.passed?'Pass':'Fail',s.command,s.passed?'':s.output]),
         ...(value.checks||[]).map(c=>[c.passed?'Pass':'Fail',[c.method,c.path].filter(Boolean).join(' '),c.error]),
         ...(value.failures||[]).map(f=>['Fail',f.file,f.error])]);
     }
   }
 });
 api.postMessage({type:'workspace'});
 api.postMessage({type:'pairs'});
}
