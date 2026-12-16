import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, writeFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMatter, openMatter } from '../matter.js';
import { selectionToHide } from '../review.js';
import { confirmAll } from './helpers.js';

// Feature 3: the review. A small made-up matter with one of each problem:
// a missed name, a wrongly hidden term, one person under two tags, and two
// people wrongly joined under one.

const FAST = { N: 2 ** 12, r: 8, p: 1 };
const PASSWORD = 'review test password';
const FILES = {
  'letter one.txt': 'Dear Sirs,\n\nWe act for Abdul Rahim bin Osman. Our client met Bobby at the Pavilion Kuala Lumpur shopping centre.\nThe cheque was drawn on Hong Seng Trading and handed to Tan Ah Kow.\n',
  'letter two.txt': 'Note of call.\n\nAlong confirmed the meeting. Bobby was there too, and so was Tan Ah Kaw, the brother of the payee.\nHong Seng Trading is the well-known hardware shop. The receipt was signed by Boyboy.\n',
  'statement.txt': 'I, Abdul Rahim bin Osman, state that Bobby is known to me. My family call me Along.\n',
  'chinese note.txt': '收据\n\n订金已由陈文华先生收讫。\n\nReceipt for the deposit.\n',
  'old.doc': 'old word bytes',
};

let root, src, dir, session;
const texts = () => session.run.files.filter((f) => f.cloaked).map((f) => f.cloaked).join('\n');
const tagOf = (value) => session.matter.key().entries.find((e) => e.value.toLowerCase() === value.toLowerCase())?.token;

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'cloak-review-'));
  src = path.join(root, 'documents');
  dir = path.join(root, 'matter');
  await mkdir(src, { recursive: true });
  for (const [name, text] of Object.entries(FILES)) await writeFile(path.join(src, name), text);
  ({ session } = await createMatter({ testMatter: true, dir, password: PASSWORD, user: 'reviewer-one', kdf: FAST }));
  await session.cloakFolder({ folder: src });
});

test('each term is listed once, with how many places and files it appears in', () => {
  const data = session.reviewData();
  const rahim = data.terms.find((t) => t.value === 'Abdul Rahim bin Osman');
  assert.ok(rahim);
  assert.equal(data.terms.filter((t) => t.value === 'Abdul Rahim bin Osman').length, 1);
  assert.equal(rahim.type, 'PERSON');
  assert.ok(rahim.places >= 2);
  // Letter two names him only as "Along"; the statement says that is him
  // ("My family call me Along"), so it carries his tag too.
  assert.equal(rahim.files, 3);
  assert.equal(tagOf('Along').split('.')[0], rahim.tag);
  const shop = data.terms.find((t) => t.value === 'Hong Seng Trading');
  assert.equal(shop.files, 2);
  assert.ok(shop.forms.every((f) => typeof f.places === 'number'));
  // The missed name is on the "not sure" list, once, with its count.
  const bobby = data.unsure.find((u) => u.text === 'Bobby');
  assert.equal(data.unsure.filter((u) => u.text === 'Bobby').length, 1);
  assert.ok(bobby.places >= 2);
  assert.ok(bobby.files >= 2);
  assert.ok(bobby.examples[0].includes('Bobby'));
});

test('files are listed with their status, and nothing is written yet', async () => {
  const data = session.reviewData();
  const by = (n) => data.files.find((f) => f.name === n);
  assert.equal(by('letter one.txt').status, 'cloaked');
  assert.equal(by('chinese note.txt').status, 'manual');
  assert.equal(by('old.doc').status, 'unreadable');
  assert.match(by('old.doc').reasons[0], /\.doc/);
  assert.equal(by('old.doc').willExport, false);
  assert.equal(data.waitingForManualCheck, 1);
  await assert.rejects(stat(path.join(root, 'cloaked')));
});

test('nothing can be exported, and the review cannot be signed off, while items are undecided', async () => {
  await assert.rejects(session.export({ outDir: path.join(root, 'cloaked') }), /until the review is finished/);
  await assert.rejects(session.completeReview(), /not finished/);
  assert.ok(session.reviewData().blockers.length >= 1);
});

