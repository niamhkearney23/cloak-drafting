import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMatter } from '../matter.js';
import { issueLicence, checkLicence } from '../licence.js';
import { connectorMatterId, readRecords, recordExport, recordFile, forgetExport } from '../connector-record.js';
import { createConnector, createServer, FOLDER_LIMIT, PROTOCOL_VERSIONS } from '../connector.js';
import { finishReview } from './helpers.js';
import { ENTRY, local, startConnector } from './connector-client.js';

// The local connector (feature 6). Every document, name, number and firm here is made up for the test.

const FAST = { N: 2 ** 12, r: 8, p: 1 };
const DOCS = {
  '01 Letter of demand.txt': 'Dear Encik Hashim bin Daud,\nWe act for Seri Kembara Logistics Sdn Bhd. Your NRIC 850101-14-5123 appears on the agreement dated 3 March 2023.\nCall Puan Rosnah binti Ismail on 012-345 6789.',
  '02 Note of meeting.txt': 'Meeting with Hashim bin Daud and Rosnah binti Ismail at the office of Seri Kembara Logistics Sdn Bhd. Hashim agreed to pay within 14 days.',
};
// Real values that must never come out of the connector.
const REAL = ['Hashim', 'Daud', 'Seri Kembara', 'Kembara', 'Rosnah', 'Ismail', '850101-14-5123', '012-345 6789'];
const MATTER_NAME = 'Kembara v Hashim (made up)';

async function exportedMatter({ testMatter = true, licence, review = true } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cloak-connector-'));
  const docs = path.join(root, 'documents');
  const dataDir = path.join(root, 'cloak-data');
  const out = path.join(root, 'Kembara export'); // a folder name with a client's name in it, as happens
  await mkdir(docs, { recursive: true });
  for (const [name, text] of Object.entries(DOCS)) await writeFile(path.join(docs, name), text);
  const { session } = await createMatter({ testMatter, name: MATTER_NAME, dir: path.join(root, 'matter'), password: 'a long test password', user: 'Reviewer Example (rex)', kdf: FAST });
  await session.cloakFolder({ folder: docs });
  let result = null;
  if (review) {
    await finishReview(session);
    if (licence) session.licence = licence;
    result = await session.export({ outDir: out });
    await recordExport(dataDir, result.connector);
  }
  return { root, docs, dataDir, out, session, result, id: result?.connector.id };
}

/** Every real value, the matter key's values, paths and the matter name: none may appear in anything the connector says. */
function assertNothingReal(text, ctx) {
  for (const v of REAL) assert.ok(!text.includes(v), `"${v}" came out of the connector`);
  // Whole values only: a tag's parts can be ordinary words (the detector took "Call" as a first name here).
  for (const e of ctx.session.matter.cloak.entries) if (!e.token.includes('.')) assert.ok(!text.toLowerCase().includes(e.value.toLowerCase()), `the key's value for ${e.token} came out of the connector`);
  for (const p of [ctx.root, ctx.out, ctx.docs, ctx.dataDir, path.basename(ctx.root), 'Kembara export']) assert.ok(!text.includes(p), `a folder path came out of the connector: ${p}`);
  assert.ok(!text.includes(MATTER_NAME) && !text.includes('matter.cloakkey'), 'the matter name or key file came out');
  assert.ok(!text.includes(ctx.session.matterId), 'the matter\'s own ID came out');
}

test('the exported record holds fingerprints, the sign-off and the double check, and no real value', async () => {
  const ctx = await exportedMatter();
  const rec = ctx.result.connector;
  assert.equal(rec.id, connectorMatterId(ctx.session.matterId));
  assert.match(rec.id, /^matter-[0-9a-f]{12}$/);
  assert.equal(rec.reviewed.by, 'Reviewer Example (rex)');
  assert.equal(rec.double_checked.passed, true);
  assert.equal(rec.test_matter, true);
  assert.equal(rec.marker.name, 'REVIEWED-AND-DOUBLE-CHECKED.txt');
  assert.deepEqual(rec.files.map((f) => f.name).sort(), ctx.result.written.slice().sort());
  // The one thing it holds that a person typed: the export folder's own location (here with a client's name in it), so the
  // connector can find the copies. It stays in Cloak's data folder on this computer and is never given to Claude.
  const saved = (await readFile(recordFile(ctx.dataDir), 'utf8')).split(JSON.stringify(rec.folder).slice(1, -1)).join('(folder)');
  for (const v of REAL) assert.ok(!saved.includes(v), `the record holds "${v}"`);
  assert.ok(!saved.includes(MATTER_NAME));
  await ctx.session.close();
});

