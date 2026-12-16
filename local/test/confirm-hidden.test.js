// "Confirm what is hidden": the last step before export. Made-up documents only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMatter } from '../matter.js';
import { confirmAll, finishReview } from './helpers.js';

const FAST = { N: 2 ** 12, r: 8, p: 1 };

async function matter(setup = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-confirm-'));
  const docs = path.join(root, 'documents');
  await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, '01 Note.txt'), [
    'Encik Zulkarnain bin Hamdan of Tegap Bina Sdn Bhd called on 0123456789.',
    'His email is zul.hamdan@example.com and his IC is 750314-10-5521.',
    'Case no WA-22NCC-417-08/2025 is fixed for mention.',
    'The client lives at 7 Orchid Lane, Fernhill Heights and her passport is QX-55102-T.',
  ].join('\n'));
  const { session } = await createMatter({ testMatter: true, dir: path.join(root, 'matter'), password: 'a long test password', user: 'Reviewer (r)', kdf: FAST });
  if (Object.keys(setup).length) await session.setSetup(setup);
  await session.cloakFolder({ folder: docs });
  return { root, session, out: path.join(root, 'out') };
}

// Decide what the review has waiting and finish it again, without ticking any group.
async function refinish(session) {
  let d = session.reviewData();
  for (const u of d.unsure) d = await session.reviewAction({ type: 'fine', text: u.text });
  for (const m of d.merges) d = await session.reviewAction({ type: 'confirmMerge', tag: m.tag });
  for (const a of d.shortForms) d = await session.reviewAction({ type: 'confirmShortForm', tag: a.tag, also: a.also });
  return session.completeReview();
}
const group = (d, id) => d.confirm.groups.find((g) => g.id === id);

test('everything hidden is listed once per value, grouped by what it is, with places and files', async () => {
  const { session } = await matter();
  const d = session.reviewData();
  const ids = d.confirm.groups.map((g) => g.id);
  for (const id of ['people', 'ids', 'contacts', 'companies', 'numbers']) assert.ok(ids.includes(id), `${id} in ${ids}`);
  assert.ok(group(d, 'people').values.some((v) => /Zulkarnain/.test(v.value) && v.places >= 1 && v.files === 1));
  assert.ok(group(d, 'contacts').values.some((v) => v.value === 'zul.hamdan@example.com'));
  assert.ok(group(d, 'ids').values.some((v) => v.value === '750314-10-5521'));
  // Each value once: no value appears in two groups or twice in one.
  const all = d.confirm.groups.flatMap((g) => g.values.map((v) => v.tag));
  assert.equal(new Set(all).size, all.length);
  assert.equal(d.confirm.toConfirm, d.confirm.groups.length, 'nothing is ticked to begin with');
  await session.close();
});

test('export waits until every group is ticked; the existing gates still come first', async () => {
  const { session, out } = await matter();
  await assert.rejects(session.export({ outDir: out }), /until the review is finished/);
  let d = session.reviewData();
  for (const u of d.unsure) d = await session.reviewAction({ type: 'fine', text: u.text });
  for (const m of d.merges) d = await session.reviewAction({ type: 'confirmMerge', tag: m.tag });
  for (const a of d.shortForms) d = await session.reviewAction({ type: 'confirmShortForm', tag: a.tag, also: a.also });
  await session.completeReview();
  // Ticking all but one group is not enough.
  const [last, ...rest] = session.reviewData().confirm.groups;
  for (const g of rest) await session.confirmHidden(g.id);
  await assert.rejects(session.export({ outDir: out }), (e) => e.code === 'CONFIRM_HIDDEN' && e.message.includes(last.label));
  d = await session.confirmHidden(last.id);
  assert.equal(d.confirm.toConfirm, 0);
  assert.ok(d.confirm.groups.every((g) => g.confirmed.by === 'Reviewer (r)'));
  const result = await session.export({ outDir: out });
  assert.ok(result.written.length >= 1);
  await session.close();
});

