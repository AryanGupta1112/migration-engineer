import React,{useEffect,useRef,useState} from 'react';

export const views=['Project','Dependencies','Journal','Compare'];
function Inspector({row,close}){
 const ref=useRef(null);
 useEffect(()=>{ref.current.showModal()},[]);
 return <dialog ref={ref} className="evidence" onClose={close} aria-label={row.title}>
  <header><strong>{row.title}</strong><button className="btn" onClick={()=>ref.current.close()}>Close</button></header>
  <pre>{typeof row.detail==='string'?row.detail:JSON.stringify(row.detail,null,2)}</pre>
 </dialog>
}
export default function RunExplorer({view,runs,run,select}){
 const [events,setEvents]=useState([]),[query,search]=useState(''),[kind,filter]=useState(''),[row,open]=useState(null),[error,setError]=useState('');
 const [other,setOther]=useState(runs.find(r=>r.id!==run?.id)?.id);
 useEffect(()=>{
   if(!run||view!=='Journal')return;
   const ac=new AbortController();
   fetch('/api/runs/'+run.id+'/journal',{signal:ac.signal}).then(async r=>{
     if(!r.ok)throw Error('Journal unavailable');
     setEvents(await r.json());setError('');
   }).catch(e=>{if(!ac.signal.aborted)setError(e.message)});
   return ()=>ac.abort();
 },[run?.id,run?.eventId,view]);
 if(!run)return <section className="panel empty">Start a migration to view its records.</section>;
 const baseline=runs.find(r=>r.id===other);
 const options=runs.map(r=><option key={r.id} value={r.id}>#{r.id} · {r.repository||r.directory||'Demo'} · {r.status}</option>);
 let rows=events;
 if(view==='Project'){
   rows=[...(run.artifacts||[]).map(a=>({kind:'Generated',title:a.file,summary:a.bytes+' bytes',detail:a.preview||run.fileOutputs?.find(f=>f.outputFile===a.file)?.changes.filter(c=>!c.removed).map(c=>c.value).join('')||a})),
   ...(run.filePlan||[]).map(f=>({kind:f.state,title:f.file,summary:f.reason,detail:f})),
   ...(run.build?.steps||[]).map(s=>({kind:s.passed?'Passed':'Failed',title:s.command,summary:s.duration?s.duration+' ms':'Command output',detail:s.output}))];
 }
 if(view==='Dependencies'){
   const {before={},after={},development={}}=run.dependencies||{};
   rows=[...new Set([...Object.keys(before),...Object.keys(after),...Object.keys(development)])].sort().map(title=>{
     const from=before[title],to=after[title]||development[title];
     return {title,kind:!to?'Removed':!from?'Added':from===to?'Retained':'Changed',summary:(from||'—')+' → '+(to||'—'),detail:{name:title,before:from,after:to,scope:development[title]?'Development':'Runtime'}}
   });
 }
 if(view==='Compare'){
   const summary=r=>({Status:r.status,Target:r.targetTechnology,Revision:r.commit,Converted:r.convertedCount,Duration:r.duration+' ms',Repairs:r.repairAttempts?.length||0,Checks:r.checks?.length||0,Failures:r.failures?.length||0,Dependencies:Object.keys(r.dependencies?.after||{}).length});
   rows=baseline?Object.entries(summary(run)).map(([title,value])=>({title,kind:value===summary(baseline)[title]?'Same':'Changed',summary:(summary(baseline)[title]??'—')+' → '+(value??'—'),detail:{previous:summary(baseline),current:summary(run)}})):[];
 }
 const visible=rows.filter(r=>(!kind||r.kind===kind)&&JSON.stringify(r).toLowerCase().includes(query.toLowerCase()));
 return <section className="panel explorer">
  <div className="sectionHead"><div><small>RUN #{run.id} · {run.sourceTechnology||'express'} → {run.targetTechnology||'fastify'}</small><h2>{view==='Journal'?'Recorded events':view==='Project'?'Application files and commands':view==='Compare'?'Compare outcomes':'Package changes'}</h2></div>
  <select aria-label="Current run" value={run.id} onChange={e=>select(+e.target.value)}>{options}</select></div>
  {view==='Compare'&&<label>Compare from <select value={other||''} onChange={e=>setOther(+e.target.value)}>{options}</select></label>}
  <div className="filters"><input type="search" aria-label="Search records" placeholder="Search names, output and details" value={query} onChange={e=>search(e.target.value)}/>
  <select aria-label="Filter by kind" value={kind} onChange={e=>filter(e.target.value)}><option value="">All types</option>{[...new Set(rows.map(r=>r.kind))].map(k=><option key={k}>{k}</option>)}</select>
  <span>{visible.length} / {rows.length}</span>
  {view==='Journal'&&<a href={'/api/runs/'+run.id+'/journal?download=1'}>Export JSON</a>}
  {view==='Project'&&run.candidateArchive&&<a href={'/api/runs/'+run.id+'/archive'}>Download ZIP</a>}</div>
  {error&&<p role="alert">{error}</p>}
  {visible.map((r,i)=><button className="evidenceRow" key={r.seq||i} onClick={()=>open(r)}>
    <span>{r.kind}</span><b>{r.title}</b><small>{r.time?'#'+r.seq+' · '+new Date(r.time).toLocaleTimeString():r.summary}</small><span>↗</span>
  </button>)}
  {!visible.length&&<div className="empty">{rows.length?'No matches. Adjust your search or filter.':view==='Compare'?'Select two saved runs to compare.':'No records of this type for this run.'}</div>}
  {row&&<Inspector row={row} close={()=>open(null)}/>}
 </section>
}