test('over a pipe: initialize, tools/list, ping, and the four tools, with nothing but JSON on standard output', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  const c = startConnector({ dataDir: ctx.dataDir });
  try {
    const init = await c.initialize('2025-06-18');
    assert.equal(init.result.protocolVersion, '2025-06-18', 'the client\'s version is used when supported');
    assert.equal(init.result.serverInfo.name, 'cloak');
    assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
    const other = await c.request('initialize', { protocolVersion: '1999-01-01', capabilities: {} });
    assert.equal(other.result.protocolVersion, PROTOCOL_VERSIONS.at(-1), 'an unknown version gets the newest this server speaks');
    assert.deepEqual((await c.request('ping')).result, {});
    const tools = (await c.request('tools/list')).result.tools;
    assert.deepEqual(tools.map((t) => t.name), ['list_matters', 'list_matter_files', 'get_cloaked_file', 'get_cloaked_folder']);
    for (const t of tools) assert.equal(t.inputSchema.type, 'object');
    assert.equal((await c.request('resources/list')).error.code, -32601);
    assert.equal((await c.request('tools/call', { name: 'restore_draft', arguments: {} })).error.code, -32602, 'there is no restore tool');

    const matters = await c.call('list_matters');
    assert.equal(matters.isError, false);
    assert.match(matters.text, new RegExp(`${ctx.id}: ${ctx.result.written.length} files, exported .*, made-up test documents`));

    const files = await c.call('list_matter_files', { matter: ctx.id });
    assert.equal(files.isError, false);
    for (const name of ctx.result.written) assert.match(files.text, new RegExp(name.replace(/\./g, '\\.')));
    // The matter can be left out when there is only one.
    assert.equal((await c.call('list_matter_files')).text, files.text);

    const outputs = [matters.text, files.text];
    for (const name of ctx.result.written) {
      const r = await c.call('get_cloaked_file', { matter: ctx.id, file: name });
      assert.equal(r.isError, false, r.text);
      const onDisk = await readFile(path.join(ctx.out, name), 'utf8');
      assert.ok(r.text.endsWith(onDisk), 'the file is returned exactly as exported');
      assert.match(r.text, /\{\{PERSON_\d+/);
      outputs.push(r.text);
    }
    const folder = await c.call('get_cloaked_folder', { matter: ctx.id });
    assert.equal(folder.isError, false);
    for (const name of ctx.result.written) assert.ok(folder.text.includes(`===== ${name} =====\n${await readFile(path.join(ctx.out, name), 'utf8')}`));
    assert.ok(!folder.text.includes('REVIEWED-AND-DOUBLE-CHECKED'), 'the marker is checked, not served');
    outputs.push(folder.text);

    // A notification gets no answer; a broken line gets a parse error; the next request still works.
    c.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } });
    c.send('{not json');
    assert.deepEqual((await c.request('ping')).result, {});
    const lines = c.raw.map((l) => JSON.parse(l));
    assert.ok(lines.some((m) => m.id === null && m.error?.code === -32700));
    assert.ok(!lines.some((m) => m.id === 99 || (m.id === undefined)), 'a notification is never answered');

    assertNothingReal(c.raw.join('\n'), ctx);
  } finally {
    assert.equal(await c.close(), 0, c.stderr());
  }
  await ctx.session.close();
});