test('add a missed term: it is hidden in every file', async () => {
  assert.match(texts(), /Bobby/);
  const data = await session.reviewAction({ type: 'add', text: 'Bobby', kind: 'PERSON' });
  assert.doesNotMatch(texts(), /Bobby/);
  const tag = tagOf('Bobby');
  assert.match(tag, /^PERSON_\d+$/);
  assert.equal(data.terms.find((t) => t.tag === tag).files, 3);
  assert.equal(data.terms.find((t) => t.tag === tag).how, 'added in review');
  assert.ok(!data.unsure.some((u) => u.text === 'Bobby'));
});

test('remove a wrong term: it is shown again in every file, and stays that way on the next run', async () => {
  const tag = tagOf('Hong Seng Trading');
  assert.doesNotMatch(texts(), /Hong Seng/);
  // "Don't hide" has to be confirmed.
  await assert.rejects(session.reviewAction({ type: 'remove', tag }), /Confirm before/);
  assert.doesNotMatch(texts(), /Hong Seng/);
  const data = await session.reviewAction({ type: 'remove', tag, confirmations: 1 });
  assert.equal((texts().match(/Hong Seng Trading/g) || []).length, 2);
  assert.ok(!data.terms.some((t) => t.tag === tag));
  assert.ok(data.kept.includes('Hong Seng Trading'));
  await session.cloakFolder({ folder: src });
  assert.equal((texts().match(/Hong Seng Trading/g) || []).length, 2);
  assert.equal(tagOf('Hong Seng Trading'), undefined);
});

test('a removed tag number is never given to someone else', async () => {
  const before = session.matter.key().entries.map((e) => e.token);
  await session.reviewAction({ type: 'add', text: 'Syarikat Baru Maju Sdn Bhd', kind: 'COMPANY' });
  const fresh = tagOf('Syarikat Baru Maju Sdn Bhd');
  assert.ok(!before.includes(fresh));
  assert.notEqual(fresh, 'COMPANY_1');
});

test('merge two tags that are the same person: one tag number in every file', async () => {
  // "Boyboy" is another nickname of the client that no document explains. The
  // tool cannot know it is him: the reviewer hides it, then joins it to the
  // client's tag.
  const full = tagOf('Abdul Rahim bin Osman');
  assert.match(texts(), /Boyboy/);
  await session.reviewAction({ type: 'add', text: 'Boyboy', kind: 'PERSON' });
  const nick = tagOf('Boyboy');
  assert.notEqual(nick, full);
  assert.equal(session.reviewData().terms.find((t) => t.tag === full).files, 3);
  assert.equal(session.reviewData().terms.find((t) => t.tag === nick).files, 1);
  const data = await session.reviewAction({ type: 'merge', from: nick, into: full });
  assert.ok(!data.terms.some((t) => t.tag === nick));
  assert.equal(data.terms.find((t) => t.tag === full).files, 3);
  assert.doesNotMatch(texts(), new RegExp(`\\{\\{${nick}[.}]`));
  assert.doesNotMatch(texts(), /Along|Boyboy/);
  assert.match(session.run.files.find((f) => f.rel === 'letter two.txt').cloaked, new RegExp(`signed by \\{\\{${full}\\.ALT\\d*\\}\\}\\.`, 'm'));
  assert.match(session.run.files.find((f) => f.rel === 'letter two.txt').cloaked, new RegExp(`^\\{\\{${full}\\.ALIAS\\d*\\}\\} confirmed the meeting`, 'm'));
});

test('split a wrong join: the second person gets their own tag, and keeps it on the next run', async () => {
  const data0 = session.reviewData();
  const joined = data0.merges.find((m) => /Tan Ah Ka?w/.test(m.value));
  assert.ok(joined, 'the two similar names were expected to be joined and listed for confirmation');
  assert.match(joined.reason, /spelling/);
  const base = joined.into;
  const data = await session.reviewAction({ type: 'split', tag: joined.tag });
  const kow = tagOf('Tan Ah Kow');
  const kaw = tagOf('Tan Ah Kaw');
  assert.notEqual(kow.split('.')[0], kaw.split('.')[0]);
  assert.ok(!data.merges.some((m) => m.tag === joined.tag));
  await session.cloakFolder({ folder: src });
  assert.equal(tagOf('Tan Ah Kaw'), kaw);
  assert.equal(tagOf('Tan Ah Kow').split('.')[0], base);
  assert.doesNotMatch(texts(), /Ah Kow|Ah Kaw/);
});

