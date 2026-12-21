import NightShift from './components/NightShift.jsx';
import AndroidPreview from './components/AndroidPreview.jsx';
import {routes,displayName} from '../shared/routes.mjs';
import Intro from './intro/Intro.jsx';
import Overview,{Dashboard} from './components/Overview.jsx';
import AgentChat from './components/AgentChat.jsx';
import RunExplorer,{views} from './components/RunExplorer.jsx';
import React,{useEffect,useMemo,useState}from'react';
import{createRoot}from'react-dom/client';
import{SourceForm}from'./components/SourceForm.jsx';
import'./styles/base.css';
import'./styles/workbench.css';
import './styles/tabs.css';
import {Flow,RunView} from './components/RunView.jsx';

const groups=[['Workspace',[['Overview','?'],['Migrations','?'],['Files','?'],['Project','?'],['Dependencies','?']]],['Evidence',[['Night Shift','?'],['Verification','?'],['Agent Trace','?'],['Activity','?'],['Journal','?'],['Compare','?']]],['System',[['Agent','?'],['Settings','?']]]];
const descriptions={
 Overview:'Review recent migrations and start a new run.',
 Migrations:'Choose the source, target, and committed revision.',
 Files:'Inspect file-level decisions and candidate diffs.',
 Project:'Review generated project files and build commands.',
 Dependencies:'Inspect changes to runtime and development dependencies.',
 'Night Shift':'Choose a committed project, plan your migration and verify the results.',
 Verification:'Review build results, tests, and runtime checks.',
 'Agent Trace':'Follow Cipher’s saved workflow checkpoints.',
 Activity:'Follow Cipher’s migration activity.',
 Journal:'Search and export the recorded events for a run.',
 Compare:'Compare migration outcomes across saved runs.',
 Agent:'Ask about a run or have Cipher propose a candidate repair.',
 Settings:'Configure local inference and repair limits.'
};
const terminal=['Passed','Failed','Partial','Blocked','Needs verification','Interrupted','Cancelled'];
const statusColor=s=>s==='Passed'?'good':['Failed','Blocked'].includes(s)?'bad':['Running','Queued','Pausing','Paused','Cancelling'].includes(s)?'live':'muted';
const pretty=value=>JSON.stringify(value,null,2);

