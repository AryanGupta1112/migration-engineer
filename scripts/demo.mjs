import { runMigration } from '../src/engine/demo-migration.mjs';

const result = await runMigration();
for (const check of result.checks) {
  console.log(check.passed ? 'PASS' : 'FAIL', check.path, check.actual.status, JSON.stringify(check.actual.body));
}
if (!result.passed) process.exitCode = 1;
