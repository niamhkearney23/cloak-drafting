import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { QuickDesk } from '../quick.js';

// Quick mode's engine. Every name and number here is made up.

export const LETTER = `LETTER OF DEMAND

Date: 14 March 2025
Our ref: TLP/LIT/2025/0417

To: Encik Ahmad Faizal bin Rosli
No. 12, Jalan Melati 3/4, Taman Seri Indah, 47300 Petaling Jaya, Selangor

Re: Outstanding rent for the Tenancy at Unit B-12-3, Residensi Kenanga

We act for Puan Siti Nurhaliza binti Kamal (NRIC 850412-10-5566) and Kenanga Jaya Sdn Bhd.

You owe our client RM12,500.00 under the Tenancy Agreement dated 1 January 2024. Grace told us that Wei Ling collected the keys on 2 March 2025. Ask ucop to return the library scan.

Please pay within 14 days. Call 012-345 6789 or email siti.kamal@example.com.
`;
// Stands in for the system's protected store.
const crypto = { encrypt: (t) => Buffer.from(t).map((b) => b ^ 90), decrypt: (b) => Buffer.from(b).map((x) => x ^ 90).toString() };
const fresh = async (options = { crypto }) => { const dir = await mkdtemp(path.join(os.tmpdir(), 'cloak-quick-')); return { dir, desk: new QuickDesk({ dir, ...options }) }; };
const user = 'Reviewer Example (test)';
const allText = async (dir) => { let out = ''; for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) out += `${e.name}\n${(await readFile(path.join(e.parentPath, e.name))).toString('latin1')}\n`; return out; };
const evaluation = { licence: null, testMatter: true };

test('pasted text: what Cloak knows and what it is not sure of starts hidden; ordinary words stay', async () => {
  const { desk } = await fresh();
  const v = await desk.start({ text: LETTER, level: 'strict', user });
  const text = v.docs[0].text;
  for (const real of ['Ahmad', 'Rosli', 'Siti', 'Kamal', 'Kenanga', '850412', '12,500', '14 March', '012-345', 'example.com', 'Wei Ling', 'Grace', 'Melati', 'TLP/LIT']) assert.ok(!text.includes(real), `${real} is hidden`);
  for (const word of ['Tenancy Agreement', 'library scan', 'LETTER OF DEMAND']) assert.ok(text.includes(word), `${word} stays`);
  assert.ok(v.guesses.some((t) => v.values[t] === 'Grace'), 'a name nobody introduced is marked as a guess');
  assert.ok(v.marks.includes('Tenancy'), 'an ordinary word Cloak looked at is marked, not hidden');
  assert.deepEqual(v.problems, []);
  const standard = await desk.start({ text: LETTER, level: 'standard', user });
  assert.match(standard.docs[0].text, /14 March 2025[^]*RM12,500\.00/);
  await desk.close();
});

test('hide, show and undo; a shown value is not hidden again by the double check', async () => {
  const { desk } = await fresh();
  const first = await desk.start({ text: LETTER, level: 'strict', user });
  const doc = desk.current;
  const hid = await doc.hide('ucop', { typed: true });
  assert.ok(!hid.docs[0].text.includes('ucop'));
  // Every kind of bar can be opened: a person, a company, a place, an ID, a phone, an email, an address, a date, an amount, a reference.
  for (const [tag, real] of Object.entries(first.values)) {
    const now = doc.view();
    if (!(tag in now.values)) continue; // opened with an earlier one
    const v = await doc.show(tag);
    assert.ok(v.docs[0].text.includes(real), `${tag} shows again`);
    const back = await doc.undo();
    assert.ok(!back.docs[0].text.includes(real), `${tag} is hidden again after Undo`);
    assert.deepEqual(back.docs, hid.docs, `Undo puts the page back exactly (${tag})`);
  }
  assert.deepEqual((await doc.undo()).docs, first.docs);
  await assert.rejects(doc.undo(), /nothing to undo/);
  await assert.rejects(async () => doc.hide('Nobody Here', { typed: true }), /is not showing/);
  await desk.close();
});

test('showing an address shows all of it, but never a client\'s name inside it', async () => {
  const { desk } = await fresh();
  const v = await desk.start({ text: 'We act for Puan Siti Nurhaliza binti Kamal.\n\nThe premises are at No. 7, Jalan Siti Nurhaliza, Taman Seri Indah, 47300 Petaling Jaya, Selangor.\n', level: 'strict', user });
  const tag = Object.keys(v.values).find((t) => t.startsWith('ADDRESS'));
  const shown = (await desk.current.show(tag)).docs[0].text;
  assert.match(shown, /47300 Petaling Jaya, Selangor/);
  assert.ok(!/Nurhaliza binti Kamal/.test(shown));
  await desk.close();
});

