// Runs every §5 check over this repository itself: tokens/, dist/, fonts/ and icons/ as committed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAll, formatErrors } from '../lib/check.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('this repository passes every check', () => {
  const { errors } = checkAll(root);
  assert.equal(formatErrors(errors), '');
});

test('every icon but the logo starts with its circle and outline, which sites colour (DS11)', () => {
  const icons = readdirSync(join(root, 'icons')).filter((f) => f.endsWith('.svg') && !f.startsWith('logo'));
  for (const icon of icons) {
    const svg = readFileSync(join(root, 'icons', icon), 'utf8');
    assert.match(svg, /^<svg[^>]*>\s*<rect [^>]*fill="[^"]+"[^>]*\/>\s*<rect [^>]*stroke="[^"]+"[^>]*\/>\s*<(?!rect)/, icon);
  }
});
