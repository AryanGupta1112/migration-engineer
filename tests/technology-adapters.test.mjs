import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { listMigrationAdapters, listTechnologyOptions } from '../src/engine/migration-adapters.mjs';
import { planRepository } from '../src/engine/repository.mjs';
import { createServer } from 'node:http';
import { proposeTechnologyMigration } from '../src/agent/model.mjs';

test('technology catalog separates broad technologies from implemented migration pairs', async () => {
  const catalog = listTechnologyOptions();
  for (const id of ['react', 'nextjs', 'vue', 'angular', 'react-native', 'android', 'java', 'kotlin', 'typescript']) {
    assert.ok(catalog.technologies.some(technology => technology.id === id), `${id} should be represented in the catalog`);
  }
  const adapters = listMigrationAdapters();
  assert.equal(adapters.find(adapter => adapter.id === 'express->fastify')?.maturity, 'verified');
  assert.equal(adapters.find(adapter => adapter.id === 'koa->fastify')?.maturity, 'experimental');
  assert.equal(adapters.find(adapter => adapter.id === 'hapi->fastify')?.maturity, 'experimental');
});

test('Koa and Hapi plans identify framework files as experimental model-assisted work', async t => {
  const root = await mkdtemp(join(tmpdir(), 'migration-framework-plan-'));
  const repo = join(root, 'repo');
  await mkdir(repo);
  await writeFile(join(repo, 'koa.mjs'), "import Koa from 'koa';\nconst app = new Koa();\nexport default app;\n");
  await writeFile(join(repo, 'hapi.mjs'), "import Hapi from '@hapi/hapi';\nconst server = Hapi.server();\nexport default server;\n");
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init', '--quiet'); git('add', '.'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'technology fixture');
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [sourceTechnology, entry] of [['koa', 'koa.mjs'], ['hapi', 'hapi.mjs']]) {
    const plan = await planRepository({ directory: repo, revision: 'HEAD', entry, sourceTechnology, targetTechnology: 'fastify' });
    assert.equal(plan.files[0].state, 'Experimental');
    assert.equal(plan.selectedFiles[0], entry);
  }
});

test('pair-specific model output must parse and import the selected target framework', async t => {
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) { /* consume request */ }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: "import Fastify from 'fastify';\nconst app = Fastify();\nexport default app;" } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const previousUrl = process.env.MIGRATION_MODEL_BASE_URL;
  const previousModel = process.env.MIGRATION_MODEL;
  process.env.MIGRATION_MODEL_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`;
  process.env.MIGRATION_MODEL = 'adapter-test';
  t.after(() => {
    if (previousUrl === undefined) delete process.env.MIGRATION_MODEL_BASE_URL; else process.env.MIGRATION_MODEL_BASE_URL = previousUrl;
    if (previousModel === undefined) delete process.env.MIGRATION_MODEL; else process.env.MIGRATION_MODEL = previousModel;
    server.closeAllConnections(); server.close();
  });
  const output = await proposeTechnologyMigration("import Koa from 'koa';\nconst app = new Koa();\nexport default app;", { sourceTechnology: 'koa', targetTechnology: 'fastify', file: 'app.mjs' });
  assert.match(output, /from ['"]fastify['"]/);
});

import {migrateModules,validateModule} from '../src/engine/module-migration.mjs';
import {removeCandidateArchive} from '../src/runtime/candidate-workspace.mjs';

test('language candidates preserve originals, erase TS types, and keep nested JSX paths',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'migration-language-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 await mkdir(join(directory,'src'));
 await writeFile(join(directory,'src','Add.ts'),'export const add=(a:number,b:number):number=>a+b;');
 await writeFile(join(directory,'src','Hello.jsx'),'export default function Hello(){return <p>Hello</p>}');
 const git=(...args)=>execFileSync('git',args,{cwd:directory,stdio:'ignore'});
 git('init','-q');git('add','.');git('-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','sample');
 for(const [sourceTechnology,targetTechnology,file] of [['typescript','javascript','Add.js'],['javascript','typescript','Hello.tsx']]){
   const result=await migrateModules({directory,sourceTechnology,targetTechnology});
   assert.equal(result.status,'Needs verification',result.error);
   t.after(()=>removeCandidateArchive(result.candidateArchive));
   const contents=process.platform==='win32'
     ?execFileSync('tar',['-tf',result.candidateArchive],{encoding:'utf8'})
     :execFileSync('unzip',['-Z1',result.candidateArchive],{encoding:'utf8'});
   assert.ok(contents.includes('migration-output/src/'+file));
   assert.ok(contents.includes('src/Add.ts'));
   if(targetTechnology==='javascript'){
     const {add}=await import('data:text/javascript,'+encodeURIComponent(result.output));
     assert.equal(add(2,3),5);
   }
 }
});
test('target validators reject malformed templates and incorrect UI frameworks',async()=>{
 await assert.rejects(validateModule('<template><p></template>','vue','Hello.vue'));
 await assert.rejects(validateModule('export default function App(){return <div/>}','react-native','App.jsx'));
 await assert.rejects(validateModule('const x: number = 1','javascript','out.js'));
 await assert.rejects(validateModule('class X { fun ( }','kotlin','X.kt'));
});
