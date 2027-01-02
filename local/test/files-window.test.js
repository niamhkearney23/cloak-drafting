import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { confirmAllInWindow } from './helpers.js';

// Choosing individual files in the real window (not a folder), then adding one more from the review screen.
// Made-up documents only. On Linux this needs a display:  xvfb-run -a node --test test/files-window.test.js

const require = createRequire(import.meta.url);
const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const noDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const sha = async (f) => createHash('sha256').update(await readFile(f)).digest('hex');

test('the window: choose two individual files, cloak, review, export, then add a third file from the review screen', { skip: noDisplay && 'no display (run under xvfb-run)', timeout: 180000 }, async () => {
  const { _electron: electron } = require('playwright-core');
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-files-win-'));
  const one = path.join(root, 'Client papers');
  const two = path.join(root, 'Other side');
  const three = path.join(root, 'Later');
  const matter = path.join(root, 'matter');
  const out = path.join(root, 'cloaked-1');
  const out2 = path.join(root, 'cloaked-2');
  for (const d of [one, two, three, matter, out, out2]) await mkdir(d);
  const f1 = path.join(one, 'Letter.txt');
  const f2 = path.join(two, 'Letter.txt');
  const f3 = path.join(three, 'Note.txt');
  await writeFile(f1, 'Letter to Encik Rahman bin Salleh about the deposit of RM 12,500.00 paid on 3 March 2023.\n');
  await writeFile(f2, 'Reply from Puan Tan Siew Lan: the deposit of RM 12,500.00 is acknowledged.\n');
  await writeFile(f3, 'Note: Puan Zainab binti Omar will witness the deposit of RM 12,500.00.\n');
  const before = { f1: await sha(f1), f2: await sha(f2), f3: await sha(f3) };
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [local, '--no-sandbox'],
    env: { ...process.env, CLOAK_TEST_PICKS: JSON.stringify([[f1, f2], matter, out, [f3], out2]), CLOAK_TEST_USER_DATA: path.join(root, 'userdata') },
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForSelector('#full-name');
    await page.fill('#full-name', 'Reviewer Example');
    await page.click('#save-name');
    await page.waitForSelector('#go-cloak');

    // The welcome screen keeps the big folder button and the quiet links and the drop hint.
    assert.match(await page.textContent('#go-files'), /Or choose individual files/);
    assert.match(await page.textContent('#drop-hint'), /Drop documents here/);
    assert.match(await page.textContent('#go-cloak'), /Cloak a whole matter/);
    await page.click('#go-files');
    await page.waitForSelector('#folder-path');
    assert.equal(await page.textContent('#folder-path'), '2 files');
    assert.equal(await page.locator('#chosen-files li').count(), 2);
    assert.equal(await page.locator('#pick-folder').count(), 1, 'the folder link is still there');
    assert.match(await page.textContent('#pick-files'), /choose different files/);
    assert.equal(await page.locator('#drop-hint').count(), 0, 'the drop hint is only on the welcome screen');

    await page.click('#understand');
    await page.click('#pick-matter');
    await page.waitForSelector('#m-create');
    await page.fill('#m-name', 'Made-up files matter');
    await page.fill('#m-pw', 'a long test password');
    await page.fill('#m-pw2', 'a long test password');
    await page.click('#m-create');
    await page.waitForSelector('#recovery-code');
    await page.check('#wrote');
    await page.click('#continue');
    await page.click('#more-people summary');
    await page.check('#test-matter');
    await page.click('#start');
    await page.waitForSelector('.tabs', { timeout: 120000 });

    // Two files with one name are told apart by their folder.
    await page.click('[data-tab="files"]');
    assert.equal(await page.locator('#panel tbody tr').count(), 2);
    const listed = await page.textContent('#panel tbody');
    assert.match(listed, /Client papers\/Letter\.txt/);
    assert.match(listed, /Other side\/Letter\.txt/);
    assert.match(await page.textContent('.pagehead, h1'), /./);

    // Review quickly, finish, export (the double check runs on export).
    const decideAll = async () => {
      await page.click('[data-tab="unsure"]');
      for (let n = await page.locator('[data-fine]').count(); n > 0; n = await page.locator('[data-fine]').count()) {
        await page.locator('[data-fine]').first().click();
        await page.waitForFunction(([q, b]) => document.querySelectorAll(q).length < b, ['[data-fine]', n], { timeout: 10000 });
      }
      await page.click('[data-tab="joined"]');
      for (let n = await page.locator('[data-same], [data-short-ok]').count(); n > 0; n = await page.locator('[data-same], [data-short-ok]').count()) {
        await page.locator('[data-same], [data-short-ok]').first().click();
        await page.waitForFunction(([q, b]) => document.querySelectorAll(q).length < b, ['[data-same], [data-short-ok]', n], { timeout: 10000 });
      }
    };
    await decideAll();
    await page.click('#finish');
    await page.waitForSelector('#run-check');
    await page.click('#run-check');
    await page.waitForSelector('#check-summary .chip.cloaked', { timeout: 60000 });
    await confirmAllInWindow(page);
    await page.click('#export');
    await page.waitForSelector('#exported');
    const first = (await readdir(out)).filter((n) => n.endsWith('.cloaked.txt') && !/context|chronology/.test(n)).sort();
    assert.equal(first.length, 2);
    const firstText = await Promise.all(first.map((n) => readFile(path.join(out, n), 'utf8')));
    for (const t of firstText) for (const real of ['Rahman', 'Siew Lan', '12,500.00']) assert.ok(!t.includes(real), `${real} is hidden`);
    const report1 = JSON.parse(await readFile(path.join(out, 'cloak-report.json'), 'utf8'));
    assert.equal(report1.source.kind, '2 individual files');

    // Add a document from the review screen: it cloaks again with the two files plus the new one.
    assert.match(await page.textContent('#add-document'), /Add a document/);
    await page.click('#add-document');
    await page.waitForSelector('.tabs', { timeout: 120000 });
    await page.waitForSelector('#add-document');
    await page.click('[data-tab="files"]');
    assert.equal(await page.locator('#panel tbody tr').count(), 3, 'the new file is in the list with the first two');
    assert.match(await page.textContent('#panel tbody'), /Note\.txt/);
    // The new file's name needs a decision; the review is open again.
    assert.equal(await page.locator('#finish').count(), 1);
    await decideAll();
    await page.click('#finish');
    await page.waitForSelector('#run-check');
    await page.click('#run-check');
    await page.waitForSelector('#check-summary .chip.cloaked', { timeout: 60000 });
    await confirmAllInWindow(page);
    await page.click('#export');
    await page.waitForSelector('#exported');
    assert.match(await page.textContent('#exported'), /4 cloaked copies written/);
    const second = (await readdir(out2)).filter((n) => n.endsWith('.cloaked.txt') && !/context|chronology/.test(n)).sort();
    assert.equal(second.length, 3);
    // The files that were there keep their numbers, and the same person keeps the same tag.
    for (const n of first) assert.ok(second.includes(n), `${n} keeps its number`);
    const newOne = second.find((n) => !first.includes(n));
    assert.ok(newOne);
    assert.ok(!(await readFile(path.join(out2, newOne), 'utf8')).includes('Zainab'));
    for (const n of first) assert.equal(await readFile(path.join(out2, n), 'utf8'), await readFile(path.join(out, n), 'utf8'), `${n} is the same text after adding a document`);

    // The documents are exactly as they were, and nothing was written beside them.
    assert.deepEqual({ f1: await sha(f1), f2: await sha(f2), f3: await sha(f3) }, before);
    assert.deepEqual(await readdir(one), ['Letter.txt']);
    assert.deepEqual(await readdir(two), ['Letter.txt']);
    assert.deepEqual(await readdir(three), ['Note.txt']);
    await assert.rejects(stat(path.join(root, 'Letter.txt')));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('the window: files or a folder dropped on the welcome screen and on "What Cloak does"', { skip: noDisplay && 'no display (run under xvfb-run)', timeout: 120000 }, async () => {
  const { _electron: electron } = require('playwright-core');
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-drop-win-'));
  const docs = path.join(root, 'documents');
  await mkdir(docs);
  const a = path.join(docs, 'One.txt');
  const b = path.join(docs, 'Two.txt');
  await writeFile(a, 'Made-up note about Encik Ali bin Abu.\n');
  await writeFile(b, 'Made-up note about Puan Mariam binti Hassan.\n');
  const app = await electron.launch({ executablePath: require('electron'), args: [local, '--no-sandbox'], env: { ...process.env, CLOAK_TEST_USER_DATA: path.join(root, 'userdata') } });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForSelector('#full-name');
    await page.fill('#full-name', 'Reviewer Example');
    await page.click('#save-name');
    await page.waitForSelector('#drop-hint');
    // A real drop of files from disk (the browser's drag-and-drop input, with real paths).
    const cdp = await page.context().newCDPSession(page);
    const drop = async (paths) => { for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 300, y: 300, data: { items: [], files: paths, dragOperationsMask: 1 } }); };
    // Files dropped on the welcome open the quick page, both of them.
    await drop([a, b]);
    await page.waitForSelector('#quick-page');
    assert.equal(await page.locator('.q-sheet').count(), 2);
    await page.click('#bar-home');
    // Without a protected store (Linux here) leaving deletes the key, and asks first. With one (Mac, Windows) it is kept.
    await page.waitForSelector('#yes, #drop-hint');
    if (await page.locator('#yes').count()) await page.click('#yes');
    await page.waitForSelector('#drop-hint');
    // A folder dropped is a matter. On "What Cloak does" files dropped replace it, and a folder replaces them.
    await drop([docs]);
    await page.waitForSelector('#folder-path');
    await drop([a, b]);
    await page.waitForSelector('#chosen-files li');
    assert.equal(await page.textContent('#folder-path'), '2 files');
    assert.equal(await page.locator('#chosen-files li').count(), 2);
    await drop([docs]);
    await page.waitForFunction((d) => document.getElementById('folder-path')?.textContent === d, docs);
    assert.equal(await page.locator('#chosen-files').count(), 0);
    // A folder together with files is refused with a plain message, and nothing changes.
    await drop([docs, a]);
    await page.waitForSelector('.msg.bad');
    assert.match(await page.textContent('.msg.bad'), /one folder, or some files, but not both/);
    assert.equal(await page.textContent('#folder-path'), docs);
    // The documents are as they were.
    assert.deepEqual((await readdir(docs)).sort(), ['One.txt', 'Two.txt']);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