test('mark a "not sure" word as fine: it stops being asked about', async () => {
  let data = session.reviewData();
  for (const u of data.unsure) data = await session.reviewAction({ type: 'fine', text: u.text });
  assert.equal(data.unsure.length, 0);
  await session.cloakFolder({ folder: src });
  assert.equal(session.reviewData().unsure.length, 0);
});

test('a file that needs a manual check is only exported after a person approves it; an unreadable one never is', async () => {
  const data = session.reviewData();
  const chinese = data.files.find((f) => f.name === 'chinese note.txt');
  const old = data.files.find((f) => f.name === 'old.doc');
  await assert.rejects(session.approveFile(old.number), /could not be fully read/);
  // Non-Latin text is showing: a tick is not enough, the word must be typed.
  assert.ok(chinese.nonLatinShowing > 0);
  await assert.rejects(session.approveFile(chinese.number), /type APPROVE/);
  await assert.rejects(session.approveFile(chinese.number, { confirmation: 'yes' }), /type APPROVE/);
  // The default action: hide all non-Latin text in the file, one tag per passage.
  const hidden = await session.reviewAction({ type: 'hideNonLatin', number: chinese.number });
  const row0 = hidden.files.find((f) => f.name === 'chinese note.txt');
  assert.equal(row0.nonLatinShowing, 0);
  assert.equal(row0.nonLatinHidden, true);
  const text = session.run.files.find((f) => f.rel === 'chinese note.txt').cloaked;
  assert.match(text, /^\{\{PASSAGE_1\}\}\n\n\{\{PASSAGE_2\}\}\n\nReceipt for the deposit\.$/m);
  assert.doesNotMatch(text, /\p{Script=Han}/u);
  // The passages are in the key, so a draft can be restored later.
  assert.equal(tagOf('收据'), 'PASSAGE_1');
  assert.equal(session.matter.cloak.uncloak('{{PASSAGE_2}}').text, '订金已由陈文华先生收讫。');
  // With nothing non-Latin showing, the file can be approved without typing.
  const after = await session.approveFile(chinese.number);
  const row = after.files.find((f) => f.name === 'chinese note.txt');
  assert.equal(row.checkedBy.by, 'reviewer-one');
  assert.equal(row.willExport, true);
});

test('once everything is decided the review can be signed off, and only then exported', async () => {
  let data = session.reviewData();
  for (const m of data.merges) data = await session.reviewAction({ type: 'confirmMerge', tag: m.tag });
  for (const a of data.shortForms) data = await session.reviewAction({ type: 'confirmShortForm', tag: a.tag, also: a.also });
  for (const u of data.unsure) data = await session.reviewAction({ type: 'fine', text: u.text });
  assert.deepEqual(data.blockers, []);
  data = await session.completeReview();
  assert.equal(data.complete.by, 'reviewer-one');

  const out = path.join(root, 'cloaked');
  await assert.rejects(session.export({ outDir: path.join(dir, 'x') }), /must not go into the matter folder/);
  // "Confirm what is hidden": export waits until a person has ticked every group.
  await assert.rejects(session.export({ outDir: out }), (e) => e.code === 'CONFIRM_HIDDEN' && /People/.test(e.message));
  await confirmAll(session);
  const result = await session.export({ outDir: out });
  assert.equal(result.written.length, 5);
  assert.equal(result.heldBack, 1);
  const names = await readdir(out);
  assert.ok(names.includes('REVIEWED-AND-DOUBLE-CHECKED.txt'));
  assert.ok(!names.includes('REVIEWED-NOT-DOUBLE-CHECKED.txt'));
  const all = (await Promise.all(names.map((n) => readFile(path.join(out, n), 'utf8')))).join('\n');
  for (const w of ['Bobby', 'Rahim', 'Osman', 'Along', 'Boyboy', 'Ah Kow', 'Ah Kaw', '陈文华', '收据']) assert.ok(!all.includes(w), `${w} is in the exported files: …${all.slice(Math.max(0, all.indexOf(w) - 80), all.indexOf(w) + 40)}…`);
  assert.match(all, /Hong Seng Trading/);
  const report = JSON.parse(await readFile(path.join(out, 'cloak-report.json'), 'utf8'));
  assert.match(report.review, /^Reviewed by reviewer-one on \d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (?:am|pm)\. Double-checked by reviewer-one on \d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} (?:am|pm)\.$/);
  assert.equal(report.files.find((f) => f.checked_by_hand).non_latin_text_hidden, true);
  assert.equal(report.files.find((f) => f.checked_by_hand).checked_by_hand.by, 'reviewer-one');
});

