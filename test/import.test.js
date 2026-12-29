import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planImport, writeImport } from '../lib/import.js';
import { buildOutputs } from '../lib/build.js';
import { makeRepo } from './helpers.js';

/** A one-directory zip, as Figma writes: deflated entries, no comment. CRCs are left zero. */
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, doc] of Object.entries(files)) {
    const n = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(JSON.stringify(doc)));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(dir, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const figma = ($type, $value, scope, more = {}) => {
  const { description, ...extensions } = more;
  return {
    $type, $value, ...(description ? { $description: description } : {}),
    $extensions: { 'com.figma.scopes': [scope].flat(), 'com.figma.variableId': 'VariableID:1:1', ...extensions },
  };
};
const WHITE = { colorSpace: 'srgb', components: [1, 1, 1], alpha: 0.800000011920929, hex: '#FFFFFF' };
const alias = (targetVariableName, targetVariableSetName = 'Primitive') => ({
  'com.figma.aliasData': { targetVariableName, targetVariableSetName, targetVariableId: 'other' },
});

const primitive = () => ({
  Color: { White: figma('color', WHITE, 'FRAME_FILL') },
  Space: { 'Padding Top + Bottom': figma('number', 25.33300018310547, 'GAP') },
  Breakpoint: { '2XL': figma('number', 1536, ['WIDTH_HEIGHT', 'FONT_VARIATIONS']) },
  Font: { Body: figma('string', 'Mulish', 'FONT_FAMILY'), Strong: figma('string', 'SemiBold', 'FONT_STYLE') },
});
const semantic = () => ({
  Surface: { Default: figma('color', WHITE, 'FRAME_FILL', { description: 'The page', ...alias('Color/White') }) },
});

function plan({ p = primitive(), s = semantic(), zips = {}, repo = {} } = {}) {
  const root = makeRepo({ 'figma-collections.json': { Primitive: 'primitive', Semantic: 'semantic' }, ...repo });
  const folder = mkdtempSync(join(tmpdir(), 'vt-export-'));
  const all = { Primitive: { 'Mode 1.tokens.json': p }, Semantic: { 'Semantic/Mode 1.tokens.json': s }, ...zips };
  for (const [name, files] of Object.entries(all)) if (files) writeFileSync(join(folder, `${name}.zip`), zip(files));
  return { root, ...planImport(root, folder) };
}
const refused = (options, heading, item) => {
  const { report, files } = plan(options);
  const hit = [...report.refusals].find(([h]) => heading.test(h));
  assert.ok(hit, `expected ${heading}, got: ${[...report.refusals.keys()].join('; ') || 'no refusal'}`);
  if (item) assert.match(hit[1].join('\n'), item);
  assert.deepEqual(files, {});
};

test('a clean export becomes tokens that build', async () => {
  const { root, report, files } = plan();
  assert.equal(report.refused, false, report.toString());
  const p = JSON.parse(files['primitive/primitive.tokens.json']);
  assert.deepEqual(p.space['padding-top-bottom'], { $type: 'dimension', $value: { value: 25.333, unit: 'px' } });
  assert.equal(p.color.white.$value.alpha, 0.8);
  assert.equal(p.font.strong.$value, 600);
  assert.equal(p.font.body.$type, 'fontFamily');
  const s = JSON.parse(files['semantic/semantic.tokens.json']);
  assert.deepEqual(s.color.surface.default, { $type: 'color', $value: '{color.white}', $description: 'The page' });
  assert.doesNotMatch(Object.values(files).join(''), /com\.figma/);

  writeImport(root, files);
  const { errors, outputs } = await buildOutputs(root);
  assert.equal(errors, undefined, JSON.stringify(errors));
  assert.match(outputs['tokens.css'], /--breakpoint-2xl: 1536px/);
  assert.match(outputs['tokens.css'], /--color-surface-default: var\(--color-white\)/);
});

test('ALL_SCOPES and scopes that disagree are refused', () => {
  refused({ p: { ...primitive(), Size: { A: figma('number', 1, 'ALL_SCOPES') } } }, /No specific scope/, /Size\/A/);
  refused({ p: { ...primitive(), Size: { A: figma('number', 1, ['WIDTH_HEIGHT', 'OPACITY']) } } }, /do not settle/, /Size\/A/);
  refused({ p: { ...primitive(), Size: { A: figma('number', 1, 'FONT_VARIATIONS') } } }, /do not settle/, /Size\/A/);
});

test('a raw semantic value is refused', () => {
  refused({ s: { Surface: { Default: figma('color', WHITE, 'FRAME_FILL') } } }, /raw value/, /Surface\/Default/);
});

test('an alias with a missing target, or a copy that differs, is refused', () => {
  refused({ s: { Surface: { A: figma('color', WHITE, 'FRAME_FILL', alias('Color/Gone')) } } }, /target is not in/, /Color\/Gone/);
  const stale = { ...WHITE, hex: '#000000', components: [0, 0, 0] };
  refused({ s: { Surface: { A: figma('color', stale, 'FRAME_FILL', alias('Color/White')) } } }, /differs/, /#000000/);
});

test('names that rename alike, and a breakpoint outside the six, are refused', () => {
  refused({ p: { ...primitive(), Gap: { 'A + B': figma('number', 1, 'GAP'), 'a b': figma('number', 2, 'GAP') } } }, /rename alike/);
  refused({ p: { ...primitive(), Breakpoint: { XXL: figma('number', 1536, 'WIDTH_HEIGHT') } } }, /breakpoint/, /breakpoint\.xxl/);
});

test('an unmapped, missing or multi-mode collection is refused', () => {
  refused({ zips: { Kit: { 'Mode 1.tokens.json': {} } } }, /not mapped/, /Kit/);
  refused({ zips: { Semantic: null } }, /missing/, /Semantic/);
  refused({ zips: { Primitive: { 'Light.tokens.json': primitive(), 'Dark.tokens.json': primitive() } } }, /one mode/, /Light, Dark/);
});

test('a zip marked (light) is its collection; a second zip of it, or a dark one, is refused', () => {
  const light = { 'Semantic (light)': { 'Mode 1.tokens.json': semantic() } };
  const { report, files } = plan({ zips: { Semantic: null, ...light } });
  assert.equal(report.refused, false, report.toString());
  assert.ok(files['semantic/semantic.tokens.json']);
  refused({ zips: light }, /Two zips/, /Semantic \(light\)\.zip and Semantic\.zip/);
  refused({ zips: { 'Semantic (dark)': { 'Mode 1.tokens.json': semantic() } } }, /not mapped/, /\(dark\)/);
});

test('an alias inside its own collection is rewritten', () => {
  const p = primitive();
  p.Space.Same = figma('number', '{Space.Padding Top + Bottom}', 'GAP');
  const { files, report } = plan({ p });
  assert.equal(report.refused, false, report.toString());
  assert.equal(JSON.parse(files['primitive/primitive.tokens.json']).space.same.$value, '{space.padding-top-bottom}');
});

test('a description already in tokens/ is kept when Figma has none, and a deleted token goes', () => {
  const s = semantic();
  delete s.Surface.Default.$description;
  const { root, files } = plan({
    s,
    repo: { 'tokens/semantic/old.tokens.json': { color: { surface: { default: { $type: 'color', $value: '{color.white}', $description: 'Kept' } } } } },
  });
  assert.match(files['semantic/semantic.tokens.json'], /"Kept"/);
  writeImport(root, files);
  assert.equal(existsSync(join(root, 'tokens/semantic/old.tokens.json')), false);
});

const typeGroup = () => ({
  'font family': figma('string', '{Font.Body}', 'FONT_FAMILY'),
  'Font Size': figma('number', 16, 'FONT_SIZE'),
  'font weight': figma('number', 700, 'FONT_STYLE'),
  'line height': figma('number', 20, 'LINE_HEIGHT'),
  'letter spacing': figma('number', 0, 'LETTER_SPACING'),
});

test('a Type/ group becomes one typography token, and builds one property per field', async () => {
  const { root, report, files } = plan({ p: { ...primitive(), Type: { Body: { Strong: typeGroup() } } } });
  assert.equal(report.refused, false, report.toString());
  assert.deepEqual(JSON.parse(files['primitive/primitive.tokens.json']).type.body.strong, {
    $type: 'typography',
    $value: {
      fontFamily: '{font.body}', fontSize: { value: 16, unit: 'px' }, fontWeight: 700,
      lineHeight: { value: 20, unit: 'px' }, letterSpacing: { value: 0, unit: 'px' },
    },
  });
  writeImport(root, files);
  const { errors, outputs } = await buildOutputs(root);
  assert.equal(errors, undefined, JSON.stringify(errors));
  assert.match(outputs['tokens.css'], /--type-body-strong-font-size: 16px/);
  assert.match(outputs['tokens.css'], /--type-body-strong-line-height: 20px/);
});

test('a Type/ group missing a field, with a stray one, or wrongly scoped is refused', () => {
  const body = (change) => { const g = typeGroup(); change(g); return { p: { ...primitive(), Type: { Body: g } } }; };
  refused(body((g) => { delete g['line height']; }), /all five fields/, /Type\/Body: no lineHeight/);
  refused(body((g) => { g.Case = figma('string', 'upper', 'FONT_FAMILY'); }), /one of the five/, /Case/);
  refused(body((g) => { g['Font Size'] = figma('number', 16, 'FONT_STYLE'); }), /wrong scope/, /Font Size/);
});

test('a semantic name saying light or dark is a finding, not a refusal', () => {
  const { report } = plan({ s: { Text: { Light: semantic().Surface } } });
  assert.equal(report.refused, false, report.toString());
  assert.ok([...report.findings.keys()].some((h) => /light or dark/.test(h)));
});
