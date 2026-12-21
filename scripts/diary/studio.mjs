import {mkdir,copyFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {runProcess} from '../../src/runtime/subprocess.mjs';

// An isolated headless Studio profile keeps the analysis plugin out of the user's IDE.
export async function translate(studio,cwd,files){
  const lib=join(studio,'lib','*');
  const classes=join(cwd,'classes');
  const plugins=join(cwd,'plugins');
  const destination=join(plugins,'cipher','lib');
  await mkdir(destination,{recursive:true});
  await mkdir(join(classes,'META-INF'),{recursive:true});
  await copyFile(new URL('plugin.xml',import.meta.url),join(classes,'META-INF','plugin.xml'));
  await copyFile(new URL('Convert.java',import.meta.url),join(cwd,'Convert.java'));
  const exec=(tool,args)=>runProcess(join(studio,'jbr','bin',tool+'.exe'),args,{cwd,timeout:180000});
  const cp=[lib,...['java','Kotlin'].map(p=>join(studio,'plugins',p,'lib','*'))];
  await exec('javac',['-proc:none','-cp',cp.join(';'),'-d',classes,'Convert.java']);
  await exec('jar',['cf',join(destination,'cipher.jar'),'-C',classes,'.']);
  const product=JSON.parse(await readFile(join(studio,'product-info.json'),'utf8'));
  const vm=product.launch[0].additionalJvmArguments.map(a=>a.replaceAll('%IDE_HOME%',studio));
  return exec('java',[...vm,...['config','system','plugins','log'].map(k=>'-Didea.'+k+'.path='+join(cwd,k)),
    '-Didea.home.path='+studio,'-Didea.platform.prefix=AndroidStudio','-Djava.awt.headless=true',
    '-Djava.system.class.loader=com.intellij.util.lang.PathClassLoader','-cp',lib,
    'com.intellij.idea.Main','cipherConvert',...files]);
}