test('any change after sign-off means the review must be signed off again', async () => {
  assert.ok(session.reviewData().complete);
  await session.reviewAction({ type: 'add', text: 'Pavilion', kind: 'OTHER' });
  assert.equal(session.reviewData().complete, null);
  await assert.rejects(session.export({ outDir: path.join(root, 'cloaked2') }), /until the review is finished/);
  await writeFile(path.join(src, 'new file.txt'), 'A new file about Abdul Rahim bin Osman.\n');
  await session.completeReview();
  await session.cloakFolder({ folder: src });
  assert.equal(session.reviewData().complete, null, 'a new file reopens the review');
});

test('review decisions are kept in the matter for the next lawyer, and logged without real values', async () => {
  await session.close();
  const again = await openMatter({ dir, password: PASSWORD, user: 'reviewer-two' });
  await again.cloakFolder({ folder: src });
  const data = again.reviewData();
  assert.ok(data.kept.includes('Hong Seng Trading'));
  assert.ok(data.terms.some((t) => t.value === 'Bobby'));
  assert.equal(data.files.find((f) => f.name === 'chinese note.txt').checkedBy.by, 'reviewer-one');
  const log = await readFile(path.join(dir, 'log.jsonl'), 'utf8');
  assert.match(log, /"action":"review-change","change":"add"/);
  assert.match(log, /"action":"review-completed"/);
  assert.match(log, /"action":"file-checked-by-hand"/);
  assert.match(log, /"action":"exported","only":"all","files_written":5/);
  assert.doesNotMatch(log, /Bobby|Rahim|Osman|Along|Boyboy|Hong Seng|Tan Ah|Pavilion/);
  await again.close();
});

test('pattern-rule items (numbers and IDs) need two confirmations before they stop being hidden', async () => {
  const dir2 = path.join(root, 'matter2');
  const src2 = path.join(root, 'documents2');
  await mkdir(src2, { recursive: true });
  await writeFile(path.join(src2, 'note.txt'), 'Call the court registry on 03-2161 8899. The client, Encik Ahmad bin Ismail, holds NRIC 800505-14-5521.\n');
  const { session: s2 } = await createMatter({ testMatter: true, dir: dir2, password: PASSWORD, user: 'reviewer-one', kdf: FAST });
  await s2.cloakFolder({ folder: src2 });
  const phone = s2.reviewData().terms.find((t) => t.type === 'PHONE');
  const person = s2.reviewData().terms.find((t) => t.type === 'PERSON');
  assert.equal(phone.patternRule, true);
  assert.equal(person.patternRule, false);
  await assert.rejects(s2.reviewAction({ type: 'remove', tag: phone.tag }), /Confirm twice/);
  await assert.rejects(s2.reviewAction({ type: 'remove', tag: phone.tag, confirmations: 1 }), /Confirm twice/);
  assert.doesNotMatch(s2.run.files[0].cloaked, /2161/);
  await s2.reviewAction({ type: 'remove', tag: phone.tag, confirmations: 2 });
  assert.match(s2.run.files[0].cloaked, /03-2161 8899/);
  await s2.reviewAction({ type: 'remove', tag: person.tag, confirmations: 1 });
  await s2.close();
});

