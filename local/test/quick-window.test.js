import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Quick mode in the real window, as a person would use it. Everything is made up.
const require = createRequire(import.meta.url);
const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const noDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const LETTER = 'Dear Encik Ahmad Faizal bin Rosli,\n\nWe act for Puan Siti Nurhaliza binti Kamal (NRIC 850412-10-5566). You owe our client RM12,500.00 under the Tenancy Agreement. Grace told us that Wei Ling has the keys. Ask ucop to call 012-345 6789.\n\nYours faithfully,\nTan Lee & Partners\n';

test('Quick mode: paste, click, copy, and the names come back', { skip: noDisplay && 'no display (run under xvfb-run)', timeout: 150000 }, async () => {
  const { _electron: electron } = require('playwright-core');
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-quick-win-'));
  const file = path.join(root, 'letter.txt');
  await writeFile(file, LETTER);
  const launch = (picks = [root, [file]]) => electron.launch({ executablePath: require('electron'), args: [local, '--no-sandbox'], env: { ...process.env, CLOAK_TEST_PICKS: JSON.stringify(picks), CLOAK_TEST_USER_DATA: path.join(root, 'userdata') } });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.fill('#full-name', 'Reviewer Example');
    await page.click('#save-name');
    await page.click('#go-quick');
    assert.equal(await page.isDisabled('#q-go'), true);
    await page.fill('#q-text', LETTER);
    await page.click('#q-go');
    await page.waitForSelector('#quick-page');
    const hidden = async () => Number(await page.textContent('#q-hidden'));
    const before = await hidden();
    const bars = await page.locator('.q-text .qbar').allTextContents();
    for (const real of ['Ahmad Faizal bin Rosli', 'Siti Nurhaliza binti Kamal', '850412-10-5566', 'RM12,500.00', 'Grace', 'Wei Ling', '012-345 6789']) assert.ok(bars.includes(real), `${real} is under a bar`);
    assert.match(await page.textContent('.actionbar'), /Cloak can miss a name/);

    // A click on a word hides it, Undo shows it, and a click on a bar shows what is under it.
    await page.click('.q-text .w:text-is("ucop")');
    await page.waitForSelector('#q-undo');
    assert.equal(await hidden(), before + 1);
    await page.click('#q-undo');
    await page.waitForSelector('.q-text .w:text-is("ucop")');
    assert.equal(await hidden(), before);
    await page.click('.q-text .qbar:text-is("Grace")');
    await page.waitForSelector('.q-text .w.shown:text-is("Grace")');
    await page.click('#q-undo');
    await page.waitForSelector('.q-text .qbar:text-is("Grace")');
    // Typing works without a mouse, and says so when there is nothing to hide.
    await page.fill('#q-type', 'Nobody');
    await page.press('#q-type', 'Enter');
    await page.waitForSelector('#q-status .bad');
    await page.fill('#q-type', 'ucop');
    await page.press('#q-type', 'Enter');
    await page.waitForSelector('.q-text .qbar:text-is("ucop")');

    // No licence: nothing leaves until the person says it is a made-up document.
    await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
    await page.click('#q-copy');
    await page.waitForSelector('#q-test-row.needed');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'before');
    await page.check('#q-test');
    await page.click('#q-save');
    await page.waitForFunction(() => /Saved/.test(document.getElementById('q-status').textContent));
    await page.click('#q-copy');
    await page.waitForSelector('#q-copied');
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.match(copied, /\{\{PERSON_1\}\}/);
    for (const text of [copied, await readFile(path.join(root, 'cloaked.txt'), 'utf8')]) assert.ok(!/Ahmad|Siti|850412|12,500|Grace|Wei Ling|ucop|Tan Lee/.test(text));

    // The answer: the names come back.
    await page.fill('#q-answer', copied);
    await page.click('#q-restore');
    await page.waitForSelector('#q-restored');
    const back = await page.textContent('#q-restored');
    assert.match(back, /Ahmad Faizal bin Rosli[^]*Siti Nurhaliza binti Kamal[^]*RM12,500\.00[^]*ucop/);

    // Back Home, then a file instead of pasting.
    await page.click('#q-done');
    await page.waitForSelector('#yes, #go-quick');
    if (await page.locator('#yes').count()) {
      // No protected store on this computer: leaving deletes the key, and nothing is listed afterwards.
      await page.click('#yes');
      await page.click('#go-quick');
      await page.waitForSelector('#q-text');
      assert.equal(await page.locator('#q-docs').count(), 0);
    } else {
      // The key is kept by the system's store: close Cloak, open it again, and the names still come back.
      await app.close();
      app = await launch([[file]]);
      page = await app.firstWindow();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.click('#go-quick');
      await page.click('[data-q-answer]');
      await page.fill('#q-answer', copied);
      await page.click('#q-restore');
      await page.waitForSelector('#q-restored');
      assert.match(await page.textContent('#q-restored'), /Ahmad Faizal bin Rosli[^]*Siti Nurhaliza binti Kamal/);
      await page.click('#q-done');
      await page.click('#go-quick');
      await page.click('[data-q-remove]');
      await page.click('#yes');
      await page.waitForFunction(() => document.getElementById('quick-start') && !document.getElementById('q-docs'));
    }
    await page.click('#q-files');
    await page.waitForSelector('#quick-page');
    assert.equal(await readFile(file, 'utf8'), LETTER);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
