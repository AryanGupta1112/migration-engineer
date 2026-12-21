import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runProcess } from '../src/runtime/subprocess.mjs';

const local = process.env.LOCALAPPDATA;
if (local && !process.env.CIPHER_TIRION_BIN) {
  const bin = join(local,'Programs','Cipher-Tirion','0.5.0.983','tirion.exe');
  if (existsSync(bin)) {
    process.env.CIPHER_TIRION_BIN = bin;
    process.env.TIRION_HOME ||= join(local,'Cipher','tirion');
  }
}
process.env.CIPHER_CODING_AGENT = 'tirion';
process.env.TIRION_OFFLINE = '1';
const {stdout} = await runProcess(process.env.CIPHER_TIRION_BIN || 'tirion',['--version'],{timeout:15000});
console.log('Cipher coding agent:',stdout.trim(),'(offline)');
if (process.argv.includes('--check')) await import('./checks/tirion-check.mjs');
else if (process.argv.includes('--ankidroid')) await import('./checks/ankidroid-pilot.mjs');
else await import('../server.mjs');
