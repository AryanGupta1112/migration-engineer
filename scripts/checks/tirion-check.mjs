import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOmegaMigrationWorkflow } from '../../src/workflow/omega-workflow.mjs';
import { removeCandidateArchive } from '../../src/runtime/candidate-workspace.mjs';

const root = await mkdtemp(join(tmpdir(),'cipher-omega-check-'));
const directory = join(root,'repo');
const events = [];
const onStage = async stage => console.log(new Date().toISOString(),stage);
onStage.report = event => {
  if (event.kind === 'Tirion') {
    events.push(event);
    console.log(new Date().toISOString(),event);
  }
};
let archive;
try {
  await mkdir(directory);
  // A let binding deliberately requires the model-assisted conversion path.
  const source = "import express from 'express';let app=express();app.get('/health',(req,res)=>res.json({ready:true}));export default app;";
  await writeFile(join(directory,'app.mjs'),source);
  await writeFile(join(directory,'package.json'),JSON.stringify({
    name:'cipher-tirion-check',version:'1.0.0',type:'module',dependencies:{express:'^5.1.0'},
    scripts:{test:'node --check app.mjs'}
  }));
  const git=(...args)=>execFileSync('git',args,{cwd:directory,stdio:'ignore'});
  git('init','-q');git('add','.');
  git('-c','user.name=Cipher Test','-c','user.email=test@example.invalid','commit','-qm','Fixture');
  const state = await runOmegaMigrationWorkflow({
    directory,entry:'app.mjs',revision:'HEAD',selectedFiles:['app.mjs'],useModel:true,
    sourceTechnology:'express',targetTechnology:'fastify',scenarios:[{method:'GET',path:'/health'}],
    maxRepairAttempts:1,repairBudgetSeconds:180,
  },{threadId:'tirion-check',checkpointPath:join(root,'graph.sqlite'),onStage});
  archive=state.result.candidateArchive;
  console.log(state.omega,state.verification,state.result.status,state.result.failures);
  assert.ok(events.some(e=>e.sessionId),'No Tirion session returned');
  assert.equal(state.omega.status,'succeeded');
  assert.ok(state.omega.checkpoints>0);
  assert.equal(await readFile(join(directory,'app.mjs'),'utf8'),source);
  assert.ok(state.verification.buildPassed && archive);
  assert.equal(state.result.checks.length,1);
  assert.equal(state.result.checks[0].passed,true);
  assert.equal(state.result.checks[0].actual.status,200);
  console.log('PASS · Omega → Tirion → candidate build → GET /health');
} finally {
  if (archive) await removeCandidateArchive(archive);
  await rm(root,{recursive:true,force:true,maxRetries:3});
}