function App({view}){
 const[localStart,setLocalStart]=useState(false);
 const[runs,setRuns]=useState([]),[selected,setSelected]=useState(null);
 const[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[notice,setNotice]=useState(''),[health,setHealth]=useState(null),[connected,setConnected]=useState(false);
 const[settings,setSettings]=useState(null),[settingsBusy,setSettingsBusy]=useState(false),[settingsNotice,setSettingsNotice]=useState('');
 const[trace,setTrace]=useState(null),[traceError,setTraceError]=useState(''),[modal,setModal]=useState(null),[detailTab,setDetailTab]=useState('Changes'),[fileIndex,setFileIndex]=useState(0);
 useEffect(()=>{
  setModal(null);
  const link=document.querySelector('nav [aria-current="page"]');
  const nav=link?.closest('nav');
  function centerLink(){
   if(!nav || !link.isConnected || nav.scrollWidth<=nav.clientWidth)return;
   nav.scrollLeft+=link.getBoundingClientRect().left-nav.getBoundingClientRect().left-(nav.clientWidth-link.offsetWidth)/2;
  }
  centerLink();
  document.fonts.ready.then(centerLink);
 },[view]);
 const current=runs.find(r=>r.id===selected),active=runs.find(r=>['Queued','Running','Pausing','Paused','Cancelling'].includes(r.status));
 async function refreshRuns(){const response=await fetch('/api/runs');if(!response.ok)throw Error('Could not load run history');const list=await response.json();setConnected(true);setRuns(list);setSelected(previous=>previous&&list.some(run=>run.id===previous)?previous:list[0]?.id??null);}
 async function refreshHealth(){try{const response=await fetch('/api/health');setHealth(await response.json());setConnected(true)}catch{setConnected(false);setHealth({status:'offline',message:'Local API is unavailable'})}}
 async function refreshSettings(){try{const response=await fetch('/api/settings');if(response.ok)setSettings(await response.json())}catch{}}
 useEffect(()=>{refreshRuns().catch(e=>setNotice(e.message)).finally(()=>setLoading(false));refreshHealth();refreshSettings();const timer=setInterval(()=>{refreshHealth();if(!active)refreshRuns().catch(()=>{})},15000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{if(!active)return;const stream=new EventSource('/api/runs/'+active.id+'/events');stream.onopen=()=>setConnected(true);stream.onmessage=e=>{try{const update=JSON.parse(e.data);setRuns(prev=>prev.map(r=>r.id===update.id?update:r));}catch{}};stream.onerror=()=>setConnected(false);return()=>stream.close()},[active?.id]);
 useEffect(()=>{setFileIndex(0);setDetailTab("Changes");setTrace(null);setTraceError('')},[selected]);
 const metrics=useMemo(()=>({total:runs.length,passed:runs.filter(r=>r.status==='Passed').length,failed:runs.filter(r=>['Failed','Blocked','Partial','Needs verification','Interrupted'].includes(r.status)).length}),[runs]);
 async function create(source){setBusy(true);setNotice('');try{const response=await fetch('/api/runs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(source)}),data=await response.json();if(!response.ok)throw Error(data.message);await refreshRuns();setSelected(data.id);setView('Migrations')}catch(error){setNotice(error.message)}finally{setBusy(false)}}
 async function action(id,verb){try{const response=await fetch('/api/runs/'+id+'/'+verb,{method:'POST'}),data=await response.json();if(!response.ok)throw Error(data.message);await refreshRuns();if(verb==='retry'||verb==='resume')setSelected(data.id)}catch(error){setNotice(error.message)}}
 async function clearRun(id){try{const response=await fetch('/api/runs/'+id,{method:'DELETE'});const data=await response.json();if(!response.ok)throw Error(data.message);await refreshRuns()}catch(error){setNotice(error.message)}}
 async function saveSettings(event){event.preventDefault();setSettingsBusy(true);setSettingsNotice('');try{const response=await fetch('/api/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(settings)}),data=await response.json();if(!response.ok)throw Error(data.message);setSettings(data);setSettingsNotice('Preferences saved. New jobs will use these settings.');refreshHealth()}catch(error){setSettingsNotice(error.message)}finally{setSettingsBusy(false)}}
 async function loadTrace(){if(!current)return;setTrace(null);setTraceError('');try{const response=await fetch('/api/runs/'+current.id+'/trace'),data=await response.json();if(!response.ok)throw Error(data.message);setTrace(data)}catch(error){setTraceError(error.message)}}
 const outputs=current?.fileOutputs||[];const chosenOutput=outputs[fileIndex];
 const actions=<div className="actions">{current?.output&&<a className="btn" href={'/api/runs/'+current.id+'/output'}>Download file</a>}{current?.candidateArchive&&<a className="btn" href={'/api/runs/'+current.id+'/archive'}>Candidate ZIP</a>}{current&&['Interrupted','Paused','Cancelled'].includes(current.status)&&<button onClick={()=>action(current.id,'resume')}>Resume</button>}{current&&['Failed','Blocked','Needs verification','Partial'].includes(current.status)&&<button onClick={()=>action(current.id,'retry')}>Retry</button>}{current&&<button onClick={()=>clearRun(current.id)}>Clear</button>}</div>;
 const evidence=<>
  {detailTab==='Checks'&&(current?.checks||[]).map((check,i)=><details key={i}><summary><code>{check.method} {check.path}</code><b className={check.passed?'goodText':'badText'}>{check.passed?'Passed':'Failed'}</b></summary><pre>{pretty({baseline:check.expected,candidate:check.actual,error:check.error})}</pre></details>)}
  {detailTab==='Logs'&&<pre className="diff">{(current?.logs||[]).map(log=>new Date(log.time).toLocaleTimeString()+'  '+log.text+'\n').join('')||'No events recorded.'}</pre>}
  {detailTab==='Repairs'&&(current?.repairAttempts||[]).map(attempt=><details key={attempt.number} open><summary>Attempt {attempt.number} / {attempt.file}<b className={attempt.passed?'goodText':'badText'}>{attempt.passed?'Passed':attempt.accepted?'Applied':'Rejected'}</b></summary>{attempt.error&&<p>{attempt.error}</p>}<pre>{attempt.diagnostics}</pre>{attempt.diff&&<pre className="diff">{attempt.diff.map((chunk,i)=><span key={i} className={chunk.added?'diffAdded':chunk.removed?'diffRemoved':'diffContext'}>{chunk.value}</span>)}</pre>}</details>)}
 </>;
 const detail=<>
  <div className="detailTop"><div><span className={'pill '+statusColor(current?.status)}>{current?.status||'No run'}</span><span className="mono"> RUN {current?.id??selected??'--'}</span></div>{actions}</div>
  <h2>{current?.repository||'Select a migration'} <span className="arrow">-&gt;</span> {current?.targetTechnology||'Fastify'}</h2><p className="muted">{current?.entry||'Choose a run to inspect its files, checks, and activity.'} {current?.revision&&' / '+current.revision} {current?.commit&&' / '+current.commit.slice(0,10)}</p>
  {current?.error&&<div className="callout">{current.error}</div>}{current?.progress<100&&['Running','Queued'].includes(current.status)&&<div className="progress"><span style={{width:(current.progress||8)+'%'}}/></div>}
  <div className="tabs">{['Changes','Checks','Logs','Repairs'].map(tab=><button className={detailTab===tab?'selected':''} onClick={()=>setDetailTab(tab)} key={tab}>{tab} <span>{tab==='Changes'?outputs.length:tab==='Checks'?current?.checks?.length||0:tab==='Logs'?current?.logs?.length||0:current?.repairAttempts?.length||0}</span></button>)}</div>
  {evidence}
  {detailTab==='Changes'&&outputs.length>0&&<><div className="fileTabs">{outputs.map((file,i)=><button className={i===fileIndex?'selected':''} key={file.file} onClick={()=>setFileIndex(i)}>{file.file}</button>)}</div><button className="textButton" onClick={()=>setModal({title:chosenOutput?.file||'File diff',content:chosenOutput?.changes||[]})}>Open readable diff</button><Diff changes={chosenOutput?.changes||[]}/></>}
  {detailTab==='Changes'&&!outputs.length&&<div className="empty">{current?'No converted file diff is available.':'Select a run or create a migration.'}</div>}
 </>;

 const runControls=<>  {!connected&&<div role="alert" className="callout">The local API connection is stale. Reconnecting automatically. Your saved jobs remain in SQLite.</div>}{notice&&<div role="alert" className="callout">{notice}</div>}  {active&&<section className="active"><div><span className="pill live">{active.status?.toUpperCase()}</span><b>{active.phase||'Working'}</b><span className="muted">{active.repository||'Demo'} / {active.entry||'fixture/app.mjs'}</span></div>{active.status==='Paused'?<button onClick={()=>action(active.id,'resume')}>Resume</button>:active.status==='Pausing'?<button disabled>Pausing</button>:<button onClick={()=>action(active.id,'pause')}>Pause</button>}<button onClick={()=>action(active.id,'cancel')}>Cancel</button><div className="progress"><span style={{width:(active.progress||5)+'%'}}/></div></section>}</>;
 const diffDialog=<>  {modal&&<div className="modalBackdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null)}}><section className="modal" role="dialog" aria-modal="true" aria-label={modal.title}><header><h2>{modal.title}</h2><button aria-label="Close" onClick={()=>setModal(null)}>Close</button></header><Diff changes={modal.content}/></section></div>}</>;
 if(view==='Overview') return <Overview {...{groups,setView,runs,metrics,current,active,setSelected,health,connected,loading,create,detailTab,setDetailTab,fileIndex,setFileIndex,setModal}}
   setLocalStart={setLocalStart} disabled={busy||!!active} controls={runControls} dialog={diffDialog}
   actions={actions}>
   {evidence}
 </Overview>;
 return <Dashboard {...{groups,view,setView,connected,health}} dialog={diffDialog} description={descriptions[view]} disabled={busy||!!active}
 newRun={()=>{setLocalStart(false);setView('Migrations');document.getElementById('new-run')?.scrollIntoView({behavior:'smooth'})}}>
  {runControls}
  <div className="tabBody" data-tab={view} key={view}>
  {view==='Migrations'&&<><section className="sourcePanel" id="new-run"><div className="sectionHead"><div><small>CREATE RUN</small><h2>Migration source</h2></div><span className="mono">LOCAL WORKSPACE</span></div><div className="launcher"><SourceForm initialLocal={localStart} busy={busy||!!active} loading={loading} onRun={create}/><div><small>Migration engine pipeline</small><Flow nodes={['Discover','Plan','Transform','Verify']} live={active?.status==='Running'}/></div></div></section><section className="lower"><div className="panel runs"><div className="sectionHead"><h2>Recent runs</h2><button className="textButton" onClick={()=>setView('Activity')}>All activity -&gt;</button></div>{loading?<div className="empty">Loading saved runs...</div>:runs.length===0?<div className="empty">No migrations yet. Choose a demo or local Git repository above.</div>:runs.map(run=><button className={'runRow '+(selected===run.id?'runSelected':'')} key={run.id} onClick={()=>setSelected(run.id)}><span className={'runIcon '+statusColor(run.status)}>{run.status==='Passed'?'OK':run.status==='Running'?'...':'!'}</span><span className="runName"><b>{run.repository||'Bundled demo'}</b><small>{run.sourceTechnology?run.sourceTechnology+' → '+run.targetTechnology:run.entry||'fixture/app.mjs'} / {new Date(run.started||run.updated).toLocaleString()}</small></span><span className={'pill '+statusColor(run.status)}>{run.status||'Unknown'}</span></button>)}</div><div className="panel inspector"><div className="sectionHead"><div><small>RUN INSPECTOR</small><h2>{current?'Run '+(current.id??selected):'Details'}</h2></div></div>{detail}</div></section></>}
  {view==='Agent'&&<AgentChat refreshRuns={refreshRuns} run={current} runs={runs} select={setSelected} action={action}/>}
  {views.includes(view)&&<RunExplorer key={view+'-'+selected} view={view} runs={runs} run={current} select={setSelected}/>}
  {view==='Night Shift'&&<NightShift onRun={create} pending={busy||!!active||loading}/>}
  {view==='Verification'&&<AndroidPreview/>}
  {['Files','Verification','Agent Trace','Activity'].includes(view)&&<RunView {...{view,runs,current,setSelected,setModal,trace,traceError,loadTrace,connected,active}}/>}
  {view==='Settings'&&<section className="panel settings"><div className="sectionHead"><div><small>LOCAL EXECUTION CONFIGURATION</small><h2>Worker and repair policy</h2></div></div>{settings?<form onSubmit={saveSettings}><div className="settingsGrid"><h3>Inference worker</h3><h3>Repair policy &amp; telemetry</h3><label>Model provider<select value={settings.modelProvider} onChange={e=>setSettings({...settings,modelProvider:e.target.value})}><option value="ollama">Ollama (local)</option><option value="litellm">OpenAI-compatible / LiteLLM</option></select></label><label>Ollama model<input value={settings.ollamaModel} onChange={e=>setSettings({...settings,ollamaModel:e.target.value})}/></label><label>Ollama endpoint<input value={settings.ollamaEndpoint} onChange={e=>setSettings({...settings,ollamaEndpoint:e.target.value})}/></label><label>LiteLLM model<input value={settings.litellmModel} onChange={e=>setSettings({...settings,litellmModel:e.target.value})} placeholder="model alias"/></label><label>LiteLLM endpoint<input value={settings.litellmEndpoint} onChange={e=>setSettings({...settings,litellmEndpoint:e.target.value})}/></label><label>Maximum repair attempts<input type="number" min="0" max="5" value={settings.maxRepairAttempts} onChange={e=>setSettings({...settings,maxRepairAttempts:Number(e.target.value)})}/></label><label>Repair time budget (seconds)<input type="number" min="10" max="600" value={settings.repairBudgetSeconds} onChange={e=>setSettings({...settings,repairBudgetSeconds:Number(e.target.value)})}/></label></div><p className="muted">Model endpoints must resolve to localhost. API keys remain environment-only and are never stored or returned by this API.</p><button className="primary" disabled={settingsBusy}>{settingsBusy?'Saving...':'Save preferences'}</button>{settingsNotice&&<div role="status" className="callout">{settingsNotice}</div>}</form>:<div className="empty">Loading preferences...</div>}<div className="settingsStatus">
    <h3>Coding agent</h3>
    {settings?.codingAgent==='tirion'?<p>Tirion / Offline. Model-assisted conversions and repairs use Tirion. See Journal for proposal sessions. Chat uses the provider above.</p>:<p>Direct model access. Start the server with <code>npm run start:tirion</code> to route coding proposals through Tirion.</p>}
    <h3>Local model health</h3><p><span className={'pill '+(health?.status==='ok'?'good':'bad')}>{health?.status||'checking'}</span> {health?.engine} / {health?.model}</p><p>{health?.message}</p><h3>Optional Langfuse telemetry</h3><p>{settings?.telemetry?.enabled?'Enabled / '+settings.telemetry.baseUrl:'Local only / disabled'}</p><p>Set MIGRATION_TELEMETRY=1, LANGFUSE_PUBLIC_KEY, and LANGFUSE_SECRET_KEY before server start to export sanitized workflow spans. Credentials are not accepted or persisted in dashboard settings.</p></div></section>}
  </div>
 </Dashboard>
}
function Diff({changes=[]}){return <pre className="diff">{changes.length?changes.map((change,index)=><span key={index} className={change.added?'diffAdded':change.removed?'diffRemoved':'diffContext'}>{change.value.split('\n').filter((line,i,all)=>i<all.length-1||line).map(line=>(change.added?'+ ':change.removed?'- ':'  ')+line).join('\n')+'\n'}</span>):'No diff content.'}</pre>}
const root=createRoot(document.getElementById('root'));
function setView(view){
 const path=routes[view];
 if(location.pathname===path)return;
 history.pushState(null,'',path);
 renderRoute();
}

function renderRoute(){
 const path=location.pathname.replace(/\/$/,'');
 const view=Object.keys(routes).find(name=>routes[name]===path);
 document.title=view?displayName(view)+' \u00b7 Cipher':'Cipher | Migration Agent';
 root.render(view?<App view={view}/>:<Intro enter={()=>setView('Overview')}/>);
 window.scrollTo(0,0);
}
window.addEventListener('popstate',renderRoute);
renderRoute();