test('the AI gets tags only, the licence rule holds, and the answer gets its names back', async () => {
  const { dir, desk } = await fresh();
  await desk.start({ text: LETTER, level: 'strict', user });
  await assert.rejects(desk.current.textForAI({ licence: null, testMatter: false }), /made-up test documents/);
  const sent = await desk.current.textForAI(evaluation);
  assert.ok(!/Ahmad|Siti|850412|Kenanga/.test(sent));
  const r = await desk.restore({ draft: sent });
  assert.ok(r.text.includes(LETTER.trim()), 'the whole letter comes back exactly');
  // A bar opened after copying: the copy already sent still gets its name back.
  const tag = Object.entries(desk.current.view().values).find(([, v]) => v === 'Wei Ling')[0];
  await desk.current.show(tag);
  assert.ok((await desk.restore({ draft: sent })).text.includes(LETTER.trim()));
  await desk.close();

  // Later, from the list, with nothing readable on disk in between.
  const [entry] = await desk.list();
  const disk = await allText(dir);
  for (const real of ['Ahmad', 'Faizal', 'Siti', '850412', 'Kenanga', 'LETTER OF DEMAND']) assert.ok(!disk.includes(real), `${real} is not readable on disk`);
  const again = new QuickDesk({ dir, crypto });
  assert.ok((await again.restore({ id: entry.id, draft: sent })).text.includes(LETTER.trim()));
  const wrong = await again.restore({ id: entry.id, draft: 'Dear {{PERSON_99}}' });
  assert.equal(wrong.tagsRestored, 0);
  assert.deepEqual(wrong.notInKey, ['{{PERSON_99}}']);
  assert.deepEqual(await again.remove(entry.id), []);
  assert.deepEqual(await readdir(dir), ['index.json']);
  await assert.rejects(again.restore({ id: entry.id, draft: sent }), /not on this computer any more/);
});

test('with no protected store nothing is kept after the document is closed', async () => {
  const { dir, desk } = await fresh({ crypto: {} });
  await desk.start({ text: LETTER, user });
  assert.equal(desk.keeps, false);
  await desk.close();
  assert.deepEqual(await readdir(dir), []);
});

test('files: read only, several at once, refused when they cannot be read, and a list that cannot be opened is kept', async () => {
  const { dir, desk } = await fresh();
  const docs = await mkdtemp(path.join(os.tmpdir(), 'cloak-quick-docs-'));
  const a = path.join(docs, 'Letter to Farid Hakimi.txt');
  const b = path.join(docs, 'note.txt');
  const bad = path.join(docs, 'old.doc');
  await writeFile(a, LETTER);
  await writeFile(b, 'Encik Farid Hakimi bin Osman paid the deposit.\n');
  await writeFile(bad, 'x');
  const v = await desk.start({ files: [a, b], user });
  assert.equal(v.docs.length, 2);
  const sent = await desk.current.textForAI(evaluation);
  assert.ok(!/Farid|Hakimi|Ahmad/.test(sent), 'names are hidden in the text and in the file names');
  assert.equal(await readFile(a, 'utf8'), LETTER, 'the file is as it was');
  await assert.rejects(desk.start({ files: [bad], user }), /old\.doc/);
  await assert.rejects(desk.start({ files: Array(11).fill(a), user }), /up to 10 files/);
  await assert.rejects(desk.start({ text: '   ', user }), /Paste some text/);
  await desk.close();
  const broken = new QuickDesk({ dir, crypto: { encrypt: crypto.encrypt, decrypt: () => { throw new Error('no'); } } });
  const before = await readFile(path.join(dir, 'index.json'), 'utf8');
  await assert.rejects(broken.start({ text: LETTER, user }), /could not open its list/);
  assert.equal(await readFile(path.join(dir, 'index.json'), 'utf8'), before);
});

test('text in Chinese, Tamil or Jawi is hidden whole, and the page says so', async () => {
  const { desk } = await fresh();
  const v = await desk.start({ text: 'Dear Mr Lim Kah Wai,\nPlease see 林家伟先生 about the deposit.\n', user });
  assert.ok(!/\p{Script=Han}/u.test(v.docs[0].text));
  assert.match(v.notes.join(' '), /hidden whole/);
  const out = await desk.restore({ draft: v.docs[0].text });
  assert.match(out.text, /林家伟先生/);
  await desk.close();
});
