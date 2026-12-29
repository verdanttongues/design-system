// Reads a .zip into memory with Node's own zlib (DS4: no further dependency). Handles what
// Figma's export writes — stored and deflated entries — and refuses anything else.

import { inflateRawSync } from 'node:zlib';

const MAX_ENTRY = 64 * 1024 * 1024;

/** Returns [{ name, text }] for every file in the archive. Throws on an unreadable one. */
export function readZip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error(`"${name}" is encrypted`);
    if (method !== 0 && method !== 8) throw new Error(`"${name}" uses compression method ${method}`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    const raw = method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_ENTRY }) : data;
    entries.push({ name, text: raw.toString('utf8') });
  }
  return entries;
}