test('a change after confirming takes the tick away from that group only, and the double check must run again', async () => {
  const { session, out } = await matter();
  await finishReview(session);
  await session.doubleCheck();
  let d = session.reviewData();
  assert.equal(d.confirm.toConfirm, 0);
  assert.equal(d.doubleCheck.ran, true);
  // "Anything missing?" in the People group: the add-term path.
  d = await session.reviewAction({ type: 'add', text: 'Hamdan', kind: 'PERSON' });
  d = await session.reviewAction({ type: 'add', text: 'Fernhill', kind: 'PERSON' });
  assert.equal(group(d, 'people').confirmed, null, 'people changed: ticked again');
  assert.equal(group(d, 'people').changed, true);
  assert.ok(group(d, 'contacts').confirmed, 'phone numbers and emails did not change: still ticked');
  assert.equal(d.complete, null, 'the review must be finished again');
  await refinish(session);
  assert.equal(session.reviewData().doubleCheck.ran, false, 'the double check must run again');
  await session.confirmHidden('people');
  // Unticking a value is "Don't hide": the existing path, with its confirmation.
  const email = group(session.reviewData(), 'contacts').values[0];
  await assert.rejects(session.reviewAction({ type: 'remove', tag: email.tag }), (e) => e.code === 'CONFIRM');
  d = await session.reviewAction({ type: 'remove', tag: email.tag, confirmations: 2 });
  assert.ok(d.kept.includes(email.value), 'it is remembered as not to be hidden, as "Don\'t hide" does');
  assert.ok(!group(d, 'contacts') || !group(d, 'contacts').confirmed, 'the contacts group changed');
  await refinish(session);
  await confirmAll(session);
  await session.export({ outDir: out });
  const copy = await readFile(path.join(out, '001-txt.cloaked.txt'), 'utf8');
  assert.ok(copy.includes(email.value), 'what was unticked is shown');
  assert.ok(!copy.includes('Hamdan') && !copy.includes('Fernhill'), copy);
  // The log has groups and counts, never a value.
  const log = await readFile(path.join(session.dir, 'log.jsonl'), 'utf8');
  assert.match(log, /"action":"hidden-group-confirmed","group":"people"/);
  for (const real of ['Zulkarnain', 'Hamdan', 'example.com', '750314']) assert.ok(!log.includes(real), real);
  await session.close();
});

test('"Anything missing?" hides a number as its own kind, so it lands in the group it was typed into', async () => {
  const { session } = await matter();
  let d = await session.reviewAction({ type: 'add', text: '7 Orchid Lane, Fernhill Heights', kind: 'ADDRESS' });
  assert.ok(group(d, 'addresses').values.some((v) => v.value === '7 Orchid Lane, Fernhill Heights'), JSON.stringify(d.confirm.groups.map((g) => [g.id, g.values.map((v) => v.value)])));
  d = await session.reviewAction({ type: 'add', text: 'QX-55102-T', kind: 'ID' });
  assert.ok(group(d, 'ids').values.some((v) => v.value === 'QX-55102-T'));
  await session.close();
});

test('the client\'s address and IC or passport number typed at setup are hidden from the start, every form', async () => {
  const { session } = await matter({ client: 'Zulkarnain bin Hamdan', address: '7 Orchid Lane, Fernhill Heights; Orchid Lane', ids: 'QX-55102-T; 750314105521' });
  const text = session.run.files.map((f) => f.cloaked).join('\n');
  for (const real of ['Orchid Lane', 'Fernhill', 'QX-55102-T', '750314-10-5521']) assert.ok(!text.includes(real), `${real} in\n${text}`);
  const d = session.reviewData();
  assert.ok(d.terms.some((t) => /client's address/.test(t.how)));
  assert.ok(d.terms.some((t) => /client's IC or passport/.test(t.how)));
  assert.equal(session.matter.state().setup.ids, 'QX-55102-T; 750314105521', 'kept in the encrypted matter');
  const log = await readFile(path.join(session.dir, 'log.jsonl'), 'utf8');
  assert.match(log, /"client_address_forms":2,"client_id_forms":2/);
  assert.ok(!/Orchid|QX-55102/.test(log));
  await session.close();
});
