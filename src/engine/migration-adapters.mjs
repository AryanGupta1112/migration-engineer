import {modulePairs,inspectModules,planModules,migrateModules,validateModule} from './module-migration.mjs';
/**
 * Technology migration registry.
 *
 * Each adapter owns discovery, planning, conversion, packaging, and verification
 * for a source/target pair. The workflow engine consumes the adapter contract,
 * rather than assuming that every project is a Node web server. Keeping this
 * boundary small lets language and platform adapters evolve independently.
 *
 * The current production adapter is intentionally explicit: Express → Fastify.
 * Additional pairs must register a real implementation before the UI offers
 * them as runnable. This avoids pretending a generic model prompt is verified.
 */
const adapters = new Map();
const technologyCatalog = [
  ['javascript','JavaScript','language'], ['typescript','TypeScript','language'], ['java','Java','language'], ['kotlin','Kotlin','language'],
  ['python','Python','language'], ['ruby','Ruby','language'], ['csharp','C#','language'],
  ['react','React','frontend'], ['nextjs','Next.js','frontend'], ['vue','Vue.js','frontend'], ['angular','Angular','frontend'], ['angularjs','AngularJS','frontend'],
  ['react-native','React Native','mobile'], ['android','Android','mobile'],
  ['express','Express','backend'], ['koa','Koa','backend'], ['hapi','Hapi','backend'], ['fastify','Fastify','backend'],
  ['django','Django','backend'], ['fastapi','FastAPI','backend'], ['spring','Spring Boot','backend'], ['quarkus','Quarkus','backend'],
  ['rails','Ruby on Rails','backend'], ['laravel','Laravel','backend']
].map(([id,label,category])=>({id,label,category}));

registerMigrationAdapter({
  id: 'express->fastify',
  source: 'express',
  target: 'fastify',
  sourceLabel: 'Express',
  targetLabel: 'Fastify',
  label: 'Express → Fastify',
  description: 'JavaScript web server migration with AST conversion, isolated package verification, and HTTP replay.',
  maturity: 'verified',
  inspect: async ({ inspectRepository }, input) => inspectRepository(input),
  plan: async ({ planRepository }, input) => planRepository(input),
  migrate: async ({ convertRepository }, input) => convertRepository(input),
  verify: async ({ verifyProject }, input) => verifyProject(input)
});

for (const [source, label, packageName] of [
  ['koa', 'Koa', 'koa'],
  ['hapi', 'Hapi', '@hapi/hapi']
]) {
  registerMigrationAdapter({
    id: `${source}->fastify`, source, target: 'fastify', sourceLabel: label, targetLabel: 'Fastify',
    label: `${label} → Fastify`,
    description: `Experimental model-assisted ${label} migration. Candidate JavaScript and project checks run in isolation; review framework behavior carefully.`,
    maturity: 'experimental',
    inspect: async ({ inspectRepository }, input) => inspectRepository(input),
    plan: async ({ planRepository }, input) => planRepository({ ...input, sourceTechnology: source, targetTechnology: 'fastify' }),
    migrate: async ({ convertRepository }, input) => convertRepository({ ...input, sourceTechnology: source, targetTechnology: 'fastify' }),
    verify: async ({ verifyProject }, input) => verifyProject(input),
    packageName
  });
}

export function registerMigrationAdapter(adapter) {
  if (!adapter || typeof adapter.id !== 'string' || !adapter.id.includes('->')) {
    throw new TypeError('A migration adapter needs a stable source->target id.');
  }
  for (const method of ['inspect', 'plan', 'migrate', 'verify']) {
    if (typeof adapter[method] !== 'function') {
      throw new TypeError(`Migration adapter ${adapter.id} must implement ${method}().`);
    }
  }
  if (adapters.has(adapter.id)) throw new Error(`Migration adapter already registered: ${adapter.id}`);
  adapters.set(adapter.id, Object.freeze(adapter));
  return adapter;
}

export function getMigrationAdapter(source, target) {
  return adapters.get(`${source}->${target}`) || null;
}

export function listMigrationAdapters() {
  return [...adapters.values()].map(({ id, source, target, label, description, maturity }) => ({
    id, source, target, label, description, maturity
  }));
}

export function listTechnologyOptions() {
  return { sources: technologyCatalog, targets: technologyCatalog, technologies: technologyCatalog, adapters: listMigrationAdapters() };
}


for(const [source,target] of modulePairs){
  const label=id=>technologyCatalog.find(t=>t.id===id).label;
  registerMigrationAdapter({
    id:source+'->'+target,source,target,label:label(source)+' → '+label(target),
    maturity:'experimental',description:'Application candidate · Select the app root and its supporting files. Build and launch results appear in Verification.',
    inspect:(_,input)=>inspectModules(input),plan:(_,input)=>planModules(input),
    migrate:(_,input)=>migrateModules({...input,application:true}),verify:validateModule
  });
}
