// The firm word list: words and names the firm always wants hidden (client
// nicknames, project code names, family names). It belongs to this computer's
// Cloak, not to any matter, and is applied to every new cloak run.
//
// It may itself hold client names, so it is treated as sensitive:
//   - kept in Cloak's own data folder as firm-word-list.json, readable by this
//     login only (mode 600 where the system has it);
//   - encrypted with the operating system's protected store (Windows DPAPI,
//     macOS Keychain), the same way Cloak keeps a remembered matter password,
//     whenever that store is available; where it is not (some Linux desktops)
//     it is kept as plain text and the screen says so;
//   - never written to a log, a report or a support file. Only counts are.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const FIRM_LIST_FILE = 'firm-word-list.json';
export const MAX_WORDS = 5000;
const MAX_LENGTH = 200;

const norm = (s) => String(s || '').replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim();

/** One word or name per line. Blank lines and lines starting with # are left out; the same word twice is kept once. */
export function parseWords(text) {
  return mergeWords([], String(text || '').split(/\r?\n|\r/));
}

/** `list` with `more` added after it, in order, each word once (capitals do not matter). Too short or too long lines are left out. */
export function mergeWords(list, more) {
  const out = [];
  const seen = new Set();
  for (const raw of [...list, ...more]) {
    const w = norm(raw);
    if (w.length < 2 || w.length > MAX_LENGTH || w.startsWith('#') || seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
  }
  if (out.length > MAX_WORDS) throw new Error(`The firm word list can hold up to ${MAX_WORDS} words. Remove some first.`);
  return out;
}

/**
 * Read the list. `decrypt` turns the stored bytes back into text (the system's
 * protected store), or is null where that store is not available.
 */
export async function readFirmList(dir, { decrypt = null } = {}) {
  const file = path.join(dir, FIRM_LIST_FILE);
  let raw;
  try { raw = await readFile(file, 'utf8'); } catch (err) { if (err.code === 'ENOENT') return { words: [], encrypted: false, exists: false, file }; throw err; }
  let stored;
  try { stored = JSON.parse(raw); } catch { throw new Error(`The firm word list (${file}) is damaged and cannot be read. Remove the file and add the words again.`); }
  if (stored.encrypted) {
    if (!decrypt) throw new Error('The firm word list is encrypted, and this computer\'s protected store cannot open it for this login. It can only be read by the Windows or Mac login that saved it.');
    let words;
    try { words = JSON.parse(decrypt(Buffer.from(String(stored.data || ''), 'base64'))); } catch { throw new Error('The firm word list could not be opened with this login\'s protected store. It can only be read by the Windows or Mac login that saved it.'); }
    return { words: mergeWords([], Array.isArray(words) ? words : []), encrypted: true, exists: true, file };
  }
  return { words: mergeWords([], Array.isArray(stored.words) ? stored.words : []), encrypted: false, exists: true, file };
}

/** Save the list. With `encrypt` (text -> bytes, the system's protected store) it is stored encrypted. */
export async function writeFirmList(dir, words, { encrypt = null } = {}) {
  const list = mergeWords([], words);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, FIRM_LIST_FILE);
  const body = encrypt ? { version: 1, encrypted: true, data: Buffer.from(encrypt(JSON.stringify(list))).toString('base64') } : { version: 1, encrypted: false, words: list };
  // Written beside it first and then moved into place, so a crash cannot leave half a list.
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(body), { mode: 0o600 });
  await rename(tmp, file);
  return { words: list, encrypted: !!encrypt, exists: true, file };
}
