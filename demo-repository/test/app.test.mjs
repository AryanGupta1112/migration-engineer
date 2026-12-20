import assert from 'node:assert/strict';
import { test } from 'node:test';
import app from '../app.mjs';

test('Express app exposes a route registration interface', () => {
  assert.equal(typeof app.get, 'function');
});
