import { Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

const total = 66000,
  samples = total * 5,
  random = Math.random;
const gridKey = (x, y, z, r) => Math.floor(x / r) * 65536 + Math.floor(y / r) * 256 + Math.floor(z / r);

function visor(heights, add) {
  const W = 0.215,
    clearance = 0.028;
  const top = (x) => 0.378 - 0.022 * (x / W) ** 2;
  const bottom = (x) => 0.282 + 0.032 * Math.exp(-((x / 0.034) ** 2)) + 0.026 * (x / W) ** 4;
  function need(x, low, high) {
    let max = -Infinity;
    for (let i = Math.floor(x * 100) - 1; i <= Math.floor(x * 100) + 1; i++)
      for (let j = Math.floor(low * 100) - 1; j <= Math.floor(high * 100) + 1; j++)
        max = Math.max(max, heights.get(i * 100 + j) ?? -Infinity);
    return max;
  }
  let front = -Infinity,
    wrap = Infinity;
  for (let i = -6; i <= 6; i++) front = Math.max(front, need(i / 100, 0.3, 0.36) + clearance);
  for (let i = 0; i <= 43; i++) {
    const x = -W + i * 0.01;
    if (Math.abs(x) >= 0.05)
      wrap = Math.min(wrap, (front - need(x, bottom(x), top(x)) - 0.7 * clearance) / (x * x));
  }
  if (!Number.isFinite(wrap) || wrap <= 0) wrap = 2.4;
  function dot(x, y, dz, part = 3) {
    const nx = 2 * wrap * x,
      len = Math.hypot(nx, 1);
    const jitter = () => (random() - 0.5) * 0.003;
    add(x + jitter(), y + jitter(), front - wrap * x * x + dz + jitter(), nx / len, 0, 1 / len, part);
  }
  const across = () => W * (2 * random() - 1);
  const between = (x) => bottom(x) + random() * (top(x) - bottom(x));
  for (let i = 0; i < 950; i++) {
    const x = across();
    dot(x, top(x) - random() ** 2 * 0.016, 0.004);
  }
  for (let i = 0; i < 380; i++) {
    const x = across();
    dot(x, bottom(x), 0.002);
  }
  for (let i = 0; i < 1500; i++) {
    const x = across();
    dot(x, between(x), 0, 4);
  }
  for (const sign of [-1, 1])
    for (let i = 0; i < 70; i++) {
      const x = sign * W,
        t = random();
      dot(x, between(x), 0);
      const arm = x + sign * 0.03 * t;
      dot(arm, top(x) - 0.008, wrap * (arm * arm - x * x) - 0.15 * t);
    }
}

// Use linked lists of sample indices so dense cells don't allocate thousands of objects.
function shade(points, normals, candidates) {
  const R = 0.03,
    heads = new Map(),
    next = new Int32Array(samples / 2);
  for (let i = 0; i < next.length; i++) {
    const k = i * 6,
      key = gridKey(candidates[k], candidates[k + 1], candidates[k + 2], R);
    next[i] = heads.get(key) ?? -1;
    heads.set(key, i);
  }
  const out = new Float32Array(total * 2),
    ridges = new Float32Array(total),
    counts = new Uint32Array(total);
  const offsets = [];
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) offsets.push(i * 65536 + j * 256 + k);
  for (let i = 0; i < total; i++) {
    const at = i * 3,
      x = points[at],
      y = points[at + 1],
      z = points[at + 2],
      key = gridKey(x, y, z, R);
    let sum = 0,
      n = 0;
    for (const offset of offsets) {
      for (let j = heads.get(key + offset) ?? -1; j >= 0; j = next[j]) {
        const a = j * 6,
          dx = candidates[a] - x,
          dy = candidates[a + 1] - y,
          dz = candidates[a + 2] - z;
        if (dx * dx + dy * dy + dz * dz > R * R) continue;
        sum += dx * normals[at] + dy * normals[at + 1] + dz * normals[at + 2];
        n++;
      }
    }
    out[i * 2] = n ? -sum / n / R : 0;
    ridges[i] = Math.abs(out[i * 2]);
    out[i * 2 + 1] = counts[i] = n;
  }
  const scale = ridges.sort()[total * 0.9] || 1,
    median = counts.sort()[total / 2] || 1;
  for (let i = 0; i < out.length; i += 2) {
    out[i] = Math.max(-1, Math.min(1, out[i] / scale));
    out[i + 1] = Math.max(0, 1 - out[i + 1] / (0.55 * median));
  }
  return out;
}

