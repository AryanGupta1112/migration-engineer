import test from 'node:test';
import assert from 'node:assert/strict';
import {registerDynamicLanguage,parse} from '@ast-grep/napi';
import java from '@ast-grep/lang-java';
import kotlin from '@ast-grep/lang-kotlin';
import {segmentJava,translateSegments} from '../src/engine/java-segments.mjs';

registerDynamicLanguage({java,kotlin});
const methods=Array.from({length:1200},(_,i)=>'public int value'+i+'() { /* } */ return '+i+'; }');
const source='package fixture; public class Example {\n'+methods.join('\n')+'\n}';
test('large Java class keeps each complete member once across Kotlin calls',async()=>{
  const {parts}=segmentJava(parse,source);
  assert.ok(parts.length>1);
  let calls=0;
  const output=await translateSegments(parse,source,async part=>{
    calls++;
    assert.ok(Buffer.byteLength(part)<48000);
    const functions=Array.from(part.matchAll(/int value(\d+)\(\) \{ .*? return (\d+); \}/g),
      ([,n,v])=>'fun value'+n+'() = '+v);
    return 'package fixture\nimport java.io.File\nclass Example {\n'+functions.join('\n')+
      '\ncompanion object { val key'+calls+' = '+calls+' }\n}';
  });
  assert.equal(calls,parts.length);
  assert.equal(output.match(/companion object/g).length,1);
  assert.equal(output.match(/import java.io.File/g).length,1);
  assert.deepEqual(Array.from(output.matchAll(/fun value(\d+)/g),m=>Number(m[1])),methods.map((_,i)=>i));
  assert.equal(parse('kotlin',output).root().find({rule:{kind:'ERROR'}}),null);
});
test('rejects unsupported declarations and inconsistent model output',async()=>{
  assert.throws(()=>segmentJava(parse,'class A{} class B{}'));
  assert.throws(()=>segmentJava(parse,'class A{String s="'+'a'.repeat(49000)+'";}'));
  await assert.rejects(translateSegments(parse,source,async()=> 'class Other {}'),/Inconsistent/);
  await assert.rejects(translateSegments(parse,source,async()=> 'class Example {}'),/omitted method/);
});
