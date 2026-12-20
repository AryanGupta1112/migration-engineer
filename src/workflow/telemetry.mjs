let sdk;
let tracer;
let configured=false;

if(process.env.MIGRATION_TELEMETRY==='1'&&process.env.LANGFUSE_PUBLIC_KEY&&process.env.LANGFUSE_SECRET_KEY){
  const [{NodeSDK},{LangfuseSpanProcessor},{trace}]=await Promise.all([
    import('@opentelemetry/sdk-node'),import('@langfuse/otel'),import('@opentelemetry/api')
  ]);
  sdk=new NodeSDK({spanProcessors:[new LangfuseSpanProcessor()]});
  sdk.start();
  tracer=trace.getTracer('migration-engineer');
  configured=true;
}

export function telemetryStatus(){
  return {enabled:configured,provider:configured?'Langfuse':'Local only',baseUrl:configured?(process.env.LANGFUSE_BASE_URL||'https://cloud.langfuse.com'):null};
}

export async function traceStage(name,attributes,operation){
  if(!configured)return operation();
  return tracer.startActiveSpan(name,async span=>{
    try{for(const [key,value]of Object.entries(attributes||{}))if(['string','number','boolean'].includes(typeof value))span.setAttribute(key,value);return await operation();}
    catch(error){span.recordException(error);span.setStatus({code:2,message:error.message});throw error;}
    finally{span.end();}
  });
}

export async function shutdownTelemetry(){if(sdk)await sdk.shutdown();}
