import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { claudeConfigPath, connect, connectionStatus, connectorEntry, disconnect, ENTRY_NAME } from '../claude-config.js';

// "Connect Claude Desktop": the settings file is a made-up one in a temporary folder.

const entry = connectorEntry({ execPath: '/Applications/Cloak.app/Contents/MacOS/Cloak', entryPath: '/Applications/Cloak.app/Contents/Resources/app/connector-main.js', dataDir: '/Users/made-up/Library/Application Support/Cloak' });
const OTHER = { command: 'npx', args: ['-y', 'some-other-server'], env: { TOKEN: 'made-up' } };

async function place(text) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cloak-claude-config-'));
  const file = path.join(dir, 'Claude', 'claude_desktop_config.json');
  if (text !== undefined) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); }
  return { dir, file };
}
const backups = async (file) => (await readdir(path.dirname(file))).filter((f) => f.includes('.cloak-backup-'));

test('where Claude Desktop keeps its settings, and the entry Cloak writes', () => {
  assert.equal(claudeConfigPath({ platform: 'darwin', home: '/Users/made-up' }), '/Users/made-up/Library/Application Support/Claude/claude_desktop_config.json');
  assert.equal(claudeConfigPath({ platform: 'win32', env: { APPDATA: 'C:\\Users\\made-up\\AppData\\Roaming' } }), 'C:\\Users\\made-up\\AppData\\Roaming\\Claude\\claude_desktop_config.json');
  assert.equal(claudeConfigPath({ platform: 'win32', env: {} }), null);
  assert.equal(claudeConfigPath({ platform: 'linux', env: { HOME: '/home/x' } }), null, 'no Claude Desktop for Linux');
  assert.deepEqual(entry, { command: '/Applications/Cloak.app/Contents/MacOS/Cloak', args: ['/Applications/Cloak.app/Contents/Resources/app/connector-main.js'], env: { ELECTRON_RUN_AS_NODE: '1', CLOAK_DATA_DIR: '/Users/made-up/Library/Application Support/Cloak' } });
});

test('no settings file yet: the status shows the entry; Connect creates the file; nothing to back up', async () => {
  const { file } = await place();
  const s = await connectionStatus({ file, entry });
  assert.equal(s.exists, false);
  assert.equal(s.connected, false);
  assert.deepEqual(JSON.parse(s.entryText), { mcpServers: { cloak: entry } });
  assert.equal(existsSync(file), false, 'looking changes nothing');
  const r = await connect({ file, entry, version: s.version });
  assert.equal(r.backup, null);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { mcpServers: { cloak: entry } });
  const after = await connectionStatus({ file, entry });
  assert.equal(after.connected, true);
  assert.equal(after.upToDate, true);
});

test('an existing file: other servers and settings are kept, the old file is backed up first, Disconnect takes out only Cloak', async () => {
  const before = `${JSON.stringify({ globalShortcut: 'Ctrl+Space', mcpServers: { other: OTHER } }, null, 4)}\n`;
  const { file } = await place(before);
  const s = await connectionStatus({ file, entry });
  assert.equal(s.otherServers, 1);
  const r = await connect({ file, entry, version: s.version });
  assert.equal(await readFile(r.backup, 'utf8'), before, 'the backup is the old file, byte for byte');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { globalShortcut: 'Ctrl+Space', mcpServers: { other: OTHER, cloak: entry } });

  // Connecting again (a newer copy of Cloak, say) replaces only Cloak's entry.
  const moved = { ...entry, command: '/Applications/Cloak 2.app/Contents/MacOS/Cloak' };
  const stale = await connectionStatus({ file, entry: moved });
  assert.equal(stale.connected, true);
  assert.equal(stale.upToDate, false);
  await connect({ file, entry: moved, version: stale.version });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).mcpServers, { other: OTHER, cloak: moved });

  const d = await disconnect({ file, version: (await connectionStatus({ file, entry })).version });
  assert.equal(d.removed, true);
  assert.ok(d.backup && existsSync(d.backup));
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { globalShortcut: 'Ctrl+Space', mcpServers: { other: OTHER } });
  assert.equal((await backups(file)).length, 3, 'one backup for each change');
  // Disconnecting when Cloak is not in the file changes nothing.
  const again = await disconnect({ file });
  assert.equal(again.removed, false);
  assert.equal((await backups(file)).length, 3);
});

test('a settings file that is not valid JSON, or not settings, is never changed', async () => {
  for (const bad of ['{ "mcpServers": { "other": ', '[1, 2]', '"text"', '{ "mcpServers": [] }', '{ "mcpServers": "x" }']) {
    const { file } = await place(bad);
    const s = await connectionStatus({ file, entry });
    assert.ok(s.problem, bad);
    assert.match(s.problem, /Cloak has not changed it/);
    await assert.rejects(connect({ file, entry, version: s.version }), /has not changed it/);
    await assert.rejects(disconnect({ file, version: s.version }), /has not changed it/);
    assert.equal(await readFile(file, 'utf8'), bad, 'the file is exactly as it was');
    assert.deepEqual(await backups(file), [], 'and nothing was written beside it');
  }
});

test('an empty file, and one saved with a byte-order mark, are read', async () => {
  let { file } = await place('');
  await connect({ file, entry });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { mcpServers: { cloak: entry } });
  ({ file } = await place(`\uFEFF${JSON.stringify({ mcpServers: { other: OTHER } })}`));
  await connect({ file, entry });
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8')).mcpServers), ['other', ENTRY_NAME]);
});

test('a file changed after the screen was drawn is not overwritten; a link is not followed', async () => {
  const { file, dir } = await place(JSON.stringify({ mcpServers: {} }));
  const s = await connectionStatus({ file, entry });
  await writeFile(file, JSON.stringify({ mcpServers: { other: OTHER } }));
  await assert.rejects(connect({ file, entry, version: s.version }), (e) => e.code === 'CHANGED');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { mcpServers: { other: OTHER } });

  const real = path.join(dir, 'elsewhere.json');
  await writeFile(real, '{}');
  const linked = path.join(dir, 'linked', 'claude_desktop_config.json');
  await mkdir(path.dirname(linked));
  await symlink(real, linked);
  await assert.rejects(connect({ file: linked, entry }), /link/);
  assert.equal(await readFile(real, 'utf8'), '{}');
});
