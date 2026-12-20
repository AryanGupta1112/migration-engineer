import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { diffLines } from 'diff';
import request from 'supertest';
import baseline from '../../fixture/app.mjs';
import { migrate } from './express-to-fastify.mjs';

export async function runMigration() {
  const source = await readFile(new URL('../../fixture/app.mjs', import.meta.url), 'utf8');
  const output = migrate(source);
  const changes = diffLines(source, output);
  const scratch = await mkdtemp(new URL('../../.demo-', import.meta.url));
  const file = join(scratch, 'app.mjs');
  const checks = [];
  let candidate;
  try {
    await writeFile(file, output);
    candidate = (await import(pathToFileURL(file).href)).default;
    for (const path of ['/health', '/items/42', '/items/hello%20world']) {
      const before = await request(baseline).get(path);
      const after = await candidate.inject({ method: 'GET', url: path });
      const expected = { status: before.status, type: before.headers['content-type'], body: before.body };
      const actual = { status: after.statusCode, type: after.headers['content-type'], body: after.json() };
      checks.push({ path, expected, actual, passed: isDeepStrictEqual(expected, actual) });
    }
    return { changes, output, checks, passed: checks.every(check => check.passed) };
  } finally {
    try { await candidate?.close(); } finally { await rm(scratch, { recursive: true, force: true }); }
  }
}
