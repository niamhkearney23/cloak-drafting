// What the local connector (feature 6) may serve: a record of each export.
//
// When Cloak exports a matter (only after the review is signed off and the
// double check has passed: see Session.export in matter.js), it notes here,
// in Cloak's own data folder on this computer:
//
//   <Cloak's data folder>/connector/exports.json
//
//   - a short ID for the matter (made from the matter's random ID; it holds
//     no name),
//   - the folder the copies went to,
//   - who signed the review off and when, who double-checked and when, and
//     that the double check passed,
//   - whether the matter is ticked as made-up test documents,
//   - the name, size and SHA-256 fingerprint of every file written,
//     including the marker file.
//
// The connector serves a file only if it is listed here and is, byte for
// byte, the file that was exported. Only the newest export of each matter is
// kept. No real value is written here: no names, no matter name, no key.

import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const RECORD_VERSION = 1;
const RECORD_DIR = 'connector';
const RECORD_FILE = 'exports.json';
// Exported file names are made by Cloak ("001-docx.cloaked.txt"): never a path, never a real name.
export const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/;

export const recordFile = (dataDir) => path.join(dataDir, RECORD_DIR, RECORD_FILE);
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The ID Claude sees for a matter. Made from the matter's random ID, so it says nothing about the matter. */
export const connectorMatterId = (matterId) => `matter-${sha256(`cloak-connector\n${matterId}`).slice(0, 12)}`;

/**
 * Build the record of one export, from the files as they are on disk now.
 * Called by Session.export right after the files are written.
 */
export async function buildExportRecord({ outDir, written, markerName, matterId, testMatter, level, only, reviewed, doubleCheck, cloakVersion }) {
  if (!reviewed?.when) throw new Error('An export record needs the review sign-off.');
  if (!doubleCheck?.when) throw new Error('An export record needs the double check.');
  const folder = await realpath(outDir);
  const fingerprint = async (name) => {
    if (!SAFE_NAME.test(name)) throw new Error(`Cloak wrote a file whose name it cannot record: ${name}`);
    const buf = await readFile(path.join(folder, name));
    return { name, bytes: buf.length, sha256: sha256(buf) };
  };
  const files = [];
  for (const name of written) files.push(await fingerprint(name));
  return {
    id: connectorMatterId(matterId),
    exported: doubleCheck.when,
    cloak_version: cloakVersion,
    folder,
    only,
    level,
    test_matter: !!testMatter,
    reviewed: { by: reviewed.by, when: reviewed.when },
    double_checked: { by: doubleCheck.by, when: doubleCheck.when, passed: true, files_checked: doubleCheck.files_checked },
    marker: await fingerprint(markerName),
    files,
  };
}

/** The record file, or an empty one. Never throws for a missing or damaged file: nothing is served from it then. */
export async function readRecords(dataDir) {
  let data;
  try { data = JSON.parse(await readFile(recordFile(dataDir), 'utf8')); } catch { return { version: RECORD_VERSION, matters: {}, readable: false }; }
  if (!data || typeof data !== 'object' || data.version !== RECORD_VERSION || !data.matters || typeof data.matters !== 'object' || Array.isArray(data.matters)) return { version: RECORD_VERSION, matters: {}, readable: false };
  return { version: RECORD_VERSION, matters: data.matters, readable: true };
}

/** Keep the record of an export. A newer export of the same matter replaces the older one. */
export async function recordExport(dataDir, record) {
  const dir = path.join(dataDir, RECORD_DIR);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const st = await lstat(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('Cloak could not note this export for Claude Desktop: its record folder is not an ordinary folder.');
  const { matters } = await readRecords(dataDir);
  const next = { version: RECORD_VERSION, matters: { ...matters, [record.id]: record } };
  const tmp = path.join(dir, `${RECORD_FILE}.${process.pid}.tmp`);
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, recordFile(dataDir));
  return record.id;
}

/** Forget the export of one matter (Claude Desktop can no longer read it). */
export async function forgetExport(dataDir, id) {
  const { matters, readable } = await readRecords(dataDir);
  if (!readable || !(id in matters)) return false;
  delete matters[id];
  const tmp = path.join(dataDir, RECORD_DIR, `${RECORD_FILE}.${process.pid}.tmp`);
  await writeFile(tmp, `${JSON.stringify({ version: RECORD_VERSION, matters }, null, 2)}\n`, { mode: 0o600 });
  await rename(tmp, recordFile(dataDir));
  return true;
}
