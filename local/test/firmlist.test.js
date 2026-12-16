// The firm word list: kept on this computer, used by every new cloak run. Made-up documents and words only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMatter } from '../matter.js';
import { FIRM_LIST_FILE, mergeWords, parseWords, readFirmList, writeFirmList } from '../firmlist.js';
import { finishReview } from './helpers.js';

const FAST = { N: 2 ** 12, r: 8, p: 1 };
const tmp = (name) => mkdtemp(path.join(os.tmpdir(), `cloak-firm-${name}-`));

test('a .txt list is read one word per line: blanks, # notes and repeats are left out', () => {
  assert.deepEqual(parseWords('\uFEFFKopi Kaw\r\n\r\n# code names\nProject Halia\nkopi kaw\n  Ucop  \nx\n'), ['Kopi Kaw', 'Project Halia', 'Ucop']);
  assert.deepEqual(mergeWords(['Ucop'], ['UCOP', 'Didi']), ['Ucop', 'Didi']);
  assert.throws(() => mergeWords([], Array.from({ length: 5001 }, (_, i) => `word${i}`)), /up to 5000/);
});

test('the list is saved encrypted when the system can, plain otherwise, readable by this login only', async () => {
  const dir = await tmp('store');
  // A stand-in for the operating system's protected store.
  const encrypt = (text) => Buffer.from(text, 'utf8').map((b) => b ^ 0x5a);
  const decrypt = (buf) => Buffer.from(buf.map((b) => b ^ 0x5a)).toString('utf8');
  await writeFirmList(dir, ['Ucop', 'Project Halia'], { encrypt });
  const raw = await readFile(path.join(dir, FIRM_LIST_FILE), 'utf8');
  assert.ok(!raw.includes('Ucop') && !raw.includes('Halia'), 'no word is readable in the file');
  assert.equal(JSON.parse(raw).encrypted, true);
  assert.deepEqual((await readFirmList(dir, { decrypt })).words, ['Ucop', 'Project Halia']);
  await assert.rejects(readFirmList(dir), /encrypted/);
  if (process.platform !== 'win32') assert.equal((await stat(path.join(dir, FIRM_LIST_FILE))).mode & 0o777, 0o600);

  const plainDir = await tmp('plain');
  await writeFirmList(plainDir, ['Ucop']);
  const plain = await readFirmList(plainDir);
  assert.deepEqual([plain.words, plain.encrypted], [['Ucop'], false]);
  assert.deepEqual((await readFirmList(await tmp('none'))).words, [], 'no list yet is an empty list');
});

async function matterWith(lines) {
  const root = await tmp('run');
  const docs = path.join(root, 'documents');
  await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, 'note.txt'), lines.join('\n'));
  const { session } = await createMatter({ testMatter: true, dir: path.join(root, 'matter'), password: 'a long test password', user: 'Reviewer (r)', kdf: FAST });
  return { root, docs, session };
}

test('every word of the list found in the documents is hidden as a tag, listed in its own group, and can be restored', async () => {
  const { root, docs, session } = await matterWith([
    'Ucop says the Kopi Kaw deal is off. UCOP will call Encik Rahman bin Salleh tomorrow.',
    'The project is going well.',
  ]);
  const firmWords = ['Ucop', 'Kopi Kaw', 'Rahman bin Salleh', 'Halia', 'project'];
  const run = await session.cloakFolder({ folder: docs, firmWords });
  const text = run.files[0].cloaked;
  for (const real of ['Ucop', 'UCOP', 'Kopi Kaw', 'Rahman']) assert.ok(!text.includes(real), `${real} is hidden`);
  // A word of the list that is an ordinary word is hidden too: the firm asked for it.
  assert.ok(!/\bproject\b/i.test(text), 'the listed word "project" is hidden as well');
  // A name the documents already show keeps its own tag; words not in the documents do not go into the key.
  const values = session.matter.cloak.entries.map((e) => e.value);
  assert.ok(!values.includes('Halia'), 'a word in none of the documents is not put in the key');
  const firm = session.reviewData().confirm.groups.find((g) => g.id === 'firm');
  assert.ok(firm, 'there is a firm word list group');
  assert.deepEqual(firm.values.map((v) => v.value).sort(), ['Kopi Kaw', 'Ucop', 'project'].sort());
  assert.ok(session.reviewData().confirm.groups.find((g) => g.id === 'people').values.some((v) => /Rahman/.test(v.value)), 'the name found by the rules stays with the people');
  // Restorable like any tag.
  const tag = firm.values.find((v) => v.value === 'Ucop').tag;
  assert.match(tag, /^TERM_\d+$/);
  assert.ok(text.includes(`{{${tag}}}`));

  // The list is never written to the log: only how many.
  const log = await readFile(path.join(session.dir, 'log.jsonl'), 'utf8');
  for (const w of firmWords) assert.ok(!log.includes(w), `${w} is not in the log`);
  const entry = log.trim().split('\n').map((l) => JSON.parse(l)).find((l) => l.action === 'cloak-folder');
  assert.deepEqual(entry.firm_words, { in_list: 5, added: 3 });

  // "Don't hide" for one matter is kept: the next run does not hide it again.
  await session.reviewAction({ type: 'remove', tag, confirmations: 2 });
  const again = await session.cloakFolder({ folder: docs, firmWords });
  assert.ok(again.files[0].cloaked.includes('Ucop'), 'left readable in this matter after "Don\'t hide"');
  await finishReview(session);
  const result = await session.export({ outDir: path.join(root, 'out') });
  assert.ok(result.written.length >= 1, 'the matter exports with the firm words hidden');
  await session.close();
});

test('without a list nothing changes', async () => {
  const { docs, session } = await matterWith(['Ucop says the deal is off.']);
  const run = await session.cloakFolder({ folder: docs });
  assert.ok(!session.reviewData().confirm.groups.some((g) => g.id === 'firm'));
  assert.equal(run.firmAdded, 0);
  const log = await readFile(path.join(session.dir, 'log.jsonl'), 'utf8');
  assert.ok(!log.includes('firm_words'));
});
