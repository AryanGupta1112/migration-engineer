import {repairProposal} from '../scripts/checks/ankidroid-repair.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {queueRoot,runQueue} from '../scripts/ankidroid-queue.mjs';
import {loadBatches,migrateTests,editPlan} from '../scripts/checks/ankidroid-tests.mjs';

test('worklist uses distinct pinned sources and safe identifiers',async()=>{
  const jobs=await loadBatches();
  assert.ok(jobs.length>=140);
  for (const key of ['name','file']) assert.equal(new Set(jobs.map(b=>b[key])).size,jobs.length);
  for(const b of jobs) {
    assert.match(b.name,/^[a-z0-9-]+$/);
    assert.match(b.file,/^[\w/]+\.(java|kt)$/);
  }
});

test('queue output stays inside an approved temporary workspace',()=>{
  const temp=join(tmpdir(),'cipher-approved');
  assert.equal(queueRoot(join(temp,'run'),{TEMP:temp}),join(temp,'run'));
  assert.throws(()=>queueRoot(join(temp,'..','outside'),{TEMP:temp}),/Queue output must be a new folder/);
  assert.throws(()=>queueRoot(temp,{TEMP:temp}),/Queue output must be a new folder/);
});

test('Jupiter migrates the lifecycle but keeps runner tests on Vintage',()=>{
  const src='import org.junit.Test\nimport org.junit.Before\nclass Example {\n@Before fun setup() {}\n@Test fun works() {}\n}';
  const moved=migrateTests(src).code;
  assert.match(moved,/import org.junit.jupiter.api.BeforeEach/);
  assert.match(moved,/@BeforeEach fun setup/);
  assert.equal(migrateTests('@RunWith(AndroidJUnit4::class)\n'+src),undefined);
});

test('scalar migration preserves failure messages and array comparisons unchanged',()=>{
  const src='import org.hamcrest.Matchers.equalTo\nimport org.hamcrest.MatcherAssert.assertThat\nassertThat(value, equalTo(42))\nassertThat("message", flag, equalTo(true))\nassertThat(list, equalTo(array))';
  assert.equal(migrateTests(src).code,src.replace('assertThat(value, equalTo(42))','kotlin.test.assertEquals<Any?>(42, value)'));
});

test('only successful work counts and the queue stops at a batch boundary',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cipher-budget-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let clock=0;
  const result=await runQueue({root:join(dir,'run'),batches:await loadBatches(),requiredMs:10,now:()=>clock,
    execute:async()=>{clock+=6;if(clock===6) throw Error('failed build'); return 'tested';}});
  assert.equal(result.results.length,3);
  assert.equal(result.passedMs,12);
  assert.equal(result.metDuration,true);
});

test('Tirion edits must keep operand order and expected values',()=>{
  const source='import org.hamcrest.Matchers.equalTo\nimport org.hamcrest.MatcherAssert.assertThat\nassertThat(count, equalTo(7))';
  const change=migrateTests(source);
  const plan=editPlan(source,change);
  assert.equal(plan.apply('assertEquals(7, count)'),change.code);
  assert.throws(()=>plan.apply('kotlin.test.assertEquals<Any?>(8, count)'));
  assert.equal(plan.apply('kotlin.test.assertEquals<Any?>(7, count)'),change.code);
});

test('time waiting on another emulator owner cannot satisfy the duration gate',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cipher-lease-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let clock=0;
  const result=await runQueue({root:join(dir,'run'),batches:[{name:'test'}],requiredMs:10,now:()=>clock,
    execute:async()=>{clock+=20;return {strategy:'Tirion',workMs:4};}});
  assert.equal(result.passedMs,4);
  assert.equal(result.metDuration,false);
});

test('Robolectric maps a unique Kotlin method to the inherited Android method',()=>{
  const source='package example\n@Implementation fun getExternalStoragePublicDirectory(type: String?): File? = null';
  const {code}=repairProposal({name:'external-storage-shadow'},source,source);
  assert.match(code,/@Implementation\(methodName = "getExternalStoragePublicDirectory"\) fun missingDirectory/);
});

test('contract repair preserves assertions and rejects a missing comparison',()=>{
  const batch={name:'constants-java-contract',unitTask:':api:testDebugUnitTest'};
  const source='package example\nString ankiPackageName = "demo"\n';
  const test=source+'assertEquals(x,y)\n'.repeat(3);
  const {code}=repairProposal(batch,source,test);
  assert.match(code,/import org.junit.Assert.assertEquals/);
  assert.match(code,/val ankiPackageName/);
  assert.throws(()=>repairProposal(batch,source,source),/Preserve all/);
});
