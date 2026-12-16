// The firm word list screen, in the real window, and its use by the next cloak run. Made-up words and documents only.
// On Linux this needs a display:  xvfb-run -a node --test test/firmlist-window.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const noDisplay = process.platform === 'linux' && !process.env.DISPLAY;

test('the window: add, import and remove firm words, then a cloak run hides them and lists them on the Confirm tab', { skip: noDisplay && 'no display (run under xvfb-run)', timeout: 180000 }, async () => {
  const { _electron: electron } = require('playwright-core');
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-firm-win-'));
  const docs = path.join(root, 'documents');
  const matter = path.join(root, 'matter');
  const userdata = path.join(root, 'userdata');
  for (const d of [docs, matter]) await mkdir(d);
  await writeFile(path.join(docs, 'Note.txt'), 'Ucop says Projek Belimbing is ready. Ask Didi too.\n');
  const list = path.join(root, 'words.txt');
  await writeFile(list, '# code names\nProjek Belimbing\nDidi\nUcop\n\n');
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [local, '--no-sandbox'],
    env: { ...process.env, CLOAK_TEST_PICKS: JSON.stringify([list, docs, matter]), CLOAK_TEST_USER_DATA: userdata },
  });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForSelector('#full-name');
    await page.fill('#full-name', 'Reviewer Example');
    await page.click('#save-name');
    await page.click('#go-firm');
    await page.waitForSelector('#firm-none');
    // Add one by typing and Enter, then import the rest from a .txt file.
    await page.fill('#firm-add', 'Ucop');
    await page.press('#firm-add', 'Enter');
    await page.waitForSelector('#firm-words');
    assert.equal(await page.locator('#firm-words li').count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'firm-add', 'the box keeps the focus for the next word');
    await page.click('#firm-import');
    await page.waitForFunction(() => document.querySelectorAll('#firm-words li').length === 3);
    assert.match(await page.textContent('.msg'), /Read 3 words from the file\. 2 new words were added/);
    // Remove one.
    await page.fill('#firm-add', 'Spare Word');
    await page.click('#firm-add-btn');
    await page.waitForFunction(() => document.querySelectorAll('#firm-words li').length === 4);
    await page.click('[data-firm-remove="Spare Word"]');
    await page.waitForFunction(() => document.querySelectorAll('#firm-words li').length === 3);
    assert.match(await page.textContent('#firm-file'), /firm-word-list\.json$/);
    // Where the list is plain text (no protected store, as under xvfb), the screen says so; encrypted, no word shows in the file.
    const raw = await readFile(path.join(userdata, 'firm-word-list.json'), 'utf8');
    if (JSON.parse(raw).encrypted) assert.ok(!raw.includes('Ucop'));
    else assert.match(await page.textContent('main'), /kept as plain text that only your login can read/);

    // The next cloak run uses it.
    await page.click('#firm-back');
    await page.click('#go-cloak');
    await page.click('#understand');
    await page.click('#pick-matter');
    await page.waitForSelector('#m-create');
    await page.fill('#m-name', 'Made-up firm list matter');
    await page.fill('#m-pw', 'a long test password');
    await page.fill('#m-pw2', 'a long test password');
    await page.click('#m-create');
    await page.waitForSelector('#recovery-code');
    await page.check('#wrote');
    await page.click('#continue');
    // "Hide anything unusual" is next to the level, off unless ticked, and says what it costs.
    assert.equal(await page.isChecked('#opt-unusual'), false);
    assert.match(await page.textContent('#unusual-why'), /review takes longer/);
    await page.click('#more-people summary');
    await page.check('#test-matter');
    await page.click('#start');
    await page.waitForSelector('.tabs', { timeout: 120000 });
    await page.click('[data-tab="confirm"]');
    await page.waitForSelector('#cg-firm');
    const firm = await page.textContent('#cg-firm');
    for (const w of ['Ucop', 'Projek Belimbing', 'Didi']) assert.ok(firm.includes(w), `${w} is listed under the firm word list`);
    const log = await readFile(path.join(matter, 'log.jsonl'), 'utf8');
    for (const w of ['Ucop', 'Belimbing', 'Didi']) assert.ok(!log.includes(w), `${w} is not in the log`);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
