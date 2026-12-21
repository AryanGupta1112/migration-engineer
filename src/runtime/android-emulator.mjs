import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runProcess } from './subprocess.mjs';

export function adbCommand() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA,'Android','Sdk'));
  const path = sdk && join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
  return path && existsSync(path) ? path : 'adb';
}

export async function listEmulators() {
  const {stdout} = await runProcess(adbCommand(), ['devices'], {timeout:5000, maxBuffer:32768});
  return stdout.split(/\r?\n/).flatMap(line => {
    const match = /^(emulator-\d+)\s+(device|offline|unauthorized)\s*$/.exec(line);
    return match ? [{serial:match[1],status:match[2]}] : [];
  });
}

export function registerAndroidRoutes(app,locked=()=>false) {
  app.get('/api/android/emulators', async (_, reply) => {
    try { return {devices:await listEmulators()}; }
    catch { return reply.code(503).send({message:'Android platform tools are unavailable. Check ANDROID_HOME and adb.'}); }
  });
  app.post('/api/android/emulators/:serial/input', async (request, reply) => {
    if (request.headers['x-cipher-input'] !== '1' || request.headers['sec-fetch-site'] === 'cross-site') {
      return reply.code(403).send({message:'Use the local Cipher panel to control Android.'});
    }
    if(await locked())return reply.code(409).send({message:'Controls are locked during automatic tests.'});
    const {serial} = request.params;
    const {type, x, y, endX, endY, key} = request.body || {};
    const point = (...values) => values.every(value => Number.isInteger(value) && value >= 0 && value < 8192);
    const keys = {back:'4',home:'3',overview:'187'};
    let args;
    if (type === 'tap' && point(x,y)) args = ['tap',x,y];
    if (type === 'swipe' && point(x,y,endX,endY)) args = ['swipe',x,y,endX,endY,260];
    if (type === 'key' && Object.hasOwn(keys,key)) args = ['keyevent',keys[key]];
    if (!args) return reply.code(400).send({message:'Invalid device input.'});
    try {
      if (!(await listEmulators()).some(device => device.serial === serial && device.status === 'device')) {
        return reply.code(404).send({message:'Emulator is not connected.'});
      }
      await runProcess(adbCommand(), ['-s',serial,'shell','input',...args.map(String)], {timeout:5000,maxBuffer:32768});
      return {ok:true};
    } catch { return reply.code(503).send({message:'Android did not accept input. The emulator may be busy.'}); }
  });
  app.get('/api/android/emulators/:serial/screen', async (request, reply) => {
    try {
      const {serial} = request.params;
      if (!(await listEmulators()).some(device => device.serial === serial && device.status === 'device')) {
        return reply.code(404).send({message:'Emulator is not connected.'});
      }
      const {stdout} = await runProcess(adbCommand(), ['-s',serial,'exec-out','screencap','-p'], {
        timeout:8000,maxBuffer:12*1024*1024,encoding:'buffer'
      });
      if (stdout.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw Error('Invalid screenshot');
      return reply.header('Cache-Control','no-store').type('image/png').send(stdout);
    } catch { return reply.code(503).send({message:'Could not capture the emulator screen.'}); }
  });
}
