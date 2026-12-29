// Figma's variable export → tokens/ (CLAUDE.md → §2). The contract, step by step, is
// docs/figma-export.md → §2. Nothing is ever guessed: whatever the rules cannot settle is
// refused by name, and one refusal means nothing is written.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { loadTokens, parseTokenFile, tokenFiles } from './dtcg.js';
import { readZip } from './zip.js';

export const COLLECTIONS_FILE = 'figma-collections.json';
const BREAKPOINTS = ['xs', 'sm', 'md', 'lg', 'xl', '2xl']; // core A531
const REF = /^\{([^{}]+)\}$/;

const SCOPE_TYPE = {
  CORNER_RADIUS: 'dimension', GAP: 'dimension', WIDTH_HEIGHT: 'dimension', STROKE: 'dimension',
  STROKE_FLOAT: 'dimension', FONT_SIZE: 'dimension', LINE_HEIGHT: 'dimension',
  LETTER_SPACING: 'dimension', FONT_WEIGHT: 'fontWeight', FONT_STYLE: 'fontWeight',
  FONT_FAMILY: 'fontFamily', OPACITY: 'number',
};
// A Type/<name>/ group's five variables, combined into one typography token (core A398, DS7).
const TYPE_FIELDS = {
  'font-family': ['fontFamily', 'fontFamily'], 'font-size': ['fontSize', 'dimension'],
  'font-weight': ['fontWeight', 'fontWeight'], 'line-height': ['lineHeight', 'dimension'],
  'letter-spacing': ['letterSpacing', 'dimension'],
};
const WEIGHTS = {
  thin: 100, extralight: 200, light: 300, regular: 400, medium: 500,
  semibold: 600, bold: 700, extrabold: 800, black: 900,
};

const round = (n) => Number(n.toFixed(4));
export const rename = (segment) => segment.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ext = (node, key) => node.$extensions?.[`com.figma.${key}`];

/** Collects refusals and findings, each under a heading, for one report. */
class Report {
  refusals = new Map();
  findings = new Map();
  notes = new Map();
  add(kind, heading, item) {
    if (!this[kind].has(heading)) this[kind].set(heading, []);
    this[kind].get(heading).push(item);
  }
  refuse(heading, item) { this.add('refusals', heading, item); }
  find(heading, item) { this.add('findings', heading, item); }
  note(heading, item) { this.add('notes', heading, item); }
  get refused() { return this.refusals.size > 0; }

  toString() {
    const section = (title, map) => (map.size
      ? `\n## ${title}\n${[...map].map(([h, items]) => `\n### ${h} (${items.length})\n\n${items.map((i) => `- ${i}`).join('\n')}\n`).join('')}`
      : '');
    return `# Figma import report\n\n${this.refused ? '**Refused; nothing written to tokens/.** Fix these in Figma and export again.' : '**Imported.**'}\n${
      section('Refused', this.refusals)}${section('Findings — reported, not blocking', this.findings)}${section('Changes made', this.notes)}`;
  }
}

/** Reads every zip in `folder`: [{ collection, variables: [{ path, node }] }]. */
function readExport(folder, report) {
  const out = [];
  const zips = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.zip')).sort() : [];
  if (!zips.length) report.refuse('No export found', `${folder} holds no .zip`);
  const zipOf = new Map(); // collection → its zip
  for (const zip of zips) {
    // A designer may mark the zip with its mode, "(light)", the only one until GA (core A396).
    const collection = basename(zip, '.zip').replace(/ \(light\)$/i, '');
    if (zipOf.has(collection)) {
      report.refuse('Two zips for one collection; remove the older', `${zipOf.get(collection)} and ${zip}`);
      continue;
    }
    zipOf.set(collection, zip);
    let entries;
    try {
      entries = readZip(readFileSync(join(folder, zip)));
    } catch (e) {
      report.refuse('Unreadable zip', `${zip}: ${e.message}`);
      continue;
    }
    const files = entries.filter((e) => e.name.endsWith('.tokens.json') && !e.name.startsWith('__MACOSX/'));
    if (files.length !== 1) {
      const names = files.map((f) => basename(f.name, '.tokens.json')).join(', ') || 'none';
      report.refuse('A collection must have exactly one mode until GA (core A396)', `${collection}: ${names}`);
      continue;
    }
    let doc;
    try {
      doc = JSON.parse(files[0].text);
    } catch (e) {
      report.refuse('Not valid JSON', `${zip}: ${e.message}`);
      continue;
    }
    const variables = [];
    const walk = (node, path) => {
      if ('$value' in node) { variables.push({ path, node }); return; }
      for (const [key, child] of Object.entries(node)) {
        if (!key.startsWith('$') && child && typeof child === 'object') walk(child, [...path, key]);
      }
    };
    walk(doc, []);
    out.push({ collection, variables });
  }
  return out;
}

