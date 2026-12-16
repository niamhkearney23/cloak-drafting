// "Hide anything unusual". Made-up text only: names, nicknames and places here are invented for the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Matter } from '../engine.js';
import { createMatter } from '../matter.js';
import { findUnusual, isOrdinary } from '../unusual.js';
import { finishReview } from './helpers.js';

const FAST = { N: 2 ** 12, r: 8, p: 1 };
const TEXT = [
  'Encik Zulkarnain bin Hamdan says Ucop collected the keys from the site office.',
  'Ucop\'s brother Kribo saw the lorry leave. The defendant\'s lorry broke down near Gombakvale.',
  'However, the Plaintiff relies on section 12 of the Contracts Act 1950 and says 14 instalments were paid.',
  'Details are on www.tegapbina-example.com.my. Mahkamah Tinggi mendengar permohonan Plaintif pada hari Isnin.',
].join('\n');

function cloak(text, options) {
  const m = new Matter({ options });
  m.register(m.learn(text));
  m.learnDefinitions(text);
  m.facts.finalize();
  m.facts.syncInto(m.cloak);
  const added = m.hideUnusual([text]);
  return { m, added, out: m.apply(text) };
}

test('ordinary English and Malay words, legal terms and titles are ordinary; made-up names are not', () => {
  for (const w of ['However', 'Plaintiff', 'Defendants', 'Affidavit', 'Mahkamah', 'Tinggi', 'Plaintif', 'Defendan', 'Puan', 'Encik', 'Isnin', 'January', 'Hereinafter', 'AFFIDAVIT', 'hari-hari']) assert.ok(isOrdinary(w), `${w} is ordinary`);
  for (const w of ['Ucop', 'Kribo', 'Gombakvale']) assert.ok(!isOrdinary(w), `${w} is not`);
  assert.deepEqual(findUnusual('The Plaintiff, however, says No. 7 was paid. See 2nd Defendant.'), [], 'single digits, ordinals and ordinary capitalised words are left');
  assert.deepEqual(findUnusual('Ask Ucop\'s team at ucop@example.com or https://example.com/x, ref 4471.').map((u) => [u.kind, u.value]), [['EMAIL', 'ucop@example.com'], ['URL', 'https://example.com/x'], ['NUMBER', '4471'], ['WORD', 'Ucop']]);
});

test('off by default: a one-word nickname with nothing around it is missed; switched on, it is hidden', () => {
  const normal = cloak(TEXT, { level: 'standard' });
  assert.equal(normal.added, 0);
  assert.ok(normal.out.includes('Ucop collected'), 'the normal rules miss the nickname');
  assert.ok(normal.out.includes('Kribo') && normal.out.includes('Gombakvale') && normal.out.includes('www.tegapbina-example.com.my'));

  for (const level of ['standard', 'strict']) {
    const { out, m } = cloak(TEXT, { level, unusual: true });
    for (const real of ['Ucop', 'Kribo', 'Gombakvale', 'tegapbina', ' 14 ']) assert.ok(!out.includes(real), `${level}: ${real.trim()} is hidden`);
    assert.match(out, /\{\{WORD_\d+\}\}'s brother/, 'the possessive is hidden as the name');
    // Ordinary words, legal terms and the legal provision are left as they were.
    for (const kept of ['However, the Plaintiff relies on section 12 of the Contracts Act 1950', 'The defendant\'s lorry broke down', 'mendengar permohonan Plaintif pada hari Isnin', 'collected the keys from the site office']) assert.ok(out.includes(kept), `${level}: "${kept}" is untouched`);
    // (Strict hides the court's name itself, as a fact.)
    if (level === 'standard') assert.ok(out.includes('Mahkamah Tinggi mendengar'), 'Malay legal words are left');
    assert.ok(m.cloak.entries.every((e) => e.value !== '12'), 'a number inside a kept provision is not put in the key');
  }
});

test('in a matter: the words it hid are their own group on the Confirm step, can be left readable, and the run is logged as counts only', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-unusual-'));
  const docs = path.join(root, 'documents');
  await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, 'note.txt'), TEXT);
  const { session } = await createMatter({ testMatter: true, dir: path.join(root, 'matter'), password: 'a long test password', user: 'Reviewer (r)', kdf: FAST, options: { level: 'standard' } });
  session.matter.options.unusual = true;
  await session.cloakFolder({ folder: docs });
  const groups = session.reviewData().confirm.groups;
  const unusual = groups.find((g) => g.id === 'unusual');
  assert.ok(unusual, 'there is a group for unusual words');
  assert.deepEqual(unusual.values.map((v) => v.value).sort(), ['Gombakvale', 'Kribo', 'Ucop', 'www.tegapbina-example.com.my'].sort());
  assert.ok(groups.find((g) => g.id === 'numbers').values.some((v) => v.value === '14'), 'the number goes with the other numbers');
  // Over-hidden? "Don't hide" works as for anything else, and stays for the next run.
  const gombak = unusual.values.find((v) => v.value === 'Gombakvale').tag;
  await session.reviewAction({ type: 'remove', tag: gombak, confirmations: 2 });
  const again = await session.cloakFolder({ folder: docs });
  assert.ok(again.files[0].cloaked.includes('Gombakvale'));
  assert.ok(!again.files[0].cloaked.includes('Ucop'));
  const log = await readFile(path.join(session.dir, 'log.jsonl'), 'utf8');
  for (const w of ['Ucop', 'Kribo']) assert.ok(!log.includes(w), `${w} is not in the log`);
  assert.ok(log.split('\n').filter(Boolean).map((l) => JSON.parse(l)).some((l) => l.action === 'cloak-folder' && l.hidden_as_unusual > 0));
  // The matter still goes through review, the double check and export.
  await finishReview(session);
  const result = await session.export({ outDir: path.join(root, 'out') });
  assert.ok(result.written.length >= 1);
  await session.close();
});