test('joined forms that differ only in punctuation or spacing can be confirmed as a group; the rest one by one', async () => {
  const dir3 = path.join(root, 'matter3');
  const src3 = path.join(root, 'documents3');
  await mkdir(src3, { recursive: true });
  await writeFile(path.join(src3, 'a.txt'), [
    'Kota Barang Sdn Bhd supplied the goods. Kota Barang Sdn. Bhd. sent the invoice. KOTA BARANG SDN BHD. was paid.',
    'Bina Jaya (M) Sdn Bhd is named on the receipt, and Bina Jaya Sdn Bhd on the delivery order. Bina Jaya Berhad is a third entity.',
    'Mr Tan Ah Kow and Mr Tan Ah Kaw both signed.', ''].join('\n'));
  const { session: s3 } = await createMatter({ testMatter: true, dir: dir3, password: PASSWORD, user: 'reviewer-one', kdf: FAST });
  await s3.cloakFolder({ folder: src3 });
  let data = s3.reviewData();
  const kota = data.terms.find((t) => /^Kota Barang/i.test(t.value)).tag;
  const easy = data.merges.filter((m) => m.onlyPunctuation);
  const hard = data.merges.filter((m) => !m.onlyPunctuation);
  assert.ok(easy.length >= 2, 'punctuation-only variants are listed');
  assert.ok(easy.every((m) => m.into === kota && /Kota Barang/i.test(m.value)));
  assert.match(easy[0].reason, /only in punctuation or spacing/);
  // "(M)" and a different company ending are never grouped: each is its own decision.
  assert.ok(hard.some((m) => /Bina Jaya/.test(m.value) && /\(M\)|Berhad|Bhd/.test(m.value + m.intoValue)), 'the "(M)" / suffix variants are individual decisions');
  assert.ok(hard.some((m) => /Tan Ah Ka?w/.test(m.value)));
  assert.ok(hard.every((m) => !/Kota Barang/i.test(m.value) || m.into !== kota));
  data = await s3.reviewAction({ type: 'confirmGroup', into: kota });
  assert.equal(data.merges.filter((m) => m.into === kota).length, 0);
  assert.equal(data.merges.filter((m) => !m.onlyPunctuation).length, hard.length, 'the others are still waiting');
  // Confirming a group never touches the individual decisions.
  const bina = data.merges.find((m) => /Bina Jaya/.test(m.value + m.intoValue));
  await s3.reviewAction({ type: 'confirmGroup', into: bina.into });
  assert.ok(s3.reviewData().merges.some((m) => /Bina Jaya/.test(m.value + m.intoValue)), '(M) and suffix variants stay listed after "confirm group"');
  await s3.close();
});

// ------------------------------------------------------------ quick manual redaction (select to hide)

test('select to hide: what a selection becomes, and the selections that are refused', () => {
  assert.equal(selectionToHide('  Project Halcyon \n'), 'Project Halcyon', 'spaces and a line end at the edges are trimmed');
  assert.equal(selectionToHide('“Project Halcyon”,'), 'Project Halcyon', 'quotes and punctuation at the edges are trimmed');
  assert.equal(selectionToHide('(Tanjung Bidara).'), 'Tanjung Bidara', 'brackets around the words go');
  assert.equal(selectionToHide('Bina Jaya (M)'), 'Bina Jaya (M)', 'a bracket whose partner is inside stays');
  assert.equal(selectionToHide('Abu  \t Bakar'), 'Abu Bakar', 'spaces inside are made single');
  const refused = (text, re) => assert.throws(() => selectionToHide(text), (e) => e.code === 'SELECTION' && re.test(e.message), JSON.stringify(text));
  refused('{{PERSON_1}} bin Osman', /part of a tag/);
  refused('SON_1}} said', /part of a tag/);
  refused('Abdul Rahim\nbin Osman', /more than one line/);
  refused(' , . ; ', /only spaces or punctuation/);
  refused('   ', /only spaces or punctuation/);
  refused('A', /too short/);
  refused('AB.', /too short/);
  refused('x'.repeat(201), /too long/);
});

