// npm run import -- <folder of export zips> — Figma's export → tokens/, plus a report for the
// pull request at build/import-report.md. Refuses rather than guesses; then nothing is written.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planImport, writeImport } from '../lib/import.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv.length !== 3) {
  console.error('Usage: npm run import -- <folder of export zips>');
  process.exit(2);
}
const { report, files } = planImport(root, resolve(process.argv[2]));
if (!report.refused) writeImport(root, files);

mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build/import-report.md'), report.toString());
const summary = (map) => [...map].map(([heading, items]) => `  ${items.length} × ${heading}`).join('\n');
if (report.findings.size) console.log(`Findings:\n${summary(report.findings)}`);
if (report.refused) {
  console.error(`Import refused; nothing written to tokens/.\n${summary(report.refusals)}`);
  process.exitCode = 1;
} else {
  console.log(`Imported: ${Object.keys(files).map((f) => `tokens/${f}`).join(', ')}\nNext: npm run build`);
}
console.log('Every item, by name: build/import-report.md');
