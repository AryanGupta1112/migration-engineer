# Multi-file Express migration fixture

This committed demo repository exercises supported app routes, a mounted users router, token authentication, request validation, an error handler, a persistence mock, and a Node test. `unsupported/legacy.mjs` intentionally uses `router.all`, which the deterministic converter reports as unsupported.

Select this folder in Migration Engineer, use `HEAD`, leave Entry file blank, and disable model fallback to see the rule-based plan. The app and middleware convert; the catch-all module stays unsupported. The isolated candidate should pass its build, lint, test, and four HTTP scenarios for `/health`, `/items/42`, authenticated `/users/1`, and `POST /items`.
