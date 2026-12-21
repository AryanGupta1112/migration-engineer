import React,{useState,useEffect} from 'react';

export default function MorningReport({run}){
  const [report,setReport]=useState(null),[gate,setGate]=useState(null);
  const [error,setError]=useState('');
  async function refresh(){
    setError('');
    try{
      const response=await fetch('/api/night-shift/report');
      if(!response.ok)throw Error('Report unavailable');
      setReport(await response.json());
    }catch(e){setError(e.message)}
  }
  async function scan(){
    setGate(null);
    try{setGate(await (await fetch('/api/night-shift/sonar')).json())}
    catch{setGate({status:'Unavailable'})}
  }
  useEffect(()=>{scan()},[]);
  useEffect(()=>{refresh()},[run?.dir,run?.status,run?.results.length]);
  const rows=report?.details||[];
  const good=rows.filter(r=>r.status==='passed');
  const blocked=rows.filter(r=>r.status==='blocked');
  const sum=key=>good.reduce((n,r)=>n+r[key],0);
  return <section className="nightPanel">
    <div className="nightRow"><h2>Morning report</h2>
      {report?.dir&&<a download="cipher-morning.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify({...report,gate},null,2))}>Download JSON</a>}</div>
    <div className="nightRow"><p>SonarQube Cloud · Cipher main · <strong>{gate?.status||'Checking…'}</strong></p>
      {gate?.link&&<a href={gate.link} target="_blank" rel="noreferrer">Project</a>}
      <button onClick={scan}>Refresh gate</button></div>
    {gate?.conditions?.filter(c=>c.status!=='OK').map(c=><p key={c.metricKey}>{c.metricKey} · {c.actualValue} / threshold {c.errorThreshold}</p>)}
    {error&&<p role="alert">{error}</p>}
    {!report?.dir?<p>Batch evidence appears here as work finishes.</p>:<>
      <p>{report.status} · {good.length} passed · {blocked.length} blocked · {report.remaining} remaining · {report.restarts} resumes</p>
      <div className="nightStats">
        <div>Baseline tests<strong>{sum('baseline')}</strong></div>
        <div>Candidate tests<strong>{sum('candidate')}</strong></div>
        <div>Failed proposals<strong>{rows.reduce((n,r)=>n+r.repairs,0)}</strong></div>
        <div>Fallbacks<strong>{good.filter(r=>/fallback/i.test(r.strategy)).length}</strong></div>
      </div>
      <p>Test counts include repeated emulator checks across passing batches.</p>
      {blocked.map(r=><p role="alert" key={r.name}>{r.name} · {r.message}</p>)}
      <details><summary>Review changes and test results ({rows.length})</summary>
      {rows.map(r=><p key={r.name}><strong>{r.name} · {r.status}</strong> · {Math.round((r.workMs??r.elapsedMs)/1000)}s<br/>{r.file}<br/>{r.strategy||r.message} · {r.baseline} baseline / {r.candidate} candidate · {r.repairs} failed proposals</p>)}</details>
    </>}
  </section>
}