async function portrait(buffer) {
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByProperty('isMesh', true);
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const sampler = new MeshSurfaceSampler(new Mesh(geometry)).build();
  const candidates = new Float32Array(samples * 6),
    voxels = new Map(),
    leaves = [],
    heights = new Map();
  const p = new Vector3(),
    n = new Vector3();
  for (let i = 0; i < samples; i++) {
    sampler.sample(p, n);
    const { x, y, z } = p;
    p.toArray(candidates, i * 6);
    n.toArray(candidates, i * 6 + 3);
    if (n.z >= 0.2 && Math.abs(x) <= 0.32 && y >= 0.2 && y <= 0.45) {
      const cell = Math.floor(x * 100) * 100 + Math.floor(y * 100);
      if (z > (heights.get(cell) ?? -Infinity)) heights.set(cell, z);
    }
    if (x > 0.13 && y > 0.6 && (x - 0.02) ** 2 + (z + 0.06) ** 2 > 0.035) {
      leaves.push(i);
      continue;
    }
    const key = gridKey(x, y, z, 0.022);
    if (!voxels.has(key)) voxels.set(key, []);
    voxels.get(key).push(i);
  }
  const position = new Float32Array(total * 3),
    normal = new Float32Array(total * 3);
  const aPart = new Float32Array(total),
    aRand = new Float32Array(total);
  let count = 0,
    lo = Infinity,
    hi = -Infinity;
  function add(x, y, z, nx, ny, nz, part) {
    const k = count * 3;
    position[k] = x;
    position[k + 1] = y;
    position[k + 2] = z;
    normal[k] = nx;
    normal[k + 1] = ny;
    normal[k + 2] = nz;
    aPart[count] = part;
    aRand[count++] = random();
    if (part !== 1) {
      lo = Math.min(lo, x * 2.8);
      hi = Math.max(hi, x * 2.8);
    }
  }
  function copy(i, part) {
    const j = i * 6;
    add(
      candidates[j],
      candidates[j + 1],
      candidates[j + 2],
      candidates[j + 3],
      candidates[j + 4],
      candidates[j + 5],
      part,
    );
  }
  visor(heights, add);
  for (let i = 0; i < Math.floor(leaves.length * 0.6); i++) copy(leaves[i], 2);
  const need = total - count;
  let cap = 0,
    size = 0;
  while (size < need * 1.8) {
    cap++;
    size = 0;
    for (const cell of voxels.values()) size += Math.min(cell.length, cap);
    if (size === samples - leaves.length) break;
  }
  const pool = [];
  for (const cell of voxels.values()) for (let j = 0; j < Math.min(cap, cell.length); j++) pool.push(cell[j]);
  for (let i = 0; i < need; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    copy(pool[j], 1);
    pool[j] = pool[i];
  }
  if (count !== total || !position.every(Number.isFinite)) throw Error('Invalid portrait');
  const aShade = shade(position, normal, candidates);
  for (let i = 0; i < position.length; i++) position[i] = position[i] * 2.8 - (i % 3 === 1 ? 0.68 : 0);
  const attributes = { position, normal, aRand, aPart, aShade };
  self.postMessage(
    { attributes, lo, hi },
    Object.values(attributes).map((a) => a.buffer),
  );
}
self.onmessage = ({ data }) => portrait(data).catch((e) => self.postMessage({ error: e.message }));
