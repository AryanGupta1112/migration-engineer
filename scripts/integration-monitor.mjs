import Fastify from 'fastify';
import {registerIntegration} from '../src/api/integration.mjs';
const app=Fastify();
app.addHook('onRequest',async(req,reply)=>{
  const origin=req.headers.origin;
  if(req.headers.host!=='127.0.0.1:4318'||(origin&&!/^http:\/\/(localhost|127\.0\.0\.1):4317$/.test(origin)))return reply.code(403).send();
  if(origin)reply.header('Access-Control-Allow-Origin',origin);
});
app.options('/api/integration/:queue/open',async(_,reply)=>reply
  .header('Access-Control-Allow-Methods','POST')
  .header('Access-Control-Allow-Headers','x-cipher-final').code(204).send());
registerIntegration(app);
await app.listen({host:'127.0.0.1',port:4318});
