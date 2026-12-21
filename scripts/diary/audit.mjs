import {cases} from './cases.mjs';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function audit({verify,log,root,start,now=Date.now,step=(_,work)=>work(),saved={}}){
  const target=6*60*60*1000;
  const results=[];
  // A coprime stride mixes calendar periods and formats, even on shorter runs.
  for(let i=0;i<cases.length;i++){
    const index=(i*73)%cases.length;
    if(saved['pair-'+index]){
      results.push(saved['pair-'+index]);
      continue;
    }
    const result={index,scenario:cases[index],ms:0};
    for(const variant of ['baseline','candidate']){
      const outcome=await step('case-'+index+'-'+variant,async()=>{
        const began=now();
        log('Checking historical entry',{file:cases[index].day,variant,index,completed:i,total:cases.length});
        try{
          await verify(variant,index);
          return {status:'passed',ms:now()-began};
        }catch(error){
          log('Historical check failed',{variant,index,message:error.message});
          return {status:'failed',ms:now()-began};
        }
      });
      result.ms+=outcome.ms;
      result[variant]=outcome.status;
      if(outcome.status==='failed')break;
    }
    results.push(result);
    const elapsedMs=now()-start;
    const blocked=results.filter(r=>r.candidate!=='passed').length;
    await writeFile(join(root,'comparison.json'),JSON.stringify({elapsedMs,blocked,results},null,2));
    await step('pair-'+index,async()=>result);
    log('Comparison recorded',{index,completed:results.length,blocked,elapsedMs});
    if(results.length>=3&&results.slice(-3).every(r=>r.candidate!=='passed'))throw Error('Three consecutive comparison failures');
    if(elapsedMs>=target)break;
  }
  if(results.some(r=>r.candidate!=='passed'))throw Error('Review comparison.json for failed cases');
  if(now()-start<target)throw Error('Verification inventory exhausted before six hours');
  return results.length;
}
