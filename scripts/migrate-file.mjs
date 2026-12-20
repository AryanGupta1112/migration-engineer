import { readFile, writeFile } from 'node:fs/promises';
import { migrate } from '../src/engine/express-to-fastify.mjs';

try {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error('Usage: npm run migrate -- <input.mjs> <new-output.mjs>');
  await writeFile(output, migrate(await readFile(input, 'utf8')), { flag: 'wx' });
  console.log('Created', output);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
