# Technology coverage

The registered catalog contains 34 directions. Run `node cli.mjs pairs` or request `GET /api/migrations/catalog` for the exact identifiers on your checkout.

| Source and target group | Directions | Verification |
| --- | ---: | --- |
| Express, Koa, Hapi to Fastify | 3 | Available npm build, lint, and tests, plus configured HTTP response comparisons |
| JavaScript ↔ TypeScript | 2 | Existing project build/tests where applicable, plus Node output or browser checks |
| Java ↔ Kotlin | 2 | Generated Gradle JVM build and launch for a compatible main class |
| React, Next.js, Vue, Angular, React Native between different members | 20 | Production Vite or Next.js build and Chromium, or Expo web export and Chromium |
| AngularJS to each of the five web/mobile framework targets above | 5 | Same target-side builds and checks |
| Android ↔ React Native | 2 | Android debug APK and emulator or Expo web export and Chromium |

Express → Fastify has the established AST converter. It supports some default-import Express apps and routers, common routes, middleware arrays, mounted routers, and simple response handling. Unsupported middleware and server export patterns still need review. Koa and Hapi routes are experimental and can require the model.

JavaScript to TypeScript preserves compatible syntax. It does not infer a sound type model for a large JavaScript library. TypeScript to JavaScript strips supported TypeScript syntax and rewrites some module references and build configuration. Complex exports, bundler loaders and project references can require manual changes.

Framework candidates use generated entry points and manifests. Vite hosts Vue, React and Angular candidates. Next.js uses an App Router shell and static export, so server-only features need a different target design. React Native verification covers Expo web. Use a native build and device checks before treating it as Android or iOS evidence.

JVM targets require a runnable JVM entry, a compatible Gradle build, and resolvable dependencies. The generator preserves some literal Gradle dependencies. Maven dependency graphs, composite builds, and multi-module Android projects remain integration gaps. Android output targets a Compose screen that the generated Activity can call without arguments.

See [repository experiments](repository-experiments.md) for the actual observed coverage. Small fixture evidence does not establish full migration support for larger applications.
