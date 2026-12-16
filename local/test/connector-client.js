// Test helper, never shipped: start the local connector the way Claude Desktop
// does (a program on a pipe) and speak MCP to it, one JSON message per line.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const local = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTRY = path.join(local, 'connector-main.js');

export function startConnector({ dataDir, command = process.execPath, args = [], env = {} } = {}) {
  const child = spawn(command, [...args, ENTRY], { env: { ...process.env, CLOAK_DATA_DIR: dataDir, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  let stderr = '';
  const raw = []; // every line written to standard output
  const waiting = new Map();
  let nextId = 1;
  child.stderr.on('data', (d) => { stderr += d; });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      raw.push(line);
      const msg = JSON.parse(line); // anything on standard output that is not JSON fails the test here
      const w = waiting.get(msg.id);
      if (w) { waiting.delete(msg.id); w(msg); }
    }
  });
  const exited = new Promise((resolve) => child.on('close', (code) => resolve(code)));
  const send = (obj) => child.stdin.write(`${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n`);
  const request = (method, params) => {
    const id = nextId++;
    const p = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no answer to ${method}. stderr: ${stderr}`)), 20000);
      waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    });
    send({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
    return p;
  };
  const waitFor = (id) => new Promise((resolve) => waiting.set(id, resolve));
  const call = async (name, args = {}) => {
    const r = await request('tools/call', { name, arguments: args });
    if (r.error) throw new Error(`protocol error: ${JSON.stringify(r.error)}`);
    return { text: r.result.content.map((c) => c.text).join('\n'), isError: r.result.isError, result: r.result };
  };
  const initialize = (protocolVersion = '2025-06-18') => request('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'test-client', version: '0' } }).then((r) => { send({ jsonrpc: '2.0', method: 'notifications/initialized' }); return r; });
  const close = async () => { child.stdin.end(); return exited; };
  return { child, send, request, call, initialize, close, raw, waitFor, stderr: () => stderr, exited };
}