/** The DTCG type a variable's scopes give it, or null once refused. */
function typeOf(node, label, report) {
  const scopes = ext(node, 'scopes') ?? [];
  if (!scopes.length || scopes.includes('ALL_SCOPES')) {
    report.refuse('No specific scope (CLAUDE.md → §2)', label);
    return null;
  }
  if (node.$type === 'color') return 'color';
  if (node.$type !== 'number' && node.$type !== 'string') {
    report.refuse('A type the import does not know', `${label}: ${node.$type}`);
    return null;
  }
  // A font axis has no unit, so FONT_VARIATIONS says nothing beside a scope that has one.
  const telling = scopes.filter((s) => s !== 'FONT_VARIATIONS');
  const types = new Set(telling.map((s) => SCOPE_TYPE[s]));
  if (types.size !== 1 || types.has(undefined)) {
    report.refuse('Scopes that do not settle one type', `${label}: ${scopes.join(', ')}`);
    return null;
  }
  return [...types][0];
}

/** A raw Figma value as DTCG, or undefined once refused. */
function convert(type, value, label, report) {
  const bad = () => { report.refuse('A value its type does not allow', `${label}: ${JSON.stringify(value)} as ${type}`); };
  if (type === 'color') {
    if (!Array.isArray(value?.components)) return bad();
    return {
      colorSpace: value.colorSpace,
      components: value.components.map(round),
      alpha: round(value.alpha ?? 1),
      ...(value.hex ? { hex: value.hex.toLowerCase() } : {}),
    };
  }
  if (type === 'fontFamily') return typeof value === 'string' && value ? value : bad();
  if (type === 'fontWeight' && typeof value === 'string') return WEIGHTS[value.toLowerCase().replace(/[^a-z]/g, '')] ?? bad();
  if (typeof value !== 'number') return bad();
  if (round(value) !== value) report.note('Rounded to 4 decimal places', `${label}: ${value} → ${round(value)}`);
  return type === 'dimension' ? { value: round(value), unit: 'px' } : round(value);
}

/** Descriptions already in tokens/, kept when Figma's is empty. */
function currentDescriptions(root) {
  const files = tokenFiles(root);
  const out = new Map();
  for (const file of [...files.primitive, ...files.semantic]) {
    for (const [name, t] of parseTokenFile(file, readFileSync(file, 'utf8'), root, [])) {
      if (t.description) out.set(name, t.description);
    }
  }
  return out;
}

/**
 * Turns the export in `folder` into token files. Returns { report, files }, where `files` maps
 * a path under tokens/ to its content, and is empty when anything was refused.
 */