test('select to hide: hidden everywhere with a tag, counted, listed, logged without the words, and undone exactly', async () => {
  const root4 = await mkdtemp(path.join(os.tmpdir(), 'cloak-hidesel-'));
  const src4 = path.join(root4, 'documents');
  await mkdir(src4, { recursive: true });
  await writeFile(path.join(src4, 'a.txt'), 'We act for Abdul Rahim bin Osman. The lorry was parked near the old jetty.\nWork on Project Halcyon starts soon. Project Halcyon is late.\n');
  await writeFile(path.join(src4, 'b.txt'), 'Minutes. Project Halcyon was discussed again. Tanjung Bidara was mentioned.\n');
  const { session: s } = await createMatter({ testMatter: true, dir: path.join(root4, 'matter'), password: PASSWORD, user: 'reviewer-one', kdf: FAST });
  await s.cloakFolder({ folder: src4 });
  const all = () => s.run.files.map((f) => f.cloaked).join('\n');
  const stateBefore = JSON.stringify({ ...s.matter.state(), counters: null });

  const r = await s.hideSelection(' Project Halcyon ');
  assert.equal(r.value, 'Project Halcyon');
  assert.match(r.tag, /^TERM_\d+$/);
  assert.equal(r.places, 3);
  assert.equal(r.files, 2);
  assert.doesNotMatch(all(), /Project Halcyon/);
  assert.equal((all().match(new RegExp(`\\{\\{${r.tag}\\}\\}`, 'g')) || []).length, 3);
  const listed = r.review.terms.find((t) => t.tag === r.tag);
  assert.equal(listed.value, 'Project Halcyon');
  assert.equal(listed.how, 'added in review', 'listed under Everything replaced like a word added in the box');

  // Undo takes back exactly that hide: the text shows again and the key is as it was. The number is not given out again.
  const u = await s.undoHide(r.id);
  assert.equal(u.value, 'Project Halcyon');
  assert.equal((all().match(/Project Halcyon/g) || []).length, 3);
  assert.equal(JSON.stringify({ ...s.matter.state(), counters: null }), stateBefore);
  assert.ok(!u.review.terms.some((t) => t.tag === r.tag));
  assert.ok(!s.matter.keep.includes('Project Halcyon'), 'Undo is not "Don\'t hide": nothing is remembered as not to be hidden');
  await assert.rejects(s.undoHide(r.id), /nothing to undo/);
  const r2 = await s.hideSelection('Project Halcyon');
  assert.notEqual(r2.tag, r.tag, 'a tag number is never reused');

  // Undo is refused once something else has changed after the hide.
  const r3 = await s.hideSelection('Tanjung Bidara');
  assert.equal(r3.places, 1);
  assert.equal(r3.files, 1);
  await s.reviewAction({ type: 'add', text: 'old jetty', kind: 'OTHER' });
  await assert.rejects(s.undoHide(r3.id), /Something else in the matter has changed/);
  assert.doesNotMatch(all(), /Tanjung Bidara/, 'nothing was undone');

  // Refused: text that is not showing as whole words (part of a word, or the inside of a tag), and nothing changes.
  const before = JSON.stringify(s.matter.state());
  await assert.rejects(s.hideSelection('Osm'), (e) => e.code === 'SELECTION' && /cannot find that text/.test(e.message));
  await assert.rejects(s.hideSelection('TERM'), (e) => e.code === 'SELECTION');
  await assert.rejects(s.hideSelection(`{{${r2.tag}}}`), /part of a tag/);
  assert.equal(JSON.stringify(s.matter.state()), before);
  for (const t of s.run.files.map((f) => f.cloaked)) assert.doesNotMatch(t, /\{\{[^}]*\{\{|\}\}[A-Z_0-9.]*\}\}/, 'no tag is damaged');

  await s.close();
  const log = await readFile(path.join(root4, 'matter', 'log.jsonl'), 'utf8');
  assert.match(log, /"action":"manual-hide","places":3,"files":2,"new_tag":true/);
  assert.match(log, /"change":"undo-manual-hide"/);
  assert.ok(!/Halcyon|Tanjung|Bidara/.test(log), 'no value in the log');
});

test('select to hide: a word written in lower case where it is selected is hidden as written too', async () => {
  const root5 = await mkdtemp(path.join(os.tmpdir(), 'cloak-hidesel-lc-'));
  const src5 = path.join(root5, 'documents');
  await mkdir(src5, { recursive: true });
  await writeFile(path.join(src5, 'a.txt'), 'The site at bukit kerinchi flooded. Nobody told the owner.\n');
  const { session: s } = await createMatter({ testMatter: true, dir: path.join(root5, 'matter'), password: PASSWORD, user: 'reviewer-one', kdf: FAST });
  await s.cloakFolder({ folder: src5 });
  const r = await s.hideSelection('bukit kerinchi');
  assert.equal(r.places, 1);
  assert.doesNotMatch(s.run.files[0].cloaked, /kerinchi/);
  await s.undoHide(r.id);
  assert.match(s.run.files[0].cloaked, /bukit kerinchi/);
  assert.deepEqual(s.review.exactHides || [], []);
  await s.close();
});
