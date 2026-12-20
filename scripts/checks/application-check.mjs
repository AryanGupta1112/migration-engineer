import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {getMigrationAdapter,listMigrationAdapters} from '../../src/engine/migration-adapters.mjs';
import {removeCandidateArchive} from '../../src/runtime/candidate-workspace.mjs';
const directory=await mkdtemp(join(tmpdir(),'app-check-'));
const sources={
 express:['server.mjs',"import express from 'express'; const app=express(); app.get('/hello',(req,res)=>res.json({text:'Hello'})); export default app;"],
 koa:['server.mjs',"import Koa from 'koa'; const app=new Koa();app.use(ctx=>{ctx.body={text:'Hello'}});export default app;"],
 hapi:['server.mjs',"import Hapi from '@hapi/hapi';const server=Hapi.server();server.route({method:'GET',path:'/hello',handler:()=>({text:'Hello'})});export default server;"],
 javascript:['hello.js',"console.log('Hello')"],typescript:['hello.ts',"const word:string='Hello';console.log(word)"],
 react:['App.jsx',"export default function App(){return <h1>Hello</h1>}"],
 vue:['App.vue','<template><h1>Hello</h1></template>'],
 nextjs:['Page.jsx',"export default function Page(){return <h1>Hello</h1>}"],
 angular:['App.ts',"import {Component} from '@angular/core';@Component({selector:'app-root',standalone:true,template:'<h1>Hello</h1>'}) export class App {}"],
 angularjs:['legacy.js',"angular.module('app',[]).component('hello',{template:'<h1>Hello</h1>'});"],
 'react-native':['Native.jsx',"import {Text} from 'react-native'; export default function Native(){return <Text>Hello</Text>}"],
 android:['Screen.kt','import androidx.compose.material3.Text\nimport androidx.compose.runtime.Composable\n@Composable fun Screen(){Text("Hello")}'],
 kotlin:['Hello.kt','fun main() { println("Hello") }'],java:['Hello.java','public class Hello { public static void main(String[] args){ System.out.println("Hello"); } }']
};
try{
 
 const git=(...args)=>execFileSync('git',args,{cwd:directory});
 git('init','-q');
 const pairs=process.argv.includes('--all')?listMigrationAdapters().map(a=>a.source+':'+a.target):process.argv.slice(2);
 if(!pairs.length)throw Error('Choose --all or one or more source:target pairs');
 for(const pair of pairs){
 const [sourceTechnology,targetTechnology]=pair.split(':');
 const [name,src]=sources[sourceTechnology];
 if(git('ls-files').length)git('rm','-q','--','*');
 await writeFile(join(directory,name),src);
 if(targetTechnology==='fastify')await writeFile(join(directory,'package.json'),JSON.stringify({name:'example',private:true,type:'module',dependencies:{[sourceTechnology==='hapi'?'@hapi/hapi':sourceTechnology]:({hapi:'^21',koa:'^3',express:'^5'})[sourceTechnology]}}));git('add','.');git('-c','user.name=Test','-c','user.email=test@example.org','commit','--allow-empty','-qm','sample');
 const adapter=getMigrationAdapter(sourceTechnology,targetTechnology);
 const input={directory,sourceTechnology,targetTechnology,entry:sources[sourceTechnology][0],expectedText:'Hello',scenarios:targetTechnology==='fastify'?[{path:'/hello'}]:[],onProgress:console.log};
 const result=await adapter.migrate(await import('../../src/engine/repository.mjs'),input);
 console.log(pair,result.status,result.error,result.build?.steps.filter(s=>!s.passed).map(s=>s.output.slice(-1600)),result.checks);
 if(result.candidateArchive)await removeCandidateArchive(result.candidateArchive);
 if(!result.build?.passed||!result.checks.length||result.checks.some(c=>!c.passed)||result.failures?.length)process.exitCode=1;
 }
}finally{await rm(directory,{recursive:true,force:true})}