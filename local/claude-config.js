// "Connect Claude Desktop": the one entry Cloak writes into Claude Desktop's
// settings file, and how it is taken out again.
//
//   Mac:     ~/Library/Application Support/Claude/claude_desktop_config.json
//   Windows: %APPDATA%\Claude\claude_desktop_config.json
//
// Cloak adds (or replaces) only "mcpServers" -> "cloak". Every other server and
// setting in the file is kept as it is. The old file is copied first, next to
// it, as claude_desktop_config.json.cloak-backup-<date and time>. A file that
// is not valid JSON is never changed: Cloak says so and stops. Nothing is
// written until the person has seen the entry and pressed Connect.

import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const ENTRY_NAME = 'cloak';
const MAX_CONFIG = 5 * 1024 * 1024;

/** Where Claude Desktop keeps its settings on this kind of computer, or null where there is no Claude Desktop. */
export function claudeConfigPath({ platform = process.platform, env = process.env, home } = {}) {
  if (platform === 'darwin') return path.posix.join(home || env.HOME || '', 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (platform === 'win32') return env.APPDATA ? path.win32.join(env.APPDATA, 'Claude', 'claude_desktop_config.json') : null;
  return null;
}

/** The entry for Cloak: Cloak's own program, run as Node, on the connector. */
export function connectorEntry({ execPath, entryPath, dataDir }) {
  return { command: execPath, args: [entryPath], env: { ELECTRON_RUN_AS_NODE: '1', CLOAK_DATA_DIR: dataDir } };
}

const hashOf = (text) => (text === null ? 'none' : createHash('sha256').update(text).digest('hex'));
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const sameEntry = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const NOT_JSON = 'Claude Desktop\'s settings file is not in a form Cloak can read safely (it is not valid JSON), so Cloak has not changed it. Open Claude Desktop, choose Settings, then Developer, then Edit Config, and fix or empty the file. Then try again.';
const NOT_SETTINGS = 'Claude Desktop\'s settings file does not look like one (it should hold a list of settings in braces), so Cloak has not changed it. Open Claude Desktop, choose Settings, then Developer, then Edit Config, and check the file. Then try again.';

/** The file as it is now. { text: null } when there is none. Throws for a link or something that is not a file. */
async function current(file) {
  const st = await lstat(file).catch((err) => { if (err.code === 'ENOENT') return null; throw err; });
  if (!st) return { text: null };
  if (st.isSymbolicLink() || !st.isFile()) throw new Error('Claude Desktop\'s settings file is a link or not an ordinary file, so Cloak has not changed it. Add the entry yourself (Settings, then Developer, then Edit Config): the text is shown on this screen.');
  if (st.size > MAX_CONFIG) throw new Error('Claude Desktop\'s settings file is unexpectedly large, so Cloak has not changed it.');
  return { text: await readFile(file, 'utf8') };
}

function parse(text) {
  if (text === null || !text.trim()) return { config: {} };
  let config;
  try { config = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { problem: NOT_JSON }; }
  if (!isObject(config)) return { problem: NOT_SETTINGS };
  if ('mcpServers' in config && !isObject(config.mcpServers)) return { problem: NOT_SETTINGS };
  return { config };
}

/** What the screen shows: is Cloak connected, and exactly what would be written. Changes nothing. */
export async function connectionStatus({ file, entry }) {
  if (!file) return { supported: false };
  const { text } = await current(file);
  const { config, problem } = parse(text);
  const ours = config?.mcpServers?.[ENTRY_NAME];
  return {
    supported: true,
    file,
    exists: text !== null,
    problem: problem || null,
    connected: !!ours,
    upToDate: !!ours && sameEntry(ours, entry),
    otherServers: config ? Object.keys(config.mcpServers || {}).filter((k) => k !== ENTRY_NAME).length : null,
    entryText: JSON.stringify({ mcpServers: { [ENTRY_NAME]: entry } }, null, 2),
    version: hashOf(text),
  };
}

async function save(file, text, config) {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  let backup = null;
  if (text !== null) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    backup = `${file}.cloak-backup-${stamp}`;
    for (let n = 2; await lstat(backup).then(() => true, () => false); n++) backup = `${file}.cloak-backup-${stamp}-${n}`;
    await copyFile(file, backup);
  }
  const tmp = `${file}.cloak-${process.pid}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return backup;
}

/**
 * Add (or bring up to date) Cloak's entry. `version` is what connectionStatus
 * gave when the screen was drawn: if the file changed since, nothing is written.
 */
export async function connect({ file, entry, version }) {
  if (!file) throw new Error('Claude Desktop is available for Windows and Mac only, so there is nothing to connect on this computer.');
  const { text } = await current(file);
  if (version !== undefined && version !== hashOf(text)) throw Object.assign(new Error('Claude Desktop\'s settings file changed while this screen was open. Nothing was written. Look at it again, then press Connect.'), { code: 'CHANGED' });
  const { config, problem } = parse(text);
  if (problem) throw new Error(problem);
  const next = { ...config, mcpServers: { ...(config.mcpServers || {}), [ENTRY_NAME]: entry } };
  const backup = await save(file, text, next);
  return { file, backup };
}

/** Take Cloak's entry out again. Everything else in the file stays. */
export async function disconnect({ file, version }) {
  if (!file) return { file, removed: false };
  const { text } = await current(file);
  if (version !== undefined && version !== hashOf(text)) throw Object.assign(new Error('Claude Desktop\'s settings file changed while this screen was open. Nothing was written. Look at it again, then press Disconnect.'), { code: 'CHANGED' });
  const { config, problem } = parse(text);
  if (problem) throw new Error(problem);
  if (!config.mcpServers || !(ENTRY_NAME in config.mcpServers)) return { file, removed: false, backup: null };
  const servers = { ...config.mcpServers };
  delete servers[ENTRY_NAME];
  const backup = await save(file, text, { ...config, mcpServers: servers });
  return { file, removed: true, backup };
}
