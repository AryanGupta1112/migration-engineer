export function journal(db,app){
 db.exec('CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT,run INTEGER,time INTEGER,kind TEXT,title TEXT,detail TEXT); CREATE INDEX IF NOT EXISTS event_runs ON events(run,seq)');
 const add=db.prepare('INSERT INTO events(run,time,kind,title,detail) VALUES(?,?,?,?,?)');
 const secrets=Object.entries(process.env).filter(([key,value])=>/token|password|secret|api_key|credential/i.test(key)&&value.length>=5).map(([,v])=>v);
 function clean(value){
   let text=String(value);
   for(const secret of secrets)text=text.replaceAll(secret,'[REDACTED]');
   return text.replace(/(bearer\s+|(?:password|token|api_key)=)[^\s&]+/gi,'$1[REDACTED]');
 }
 const log=(run,kind,title,data={})=>{
   const json=JSON.stringify(data,(key,value)=>/authorization|cookie|password|secret|token|api_key/i.test(key)?'[REDACTED]':typeof value==='string'?clean(value):value);
   add.run(run,Date.now(),kind,clean(title),json.length>64000?JSON.stringify({excerpt:json.slice(0,64000),truncated:true}):json);
 };
 app.get('/api/runs/:id/journal',async(req,reply)=>{
   const id=Number(req.params.id);
   if(!db.prepare('SELECT id FROM runs WHERE id=?').get(id))return reply.code(404).send({message:'Run unavailable'});
   const rows=db.prepare('SELECT * FROM events WHERE run=? ORDER BY seq DESC').all(id);
   if(req.query.download)reply.header('Content-Disposition','attachment; filename="run-'+id+'.json"');
   return rows.map(row=>({...row,detail:JSON.parse(row.detail)}));
 });
 app.addHook('onResponse',async(req,reply)=>{
   const id=Number(req.params?.id);
   if(id&&req.method!=='DELETE'&&/\/(archive|output|pause|resume|retry|cancel|trace)$/.test(req.routeOptions.url||'')&&db.prepare('SELECT id FROM runs WHERE id=?').get(id))
     log(id,'Action',req.routeOptions.url.split('/').pop(),{status:reply.statusCode});
 });
 return log;
}
