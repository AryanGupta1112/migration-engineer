import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {existsSync,appendFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const path=root=>join(root,'control.sqlite');
const read=db=>JSON.parse(db.prepare('SELECT data FROM control WHERE id=1').get().data);
export function loadControl(root){
  if(!existsSync(path(root)))return null;
  const db=new DatabaseSync(path(root),{readOnly:true,timeout:3000});
  try{return read(db)}catch(error){
    if(error.message.includes('no such table'))return null;
    throw error;
  }finally{db.close()}
}

export function change(root,update,initial){
  const db=new DatabaseSync(path(root),{timeout:3000});
  try{
    db.exec('BEGIN IMMEDIATE');
    if(initial){
      db.exec('CREATE TABLE control(id INTEGER PRIMARY KEY,data TEXT)');
      db.prepare('INSERT INTO control VALUES(1,?)').run(JSON.stringify(initial));
    }
    const state=read(db);
    const event=update(state);
    db.prepare('UPDATE control SET data=? WHERE id=1').run(JSON.stringify(state));
    db.exec('COMMIT');
    if(event)appendFileSync(join(root,'events.jsonl'),JSON.stringify({
      time:new Date().toISOString(),kind:'control',stage:event,activeMs:state.activeMs
    })+'\n');
    return state;
  }finally{db.close()}
}

export function command(root,action){
  return change(root,state=>{
    const next={Running:{pause:'Pausing',stop:'Stopping'},Pausing:{stop:'Stopping'},
      Paused:{resume:'Running',stop:'Stopping'}}[state.status]?.[action];
    if(!next)throw Error('Control unavailable for this run state');
    state.status=next;
    return 'User requested '+action;
  });
}

export function checkpoint(root,now=Date.now){
  let last=now();
  const active=()=>loadControl(root).activeMs+Math.max(0,now()-last);
  async function boundary(key,value){
    const timestamp=now();
    let state=change(root,s=>{
      s.activeMs+=Math.max(0,timestamp-last);
      if(key)s.completed[key]=value??true;
      if(s.status==='Pausing'){s.status='Paused';return 'Paused at checkpoint'}
    });
    last=timestamp;
    if(state.status==='Paused'){
      do{await delay(400);state=loadControl(root)}while(state.status==='Paused');
      last=now();
    }
    if(state.status==='Stopping'){
      change(root,s=>{s.status='Stopped';return 'Stopped at checkpoint'});
      throw Error('Stopped by user');
    }
  }
  async function step(key,work){
    await boundary();
    const {completed}=loadControl(root);
    if(Object.hasOwn(completed,key))return completed[key];
    const value=await work();
    await boundary(key,value);
    return value;
  }
  return {active,boundary,step};
}
