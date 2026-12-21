import React,{useEffect,useState} from 'react';

export default function Integration({run,native,manual,locked,refreshDevice,setTesting}){
  const [opening,setOpening]=useState(false);
  const [error,setError]=useState('');
  async function open(){
    if(!window.confirm('Install the verified cumulative AnkiDroid APK on the dedicated review emulator and open it for manual testing?'))return;
    setOpening(true);setError('');
    try{
      const res=await fetch(url+'open',{method:'POST',headers:{'x-cipher-final':'1'}});
      if(!res.ok)throw Error((await res.json()).message||'Could not open the final app.');
      document.querySelector('.androidPreview')?.scrollIntoView({block:'center',behavior:'smooth'});
    }catch(e){setError(e.message)}
    finally{await refreshDevice();setOpening(false)}
  }
  const [state,setState]=useState(null);
  const [offline,setOffline]=useState(false);
  const id=run.dir.split(/[\\/]/).at(-1);
  const url=(native?'':'http://127.0.0.1:4318')+'/api/integration/'+id+'/';
  useEffect(()=>{
    let stopped=false,timer;
    async function refresh(){
      try{
        const response=await fetch(url+'status',{signal:AbortSignal.timeout(8000)});
        if(!response.ok)throw Error();
        const value=await response.json();
        if(!stopped){setTesting(['Waiting for queue','Combining changes','Building and testing'].includes(value.status));setState(value);setOffline(false)}
      }catch{if(!stopped)setOffline(true)}
      if(!stopped)timer=setTimeout(refresh,4000);
    }
    refresh();
    return ()=>{stopped=true;setTesting(false);clearTimeout(timer)};
  },[url]);
  const passed=run.results.filter(r=>r.status==='passed').length;
  const elapsed=run.results.reduce((n,r)=>n+r.elapsedMs,0);
  const remaining=run.requiredMs-run.passedMs;
  const eta=run.passedMs>0?Date.parse(run.results.at(-1)?.time)+elapsed*remaining/run.passedMs:0;
  const minutes=Math.ceil((eta-Date.now())/60000);
  const waiting=run.running&&remaining>0;
  const download=(type,label)=>state?.[type]&&!offline
    ? <a className="integrationLink" href={url+type} key={type}>Download {label} · {(state[type]/1048576).toFixed(1)} MB</a>
    : <button disabled key={type}>Download {label}</button>;
  return <section className="nightPanel">
    <div className="nightRow"><h2>Cumulative migration</h2><small>{offline?'Monitor disconnected · retrying':state?.status||'Connecting…'}</small></div>
    <div className="nightStats">
      <div>Eligible batches<strong>{passed}</strong></div>
      <div>Changes merged<strong>{state?.merged??0} / {state?.total||passed}</strong></div>
      <div>{waiting?'Queue time remaining':'Final integration'}<strong>{waiting?(minutes>0?'About '+Math.floor(minutes/60)+'h '+minutes%60+'m':eta?'Updating after this batch':'Estimating…'):state?.status||'Checking…'}</strong></div>
    </div>
    <progress aria-label="Combined changes" max={state?.total||passed||1} value={state?.merged||0}/>
    <p>{waiting?'Merging starts after the queue finishes. The estimate excludes the final build and emulator tests.':'The ZIP contains combined source. The APK unlocks after the combined build and tests pass.'}</p>
    <div className="nightRow"><h3>Integration log</h3><div className="nightRow">{download('zip','ZIP')}{download('apk','APK')}</div></div>
    <div className="nightRow">
      <button className="nightStart" disabled={offline||locked||opening||!!manual||!state?.apk||state.merged!==state.total} onClick={open}>
        {opening?'Installing…':manual?.queue===id?'Final app installed':'Open final app on emulator'}
      </button>
      <small>{manual?'Use Remove preview to uninstall the current app.':'Available after combined verification passes.'}</small>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="nightFeed integrationFeed"  role="log">{state?.log.slice().reverse().map((line,i)=><div key={i}>{line}</div>)}</div>
  </section>;
}