test('unreviewed: nothing is served until a person has finished the review and the copies are exported', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter({ review: false });
  // Export before the review is finished is refused, so nothing is ever recorded.
  await assert.rejects(ctx.session.export({ outDir: ctx.out }), /review is finished/);
  assert.equal(existsSync(recordFile(ctx.dataDir)), false);
  // Copies written some other way (here, by hand) are not on any record.
  await mkdir(ctx.out, { recursive: true });
  await writeFile(path.join(ctx.out, '001-txt.cloaked.txt'), ctx.session.run.files[0].cloaked);
  const c = startConnector({ dataDir: ctx.dataDir });
  try {
    await c.initialize();
    const m = await c.call('list_matters');
    assert.equal(m.isError, false);
    assert.match(m.text, /No matter has been exported/);
    for (const [tool, args] of [['list_matter_files', {}], ['get_cloaked_file', { file: '001-txt.cloaked.txt' }], ['get_cloaked_folder', {}]]) {
      const r = await c.call(tool, args);
      assert.equal(r.isError, true, tool);
      assert.match(r.text, /No matter has been exported/);
    }
  } finally { await c.close(); }
  await ctx.session.close();
});

test('a file added to the export folder afterwards, or not on the record, is refused', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  await writeFile(path.join(ctx.out, '009-txt.cloaked.txt'), 'Hashim bin Daud: not reviewed.');
  await writeFile(path.join(ctx.out, 'notes.txt'), 'Hashim bin Daud');
  const c = startConnector({ dataDir: ctx.dataDir });
  try {
    await c.initialize();
    const files = await c.call('list_matter_files', { matter: ctx.id });
    assert.ok(!files.text.includes('009-txt') && !files.text.includes('notes.txt'), 'only exported files are listed');
    for (const file of ['009-txt.cloaked.txt', 'notes.txt', 'cloak-report.json']) {
      const r = await c.call('get_cloaked_file', { matter: ctx.id, file });
      assert.equal(r.isError, true);
      assert.match(r.text, /is not one of the files Cloak exported .* after review and double check/);
    }
    const folder = await c.call('get_cloaked_folder', { matter: ctx.id });
    assert.equal(folder.isError, false);
    assert.ok(!folder.text.includes('not reviewed'));
    assertNothingReal(c.raw.join('\n'), ctx);
  } finally { await c.close(); }
  await ctx.session.close();
});

test('not double-checked, or no sign-off on the record: refused', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  const file = recordFile(ctx.dataDir);
  const original = JSON.parse(await readFile(file, 'utf8'));
  const variants = [
    [(r) => { r.double_checked.passed = false; }, /no record that it passed the double check/],
    [(r) => { delete r.double_checked; }, /no record that it passed the double check/],
    [(r) => { delete r.reviewed; }, /no record that a person reviewed it/],
    [(r) => { r.double_checked.when = '2000-01-01T00:00:00.000Z'; }, /double check is older than its review sign-off/],
  ];
  for (const [change, why] of variants) {
    const copy = structuredClone(original);
    change(copy.matters[ctx.id]);
    await writeFile(file, JSON.stringify(copy));
    const conn = createConnector({ dataDir: ctx.dataDir, licenceFiles: [] });
    for (const [tool, args] of [['list_matter_files', {}], ['get_cloaked_file', { file: ctx.result.written[0] }], ['get_cloaked_folder', {}]]) {
      const r = await conn.callTool(tool, args);
      assert.equal(r.isError, true, tool);
      assert.match(r.content[0].text, why);
      assertNothingReal(r.content[0].text, ctx);
      assert.ok(!r.content[0].text.includes('{{'), 'no file text in a refusal');
    }
    assert.match((await conn.callTool('list_matters')).content[0].text, /cannot be read now/);
  }
  // A damaged record file serves nothing.
  await writeFile(file, '{ this is not json');
  assert.match((await createConnector({ dataDir: ctx.dataDir, licenceFiles: [] }).callTool('list_matters')).content[0].text, /No matter has been exported/);
  await ctx.session.close();
});