export function planImport(root, folder) {
  const report = new Report();
  const tiers = JSON.parse(readFileSync(join(root, COLLECTIONS_FILE), 'utf8'));
  const collections = readExport(folder, report);
  const descriptions = currentDescriptions(root);

  const seen = new Set(collections.map((c) => c.collection));
  for (const name of Object.keys(tiers)) {
    if (!seen.has(name)) report.refuse('A mapped collection is missing; export every collection, every time', name);
  }

  // Pass 1: names. Aliases need every target's new name and value.
  const byFigmaName = new Map(); // "Collection:a/b" → variable
  const byName = new Map(); // new dotted name → label
  const all = [];
  for (const { collection, variables } of collections) {
    const tier = tiers[collection];
    if (tier !== 'primitive' && tier !== 'semantic') {
      report.refuse(`A collection not mapped to a tier in ${COLLECTIONS_FILE}`, collection);
      continue;
    }
    for (const { path, node } of variables) {
      const label = `${collection}: ${path.join('/')}`;
      const renamed = path.map(rename);
      if (node.$type === 'color' && renamed[0] !== 'color') renamed.unshift('color');
      const name = renamed.join('.');
      if (renamed.includes('')) report.refuse('A name with no letters or digits', label);
      if (byName.has(name)) report.refuse('Two names that rename alike', `${byName.get(name)} and ${label} → ${name}`);
      byName.set(name, label);
      if (renamed[0] === 'shadow' || renamed[1] === 'shadow') {
        report.refuse('Shadow/ groups are not built yet (docs/figma-export.md → §4)', label);
      }
      if (renamed[0] === 'type' && (renamed.length < 3 || !Object.hasOwn(TYPE_FIELDS, renamed.at(-1)))) {
        report.refuse('A Type/ variable that is not Type/<name>/ and one of the five fields', label);
      }
      if (renamed[0] === 'breakpoint' && !BREAKPOINTS.includes(renamed.slice(1).join('.'))) {
        report.refuse(`A breakpoint not named ${BREAKPOINTS.join(', ')} (core A531)`, `${label} → ${name}`);
      }
      const v = { collection, tier, path, renamed, name, node, label };
      byFigmaName.set(`${collection}:${path.join('/')}`, v);
      all.push(v);
    }
  }

  const targetOf = (v) => {
    const data = ext(v.node, 'aliasData');
    if (data) return `${data.targetVariableSetName}:${data.targetVariableName}`;
    const m = typeof v.node.$value === 'string' && REF.exec(v.node.$value);
    return m ? `${v.collection}:${m[1].replaceAll('.', '/')}` : null;
  };
  /** A variable's raw value at the end of its alias chain; undefined if the chain breaks. */
  const rawValue = (v, chain = new Set()) => {
    if (!v || chain.has(v)) return undefined;
    const key = targetOf(v);
    return key ? rawValue(byFigmaName.get(key), chain.add(v)) : v.node.$value;
  };

  // Pass 2: values.
  const docs = new Map();
  const typeGroups = new Map(); // label → its fields so far
  for (const v of all) {
    const { node, label, tier } = v;
    const type = typeOf(node, label, report);
    const key = targetOf(v);
    let value;
    if (key) {
      const target = byFigmaName.get(key);
      if (!target) {
        report.refuse('An alias whose target is not in the export', `${label} → ${key}`);
        continue;
      }
      if (ext(node, 'aliasData')) {
        const raw = rawValue(target);
        if (!sameValue(node.$value, raw)) {
          report.refuse("An alias whose copied value differs from its target's", `${label}: ${show(node.$value)}, but ${key} is ${show(raw)}`);
        }
      }
      value = `{${target.name}}`;
    } else {
      if (tier === 'semantic') {
        report.refuse('A semantic variable holding a raw value; alias a primitive', `${label}: ${show(node.$value)}`);
      }
      if (type) value = convert(type, node.$value, label, report);
    }

    const description = node.$description || descriptions.get(v.name);
    if (tier === 'semantic') {
      if (!description) report.find('A semantic variable with no description', label);
      if (v.renamed.some((s) => s === 'light' || s === 'dark')) {
        report.find('A semantic name saying light or dark, not its use (core A396)', label);
      }
    }
    if (v.name !== v.path.join('.')) report.note('Renamed', `${label} → ${v.name}`);

    const file = `${tier}/${rename(v.collection)}.tokens.json`;
    if (!docs.has(file)) docs.set(file, {});
    let at = docs.get(file);
    for (const s of v.renamed.slice(0, -1)) at = at[s] ??= {};
    if (v.renamed[0] === 'type' && Object.hasOwn(TYPE_FIELDS, v.renamed.at(-1))) {
      const [field, wanted] = TYPE_FIELDS[v.renamed.at(-1)];
      if (type && type !== wanted) report.refuse('A Type/ field with the wrong scope', `${label}: ${type}, not ${wanted}`);
      at.$type = 'typography';
      at.$value = { ...at.$value, [field]: value };
      typeGroups.set(`${v.collection}: ${v.path.slice(0, -1).join('/')}`, at.$value);
      continue;
    }
    at[v.renamed.at(-1)] = { $type: type, $value: value, ...(description ? { $description: description } : {}) };
  }

  for (const [label, fields] of typeGroups) {
    const missing = Object.values(TYPE_FIELDS).map(([f]) => f).filter((f) => !(f in fields));
    if (missing.length) report.refuse('A Type/ group without all five fields', `${label}: no ${missing.join(', ')}`);
  }

  const files = Object.fromEntries([...docs].map(([f, doc]) => [f, `${JSON.stringify(doc, null, 2)}\n`]));
  if (!report.refused) for (const e of validate(files)) report.refuse('What the import built breaks a token rule', e);
  return { report, files: report.refused ? {} : files };
}

const show = (v) => (typeof v === 'object' && v ? v.hex ?? JSON.stringify(v) : String(v));
function sameValue(a, b) {
  const norm = (v) => {
    if (typeof v === 'number') return round(v);
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]));
    return v;
  };
  return isDeepStrictEqual(norm(a), norm(b));
}

/** Runs the repository's own token rules over the planned files, in a throwaway folder. */
function validate(files) {
  const root = mkdtempSync(join(tmpdir(), 'vt-import-'));
  try {
    writeAll(root, files);
    return loadTokens(root).errors;
  } finally {
    rmSync(root, { recursive: true });
  }
}

function writeAll(root, files) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, 'tokens', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

/** Replaces the primitive and semantic token files, so a variable deleted in Figma goes too. */
export function writeImport(root, files) {
  const current = tokenFiles(root);
  for (const f of [...current.primitive, ...current.semantic]) rmSync(f);
  writeAll(root, files);
}
