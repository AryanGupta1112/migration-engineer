// Android can kill the dump process after writing a complete hierarchy.
// Give each attempt its own path so an older frame cannot pass a check.
export async function captureScreen(adb,record){
  for(let attempt=1;attempt<=5;attempt++){
    const path='/data/local/tmp/cipher-'+process.pid+'-'+Date.now()+'-'+attempt+'.xml';
    try{
      try{
        await adb('shell','uiautomator','dump',path);
      }catch(error){
        if(error.code!==137&&!/null root node|idle state/i.test(error.stderr||''))throw error;
        await record('UI dump interrupted',{attempt,code:error.code});
      }
      const xml=await adb('shell','if test -s '+path+'; then cat '+path+'; fi');
      if(xml.includes('<hierarchy')&&xml.trimEnd().endsWith('</hierarchy>'))return xml;
    }catch(error){
      if(error.code!==137)throw error;
    }finally{
      await adb('shell','rm','-f',path).catch(()=>{});
    }
    if(attempt<5){
      await record('Retrying incomplete screen capture',{attempt});
      await adb('shell','sleep',String(attempt));
    }
  }
  throw Error('No complete screen hierarchy after five attempts');
}
