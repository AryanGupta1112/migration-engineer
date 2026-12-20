import {basename, posix} from 'node:path';

const react={react:'^19.1.0','react-dom':'^19.1.0'};
const angular=Object.fromEntries(['common','core','compiler','platform-browser'].map(k=>['@angular/'+k,'^20.0.0']));
export function webProject(target,main){
 const files={},dependencies={},devDependencies={vite:'^7.0.0'};
 const scripts={build:'vite build',start:'vite'};
 const path='./'+main.file;
 let bootstrap='';
 if(target==='vue'){
   dependencies.vue='^3.5.0';
   devDependencies['@vitejs/plugin-vue']='^6.0.0';
   files['vite.config.js']="import vue from '@vitejs/plugin-vue'; export default {plugins:[vue()]}";
   bootstrap="import {createApp} from 'vue'; import App from '"+path+"'; createApp(App).mount('#root')";
 }else if(target==='angular'){
   Object.assign(dependencies,angular,{rxjs:'^7.8.0','zone.js':'~0.15.0',tslib:'^2.8.0'});
   const name=main.output.match(/export\s+(?:default\s+)?class\s+(\w+)/)?.[1];
   if(!name)throw Error('Angular entry needs an exported component class');
   files['tsconfig.json']=JSON.stringify({compilerOptions:{experimentalDecorators:true,useDefineForClassFields:false}});
   bootstrap="import 'zone.js';import '@angular/compiler';import {bootstrapApplication} from '@angular/platform-browser';import * as entry from '"+path+"';bootstrapApplication(entry."+name+"||entry.default)";
 }else if(target==='nextjs'){
   Object.assign(dependencies,react,{next:'^16.0.0'});
   delete devDependencies.vite;
   Object.assign(scripts,{build:'next build --webpack',start:'next dev'});
   files['next.config.mjs']="export default {output:'export',images:{unoptimized:true}}";
   files['app/layout.jsx']="export default function Layout({children}){return <html lang='en'><body>{children}</body></html>}";
   files['app/page.jsx']="import Page from '../"+main.file+"';export default Page;";
 }else if(target==='react-native'){
   Object.assign(dependencies,{expo:'~54.0.0',react:'19.1.0','react-dom':'19.1.0','react-native':'0.81.5','react-native-web':'^0.21.0','@expo/metro-runtime':'~6.1.2'});
   delete devDependencies.vite;
   Object.assign(scripts,{build:'expo export --platform web --max-workers 2',start:'expo start',android:'expo run:android'});
   files['index.js']="import {registerRootComponent} from 'expo';import App from '"+path+"';registerRootComponent(App)";
   files['app.json']=JSON.stringify({expo:{name:'Candidate',slug:'migration-candidate',web:{bundler:'metro'}}});
 }else{
   Object.assign(dependencies,react);
   bootstrap="import React from 'react';import {createRoot} from 'react-dom/client';import App from '"+path+"';createRoot(document.getElementById('root')).render(<App/>)";
   files['vite.config.js']="export default {esbuild:{jsx:'automatic'}}";
 }
 if(bootstrap){
   const selector=target==='angular'?main.output.match(/selector\s*:\s*['"]([\w-]+)['"]/)?.[1]:'div';
   if(!selector)throw Error('Angular root needs an element selector');
   files['index.html']='<!doctype html><html><body><'+selector+' id="root"></'+selector+'><script type="module" src="/bootstrap.jsx"></script></body></html>';
   files['bootstrap.jsx']=bootstrap;
 }
 const pkg={name:'migration-candidate',private:true,type:'module',scripts,dependencies,devDependencies};
 if(target==='react-native'){pkg.main='index.js';delete pkg.type}
 return {pkg,files};
}

export function gradleProject(target,main,original){
 const files={};
 const pkg=main.output.match(/^\s*package\s+([\w.]+)/m)?.[1];
 const prefix=pkg?pkg+'.':'';
 files['settings.gradle']="pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\nrootProject.name='candidate'\n";
 if(target==='android'){
   const fn=[...main.output.matchAll(/^@Composable\b[^\r\n]*\s+(?:public\s+)?fun\s+(\w+)\s*\(\s*\)/gm)]
     .find(match=>!/(?:Preview|Theme)$/.test(match[1]))?.[1]||
     main.output.match(/^@Composable\s+fun\s+(\w+)\s*\(\s*\)/m)?.[1];
   if(!fn)throw Error('Android entry must expose a top-level @Composable function that accepts no arguments');
   files['build.gradle']="plugins { id 'com.android.application' version '8.13.0'; id 'org.jetbrains.kotlin.android' version '2.0.21'; id 'org.jetbrains.kotlin.plugin.compose' version '2.0.21' }\nrepositories { google(); mavenCentral() }\nandroid { namespace 'local.migration.candidate'; compileSdk 35; defaultConfig { applicationId 'local.migration.candidate'; minSdk 24; targetSdk 35; versionCode 1; versionName '1' }; compileOptions { sourceCompatibility JavaVersion.VERSION_17; targetCompatibility JavaVersion.VERSION_17 }; kotlinOptions { jvmTarget = '17' }; buildFeatures { compose true } }\ndependencies { implementation 'androidx.activity:activity-compose:1.10.1'; implementation platform('androidx.compose:compose-bom:2025.04.01'); implementation 'androidx.compose.material3:material3' }";
   files['gradle.properties']='android.useAndroidX=true';
   files['src/main/AndroidManifest.xml']='<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="Candidate"><activity android:name="local.migration.candidate.MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>';
   files['src/main/kotlin/MainActivity.kt']='package local.migration.candidate\nimport androidx.activity.ComponentActivity\nimport androidx.activity.compose.setContent\nimport '+prefix+fn+'\nclass MainActivity: ComponentActivity(){ override fun onCreate(state: android.os.Bundle?){super.onCreate(state); setContent { '+fn+'() } } }';
 }else{
   const kotlin=target==='kotlin';
   const name=kotlin&&/^fun\s+main\s*\(/m.test(main.output)?basename(main.file,'.kt')+'Kt':main.output.match(/\b(?:class|object)\s+(\w+)/)?.[1];
   if(!name||!/\bmain\s*\(/.test(main.output))throw Error('No JVM main entry found');
   const deps=[...original.matchAll(/\b(implementation|runtimeOnly|testImplementation)\s*\(?['"]([\w.-]+:[\w.-]+:[\w.-]+)['"]/g)].map(m=>m[1]+" '"+m[2]+"'").join('\n');
   files['build.gradle']="plugins { id 'application'; "+(kotlin?"id 'org.jetbrains.kotlin.jvm' version '2.0.21'":"")+" }\nrepositories { mavenCentral() }\njava { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }\n"+(kotlin?"kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }\n":"")+"application { mainClass = '"+prefix+name+"' }\ndependencies {\n"+deps+"\n}\n";
 }
 return files;
}

export function relocate(changes,target){
 const folder=['android','kotlin','java'].includes(target)?'src/main/'+(target==='java'?'java':'kotlin')+'/':'converted/';
 const mapping=new Map(changes.map(c=>[c.file.slice('migration-output/'.length).replace(/\.\w+$/,''),c.file.replace('migration-output/',folder).replace(/^src\/main\/(java|kotlin)\/src\/(main|test)\/(java|kotlin)\//,'src/$2/$1/')]));
 return changes.map(c=>{
   const key=c.file.slice('migration-output/'.length).replace(/\.\w+$/,'');
   const file=mapping.get(key);
   const output=c.output.replace(/(['"])(\.\.?\/[^'"\n]+)\1/g,(all,q,ref)=>{
     const other=mapping.get(posix.normalize(posix.join(posix.dirname(key),ref)).replace(/\.(js|jsx|vue|tsx|ts)$/,''));
     return other?q+'./'+posix.relative(posix.dirname(file),other)+q:all;
   });
   return {file,output};
 });
}
