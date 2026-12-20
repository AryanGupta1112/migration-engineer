import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {DatabaseSync} from 'node:sqlite';
import {installChat} from '../src/api/agent-chat.mjs';
import {createServer} from 'node:http';
test('conversation stores replies, includes run context, cancels, and recovers interrupted requests',async t=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE runs(id INTEGER PRIMARY KEY,record TEXT)');
 db.prepare('INSERT INTO runs VALUES(?,?)').run(1,JSON.stringify({status:'Failed',phase:'build',error:'Missing dependency'}));
 const requests=[];let hold=false;
 const gateway=createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;requests.push(JSON.parse(body));if(hold)return;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'The build failed because a dependency is missing.'}}]}))});
 await new Promise(r=>gateway.listen(0,'127.0.0.1',r));
 const before=[process.env.MIGRATION_MODEL_BASE_URL,process.env.MIGRATION_MODEL];
 process.env.MIGRATION_MODEL_BASE_URL='http://127.0.0.1:'+gateway.address().port+'/v1';process.env.MIGRATION_MODEL='test';
 const app=Fastify();installChat(app,db,()=>{});
 t.after(async()=>{await app.close();gateway.closeAllConnections();gateway.close();db.close();for(const [i,key] of ['MIGRATION_MODEL_BASE_URL','MIGRATION_MODEL'].entries())if(before[i]===undefined)delete process.env[key];else process.env[key]=before[i]});
 const post=()=>app.inject({method:'POST',url:'/api/chat/1',payload:{content:'Why did the run fail?'}});
 assert.equal((await post()).statusCode,202);
 for(let i=0;i<100;i++){if(!(await app.inject('/api/chat/1')).json().busy)break;await new Promise(r=>setTimeout(r,20))}
 const messages=(await app.inject('/api/chat/1')).json().messages;
 assert.equal(messages[1].status,'Complete');assert.match(requests[0].messages[0].content,/Missing dependency/);
 hold=true;assert.equal((await post()).statusCode,202);
 assert.equal((await post()).statusCode,409);
 assert.equal((await app.inject({method:'POST',url:'/api/chat/1/stop'})).statusCode,200);
 for(let i=0;i<100;i++){if(!(await app.inject('/api/chat/1')).json().busy)break;await new Promise(r=>setTimeout(r,20))}
 assert.equal((await app.inject('/api/chat/1')).json().messages.at(-1).status,'Stopped');
 db.prepare("INSERT INTO chat(thread,role,content,status,time) VALUES(0,'assistant','','Thinking',0)").run();
 const recovered=Fastify();installChat(recovered,db,()=>{});assert.equal((await recovered.inject('/api/chat/0')).json().messages[0].status,'Interrupted');await recovered.close();
});

