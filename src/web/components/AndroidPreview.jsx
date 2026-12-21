import React, {useEffect, useRef, useState} from 'react';
import '../styles/android.css';

export default function AndroidPreview({locked=false,auto=false,fullHeight=false}){
  const [devices,setDevices]=useState([]);
  const [serial,setSerial]=useState('');
  const [live,setLive]=useState(false);
  useEffect(()=>{if(auto)setLive(true)},[auto]);
  useEffect(()=>{if(locked)setControl(false)},[locked]);
  const [screen,setScreen]=useState('');
  const [error,setError]=useState('');
  const [detecting,setDetecting]=useState(false);
  const [control,setControl]=useState(false);
  const [inputError,setInputError]=useState('');
  const panel=useRef(null);
  const [expanded,setExpanded]=useState(false);
  const [width,setWidth]=useState(410);
  const [bounds,setBounds]=useState(null);
  React.useLayoutEffect(()=>{
    if(!expanded)return;
    const scroll=panel.current.closest(fullHeight?'main':'.tabScroll');
    function positionPanel(){
      const {top,left,width,height}=scroll.getBoundingClientRect();
      setBounds({top,left,width,height});
    }
    const observer=new ResizeObserver(positionPanel);
    observer.observe(scroll);
    positionPanel();
    function escape(e){if(e.key==='Escape')setExpanded(false)}
    window.addEventListener('keydown',escape);
    return ()=>{observer.disconnect();window.removeEventListener('keydown',escape)};
  },[expanded,fullHeight]);
  const docked=expanded&&bounds;
  const narrow=docked&&bounds.width<740;
  const maxWidth=docked?Math.floor(bounds.width*.51):600;
  const size=narrow?bounds.width:Math.min(width,maxWidth);
  function resize(e){
    if(e.currentTarget.hasPointerCapture(e.pointerId))
      setWidth(Math.max(310,Math.min(maxWidth,bounds.left+bounds.width-e.clientX)));
  }
  const gesture=useRef(null);
  const pending=useRef(false);
  async function sendInput(input){
    if(!control||!live||!serial||pending.current)return;
    pending.current=true;
    setInputError('');
    try{
      const res=await fetch('/api/android/emulators/'+encodeURIComponent(serial)+'/input',{
        method:'POST',headers:{'content-type':'application/json','x-cipher-input':'1'},body:JSON.stringify(input)
      });
      if(res.status===404)throw Error('Restart Cipher to load Android controls, and check that the emulator is connected.');
      if(!res.ok)throw Error((await res.json()).message||'Android input failed.');
    }catch(error){setInputError(error.message)}
    finally{pending.current=false}
  }
  function position(event){
    const img=event.currentTarget;
    const box=img.getBoundingClientRect();
    const scale=Math.min(box.width/img.naturalWidth,box.height/img.naturalHeight);
    if(!Number.isFinite(scale)||scale<=0)return null;
    const x=Math.floor((event.clientX-box.x-(box.width-img.naturalWidth*scale)/2)/scale);
    const y=Math.floor((event.clientY-box.y-(box.height-img.naturalHeight*scale)/2)/scale);
    return x>=0&&y>=0&&x<img.naturalWidth&&y<img.naturalHeight?{x,y}:null;
  }
  function startGesture(event){
    if(!control||event.button!==0||!event.isPrimary)return;
    const start=position(event);
    if(start){gesture.current=start;event.currentTarget.setPointerCapture(event.pointerId)}
  }
  function endGesture(event){
    if(!event.isPrimary)return;
    const start=gesture.current;
    gesture.current=null;
    const end=position(event);
    if(!start||!end)return;
    if(Math.hypot(start.x-end.x,start.y-end.y)<8)sendInput({type:'tap',...end});
    else sendInput({type:'swipe',...start,endX:end.x,endY:end.y});
  }
  async function refresh(){
    setError('');
    setDetecting(true);
    try{
      const res=await fetch('/api/android/emulators');
      if(res.status===404)throw Error('This Cipher server predates emulator support. Restart Cipher or open the updated server.');
      if(!res.ok)throw Error('Emulator discovery unavailable. Start an Android AVD and check the server SDK configuration.');
      const {devices}=await res.json();
      const ready=devices.filter(device=>device.status==='device');
      setDevices(ready);
      setSerial(current=>ready.some(device=>device.serial===current)?current:ready[0]?.serial||'');
    }catch(error){setDevices([]);setSerial('');setError(error.message)}
    finally{setDetecting(false)}
  }
  useEffect(()=>{refresh()},[]);
  useEffect(()=>{
    setScreen('');
    setControl(false);
    setInputError('');
    gesture.current=null;
    if(!serial||!live)return;
    const controller=new AbortController();
    let timer,url;
    async function frame(){
      try{
        const res=await fetch('/api/android/emulators/'+encodeURIComponent(serial)+'/screen',{signal:controller.signal});
        if(!res.ok)throw Error('Screen capture unavailable. Check that the AVD is running.');
        const data=await res.blob();
        if(controller.signal.aborted)return;
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(data);
        setScreen(url);
        setError('');
      }catch(error){if(!controller.signal.aborted)setError(error.message)}
      if(!controller.signal.aborted)timer=setTimeout(frame,1800);
    }
    frame();
    return ()=>{controller.abort();clearTimeout(timer);if(url)URL.revokeObjectURL(url)};
  },[serial,live]);
  React.useLayoutEffect(()=>{
    if(!docked||narrow)return;
    if(fullHeight){
      const main=panel.current.closest('main');
      main.style.paddingRight=size+'px';
      return ()=>{main.style.paddingRight=''};
    }
    const body=panel.current.closest('.tabBody');
    body.style.marginRight=size+'px';
    return ()=>{body.style.marginRight=''};
  },[docked,narrow,size,fullHeight]);
  return <section ref={panel} className="androidPreview" data-expanded={!!docked} data-tall={!!docked&&fullHeight}
    style={docked?{top:bounds.top,left:bounds.left+bounds.width-size,width:size,height:bounds.height}:undefined}>
    {docked&&!narrow&&<div role="separator" aria-label="Resize emulator" aria-orientation="vertical"
      aria-valuemin={310} aria-valuemax={maxWidth} aria-valuenow={size} tabIndex={0} className="phoneGrip"
      onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={resize}
      onKeyDown={e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();setWidth(Math.max(310,Math.min(maxWidth,size+(e.key==='ArrowLeft'?24:-24))));
      }}/>}
    <div>
      <div className="phoneHeading"><h2>Android emulator</h2>
        <button type="button" aria-expanded={expanded} aria-label={expanded?'Close expanded emulator':'Expand emulator'}
          onClick={()=>setExpanded(!expanded)}>{expanded?'×':'⤢ Expand'}</button>
      </div>
      <p>Preview the full screen of a running local Android Virtual Device.</p>
      <div className="actions">
        <button disabled={detecting} onClick={refresh}>{detecting?'Detecting…':'Detect emulators'}</button>
        {devices.length>0&&<select aria-label="Android emulator" value={serial} onChange={e=>setSerial(e.target.value)}>
          {devices.map(device=><option key={device.serial}>{device.serial}</option>)}
        </select>}
        <button disabled={!serial} aria-pressed={live} onClick={()=>setLive(!live)}>{live?'Pause preview':'Start preview'}</button>
      </div>
      <div className="actions">
        <button disabled={!screen||locked} aria-pressed={control} onClick={()=>setControl(!control)}>{locked?'Testing · read only':control?'Disable controls':'Enable controls'}</button>
        {control&&['back','home','overview'].map(key=><button key={key} onClick={()=>sendInput({type:'key',key})}>{key==='overview'?'Recent apps':key[0].toUpperCase()+key.slice(1)}</button>)}
      </div>
      {control&&<p>Tap or drag on the phone screen. Disable controls before starting or watching an instrumentation test.</p>}
      {inputError&&<p role="alert">{inputError}</p>}
      <p role="status">{detecting?'Checking local Android devices…':error||(!serial?'No connected emulator. Start an AVD from Android Studio.':live?'Refreshing the device screen':'Emulator connected')}</p>
    </div>
    <div className="phoneSpace"><div className="androidPhone">{screen?<img src={screen} alt="Current Android emulator screen" draggable={false} data-control={control} onPointerDown={startGesture} onPointerUp={endGesture} onPointerCancel={()=>{gesture.current=null}}/>:<span>Android Virtual Device</span>}</div></div>
  </section>;
}
