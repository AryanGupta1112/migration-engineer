import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { convertRepository } from '../src/engine/repository.mjs';

test('conversion uses committed bytes and labels model output as unverified', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'migration-test-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const git = (...args) => execFileSync('git', args, {cwd:dir});
  git('init','--quiet');
  const source = await readFile(new URL('../fixture/app.mjs',import.meta.url),'utf8');
  const path = join(dir,'app.mjs');
  await writeFile(path,source);
  git('add','app.mjs');
  const commit = () => git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','Fixture');
  commit();
  await writeFile(path,source);
  const options = {directory:dir,entry:'app.mjs'};
  const first = await convertRepository(options);
  if(first.candidateArchive)t.after(()=>rm(dirname(first.candidateArchive),{recursive:true,force:true}));
  assert.match(first.output,/fastify/);
  assert.equal(await readFile(path,'utf8'),source);
  await assert.rejects(convertRepository({...options,entry:'../app.mjs'}));
  await writeFile(path,source + "\napp.use('/unsupported', externalRouter);\n");
  git('add','app.mjs');
  commit();
  assert.equal((await convertRepository({...options,useModel:false})).status,'Blocked');
  const endpoint = createServer(async (req,res) => {
    assert.equal(req.url,'/v1/chat/completions');
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(JSON.parse(body).model,'contract-test');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:first.output}}]}));
  });
  await new Promise(resolve => endpoint.listen(0,'127.0.0.1',resolve));
  t.after(()=>{ endpoint.closeAllConnections(); endpoint.close(); });
  process.env.MIGRATION_MODEL_BASE_URL = 'http://127.0.0.1:'+endpoint.address().port+'/v1';
  process.env.MIGRATION_MODEL = 'contract-test';
  const proposal = await convertRepository({...options,useModel:true});
  if(proposal.candidateArchive)t.after(()=>rm(dirname(proposal.candidateArchive),{recursive:true,force:true}));
  assert.equal(proposal.worker,'Model');
  assert.equal(proposal.status,'Needs verification');
});

