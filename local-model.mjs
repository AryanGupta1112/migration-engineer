function endpoint(){
  const host=process.env.OLLAMA_BASE_URL||'http://127.0.0.1:11434';
  const url=new URL(host);
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.protocol!=='http:')throw Error('Ollama must use a loopback HTTP endpoint.');
  return url.origin;
}
function model(){return process.env.OLLAMA_MODEL||'qwen2.5-coder:7b';}
const options = { num_ctx: 8192, temperature: 0, num_predict: 4096 };

async function chat(messages, keepAlive = '2m', signal) {
  const response = await fetch(endpoint() + '/api/chat', { method: 'POST',
    headers: { 'content-type': 'application/json' }, signal: signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000),
    body: JSON.stringify({ model:model(), messages, options, keep_alive: keepAlive, stream: false })
  });
  if (!response.ok) throw Error('Local Ollama: ' + (await response.text()).slice(0, 300));
  return response.json();
}

export async function localCompletion(messages,{signal}={}) {
  // Conservative byte budget leaves room for the answer and chat template.
  if (messages.reduce((n,m) => n + Buffer.byteLength(m.content),0) > 10000) {
    throw Error('File exceeds the local 8K context budget. Split it into smaller modules.');
  }
  await chat([], '2m', signal);
  const reply = await chat(messages, '2m', signal);
  return { finish_reason: reply.done_reason, message: reply.message };
}