test('changed since export: an edited file, a same-length edit, a removed marker or a replaced folder are refused', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  const [first, second] = ctx.result.written;
  const conn = () => createConnector({ dataDir: ctx.dataDir, licenceFiles: [] });
  const text = (r) => r.content[0].text;

  // Someone types a real name back into an exported copy.
  await appendFile(path.join(ctx.out, first), '\nSigned: Hashim bin Daud');
  let r = await conn().callTool('get_cloaked_file', { file: first });
  assert.equal(r.isError, true);
  assert.match(text(r), /has been changed since Cloak exported it/);
  r = await conn().callTool('get_cloaked_folder', {});
  assert.equal(r.isError, true, 'the whole folder is refused');
  assert.match(text(r), /Nothing was returned/);
  assert.ok(!text(r).includes('{{'));
  r = await conn().callTool('list_matter_files', {});
  assert.match(text(r), new RegExp(`${first.replace(/\./g, '\\.')}: cannot be read`));
  assert.equal((await conn().callTool('get_cloaked_file', { file: second })).isError, false, 'an unchanged file can still be read');
  for (const x of [text(r)]) assertNothingReal(x, ctx);

  // Same length, different text: the fingerprint catches it.
  const body = await readFile(path.join(ctx.out, second), 'utf8');
  await writeFile(path.join(ctx.out, second), body.slice(0, -1) + (body.endsWith('X') ? 'Y' : 'X'));
  assert.match(text(await conn().callTool('get_cloaked_file', { file: second })), /has been changed since Cloak exported it/);

  // The marker file is part of the export: without it the matter is refused.
  await rm(path.join(ctx.out, 'REVIEWED-AND-DOUBLE-CHECKED.txt'));
  r = await conn().callTool('list_matter_files', {});
  assert.equal(r.isError, true);
  assert.match(text(r), /is missing or has been changed/);

  // The export folder moved away and something else put in its place.
  await rename(ctx.out, `${ctx.out}-moved`);
  r = await conn().callTool('get_cloaked_folder', {});
  assert.match(text(r), /no longer there/);
  await symlink(`${ctx.out}-moved`, ctx.out, 'dir');
  r = await conn().callTool('get_cloaked_folder', {});
  assert.equal(r.isError, true);
  assert.match(text(r), /replaced by a link/);
  assertNothingReal(text(r), ctx);
  await ctx.session.close();
});

test('paths: traversal, absolute names and links out of the export folder are refused', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  const c = startConnector({ dataDir: ctx.dataDir });
  try {
    await c.initialize();
    for (const file of ['../matter/matter.cloakkey', '..\\matter\\matter.cloakkey', path.join(ctx.root, 'matter', 'matter.cloakkey'), '/etc/passwd', `../documents/01 Letter of demand.txt`, `./${ctx.result.written[0]}`, `${ctx.result.written[0]}/..`, '', 'REVIEWED-AND-DOUBLE-CHECKED.txt']) {
      const r = await c.call('get_cloaked_file', { matter: ctx.id, file });
      assert.equal(r.isError, true, file);
      assert.ok(!r.text.includes('Hashim') && !r.text.includes('{{'), file);
    }
    for (const matter of ['../matter', ctx.session.matterId, 'matter-000000000000', 42]) {
      const r = await c.call('list_matter_files', { matter });
      assert.equal(r.isError, true);
    }
    assertNothingReal(c.raw.join('\n'), ctx);
  } finally { await c.close(); }

  // An exported file replaced by a link to a file with the very same text elsewhere: still refused.
  const name = ctx.result.written[0];
  const elsewhere = path.join(ctx.root, 'elsewhere.txt');
  await writeFile(elsewhere, await readFile(path.join(ctx.out, name)));
  await rm(path.join(ctx.out, name));
  await symlink(elsewhere, path.join(ctx.out, name));
  const r = await createConnector({ dataDir: ctx.dataDir, licenceFiles: [] }).callTool('get_cloaked_file', { file: name });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /replaced by a link/);

  // A record that names a file outside the folder is treated as damaged, and nothing is read.
  const file = recordFile(ctx.dataDir);
  const rec = JSON.parse(await readFile(file, 'utf8'));
  rec.matters[ctx.id].files.push({ name: '../matter/matter.cloakkey', bytes: 1, sha256: '0'.repeat(64) });
  await writeFile(file, JSON.stringify(rec));
  const d = await createConnector({ dataDir: ctx.dataDir, licenceFiles: [] }).callTool('get_cloaked_file', { file: '../matter/matter.cloakkey' });
  assert.equal(d.isError, true);
  assert.match(d.content[0].text, /export record is damaged/);
  await ctx.session.close();
});

