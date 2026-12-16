// The local connector (feature 6): lets Claude Desktop, on this computer,
// read the cloaked copies Cloak has exported. It speaks the Model Context
// Protocol (MCP) over its standard input and output, and nothing else: no
// network, no port, no socket. Claude Desktop starts it as a program and
// talks to it through a pipe.
//
// What it serves: only files that Cloak exported, which means the review was
// signed off and the double check passed, and only while each file is, byte
// for byte, what was exported (connector-record.js keeps the fingerprints).
// A file that is not on the export record, has changed since, has been
// replaced by a link, or sits outside the export folder is refused with a
// plain message, and none of its text is returned.
//
// What it never touches: the matter folder, the matter key, the real values,
// the name map, the source documents, the cache, the report, anything outside
// the export folders. It cannot restore: putting the real names back into a
// draft is done in Cloak's "Restore a draft" screen, on purpose.
//
// The licence: an evaluation copy (no licence, or one that has ended)
// exports test matters only, so the connector serves an evaluation copy's
// test matters only too, checked again on every call.
//
// Nothing here prints a folder path: folder names often carry a client's name.

import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { SAFE_NAME, readRecords, sha256 } from './connector-record.js';
import { findLicence, isLicensed, machineLicenceFile } from './licence.js';
import { LICENCE_PUBLIC_KEY } from './licence-key.js';
import { VERSION } from './version.js';
import { formatDate } from './dates.js';

export const SERVER_NAME = 'cloak';
// Protocol versions this server can speak. The client's is used when it is one of these.
export const PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
const LATEST = PROTOCOL_VERSIONS[PROTOCOL_VERSIONS.length - 1];
// One answer from get_cloaked_folder holds at most this many characters; the rest are named, to fetch one by one.
export const FOLDER_LIMIT = 1_000_000;
const MAX_LINE = 4 * 1024 * 1024; // one request from Claude Desktop is far smaller than this
const MAX_FILE_BYTES = 200 * 1024 * 1024;
const ID_RE = /^matter-[0-9a-f]{12}$/;
const HEX64 = /^[0-9a-f]{64}$/;

const INSTRUCTIONS = 'Cloak serves cloaked copies of a law firm\'s documents. Names, numbers and other client details are replaced by tags such as {{PERSON_1}}, {{PERSON_1.SURNAME}} or {{COMPANY_2}}; the same tag means the same person or thing in every file of a matter. Keep the tags exactly as written in anything you draft, and do not guess who or what they stand for. The lawyer puts the real details back in Cloak ("Restore a draft"); this connector cannot do that. Use list_matters, then list_matter_files, then get_cloaked_file or get_cloaked_folder.';

