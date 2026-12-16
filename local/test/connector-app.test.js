import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The "Claude Desktop" screen in the real window: what will be written is shown first, nothing is written until
// the person says yes, other connectors are kept, the old file is backed up, and Disconnect takes out only Cloak.
// The settings file is a made-up one. On Linux this needs a display: xvfb-run -a npm test

const require = createRequire(import.meta.url);
const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const noDisplay = process.platform === 'linux' && !process.env.DISPLAY;
const OTHER = { command: 'npx', args: ['-y', 'some-other-server'] };

test('the Claude Desktop screen: shown first, written only on yes, merged, backed up, disconnected', { skip: noDisplay && 'no display (run under xvfb-run)', timeout: 120000 }, async () => {
  const { _electron: electron } = require('playwright-core');
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-app-claude-'));
  const userData = path.join(root, 'userdata');
  const config = path.join(root, 'Claude', 'claude_desktop_config.json');
  await mkdir(userData, { recursive: true });
  await mkdir(path.dirname(config), { recursive: true });
  await writeFile(path.join(userData, 'profile.json'), JSON.stringify({ fullName: 'Reviewer Example' }));
  const before = JSON.stringify({ mcpServers: { other: OTHER } }, null, 2);
  await writeFile(config, before);
  const app = await electron.launch({ executablePath: require('electron'), args: [local, '--no-sandbox'], env: { ...process.env, CLOAK_TEST_USER_DATA: userData, CLOAK_TEST_CLAUDE_CONFIG: config } });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForSelector('#go-claude');
    await page.click('#go-claude');
    await page.waitForSelector('#claude-entry');
    assert.match(await page.textContent('#claude-status'), /Not connected/);
    const shown = JSON.parse(await page.textContent('#claude-entry'));
    assert.deepEqual(Object.keys(shown.mcpServers), ['cloak']);
    assert.deepEqual(shown.mcpServers.cloak.args, [path.join(local, 'connector-main.js')]);
    assert.equal(shown.mcpServers.cloak.env.ELECTRON_RUN_AS_NODE, '1');
    assert.equal(shown.mcpServers.cloak.env.CLOAK_DATA_DIR, userData);
    assert.match(await page.textContent('#claude-sees'), /Never the matter key/);
    assert.match(await page.textContent('#claude-sees'), /evaluation copy/);
    assert.ok(await page.isVisible('#claude-none'));

    // Cancel writes nothing.
    await page.click('#claude-connect');
    await page.click('.overlay #no');
    assert.equal(await readFile(config, 'utf8'), before);
    // Yes writes the entry next to the other one, after a backup.
    await page.click('#claude-connect');
    await page.click('.overlay #yes');
    await page.waitForSelector('.msg.ok');
    assert.match(await page.textContent('.msg.ok'), /Connected/);
    const after = JSON.parse(await readFile(config, 'utf8'));
    assert.deepEqual(after.mcpServers.other, OTHER);
    assert.deepEqual(after.mcpServers.cloak, shown.mcpServers.cloak);
    const copies = (await readdir(path.dirname(config))).filter((f) => f.includes('.cloak-backup-'));
    assert.equal(copies.length, 1);
    assert.equal(await readFile(path.join(path.dirname(config), copies[0]), 'utf8'), before);
    assert.match(await page.textContent('#claude-status'), /Connected/);

    await page.click('#claude-disconnect');
    await page.click('.overlay #yes');
    await page.waitForSelector('.msg.ok');
    assert.match(await page.textContent('.msg.ok'), /Disconnected/);
    assert.deepEqual(JSON.parse(await readFile(config, 'utf8')), { mcpServers: { other: OTHER } });

    // A settings file Cloak cannot read is left alone, and there is no Connect button.
    await writeFile(config, '{ "mcpServers": ');
    await page.click('#claude-back');
    await page.click('#go-claude');
    await page.waitForSelector('#claude-problem');
    assert.match(await page.textContent('#claude-problem'), /not valid JSON/);
    assert.equal(await page.locator('#claude-connect').count(), 0);
    assert.equal(await readFile(config, 'utf8'), '{ "mcpServers": ');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
