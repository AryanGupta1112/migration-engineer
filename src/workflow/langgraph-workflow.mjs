import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import { SqliteSaver } from '@langchain/langgraph-checkpoint-sqlite';
import { inspectRepository, planRepository, convertRepository } from '../engine/repository.mjs';
import { traceStage } from './telemetry.mjs';
import { getMigrationAdapter } from '../engine/migration-adapters.mjs';

function adapterFor(input) {
  const adapter = getMigrationAdapter(input.sourceTechnology || 'express', input.targetTechnology || 'fastify');
  if (!adapter) throw new Error(`No migration adapter is installed for ${input.sourceTechnology} → ${input.targetTechnology}.`);
  return adapter;
}

const overwrite = (_previous, next) => next;
export const MigrationState = Annotation.Root({
  input: Annotation({ reducer: overwrite }),
  inspection: Annotation({ reducer: overwrite }),
  plan: Annotation({ reducer: overwrite }),
  result: Annotation({ reducer: overwrite }),
  verification: Annotation({ reducer: overwrite }),
  repair: Annotation({ reducer: overwrite }),
  finalized: Annotation({ reducer: overwrite })
});

export function createMigrationGraph({ checkpointer, operations = {}, onStage = async () => {} }) {
  const ops = {
    inspect: operations.inspect || (input => adapterFor(input).inspect({ inspectRepository }, input)),
    plan: operations.plan || (input => adapterFor(input).plan({ planRepository }, input)),
    migrate: operations.migrate || (input => adapterFor(input).migrate({ convertRepository }, input))
  };
  const graph = new StateGraph(MigrationState)
    .addNode('inspect_stage', async state => {
      await onStage('Inspecting committed revision');
      return { inspection: await traceStage('migration.inspect',{run_id:state.input.runId},()=>ops.inspect(state.input)) };
    })
    .addNode('plan_stage', async state => {
      await onStage('Building editable migration plan');
      return { plan: await traceStage('migration.plan',{run_id:state.input.runId},()=>ops.plan({...state.input,revision:state.inspection?.commit??state.input.revision})) };
    })
    .addNode('migrate_stage', async state => {
      await onStage('Converting selected files');
      const selectedFiles = state.input.selectedFiles ?? state.plan.selectedFiles;
      const result = await traceStage('migration.convert_and_verify',{run_id:state.input.runId},()=>ops.migrate({...state.input,revision:state.inspection?.commit??state.input.revision,selectedFiles,onProgress:onStage,report:onStage.report,onRepairAttempt:onStage.onRepairAttempt,signal:onStage.signal}));
      return { result };
    })
    .addNode('verify_stage', async state => {
      await onStage('Recording verification outcome');
      const result = state.result;
      const verification={
        passed: Boolean(result?.passed),
        buildPassed: Boolean(result?.build?.passed),
        scenarioCount: result?.checks?.length || 0,
        failedScenarios: (result?.checks || []).filter(check => !check.passed).length,
        failedBuildSteps: (result?.build?.steps || []).filter(step => !step.passed).length
      };
      return { verification: await traceStage('migration.verification_summary',{run_id:state.input.runId,passed:verification.passed},async()=>verification) };
    })
    .addNode('repair_stage', async state => {
      await onStage('Reviewing bounded repair attempts');
      return { repair: state.result?.repairAttempts || [] };
    })
    .addNode('finalize_stage', async state => {
      await onStage('Finalizing migration record');
      return { finalized: {
        status: state.result?.status || 'Failed',
        passed: Boolean(state.result?.passed),
        completedAt: Date.now()
      } };
    })
    .addEdge(START, 'inspect_stage')
    .addEdge('inspect_stage', 'plan_stage')
    .addEdge('plan_stage', 'migrate_stage')
    .addEdge('migrate_stage', 'verify_stage')
    .addEdge('verify_stage', 'repair_stage')
    .addEdge('repair_stage', 'finalize_stage')
    .addEdge('finalize_stage', END);
  return graph.compile({ checkpointer });
}

export async function runMigrationWorkflow(input, {
  threadId,
  checkpointPath,
  onStage = async () => {},
  resume = false,
  operations
}) {
  if (!threadId) throw new Error('A durable workflow thread ID is required.');
  const checkpointer = SqliteSaver.fromConnString(checkpointPath);
  try {
    const graph = createMigrationGraph({ checkpointer, operations, onStage });
    const config = { configurable: { thread_id: String(threadId) } };
    const current = resume ? await graph.getState(config) : null;
    const state = current?.values?.input ? null : { input };
    return await graph.invoke(state, config);
  } finally {
    checkpointer.db.close();
  }
}

export async function readWorkflowHistory(threadId, checkpointPath) {
  const checkpointer = SqliteSaver.fromConnString(checkpointPath);
  try {
    const graph = createMigrationGraph({ checkpointer });
    const history = [];
    for await (const snapshot of graph.getStateHistory({ configurable: { thread_id: String(threadId) } })) {
      const values = snapshot.values || {};
      history.push({
        checkpointId: snapshot.config?.configurable?.checkpoint_id || null,
        createdAt: snapshot.createdAt || null,
        next: snapshot.next || [],
        step: snapshot.metadata?.writes ? Object.keys(snapshot.metadata.writes).join(', ') : '',
        inspection: values.inspection ? { commit: values.inspection.commit, files: values.inspection.files?.length || 0 } : null,
        plan: values.plan ? { files: values.plan.files?.length || 0, selectedFiles: values.plan.selectedFiles?.length || 0 } : null,
        verification: values.verification || null,
        repairAttempts: values.repair?.length || 0,
        finalized: values.finalized || null
      });
    }
    return history;
  } finally { checkpointer.db.close(); }
}

export async function clearWorkflowThread(threadId, checkpointPath) {
  const checkpointer = SqliteSaver.fromConnString(checkpointPath);
  try { await checkpointer.deleteThread(String(threadId)); }
  finally { checkpointer.db.close(); }
}
