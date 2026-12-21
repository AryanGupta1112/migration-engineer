import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { parseTirionResult, tirionCompletion, withCodingEvents } from '../src/agent/tirion.mjs';

const success = {outcome:{status:'completed'},final_text:' hello ',session_id:'s1'};
test('Tirion accepts only completed proposals with text',()=>{
  assert.deepEqual(parseTirionResult(JSON.stringify(success)),{content:'hello',sessionId:'s1'});
  const fenced='Here is the file:\n\x60\x60\x60js\nexport default app;\n\x60\x60\x60\nDone.';
  assert.equal(parseTirionResult(JSON.stringify({...success,final_text:fenced})).content,'export default app;');
  assert.throws(()=>parseTirionResult(JSON.stringify({...success,final_text:fenced+'\n'+fenced})),/Ambiguous/);
  assert.throws(()=>parseTirionResult('{'),/Invalid Tirion JSON/);
  for(const change of [{outcome:null},{outcome:{status:'failed'}},{final_text:'  '},{final_text:123}]){
    assert.throws(()=>parseTirionResult(JSON.stringify({...success,...change})));
  }
});

test('Tirion receives data via stdin offline in a disposable directory',async()=>{
  let dir;
  const events=[];
  const payload='sensitive source';
  const execute=async(_,args,{input,cwd,env,timeout,maxBuffer})=>{
    dir=cwd;
    assert.deepEqual(readdirSync(cwd),[]);
    assert.ok(input.includes(payload));
    assert.ok(!args.join(' ').includes(payload));
    assert.ok(args.includes('fail-on-ask')&&args.includes('ask'));
    assert.equal(env.TIRION_OFFLINE,'1');
    assert.ok(timeout>0&&maxBuffer>0);
    return {stdout:JSON.stringify(success)};
  };
  const result=await withCodingEvents(e=>events.push(e),()=>tirionCompletion([{content:payload}],undefined,execute));
  assert.equal(result.message.content,'hello');
  assert.equal(events.at(-1).sessionId,'s1');
  assert.ok(!JSON.stringify(events).includes(payload));
  assert.ok(!existsSync(dir));
});

test('Tirion cancellation and command failures do not leak diagnostics or leave scratch files',async()=>{
  await assert.rejects(tirionCompletion([],AbortSignal.abort()),{name:'AbortError'});
  let dir;
  await assert.rejects(tirionCompletion([],undefined,async(_,args,{cwd})=>{
    dir=cwd;
    throw Object.assign(Error('sensitive source'),{code:1,stderr:'sensitive source'});
  }),e=>e.message.includes('Tirion failed')&&!e.message.includes('sensitive'));
  assert.ok(!existsSync(dir));
});
