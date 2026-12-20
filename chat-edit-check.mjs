import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const root=await mkdtemp(join(tmpdir(),'agent-edit-')),base='http://127.0.0.1:45897';
const git=(...args)=>execFileSync('git',args,{cwd:root});
const original="import {message} from './message.js'; console.log(message);";
await writeFile(join(root,'app.ts'),original);
await writeFile(join(root,'message.ts'),"export const message:string='Hello';");
git('init','-q');git('add','.');git('-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','fixture');
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'45897',MIGRATION_DB:join(root,'db.sqlite')},stdio:['ignore','pipe','inherit'],windowsHide:true});
let browser;
const runs=async()=>await (await fetch(base+'/api/runs')).json();
try{
 await new Promise(r=>server.stdout.once('data',r));
 const response=await fetch(base+'/api/runs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({directory:root,appRoot:'app.ts',sourceTechnology:'typescript',targetTechnology:'javascript',expectedText:'Hello world'})});
 assert.equal(response.status,202);
 async function finished(count){
  for(let i=0;i<300;i++){const all=await runs();if(all.length===count&&all[0].progress===100)return all[0];await new Promise(r=>setTimeout(r,500))}
  throw Error('Run timed out');
 }
 const first=await finished(1);assert.equal(first.status,'Failed');assert.equal(first.checks[0].passed,false);
 browser=await chromium.launch();const page=await browser.newPage();page.on('pageerror',console.error);
 await page.goto(base);await page.locator('nav button').filter({hasText:/Agent$/}).click();
 await page.getByLabel('Agent mode').selectOption('edit');await page.getByLabel('File to edit').selectOption('message.ts');
 await page.getByLabel('Message',{exact:true}).fill('Change the exported message string to Hello world. Keep the named export.');
 await page.getByText('Propose edit',{exact:true}).click();
 await page.getByText('Apply and verify in new run').click({timeout:190000});
 const child=await finished(2);
 assert.equal(child.parentId,first.id);assert.ok(child.smokePassed,child.error);assert.equal(child.checks[0].actual,'Hello world');assert.equal(first.checks[0].actual,'Hello');
 assert.notEqual(child.candidateArchive,first.candidateArchive);assert.equal(await readFile(join(root,'app.ts'),'utf8'),original);
 console.log('Parent and edited child',first.checks,child.checks);
}finally{
 await browser?.close();
 for(const r of await runs())await fetch(base+'/api/runs/'+r.id,{method:'DELETE'});
 server.kill();await new Promise(r=>server.once('exit',r));await rm(root,{recursive:true,force:true});
}
