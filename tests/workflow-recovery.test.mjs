import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMigrationWorkflow } from '../src/workflow/langgraph-workflow.mjs';

test('LangGraph SQLite checkpoint resumes the failed node without replaying completed nodes', async t => {
  const directory=await mkdtemp(join(tmpdir(),'migration-graph-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const checkpointPath=join(directory,'workflow.sqlite');
  const counts={inspect:0,plan:0,migrate:0};
  const operations={
    inspect:async()=>{counts.inspect++;return {commit:'abc',files:['app.mjs']};},
    plan:async()=>{counts.plan++;return {selectedFiles:['app.mjs']};},
    migrate:async()=>{counts.migrate++;if(counts.migrate===1)throw Error('transient interruption');return {status:'Needs verification',passed:false,build:{passed:true,steps:[]},checks:[],repairAttempts:[]};}
  };
  const input={directory:'C:/fixture',revision:'HEAD',useModel:false,scenarios:[]};
  await assert.rejects(runMigrationWorkflow(input,{threadId:'test-run',checkpointPath,operations}),/transient interruption/);
  const state=await runMigrationWorkflow(input,{threadId:'test-run',checkpointPath,operations,resume:true});
  assert.equal(state.result.status,'Needs verification');
  assert.deepEqual(counts,{inspect:1,plan:1,migrate:2});
  assert.equal(state.finalized.status,'Needs verification');
});
