import Integration from './Integration.jsx';
import {SourceForm} from './SourceForm.jsx';
import MorningReport from './MorningReport.jsx';
import React,{useEffect,useState} from 'react';
import AndroidPreview from './AndroidPreview.jsx';
import '../styles/night-shift.css';

function clock(ms=0){
  const seconds=Math.max(0,Math.floor(ms/1000));
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(x=>String(x).padStart(2,'0')).join(':');
}

export default function NightShift({onRun,pending}){
  const [testing,setTesting]=useState(false);
  const [selection,setSelection]=useState(null);
  const [data,setData]=useState(null),[error,setError]=useState(''),[offline,setOffline]=useState(false);
  const [busy,setBusy]=useState(false),[tab,setTab]=useState('Live log');
  async function refresh(){
    try{
      const res=await fetch('/api/night-shift',{signal:AbortSignal.timeout(8000)});
      if(!res.ok)throw Error();
      setData(await res.json());setOffline(false);
    }catch{setOffline(true)}
  }
  useEffect(()=>{refresh();const timer=setInterval(refresh,2500);return ()=>clearInterval(timer)},[]);
  async function action(name){
    const notice={
      resume:'Resume the interrupted queue? Completed batches are preserved. The unfinished batch may restart.',
      check:'Run just the ANR activity migration and its emulator test? This intentionally simulates a frozen screen inside a test process.',
      start:'Start the AnkiDroid migration? Cipher will process independent batches until it records six hours of verified work, runs out of batches, or encounters three consecutive failures. Keep your computer awake. Cipher will install and remove test builds on the dedicated emulator. Closing this tab will not stop it.',
      preview:'Install and open the verified debug APK on the dedicated emulator for manual testing?',
      remove:'Uninstall the preview and delete its emulator app data?'
    };
    if(!window.confirm(notice[name]))return;
    setBusy(true);setError('');
    try{
      const res=await fetch('/api/night-shift/'+name,{method:'POST',headers:{'content-type':'application/json','x-cipher-shift':'1'},
        body:JSON.stringify(name==='start'?{confirm:'six-hours',selection}:{selection})});
      const body=await res.json();
      if(!res.ok)throw Error(body.message);
    }catch(e){setError(e.message)}
    finally{await refresh();setBusy(false)}
  }
  const run=data?.latest,results=run?.results||[],events=run?.stages||[];
  const current=run?.current,stage=events.at(-1);
  const locked=(testing&&run?.status!=='Interrupted')||busy||offline||!data||data.running||run?.finishing;
  const passed=results.filter(r=>r.status==='passed').length;
  const duration=run?.passedMs||0;
  const elapsed=results.reduce((sum,r)=>sum+r.elapsedMs,0);
  const eta=run?.running&&!run.single&&duration>0
    ? Date.parse(results.at(-1)?.time)+elapsed*(run.requiredMs-duration)/duration : null;
  return <>
    <section className="nightLog">
      <SourceForm android initialLocal busy={pending||locked||!!data?.manual} onWorkflow={setSelection} onRun={onRun}/>
    </section>
    {(selection||run||data?.manual||data?.running)&&<>
    <section className="nightPanel">
      <div className="nightRow"><div><small>AnkiDroid / Play debug</small><h3>{data?.running?'Running':run?.status||(data?'Ready to migrate':'Connecting…')}</h3></div>
        <div className="nightRow"><button hidden={!selection} disabled={pending||locked||!!data?.manual} onClick={()=>action('check')}>Run smoke test</button>
        {run?.status==='Interrupted'&&<button hidden={!selection} disabled={pending||locked||!!data?.manual} onClick={()=>action('resume')}>{run.finishing?'Waiting for pilot':'Resume checkpoint'}</button>}
        <button hidden={!selection} className="nightStart"  disabled={pending||locked||!!data?.manual} onClick={()=>action('start')}>Start migration</button></div></div>
      <div className="nightStats">
        <div>Verified time<strong>{clock(duration)}</strong></div>
        <div>Verification<strong>{passed} passed · {results.length-passed} blocked</strong></div>
        <div>{run?.single?'Smoke test':'Migration plan'}<strong>{results.length} / {run?.total||data?.total||'-'} {run?.single?'batch':'batches'}</strong></div>
      </div>
      <progress aria-label="Batches processed" max={run?.total||data?.total||1} value={results.length}/>
      <p>{current ? current.file : 'Five Java batches plus JUnit 5 and Kotlin assertion migrations. Each change is tested independently.'}</p>
      <p>{stage ? [stage.label,stage.stage,stage.task].filter(Boolean).join(' · ') : 'Keep the emulator running while Cipher builds and tests each change.'}</p>
      {run?.started&&<p>Started {new Date(run.started).toLocaleString()} · Elapsed {clock((run.running?Date.now():Date.parse(results.at(-1)?.time||run.started))-Date.parse(run.started))}</p>}
      {eta>Date.now()&&<p>Estimated queue finish {new Date(eta).toLocaleString()} · Based on completed batches, excluding final integration.</p>}
      {offline&&<p role="alert">Disconnected. Showing the last available snapshot. Retrying…</p>}
      {error&&<p role="alert">{error}</p>}
    </section>
    <div className="nightGrid">
      <section className="nightLog">
        <div className="nightRow">{['Live log','Batch history'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</div>
        <div className="nightFeed">
          {tab==='Live log' ? events.length ? events.slice().reverse().map((e,i)=>
            <div key={e.time+i}><time>{new Date(e.time).toLocaleTimeString()}</time> {[e.label,e.task||e.stage,e.outcome||(e.failed?'Failed':''),e.message].filter(Boolean).join(' · ')}</div>)
            : <p>Gradle tasks, agent attempts and test results will appear here when a batch starts.</p>
          :results.length ? results.slice().reverse().map(r=><div key={r.name}><time>{r.status} · {clock(r.workMs??r.elapsedMs)}</time> {r.name}<br/>{r.strategy||r.message}</div>)
            : <p>No completed batches in this queue.</p>}
        </div>
        {run&&<details><summary>Local logs and evidence</summary><code>{run.dir}</code></details>}
      </section>
      <section className="nightManual">
        <h2>Manual testing</h2>
        <p>{data?.manual?'Installed · '+data.manual.name:data?.preview?'Verified build · '+data.preview:'No verified APK available yet.'}</p>
        <p>{data?.running?'Watch the phone below. Controls unlock after the queue stops.':'Open the debug app, then enable controls below to tap and swipe. Remove the preview before starting a run.'}</p>
        <button disabled={locked||(!data?.manual&&!data?.preview)} onClick={()=>action(data.manual?'remove':'preview')}>{data?.manual?'Remove preview':'Open individual batch app'}</button>
      </section>
    </div>
    {run&&!run.single&&<Integration key={run.dir} run={run} native={data?.integrationApi} manual={data?.manual} locked={locked||pending} refreshDevice={refresh} setTesting={setTesting}/>}
    <MorningReport run={run}/>
    </>}
    <AndroidPreview fullHeight locked={locked||pending} auto={Boolean(testing||data?.running||data?.manual)}/>
  </>;
}
