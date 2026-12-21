import {withCodingEvents} from '../agent/tirion.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createOmega} from '@future-agi/omega-core/framework';
import {AgentWorkflowRunner} from '@future-agi/omega-core/workflow';
import {runMigrationWorkflow} from './langgraph-workflow.mjs';

const workflow={id:'migration-engineer-job',name:'Migration Engineer job',version:'1.0.0',description:'Durable Omega job envelope around the LangGraph inspection and migration stages.',entryNodeIds:['request'],outputNodeId:'finish',nodes:[{id:'request',kind:'input',label:'Migration request'},{id:'run_migration_graph',kind:'tool',label:'Execute migration graph',config:{tool:'execute_migration_graph'}},{id:'finish',kind:'output',label:'Job outcome'}],edges:[{id:'request-run',source:'request',target:'run_migration_graph'},{id:'run-finish',source:'run_migration_graph',target:'finish'}]};

function checkpointDb(path){const db=new DatabaseSync(path+'.omega.sqlite');db.exec('CREATE TABLE IF NOT EXISTS omega_checkpoints(thread_id TEXT NOT NULL,checkpoint_id TEXT NOT NULL,record TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(thread_id,checkpoint_id))');return db;}

export async function runOmegaMigrationWorkflow(input,{threadId,checkpointPath,onStage=async()=>{},resume=false,operations,signal}={}){
 if(!threadId)throw Error('An Omega workflow thread ID is required.');
 const db=checkpointDb(checkpointPath);let state;
 try{
  const app=createOmega();
  const tool={name:'execute_migration_graph',description:'Run the durable LangGraph migration stages for the supplied committed revision.',inputSchema:{type:'object',additionalProperties:true},mutating:true,annotations:{idempotent:true},execute:async(request,context)=>{
   const stage=async text=>{await onStage(text);};stage.signal=context.signal&&signal?AbortSignal.any([context.signal,signal]):signal||context.signal;stage.report=onStage.report;stage.onRepairAttempt=onStage.onRepairAttempt;
   state=await withCodingEvents(onStage.report,()=>runMigrationWorkflow({...request,runId:request.runId||context.workflowRunId},{threadId,checkpointPath,onStage:stage,resume,operations}));
   return {status:state.result?.status||'Failed',passed:Boolean(state.result?.passed),commit:state.inspection?.commit||null};
  }};
  app.runtime.tools.register(tool);
  const runner=new AgentWorkflowRunner({runtime:app.runtime,journal:false,durability:'sync',maxSupersteps:8,onCheckpoint:async(checkpoint,context)=>{
    db.prepare('INSERT INTO omega_checkpoints(thread_id,checkpoint_id,record,created_at) VALUES (?,?,?,?) ON CONFLICT(thread_id,checkpoint_id) DO UPDATE SET record=excluded.record,created_at=excluded.created_at').run(String(threadId),String(checkpoint.id),JSON.stringify({checkpoint,context}),checkpoint.createdAt||new Date().toISOString());
  }});
  const latest=resume?db.prepare('SELECT record FROM omega_checkpoints WHERE thread_id=? ORDER BY created_at DESC LIMIT 1').get(String(threadId)):null;
  const runInput={input,signal};
  const run=latest?await runner.resume(workflow,runInput,{checkpoint:JSON.parse(latest.record).checkpoint}):await runner.run(workflow,runInput);
  if(run.status!=='succeeded')throw Error('Omega workflow '+run.status+': '+(run.statusReason||'migration graph did not produce a result'));
  if(!state)state=await withCodingEvents(onStage.report,()=>runMigrationWorkflow({...input,runId:input.runId},{threadId,checkpointPath,onStage,operations,resume:true}));
  return {...state,omega:{workflowId:workflow.id,runId:run.id,status:run.status,checkpoints:run.checkpoints.length}};
 }finally{db.close();}
}

export async function readOmegaWorkflowHistory(threadId,checkpointPath){
 const db=checkpointDb(checkpointPath);
 try{return db.prepare('SELECT checkpoint_id,created_at,record FROM omega_checkpoints WHERE thread_id=? ORDER BY created_at DESC LIMIT 100').all(String(threadId)).map(row=>{const checkpoint=JSON.parse(row.record).checkpoint;return {checkpointId:row.checkpoint_id,createdAt:row.created_at,phase:checkpoint.phase,superstep:checkpoint.superstep,completedNodes:checkpoint.completedNodeIds||[],nextNodes:checkpoint.nextNodeIds||[]};});}
 finally{db.close();}
}

export function clearOmegaWorkflowHistory(threadId,checkpointPath){
 const db=checkpointDb(checkpointPath);
 try{return db.prepare('DELETE FROM omega_checkpoints WHERE thread_id=?').run(String(threadId)).changes;}
 finally{db.close();}
}
