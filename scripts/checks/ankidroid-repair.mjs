// These interop repairs are scoped to the five pinned AnkiDroid Java sources.
export function repairProposal(batch,original,proposal) {
  const contract = batch.unitTask === ':api:testDebugUnitTest';
  let code = proposal;
  let strategy = 'Tirion';
  if (contract) {
    code = code.replace(/^import static org\.junit\.Assert\./gm,'import org.junit.Assert.')
      .replace(/\bString ankiPackageName\s*=/g,'val ankiPackageName =')
      .replace(/\b(public )?void (\w+)\(/g,'fun $2(');
    const assertion = batch.name === 'flashcards-java-contract' ? 'assertArrayEquals' : 'assertEquals';
    if (!code.includes('import org.junit.Assert.'+assertion) && !code.includes('import org.junit.Assert.*') &&
        !code.includes('import kotlin.test.'+assertion) && code.includes(assertion+'(')) {
      code = code.replace(/^(package [\w.]+)$/m,'$1\n\nimport org.junit.Assert.'+assertion);
    }
  }
  if (batch.name === 'anr-test-activity' && /val receiver = .*getParcelableExtra<ResultReceiver>/.test(code)) {
    const repaired = code.replace(/^(\s*)receiver\.send\(0, ready\)/m, '$1(receiver ?: throw IllegalStateException("Missing ready receiver")).send(0, ready)');
    if (repaired !== code) {
      strategy = 'Tirion with ResultReceiver null guard';
      code = repaired;
    }
  }
  if (batch.name === 'external-storage-shadow') {
    // Discard an unsolicited test harness and its imports. The existing test is the gate.
    if (code.includes('class ShadowNullExternalStorageTest')) {
      code = code.split(/^@RunWith\(/m)[0].replace(/^import ([\w.]+)\r?\n/gm,
        (line,name)=>original.includes('import '+name+';') ? line : '');
    }
    // Java hides the parent static method. Kotlin needs a distinct JVM name.
    const shadow = code.replace(/@Implementation\b(?!\s*\()([\s\w@]*?fun\s+)getExternalStoragePublicDirectory\b/,
      '@Implementation(methodName = "getExternalStoragePublicDirectory")$1missingDirectory');
    if (shadow !== code) strategy = 'Tirion with Robolectric method mapping';
    code = shadow;
  }
  const packageLine = original.match(/^package [\w.]+/m)?.[0];
  if (!packageLine || !code.split(/\r?\n/).some(line=>line.trim()===packageLine)) {
    throw Error('Kotlin proposal changed the source package');
  }
  if (batch.name === 'flashcards-java-contract') {
    const fixed = code.replace(/(FlashCardsContract\.\w+)\.DEFAULT_PROJECTION,\s*(?:[\w.]+\.)?(?:DEFAULT_COLUMNS|getDefaultColumns\(\))/g,
      '$1.DEFAULT_PROJECTION, $1.DEFAULT_COLUMNS');
    if (fixed !== code) strategy = 'Tirion with qualified Kotlin properties';
    // This compatibility test intentionally reads the legacy fields.
    code = fixed.replace(/@SuppressWarnings\("deprecation"\)/gi,'@Suppress("DEPRECATION")');
    if (!code.includes('@Suppress("DEPRECATION")'))
      code = code.replace('class FlashCardsContractKotlinTest','@Suppress("DEPRECATION")\nclass FlashCardsContractKotlinTest');
    for (const [,owner] of original.matchAll(/(FlashCardsContract\.\w+)\.DEFAULT_PROJECTION/g)) {
      if (!fixed.includes(owner+'.DEFAULT_PROJECTION, '+owner+'.DEFAULT_COLUMNS'))
        throw Error('Compare '+owner+'.DEFAULT_PROJECTION with '+owner+'.DEFAULT_COLUMNS');
    }
  }
  if (contract) {
    const expected = batch.name === 'flashcards-java-contract' ? 6 : 3;
    if ((code.match(/\bassert(?:Array)?Equals\s*\(/g)?.length || 0) !== expected ||
        /@(?:Ignore|Disabled)|\bassume\w*\s*\(/.test(code))
      throw Error('Preserve all '+expected+' assertions without test exclusions');
  }
  if (strategy === 'Tirion' && code !== proposal) strategy = 'Tirion with Kotlin interop repairs';
  return {code,strategy};
}
