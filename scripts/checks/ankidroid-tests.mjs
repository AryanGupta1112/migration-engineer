import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const base = 'AnkiDroid/src/test/java/';
const annotations = {Test:'Test', Before:'BeforeEach', After:'AfterEach'};
export function migrateTests(source) {
  // Only plain Vintage tests can change engines without replacing a runner or rule.
  if (/^import org\.junit\.Test\r?$/m.test(source) &&
      !/@RunWith|Robolectric|@(?:\w+:)?Rule|@Ignore|@Test\s*\(|@Config|@BeforeClass|@AfterClass|@Parameterized|class \w+\s*[:(]|@Nested|@Disabled|org\.junit\.jupiter|org\.junit\.rules/.test(source)) {
    const code = source.replace(/^import org\.junit\.(Test|Before|After)(?=\r?$)/gm,
      (_,key)=>'import org.junit.jupiter.api.'+annotations[key])
      .replace(/@(Before|After)\b/g,(_,key)=>'@'+annotations[key]);
    return {kind:'jupiter',code};
  }
  // Restrict expected values to scalars. Arrays require different equality semantics.
  if (!/^import org\.hamcrest\.(?:CoreMatchers|Matchers)\.equalTo\r?$/m.test(source) ||
      !/^import org\.hamcrest\.MatcherAssert\.assertThat\r?$/m.test(source)) return;
  const code = source.replace(/^(\s*)assertThat\(([^,\r\n]+), equalTo\((true|false|null|-?\d+L?|"[^"$\\\r\n]*")\)\)(?=\r?$)/gm,
    '$1kotlin.test.assertEquals<Any?>($3, $2)');
  if (code !== source) {
    let cleaned = code;
    if (!/\bequalTo\s*\(/.test(code)) cleaned = cleaned.replace(/^import org\.hamcrest\.(?:CoreMatchers|Matchers)\.equalTo(?=\r?$)/m,'');
    if (!/\bassertThat\s*\(/.test(code)) cleaned = cleaned.replace(/^import org\.hamcrest\.MatcherAssert\.assertThat(?=\r?$)/m,'');
    return {kind:'kotlin-assert',code:cleaned};
  }
}

// Send only relevant statements. Cipher handles import pruning and formatting.
export function editPlan(source, change) {
  const original = source.split(/\r?\n/);
  const target = change.code.split(/\r?\n/);
  const indices = original.flatMap((line,i)=>target[i] && line !== target[i] ? [i] : []);
  if (!indices.length || target.length !== original.length) throw Error('Invalid edit range');
  return {
    lines: indices.map(i=>original[i].trim()),
    apply(response) {
      const edits = response.trim().split(/\r?\n/).map(line=>change.kind === 'kotlin-assert'
        ? line.trim().replace(/^(?:kotlin\.test\.)?assertEquals\(/,'kotlin.test.assertEquals<Any?>(') : line);
      if (edits.length !== indices.length || indices.some((i,n)=>edits[n].trim() !== target[i].trim()))
        throw Error('Proposal changed the expected migration or its arguments');
      for(const [n,i] of indices.entries()) target[i]=original[i].match(/^\s*/)[0]+edits[n].trim();
      return target.join(source.includes('\r\n')?'\r\n':'\n');
    }
  };
}

export async function loadBatches() {
  const json = async name => JSON.parse(await readFile(new URL(name,import.meta.url),'utf8'));
  const primary = await json('./ankidroid-batches.json');
  const additional = await json('./ankidroid-tests.json');
  return primary.concat(additional.map((item,i)=>({
    ...item, name:'test-'+String(i+1).padStart(3,'0'), unitTask:':AnkiDroid:testPlayDebugUnitTest'
  })));
}

export async function discover(root) {
  const {validateModule} = await import('../../src/engine/module-migration.mjs');
  const batches=[];
  for(const path of (await readdir(join(root,base),{recursive:true})).sort()) {
    if (!path.endsWith('Test.kt')) continue;
    const file = base+path.replaceAll('\\','/');
    const source=await readFile(join(root,file),'utf8');
    const target = file.split('/').at(-1).slice(0,-3);
    const pkg = source.match(/^package ([\w.]+)\r?$/m)?.[1];
    if (!pkg || !/^\w+$/.test(target) || !new RegExp('^class '+target+'\\b','m').test(source) ||
        !/@Test\b/.test(source) || /@Ignore|@Disabled|@Parameterized|@Test\s*\(/.test(source)) continue;
    const change=migrateTests(source);
    if (!change) continue;
    try { await validateModule(change.code,'kotlin',file); }
    catch { continue; }
    batches.push({file,unitClass:pkg+'.'+target,kind:change.kind});
  }
  return batches;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const batches=await discover(process.argv[2]);
  await writeFile(new URL('./ankidroid-tests.json',import.meta.url),'[\n'+batches.map(b=>'  '+JSON.stringify(b)).join(',\n')+'\n]\n');
  console.log(batches.length);
}
