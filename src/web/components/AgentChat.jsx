import React,{useEffect,useState,useRef} from 'react';
import logo from '../../../vscode-extension/cipher.svg';

export default function AgentChat({run,runs,select,action,refreshRuns}){
 const [global,setGlobal]=useState(false),[messages,setMessages]=useState([]),[busy,setBusy]=useState(false),[draft,setDraft]=useState(''),[error,setError]=useState(''),[sending,setSending]=useState(false);
 const thread=global?0:run?.id||0;
 const [mode,setMode]=useState('ask'),[file,setFile]=useState(''),[proposal,setProposal]=useState(null);
 const files=run?.fileOutputs||[];
 const tail=useRef(null);
 async function refresh(signal){
   const res=await fetch('/api/chat/'+thread,{signal});
   const data=await res.json();if(!res.ok)throw Error(data.message);
   setProposal(data.proposal);setMessages(data.messages);setBusy(data.busy);
 }
 useEffect(()=>{
   const controller=new AbortController();setMessages([]);setMode('ask');setFile('');setProposal(null);setError('');
   const poll=()=>refresh(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e.message)});
   poll();const timer=setInterval(poll,1500);
   return()=>{controller.abort();clearInterval(timer)};
 },[thread]);
 useEffect(()=>{const list=tail.current?.parentElement;if(list)list.scrollTop=list.scrollHeight},[messages.length,busy]);
 async function send(event){
   event.preventDefault();if(!draft.trim())return;
   setSending(true);setError('');
   try{
     const res=await fetch('/api/chat/'+thread,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content:draft,mode,file:file||files[0]?.file})});
     const data=await res.json();if(!res.ok)throw Error(data.message);
     setDraft('');await refresh();
   }catch(e){setError(e.message)}finally{setSending(false)}
 }
 async function apply(){
   setSending(true);setError('');
   try{
     const response=await fetch('/api/chat/'+thread+'/apply/'+proposal.id,{method:'POST'});
     const data=await response.json();if(!response.ok)throw Error(data.message);
     await refreshRuns();await refresh();
   }catch(e){setError(e.message)}finally{setSending(false)}
 }
 async function stop(){
   try{const res=await fetch('/api/chat/'+thread+'/stop',{method:'POST'});if(!res.ok)throw Error((await res.json()).message);await refresh()}catch(e){setError(e.message)}
 }
 return <section className="panel agentChat">
  <div className="sectionHead"><div><small>LOCAL ASSISTANT</small><h2>Conversation context</h2></div>
  <select aria-label="Conversation context" value={thread} onChange={e=>{setGlobal(e.target.value==='0');if(+e.target.value)select(+e.target.value)}}>
  <option value="0">General conversation</option>{runs.map(r=><option key={r.id} value={r.id}>Run #{r.id} · {r.sourceTechnology||'express'} → {r.targetTechnology||'fastify'}</option>)}</select></div>
  <p className="muted">Ask about progress, errors, or next steps. Each question includes a compact snapshot of the selected run. Choose Edit candidate to propose a change based on the file and its latest failure.</p>
  {!!thread&&<div className="actions">{['Running','Queued'].includes(run?.status)&&<><button onClick={()=>action(thread,'pause')}>Pause run</button><button onClick={()=>action(thread,'cancel')}>Cancel run</button></>}{['Paused','Interrupted'].includes(run?.status)&&<button onClick={()=>action(thread,'resume')}>Resume run</button>}</div>}
  <div className="chatLayout"><div className="prompts"><small>Quick prompts</small>{['Explain this run’s current status','What caused the failure?','What should I verify before using the candidate?'].map(text=><button className="btn" key={text} onClick={()=>setDraft(text)}>{text}</button>)}</div>  <div className="conversation" role="log" aria-live="polite" aria-label="Conversation">
  {!messages.length&&<div className="empty"><p>Ask Cipher about a migration. Your conversation is saved locally.</p></div>}
  {messages.map(m=><article key={m.id} className={'chatMessage '+m.role}><header><b>{m.role==='user'?'You':<><img src={logo} alt="" width="18" height="18"/> Cipher</>}</b><small>{m.status} · {new Date(m.time).toLocaleTimeString()}</small></header><p>{m.content||'Preparing a reply…'}</p></article>)}<div ref={tail}/>
  </div></div>
  {error&&<p role="alert" className="callout">{error}</p>}
  {proposal&&<details className="fileCard" open={!proposal.child}><summary>Proposal #{proposal.id} · {proposal.file}</summary>
   <pre className="diff">{proposal.changes.map((c,i)=><span key={i} className={c.added?'diffAdded':c.removed?'diffRemoved':'diffContext'}>{c.value}</span>)}</pre>
   {proposal.child?<button className="btn" onClick={()=>select(proposal.child)}>Open candidate #{proposal.child}</button>:<button className="primary" disabled={busy||sending} onClick={apply}>Apply and verify in new run</button>}
  </details>}
  {run?.parentId&&<button className="btn" onClick={()=>select(run.parentId)}>Original run #{run.parentId}</button>}
  <form onSubmit={send}>
   {!!thread&&run?.candidateArchive&&files.length>0&&<div className="actions">
    <select aria-label="Agent mode" value={mode} onChange={e=>setMode(e.target.value)}><option value="ask">Ask</option><option value="edit">Edit candidate</option></select>
    {mode==='edit'&&<><select aria-label="File to edit" value={file||files[0].file} onChange={e=>setFile(e.target.value)}>{files.map(f=><option key={f.file} value={f.file}>{f.outputFile||f.file}</option>)}</select><button type="button" className="btn" onClick={()=>setDraft('Repair the latest failure in this file. Preserve behavior and exports.')}>Repair failure</button></>}
   </div>}<label htmlFor="agent-question">Message</label><textarea id="agent-question" rows={3} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Ask Cipher about your migration…" maxLength={1000}/>
  <div className="actions"><small>Long conversations use recent messages and a compact run summary.</small>{busy?<button type="button" onClick={stop}>Stop reply</button>:<button className="primary" disabled={sending||!draft.trim()}>{sending?'Sending…':mode==='edit'?'Propose edit':'Send message'}</button>}</div></form>
 </section>
}

