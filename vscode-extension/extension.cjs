const vscode=require('vscode');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {existsSync}=require('node:fs');
const exec=promisify(execFile);

exports.activate=context=>{
 context.subscriptions.push(vscode.commands.registerCommand('migrationEngineer.open',()=>require('./panel.cjs').open()));
 for(const action of ['plan','run']){
   context.subscriptions.push(vscode.commands.registerCommand('migrationEngineer.'+action,async()=>{
     try{
       const folder=await vscode.window.showWorkspaceFolderPick();
       if(!folder)return;
       const config=vscode.workspace.getConfiguration('migrationEngineer',folder.uri);
       const path=config.get('cliPath')||await vscode.window.showInputBox({prompt:'Absolute path to Migration Engineer cli.mjs'});
       if(!path)return;
       if(!existsSync(path))throw Error('Migration Engineer CLI was not found.');
       const {stdout}=await exec('node',[path,'pairs','--json'],{windowsHide:true});
       const pairs=JSON.parse(stdout);
       const pick=await vscode.window.showQuickPick(pairs.map(pair=>({label:pair.source+' → '+pair.target,pair})),{placeHolder:'Select a migration'});
       if(!pick)return;
       const revision=await vscode.window.showInputBox({prompt:'Committed Git revision',value:'HEAD'});
       if(!revision)return;
       await config.update('cliPath',path,vscode.ConfigurationTarget.Global);
       const args=[path,action,'--from',pick.pair.source,'--to',pick.pair.target,'--revision',revision];
       if(action==='run'){
         const output=await vscode.window.showSaveDialog({filters:{'Candidate archive':['zip']}});
         if(!output)return;
         args.push('--output',output.fsPath);
         const checks=await vscode.window.showOpenDialog({canSelectMany:false,filters:{'Verification steps':['json']},openLabel:'Use verification steps',title:'Choose verification steps, or cancel to run without them'});
         if(checks?.[0])args.push('--checks',checks[0].fsPath);
       }
       const task=new vscode.Task({type:'migration-engineer'},folder,'Migration '+action,'Migration Engineer',
         new vscode.ProcessExecution('node',args,{cwd:folder.uri.fsPath}));
       await vscode.tasks.executeTask(task);
     }catch(error){vscode.window.showErrorMessage('Migration Engineer: '+error.message)}
   }));
 }
};