test('the licence: an evaluation copy serves test matters only, exactly as it exports them', { timeout: 60000 }, async () => {
  const vendor = generateKeyPairSync('ed25519');
  const text = issueLicence({ privateKey: vendor.privateKey, firm: 'Made-up Advocates & Solicitors', seats: 3, issued: '2026-01-01', expires: '2099-12-31', id: 'CL-TEST-CONN' });
  const licence = checkLicence(text, { publicKey: vendor.publicKey });
  // A real (not test) matter, exported while the firm's licence was running.
  const ctx = await exportedMatter({ testMatter: false, licence });
  assert.equal(ctx.result.connector.test_matter, false);

  // Started by Claude Desktop with no licence on this computer: an evaluation copy. Refused.
  const c = startConnector({ dataDir: ctx.dataDir });
  try {
    await c.initialize();
    for (const [tool, args] of [['list_matter_files', {}], ['get_cloaked_file', { file: ctx.result.written[0] }], ['get_cloaked_folder', {}]]) {
      const r = await c.call(tool, args);
      assert.equal(r.isError, true);
      assert.match(r.text, /evaluation copy/);
    }
    assertNothingReal(c.raw.join('\n'), ctx);
  } finally { await c.close(); }

  // With the firm's licence in Cloak's data folder (checked with the vendor's key): served.
  await writeFile(path.join(ctx.dataDir, 'licence.txt'), text);
  const licensed = createConnector({ dataDir: ctx.dataDir, publicKey: vendor.publicKey });
  assert.equal((await licensed.callTool('get_cloaked_folder', {})).isError, false);
  // Once the licence has ended, refused again.
  const later = createConnector({ dataDir: ctx.dataDir, publicKey: vendor.publicKey, today: () => new Date(2100, 0, 2) });
  assert.match((await later.callTool('get_cloaked_folder', {})).content[0].text, /evaluation copy/);
  // A licence signed with another key does not count (the shipped connector only ever uses the built-in key).
  assert.equal((await createConnector({ dataDir: ctx.dataDir }).callTool('get_cloaked_folder', {})).isError, true);
  await ctx.session.close();
});

test('several matters: the matter must be named; the newest export of a matter replaces the older; "stop sharing" forgets it', { timeout: 60000 }, async () => {
  const a = await exportedMatter();
  const b = await exportedMatter();
  await recordExport(a.dataDir, b.result.connector);
  const conn = createConnector({ dataDir: a.dataDir, licenceFiles: [] });
  const r = await conn.callTool('list_matter_files', {});
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /2 matters have been exported\. Say which one/);
  assert.equal((await conn.callTool('list_matter_files', { matter: b.id })).isError, false);
  // Export matter A again to a new folder: only the new folder is served.
  const out2 = path.join(a.root, 'second export');
  const again = await a.session.export({ outDir: out2 });
  await recordExport(a.dataDir, again.connector);
  assert.equal((await readRecords(a.dataDir)).matters[a.id].folder, await import('node:fs/promises').then((f) => f.realpath(out2)));
  assert.equal(Object.keys((await readRecords(a.dataDir)).matters).length, 2);
  assert.equal(await forgetExport(a.dataDir, a.id), true);
  assert.match((await conn.callTool('list_matter_files', { matter: a.id })).content[0].text, /There is no exported matter with the ID/);
  await a.session.close();
  await b.session.close();
});

test('get_cloaked_folder names the files that do not fit in one answer instead of cutting them', async () => {
  const ctx = await exportedMatter();
  const file = recordFile(ctx.dataDir);
  const rec = JSON.parse(await readFile(file, 'utf8'));
  // A made-up long file, recorded as if exported.
  const { sha256 } = await import('../connector-record.js');
  const long = `{{PERSON_1}} ${'x'.repeat(FOLDER_LIMIT)}`;
  await writeFile(path.join(ctx.out, '099-txt.cloaked.txt'), long);
  rec.matters[ctx.id].files.push({ name: '099-txt.cloaked.txt', bytes: Buffer.byteLength(long), sha256: sha256(Buffer.from(long)) });
  await writeFile(file, JSON.stringify(rec));
  const r = await createConnector({ dataDir: ctx.dataDir, licenceFiles: [] }).callTool('get_cloaked_folder', {});
  assert.equal(r.isError, false);
  assert.match(r.content[0].text, /Read these with get_cloaked_file: 099-txt\.cloaked\.txt/);
  assert.ok(r.content[0].text.length < FOLDER_LIMIT + 10000);
  await ctx.session.close();
});

