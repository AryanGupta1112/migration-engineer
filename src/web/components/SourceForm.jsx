import React,{useState} from 'react';

export function SourceForm({busy,loading,onRun,initialLocal=false,android=false,onWorkflow}) {
  const [local,setLocal] = useState(initialLocal);
  const [directory,setDirectory] = useState('');
  const [revision,setRevision] = useState('HEAD');
  const [scope,setScope]=useState(''),[offset,setOffset]=useState(0);
  const [entry,setEntry] = useState('');
  const [useModel,setUseModel] = useState(true);
  const [scenarios,setScenarios] = useState('[{\"method\":\"GET\",\"path\":\"/health\"}]');
  const [scenarioError,setScenarioError] = useState('');
  const [plan,setPlan] = useState(null);
  const [planError,setPlanError] = useState('');
  const [selectedFiles,setSelectedFiles] = useState([]);
  const [catalog,setCatalog] = useState({sources:[],targets:[],adapters:[]});
  const [sourceTechnology,setSourceTechnology] = useState(android?'java':'express');
  const [targetTechnology,setTargetTechnology] = useState(android?'kotlin':'fastify');
  React.useEffect(()=>{fetch('/api/migrations/catalog').then(r=>r.json()).then(setCatalog).catch(()=>{});},[]);
  const [appRoot,setRoot]=useState(''),[expectedText,setExpected]=useState('');
  const [steps,setSteps]=useState('[]');
  const web=['vue','angular','nextjs','react','react-native','javascript','typescript'].includes(targetTechnology);
  const server=targetTechnology==='fastify';
  const compiler=['javascript','typescript'].includes(targetTechnology);
  React.useEffect(()=>{setPlan(null);setOffset(0);setRoot('');setPlanError('');setScenarioError('')},[directory,scope,revision,entry,sourceTechnology,targetTechnology]);
  const [identity,setIdentity]=useState(null);
  const lookup=android&&directory&&sourceTechnology==='java'&&targetTechnology==='kotlin'
    ? JSON.stringify({directory,revision,sourceTechnology,targetTechnology}):'';
  const info=lookup&&identity?.lookup===lookup?identity:null;
  const automatic=!!info?.match;
  React.useEffect(()=>{
    onWorkflow?.(automatic?{...JSON.parse(lookup),revision:info.commit,diary:info.diary}:null);
  },[automatic,lookup,info,onWorkflow]);
  React.useEffect(()=>{
    if(!lookup)return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const res=await fetch('/api/night-shift/identify',{method:'POST',headers:{'content-type':'application/json','x-cipher-shift':'1'},body:lookup,signal:controller.signal});
        const data=await res.json();
        if(!res.ok)throw Error(data.message);
        setIdentity({...data,lookup});
      }catch(e){if(!controller.signal.aborted)setIdentity({lookup,error:e.message})}
    },350);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[lookup]);
  async function inspect() {
    setPlanError(''); setPlan(null);
    try {
      const response=await fetch('/api/plan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory,scope,revision,entry:entry||undefined,sourceTechnology,targetTechnology})});
      const data=await response.json(); if(!response.ok)throw Error(data.message||'Could not inspect this revision.');
      setPlan(data); setSelectedFiles(data.selectedFiles||[]);
    } catch(error) { setPlanError(error.message); }
  }
  function submit(event) {
    event.preventDefault();
    if(automatic||lookup&&(!info||info.error))return;
    if (local) {
      try {
        const parsed = server?JSON.parse(scenarios):[];
        if (!Array.isArray(parsed) || parsed.length > 25) throw Error('Enter an array of up to 25 requests.');
        setScenarioError('');
        onRun({browserSteps:web?JSON.parse(steps):[],directory,scope,appRoot,expectedText,revision:plan?.commit||revision,entry,useModel,scenarios:parsed,selectedFiles:plan?selectedFiles:undefined,sourceTechnology,targetTechnology});
      } catch (error) { setScenarioError(error.message); }
    } else onRun({});
  }
  return <form onSubmit={submit} className="source"><fieldset disabled={busy || loading}><legend>Migration source</legend>
    {!android&&<div className="options"><label><input type="radio" checked={!local} onChange={()=>setLocal(false)}/> Demo fixture</label>
    <label><input type="radio" checked={local} onChange={()=>setLocal(true)}/> Local repository</label></div>}
    {local && <div className="fields"><label>From technology<select value={sourceTechnology} onChange={e=>{const source=e.target.value;setSourceTechnology(source);setTargetTechnology(catalog.adapters.find(a=>a.source===source).target)}}>{catalog.sources.filter(o=>catalog.adapters.some(a=>a.source===o.id)).map(o=><option key={o.id} value={o.id}>{o.label} · {o.category}</option>)}</select></label>
    <label>To technology<select value={targetTechnology} onChange={e=>{setTargetTechnology(e.target.value);setPlan(null)}}>{catalog.targets.filter(o=>catalog.adapters.some(a=>a.source===sourceTechnology&&a.target===o.id)).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
    <p>{catalog.adapters.find(adapter=>adapter.id===`${sourceTechnology}->${targetTechnology}`)?.description||'This technology is in the catalog, but this source-to-target adapter is not implemented yet.'} {catalog.adapters.find(adapter=>adapter.id===`${sourceTechnology}->${targetTechnology}`)?.maturity==='experimental'?'Experimental adapter: review and verify every generated change.':''}</p></div>}
    {local && <div className="fields"><label>Repository folder<input required placeholder="C:\\projects\\my-api" value={directory} onChange={e=>setDirectory(e.target.value)}/></label>
    <label>Branch or commit<input required value={revision} onChange={e=>setRevision(e.target.value)}/></label>
    {!automatic&&<><label>Source folder (optional)<input placeholder="packages/my-app/src" value={scope} onChange={e=>setScope(e.target.value)}/></label><label>Limit scan to one file (optional)<input placeholder="Blank includes supporting files" value={entry} onChange={e=>setEntry(e.target.value)}/></label></>}</div>}
    {lookup&&!info&&<p>Checking Git revision…</p>}
    {info?.error&&<p role="alert">{info.error}</p>}
    {info?.pinned&&<p>This revision uses standard migration. <button type="button" onClick={()=>setRevision(info.pinned)}>Use verified AnkiDroid revision b0e6cfe</button></p>}
    {automatic?<p>{info.diary?'Diary detected · Java to Kotlin with baseline and candidate emulator checks.':'AnkiDroid detected · Autonomous migration uses the full verified revision, including test upgrades and emulator checks.'}</p>:<>
    {local && <div className="fields">
      {!server&&<><label>Application root<select value={appRoot} onChange={e=>setRoot(e.target.value)}><option value="">Detect entry automatically</option>{selectedFiles.map(name=><option key={name}>{name}</option>)}</select></label><label>Expected output or visible text<input maxLength={500} value={expectedText} onChange={e=>setExpected(e.target.value)} placeholder="Leave blank for a launch check"/></label></>}
      {web&&<details className="scenarioLabel"><summary>Browser actions after launch</summary><label>Ordered checks (JSON)<textarea rows="5" value={steps} onChange={e=>setSteps(e.target.value)}/></label><small>Example: [&#123;"action":"click","selector":"button"&#125;, &#123;"action":"expect","selector":"body","value":"Saved"&#125;]. Use fill with a value to enter text.</small></details>}
      {server&&<label className="scenarioLabel">HTTP verification requests<textarea rows="5" spellCheck="false" value={scenarios} onChange={e=>setScenarios(e.target.value)}/></label>}
      {!compiler&&<label><input type="checkbox" checked={useModel} onChange={e=>setUseModel(e.target.checked)}/> {server?'Use AI for unsupported files':'Use AI for component or JVM translation (required)'}</label>}
    </div>}
    {local && <div className="planControl"><button type="button" disabled={!directory||busy} onClick={inspect}>Inspect revision</button>{plan&&<span>{plan.files.length} matching files · {selectedFiles.length} selected</span>}</div>}
    {plan&&plan.files.length>100&&<div className="planControl"><button type="button" disabled={!offset} onClick={()=>setOffset(offset-100)}>Previous files</button><span>{offset+1}?{Math.min(offset+100,plan.files.length)} of {plan.files.length}</span><button type="button" disabled={offset+100>=plan.files.length} onClick={()=>setOffset(offset+100)}>Next files</button></div>}
    {plan && <div className="planList" aria-label="Editable conversion plan">{plan.files.slice(offset,offset+100).map(file=><label key={file.file}><input type="checkbox" disabled={!server&&!file.selected} checked={selectedFiles.includes(file.file)} onChange={e=>setSelectedFiles(files=>e.target.checked?[...files,file.file]:files.filter(name=>name!==file.file))}/><span><b>{file.file}</b><small>{file.state} · {file.reason}</small></span></label>)}</div>}
    {planError && <p role="alert">{planError}</p>}
    {scenarioError && <p role="alert">{scenarioError}</p>}
    <p>{local ? 'Select files in the revision plan, or set an entry file to limit discovery. Candidates are built in an isolated workspace.' : 'Replay three HTTP requests against both versions of the bundled API.'}</p>
    <button className="primary" disabled={!!lookup&&(!info||!!info.error)||local&&(!server&&!compiler&&!useModel||plan&&selectedFiles.length===0)}>{busy ? 'Running…' : 'Run migration ↗'}</button>
    </>}
  </fieldset></form>;
}