const TOOLS = [
  {
    name: 'list_matters',
    title: 'List cloaked matters',
    description: 'List the matters whose cloaked copies Claude can read: each was exported from Cloak after a person reviewed it and the double check passed. Matters are named by a short ID (matter-...), never by client name; the lawyer can see which ID is which in Cloak (Home, then Claude Desktop).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'list_matter_files',
    title: 'List the cloaked files of a matter',
    description: 'List the cloaked files of one exported matter, with their size, and whether each can be read. The matter can be left out when only one matter has been exported.',
    inputSchema: { type: 'object', properties: { matter: { type: 'string', description: 'The matter ID from list_matters, for example matter-3f2a91c0b7d4.' } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_cloaked_file',
    title: 'Read one cloaked file',
    description: 'Read the text of one cloaked file, exactly as Cloak exported it. Client details appear as tags such as {{PERSON_1}}.',
    inputSchema: { type: 'object', properties: { matter: { type: 'string', description: 'The matter ID from list_matters. Can be left out when only one matter has been exported.' }, file: { type: 'string', description: 'The file name exactly as list_matter_files gives it, for example 001-docx.cloaked.txt.' } }, required: ['file'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_cloaked_folder',
    title: 'Read every cloaked file of a matter',
    description: 'Read every cloaked file of one exported matter in one answer, each under its file name. Refused as a whole if any file has changed since it was exported.',
    inputSchema: { type: 'object', properties: { matter: { type: 'string', description: 'The matter ID from list_matters. Can be left out when only one matter has been exported.' } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

/** A refusal: a plain message for Claude and the lawyer. Never carries a path or any file text. */
class Refusal extends Error {}
const refuse = (msg) => { throw new Refusal(msg); };

const EXPORT_AGAIN = 'In Cloak, open the matter, check the review and the double check, and export it again.';

/** Is this record of an export complete and of the right shape? Returns the reason it is not, or null. */
function recordProblem(id, r) {
  if (!ID_RE.test(id) || !r || typeof r !== 'object' || r.id !== id) return 'Its export record is damaged.';
  if (typeof r.folder !== 'string' || !path.isAbsolute(r.folder)) return 'Its export record is damaged.';
  if (!r.reviewed || typeof r.reviewed.when !== 'string' || !r.reviewed.when) return 'Cloak has no record that a person reviewed it.';
  if (!r.double_checked || r.double_checked.passed !== true || typeof r.double_checked.when !== 'string') return 'Cloak has no record that it passed the double check.';
  if (Date.parse(r.double_checked.when) < Date.parse(r.reviewed.when)) return 'Its double check is older than its review sign-off.';
  const good = (f) => f && typeof f.name === 'string' && SAFE_NAME.test(f.name) && Number.isInteger(f.bytes) && f.bytes >= 0 && typeof f.sha256 === 'string' && HEX64.test(f.sha256);
  if (!good(r.marker) || !Array.isArray(r.files) || !r.files.every(good)) return 'Its export record is damaged.';
  if (new Set([r.marker.name, ...r.files.map((f) => f.name)]).size !== r.files.length + 1) return 'Its export record is damaged.';
  return null;
}

async function noEntry(p) {
  try { return await fs.lstat(p); } catch (err) { if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null; throw err; }
}

export function createConnector({ dataDir, publicKey = LICENCE_PUBLIC_KEY, licenceFiles, today = () => new Date() } = {}) {
  if (!dataDir) throw new Error('The connector needs Cloak\'s data folder (CLOAK_DATA_DIR).');
  const files = licenceFiles || [{ file: path.join(dataDir, 'licence.txt'), where: 'user' }, { file: machineLicenceFile(), where: 'computer' }];
  const licensed = async () => isLicensed(await findLicence({ files, publicKey, today: today() }), today());

  async function records() {
    const r = await readRecords(dataDir);
    return Object.entries(r.matters).sort((a, b) => String(b[1]?.exported || '').localeCompare(String(a[1]?.exported || '')));
  }

  /** The record for `matter`, or the only one when no matter is named. */
  async function pick(matter) {
    const all = await records();
    if (matter !== undefined && typeof matter !== 'string') refuse('The matter must be given as its ID, for example matter-3f2a91c0b7d4.');
    if (!all.length) refuse('No matter has been exported from Cloak on this computer since the connector was added, so there is nothing to read. In Cloak, review and double-check a matter, then export it.');
    if (!matter) {
      if (all.length > 1) refuse(`${all.length} matters have been exported. Say which one: list_matters gives their IDs.`);
      return all[0];
    }
    const found = all.find(([id]) => id === matter.trim());
    if (!found) refuse(`There is no exported matter with the ID "${ID_RE.test(matter.trim()) ? matter.trim() : '(not a matter ID)'}". list_matters gives the IDs of the matters Claude can read.`);
    return found;
  }

  /** Every check that applies to a whole matter. Throws a Refusal. */
  async function checkMatter(id, r) {
    const problem = recordProblem(id, r);
    if (problem) refuse(`Claude cannot read ${ID_RE.test(id) ? id : 'this matter'}. ${problem} ${EXPORT_AGAIN}`);
    if (!r.test_matter && !(await licensed())) refuse(`Claude cannot read ${id}. This is an evaluation copy of Cloak (it has no running licence), and an evaluation copy shares only matters ticked as made-up test documents, just as it exports only those. Add the firm's licence in Cloak (Home, then Licence).`);
    const st = await noEntry(r.folder);
    if (!st) refuse(`Claude cannot read ${id}. The folder it was exported to is no longer there. ${EXPORT_AGAIN}`);
    if (st.isSymbolicLink() || !st.isDirectory()) refuse(`Claude cannot read ${id}. The folder it was exported to has been replaced by a link or a file. ${EXPORT_AGAIN}`);
    if ((await fs.realpath(r.folder)) !== r.folder) refuse(`Claude cannot read ${id}. The folder it was exported to now leads somewhere else. ${EXPORT_AGAIN}`);
    const marker = await readExact(r, r.marker).catch((err) => { if (err instanceof Refusal) return null; throw err; });
    if (marker === null) refuse(`Claude cannot read ${id}. The note Cloak wrote with the export (${r.marker.name}) is missing or has been changed, so Cloak cannot vouch for the folder. ${EXPORT_AGAIN}`);
  }

  /** The file's text, only if it is exactly what was exported. Throws a Refusal saying why not. */
  async function readExact(r, f) {
    if (!SAFE_NAME.test(f.name)) refuse(`${f.name} is not a file name Cloak writes.`);
    const full = path.join(r.folder, f.name);
    if (path.dirname(full) !== r.folder) refuse(`${f.name} is not in the export folder.`);
    const st = await noEntry(full);
    if (!st) refuse(`${f.name} is no longer in the export folder.`);
    if (st.isSymbolicLink()) refuse(`${f.name} has been replaced by a link since it was exported.`);
    if (!st.isFile()) refuse(`${f.name} is no longer an ordinary file.`);
    if (st.size !== f.bytes || st.size > MAX_FILE_BYTES) refuse(`${f.name} has been changed since Cloak exported it.`);
    if (path.dirname(await fs.realpath(full)) !== r.folder) refuse(`${f.name} now leads outside the export folder.`);
    let fh;
    try {
      fh = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      const opened = await fh.stat();
      if (!opened.isFile() || opened.size !== f.bytes) refuse(`${f.name} has been changed since Cloak exported it.`);
      const buf = await fh.readFile();
      if (buf.length !== f.bytes || sha256(buf) !== f.sha256) refuse(`${f.name} has been changed since Cloak exported it.`);
      return buf.toString('utf8');
    } catch (err) {
      if (err instanceof Refusal) throw err;
      if (err.code === 'ELOOP') refuse(`${f.name} has been replaced by a link since it was exported.`);
      throw err;
    } finally {
      await fh?.close();
    }
  }

  const fileRefusal = (id, name, why) => `Claude cannot read ${name} in ${id}. ${why} Cloak serves a file only while it is exactly what was reviewed, double-checked and exported. ${EXPORT_AGAIN}`;

  const describe = (r) => `${r.files.length} file${r.files.length === 1 ? '' : 's'}, exported ${formatDate(r.exported)}${r.test_matter ? ', made-up test documents' : ''}`;

  const tools = {
    async list_matters() {
      const all = await records();
      if (!all.length) return 'No matter has been exported from Cloak on this computer since the connector was added. In Cloak, review and double-check a matter, then export it; it then appears here.';
      const lines = [];
      for (const [id, r] of all) {
        try {
          await checkMatter(id, r);
          lines.push(`- ${id}: ${describe(r)}.`);
        } catch (err) {
          if (!(err instanceof Refusal)) throw err;
          lines.push(`- ${ID_RE.test(id) ? id : '(damaged record)'}: cannot be read now. ${err.message.replace(/^Claude cannot read \S+\. /, '')}`);
        }
      }
      return `Cloaked matters on this computer (each was reviewed by a person and passed Cloak's double check before it was exported):\n\n${lines.join('\n')}`;
    },

    async list_matter_files({ matter } = {}) {
      const [id, r] = await pick(matter);
      await checkMatter(id, r);
      const lines = [];
      for (const f of r.files) {
        try {
          const text = await readExact(r, f);
          lines.push(`- ${f.name} (${text.length.toLocaleString('en')} characters)`);
        } catch (err) {
          if (!(err instanceof Refusal)) throw err;
          lines.push(`- ${f.name}: cannot be read. ${err.message}`);
        }
      }
      return `${id}: ${describe(r)}.\n\n${lines.join('\n') || '(no files: this export held none)'}`;
    },

    async get_cloaked_file({ matter, file } = {}) {
      if (typeof file !== 'string' || !file.trim()) refuse('Say which file: list_matter_files gives the names.');
      const [id, r] = await pick(matter);
      await checkMatter(id, r);
      const f = r.files.find((x) => x.name === file.trim());
      if (!f) refuse(`"${SAFE_NAME.test(file.trim()) ? file.trim() : '(that name)'}" is not one of the files Cloak exported for ${id} after review and double check, so Claude cannot read it. list_matter_files gives the names of the files that can be read.`);
      let text;
      try { text = await readExact(r, f); } catch (err) { if (err instanceof Refusal) refuse(fileRefusal(id, f.name, err.message)); throw err; }
      return `${f.name} (${id}, cloaked copy)\n\n${text}`;
    },

    async get_cloaked_folder({ matter } = {}) {
      const [id, r] = await pick(matter);
      await checkMatter(id, r);
      const texts = [];
      const bad = [];
      for (const f of r.files) {
        try { texts.push([f.name, await readExact(r, f)]); } catch (err) { if (!(err instanceof Refusal)) throw err; bad.push(err.message); }
      }
      if (bad.length) refuse(`Claude cannot read the files of ${id}: ${bad.length} of them ${bad.length === 1 ? 'is' : 'are'} no longer what was exported. ${bad.join(' ')} Nothing was returned. ${EXPORT_AGAIN}`);
      let used = 0;
      const parts = [];
      const left = [];
      for (const [name, text] of texts) {
        if (used + text.length > FOLDER_LIMIT && parts.length) { left.push(name); continue; }
        parts.push(`===== ${name} =====\n${text}`);
        used += text.length;
      }
      const note = left.length ? `\n\n===== Not included =====\nToo long for one answer. Read these with get_cloaked_file: ${left.join(', ')}.` : '';
      return `${id}: ${describe(r)}. Cloaked copies: client details are tags.\n\n${parts.join('\n\n')}${note}`;
    },
  };

  async function callTool(name, args) {
    if (!Object.hasOwn(tools, name)) return null;
    try {
      return { content: [{ type: 'text', text: await tools[name](args && typeof args === 'object' ? args : {}) }], isError: false };
    } catch (err) {
      if (err instanceof Refusal) return { content: [{ type: 'text', text: err.message }], isError: true };
      // Never the error's own text: it can hold a folder path.
      process.stderr.write(`cloak connector: ${name} failed (${err?.code || err?.name || 'error'})\n`);
      return { content: [{ type: 'text', text: 'Cloak could not read that just now. Nothing was returned. Try again; if it happens again, open Cloak and export the matter again.' }], isError: true };
    }
  }

  return { callTool, toolNames: Object.keys(tools) };
}

/** One JSON-RPC message in, one answer out (null for a notification). */
export function createServer(options) {
  const connector = createConnector(options);
  const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
  const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  async function handle(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return error(msg && typeof msg === 'object' && 'id' in msg && !Array.isArray(msg) ? msg.id : null, -32600, 'Invalid request');
    }
    const isRequest = 'id' in msg && msg.id !== null && (typeof msg.id === 'string' || typeof msg.id === 'number');
    if (!isRequest) return null; // notifications (notifications/initialized, notifications/cancelled, ...) need no answer
    const { id, method, params = {} } = msg;
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion;
        return reply(id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : LATEST,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, title: 'Cloak (cloaked copies only)', version: VERSION },
          instructions: INSTRUCTIONS,
        });
      }
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: TOOLS });
      case 'tools/call': {
        const result = await connector.callTool(params?.name, params?.arguments);
        if (!result) return error(id, -32602, `Unknown tool: ${String(params?.name).slice(0, 60)}`);
        return reply(id, result);
      }
      default:
        return error(id, -32601, 'Method not found');
    }
  }
  return { handle };
}

/**
 * Serve over standard input and output: one JSON message per line, as MCP's
 * stdio transport says. Answers go out in the order requests came in.
 */
export function serveStdio({ input = process.stdin, output = process.stdout, ...options } = {}) {
  const server = createServer(options);
  let buffer = '';
  let queue = Promise.resolve();
  const send = (obj) => { if (obj) output.write(`${JSON.stringify(obj)}\n`); };
  const take = (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    queue = queue.then(() => server.handle(msg)).then(send, () => send({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message: 'Internal error' } }));
  };
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      take(buffer.slice(0, nl).replace(/\r$/, ''));
      buffer = buffer.slice(nl + 1);
    }
    if (buffer.length > MAX_LINE) { buffer = ''; send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }); }
  });
  return new Promise((resolve) => input.on('end', () => { take(buffer); buffer = ''; queue.then(resolve); }));
}