// ------------------------------------------------------------------ no network

const ALLOWED_BUILTINS = new Set(['node:fs', 'node:fs/promises', 'node:path', 'node:crypto']);

test('no network: the connector and everything it loads import no network module and open no port', async () => {
  const seen = new Set();
  const builtins = new Set();
  const visit = async (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = await readFile(file, 'utf8');
    assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket|\.listen\(|createServer\(\s*\(|require\(/, `${path.basename(file)} could reach the network`);
    for (const m of code.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/gm)) {
      const spec = m[1] || m[2] || m[3];
      if (spec.startsWith('.')) await visit(path.resolve(path.dirname(file), spec));
      else builtins.add(spec);
    }
  };
  await visit(ENTRY);
  assert.deepEqual([...seen].map((f) => path.relative(local, f)).sort(), ['connector-main.js', 'connector-record.js', 'connector.js', 'dates.js', 'licence-key.js', 'licence.js', 'version.js']);
  for (const b of builtins) assert.ok(ALLOWED_BUILTINS.has(b), `the connector loads ${b}`);
  // Nothing from node_modules either.
  assert.ok(![...builtins].some((b) => !b.startsWith('node:')));
});

test('no network: a whole session with every network function in Node switched off to throw', { timeout: 60000 }, async () => {
  const ctx = await exportedMatter();
  const log = path.join(ctx.root, 'tripwire.log');
  await writeFile(log, '');
  const c = startConnector({ dataDir: ctx.dataDir, args: ['--require', path.join(local, 'test', 'net-tripwire.cjs')], env: { CLOAK_NET_TRIPWIRE: log } });
  try {
    await c.initialize();
    await c.request('tools/list');
    assert.equal((await c.call('list_matters')).isError, false);
    assert.equal((await c.call('list_matter_files')).isError, false);
    assert.equal((await c.call('get_cloaked_file', { file: ctx.result.written[0] })).isError, false);
    assert.equal((await c.call('get_cloaked_folder')).isError, false);
  } finally { assert.equal(await c.close(), 0, c.stderr()); }
  assert.equal(await readFile(log, 'utf8'), '', 'the connector tried to reach the network');
  await ctx.session.close();
});

// ------------------------------------------------------------------ packaging and Cloak's own program

test('the installer carries the connector, and it runs under Cloak\'s own program in Node mode', { timeout: 60000 }, async (t) => {
  const pkg = JSON.parse(await readFile(path.join(local, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('*.js'), 'every .js file at the top of local/ goes into the installer');
  const top = (await readdir(local)).filter((f) => /^connector.*\.js$|^claude-config\.js$/.test(f)).sort();
  assert.deepEqual(top, ['claude-config.js', 'connector-main.js', 'connector-record.js', 'connector.js']);
  let electronPath;
  try { electronPath = (await import('node:module')).createRequire(import.meta.url)('electron'); } catch { electronPath = null; }
  if (!electronPath || !existsSync(electronPath)) return t.skip('Electron is not installed here');
  const ctx = await exportedMatter();
  const c = startConnector({ dataDir: ctx.dataDir, command: electronPath, env: { ELECTRON_RUN_AS_NODE: '1' } });
  try {
    const init = await c.initialize();
    assert.equal(init.result.serverInfo.name, 'cloak');
    const r = await c.call('get_cloaked_file', { file: ctx.result.written[0] });
    assert.equal(r.isError, false, r.text);
  } finally { await c.close(); }
  await ctx.session.close();
});

test('the server answers requests in order and refuses a request that is not JSON-RPC', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'cloak-connector-empty-'));
  const s = createServer({ dataDir, licenceFiles: [] });
  assert.equal((await s.handle({ jsonrpc: '1.0', id: 1, method: 'ping' })).error.code, -32600);
  assert.equal((await s.handle([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).error.code, -32600);
  assert.equal(await s.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const r = await s.handle({ jsonrpc: '2.0', id: 'a', method: 'tools/call', params: { name: 'get_cloaked_file', arguments: {} } });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /Say which file/);
});
