import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { diffLines } from 'diff';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import Fastify from 'fastify';
import express from 'express';
import { request } from 'undici';
import { migrate } from '../src/engine/express-to-fastify.mjs';

import { proposeMigration } from '../src/agent/model.mjs';

const execute = promisify(execFile);
export async function convertRepository({ directory, revision = 'HEAD', entry, useModel = false, scenarios = [] }) {
  if (!isAbsolute(directory)) throw Error('Enter an absolute repository path.');
  const cwd = await realpath(directory);
  async function git(...args) {
    const { stdout } = await execute('git', ['--no-replace-objects', ...args], {
      cwd, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true
    });
    return stdout;
  }
  if (!/^([a-zA-Z0-9_][a-zA-Z0-9._/-]*)$/.test(revision)) throw Error('Use a branch, tag, or commit hash.');
  if (!entry || entry.includes('\\') || entry.split('/').some(p => !p || p === '.' || p === '..') ||
      !/\.(js|mjs)$/.test(entry)) throw Error('Enter a repository-relative .js or .mjs file.');
  const commit = (await git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}')).trim();
  const listing = await git('--literal-pathspecs', 'ls-tree', '-z', '--full-tree', commit, '--', entry);
  const match = /^(100644|100755) blob ([0-9a-f]+)\t/.exec(listing);
  if (!match) throw Error('No committed source file at that path and revision.');
  const size = Number(await git('cat-file', '-s', match[2]));
  if (size > 256 * 1024) throw Error('Entry exceeds the 256 KiB conversion limit.');
  const source = await git('cat-file', 'blob', match[2]);
  const metadata = { repository: basename(cwd), entry, commit, revision, checks: [],
    canVerify: typeof scenarios?.length === 'number' && scenarios.length > 0 && scenarios.length <= 25 };
  try {
    const output = migrate(source);
    const verification = metadata.canVerify ? await verifyCandidate({ cwd, entry, source, output, scenarios }) : [];
    return { ...metadata, checks: verification, passed: verification.length > 0 && verification.every(check => check.passed),
      output, changes: diffLines(source, output), status: verification.length ? (verification.every(check => check.passed) ? 'Passed' : 'Failed') : 'Needs verification' };
  } catch (error) {
    if (useModel) {
      try {
        const output = await proposeMigration(source, error.message);
        const verification = metadata.canVerify ? await verifyCandidate({ cwd, entry, source, output, scenarios }) : [];
        return { ...metadata, checks: verification, passed: verification.length > 0 && verification.every(check => check.passed),
          output, changes: diffLines(source, output), worker: 'Model',
          status: verification.length ? (verification.every(check => check.passed) ? 'Passed' : 'Failed') : 'Needs verification' };
      } catch (modelError) {
        return { ...metadata, error: error.message + ' · ' + modelError.message, changes: [], status: 'Blocked' };
      }
    }
    return { ...metadata, error: error.message, changes: [], status: 'Blocked' };
  }
}


async function verifyCandidate({ cwd, entry, source, output, scenarios }) {
  const scratch = await mkdtemp(join(cwd, '.migration-verify-'));
  const relative = resolve(cwd, entry);
  const tempEntry = join(scratch, basename(entry) + '.mjs');
  const appPath = pathToFileURL(tempEntry).href;
  const checks = [];
  let baseline, candidate;
  try {
    await writeFile(tempEntry, output);
    const specifier = pathToFileURL(relative).href + '?baseline=' + Date.now();
    await writeFile(join(scratch, 'package.json'), JSON.stringify({ type: 'module' }));
    const fs = await import('node:fs/promises');
    await fs.symlink(join(dirname(fileURLToPath(import.meta.url)), '../node_modules'), join(scratch, 'node_modules'), 'junction');
    baseline = (await import(specifier)).default;
    candidate = (await import(appPath)).default;
    if (!baseline || typeof baseline.listen !== 'function' || !candidate || typeof candidate.inject !== 'function') {
      throw Error('Exported apps must be an Express app and a Fastify instance.');
    }
    const baselineServer = await new Promise((resolveServer, reject) => {
      const server = baseline.listen(0, '127.0.0.1', () => resolveServer(server));
      server.once('error', reject);
    });
    try {
      const port = baselineServer.address().port;
      for (const scenario of scenarios) {
        try {
          const method = String(scenario.method || 'GET').toUpperCase();
          const path = scenario.path;
          if (!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(method) ||
              typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
            throw Error('Scenario requires a supported HTTP method and an absolute path.');
          }
          const headers = scenario.headers && typeof scenario.headers === 'object' ? scenario.headers : {};
          const body = scenario.body === undefined ? undefined : JSON.stringify(scenario.body);
          const baseResponse = await request('http://127.0.0.1:'+port+path, {method,headers,body,headersTimeout:10000,bodyTimeout:10000});
          const baseText = await baseResponse.body.text();
          const nextResponse = await candidate.inject({method,url:path,headers,payload:body});
          const normalizedHeaders = result => Object.fromEntries(['content-type','location','www-authenticate']
            .filter(name=>result.headers[name]).map(name=>[name,result.headers[name]]));
          let baseBody = baseText, nextBody = nextResponse.body;
          try { baseBody=JSON.parse(baseText); } catch {}
          try { nextBody=JSON.parse(nextResponse.body); } catch {}
          const expected = { status: baseResponse.statusCode, headers: normalizedHeaders({headers:baseResponse.headers}), body: baseBody };
          const actual = { status: nextResponse.statusCode, headers: normalizedHeaders(nextResponse), body: nextBody };
          checks.push({path,method,expected,actual,passed:isDeepStrictEqual(expected,actual)});
        } catch (error) {
          checks.push({path:scenario.path,method:scenario.method || 'GET',passed:false,error:error.message});
        }
      }
    } finally { await new Promise(resolveClose=>baselineServer.close(resolveClose)); }
  } finally {
    try { await candidate?.close(); } finally { await rm(scratch,{recursive:true,force:true}); }
  }
  return checks;
}













