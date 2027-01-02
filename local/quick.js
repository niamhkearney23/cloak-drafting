// Quick mode: one document (or a few), one page, no questions.
//
// It is the full engine with the decisions turned round. In a matter Cloak
// asks about every word it is not sure of; here it hides them, and the person
// takes back what they want to keep. The double check runs by itself after
// every change, and what it finds is hidden too.
//
// Each quick document has its own small matter (an encrypted key) in Cloak's
// data folder, so the real names can be put back later. Its password is made
// by Cloak and kept, with the list of quick documents, in one file encrypted by
// the operating system's protected store (Windows DPAPI, macOS Keychain). Where
// that store is missing nothing is kept: the key is deleted when the document
// is closed.
//
// What stays the same: documents are only read, files that cannot be read in
// full are refused, an evaluation copy gives out made-up test documents only,
// and logs hold counts, never a value.

import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createMatter, openMatter } from './matter.js';
import { Matter, TOKEN_RE, norm } from './engine.js';
import { renderFile } from './run.js';
import { documentUnit, inspect, verdict } from './doublecheck.js';
import { restoreCheck, restoreReport } from './draftcheck.js';
import { assertLicenceAllowsExport } from './licence.js';
import { NAME_WORDS, FIRST_NAME_WORDS, AMBIGUOUS } from './names.js';
import { isOrdinary } from './unusual.js';
import { formatDate } from './dates.js';
import * as review from './review.js';

export const PASTED = 'Pasted text.txt';
const INDEX = 'index.json';
const MAX_CHARACTERS = 300000;
const MAX_FILES = 10;
// The password is 32 random bytes, so the slow stretching that protects a typed password adds nothing.
const KDF = { N: 2 ** 14, r: 8, p: 1 };
const GUESS = 'hidden to be safe';
const COMPANY = /\b(?:sdn|bhd|berhad|enterprise|trading|holdings|syarikat|bank|plt|llp|pte|ltd|limited|partners|associates)\b/i;

const baseOf = (token) => token.split('.')[0];
const wordsOf = (s) => String(s).toLowerCase().split(/[\s-]+/).filter(Boolean);
const isNameWord = (w) => NAME_WORDS.has(w) || FIRST_NAME_WORDS.has(w) || AMBIGUOUS.has(w);
/** "Tenancy", "Library": ordinary words only, none of them also a name. Left showing, with a mark. */
const plainWords = (s) => wordsOf(s).every((w) => isOrdinary(w) && !isNameWord(w));
const kindOf = (s) => (COMPANY.test(s) ? 'COMPANY' : wordsOf(s).some(isNameWord) ? 'PERSON' : 'OTHER');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const showing = (value) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(value)}(?![\\p{L}\\p{N}_])`, 'u');
const outsideTags = (text) => text.replace(TOKEN_RE, (m) => ' '.repeat(m.length));
/** The cloaked text without its "File: name" line, which only matters when there are several. */
const bodyOf = (f) => f.cloaked.replace(/^File: [^\n]*\n\n/, '').replace(/\n+$/, '\n');

class QuickDocument {
  constructor({ id, title, session, testMatter = false }) {
    Object.assign(this, { id, title, session, testMatter });
    this.undoStack = [];
    this.marks = [];
    this.problems = [];
    this.approvals = {};
    this.notes = [];
    this.copied = false;
  }

  get files() { return this.session.run.files.filter((f) => f.cloaked && f.out); }

  async read({ files, texts, firmWords, onProgress }) {
    const run = await this.session.cloakFolder({ files, texts, firmWords, onProgress, onCloudOnly: async () => false });
    const refused = [];
    for (const f of run.files) {
      if (f.container) continue;
      if (f.status === 'manual') {
        if (!f.out) f.out = `${f.index}.cloaked.txt`;
        // Text in a script the rules cannot check for names is hidden whole.
        if (/[\p{Script=Han}\p{Script=Tamil}\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Thai}]/u.test(f.cloaked || '')) {
          f.hideNonLatin = true;
          this.notes.push(`${f.rel}: Chinese, Tamil and Jawi text is hidden whole, because Cloak cannot check it for names.`);
        } else this.notes.push(`${f.rel}: ${f.reasons.join(' ')}`);
      } else if (f.status !== 'cloaked') refused.push(`${f.rel}: ${f.reasons.join(' ')}`);
      // Author, program and so on: read for names, but an AI has no use for it.
      f.parts = f.parts.filter((p) => p.label !== 'Document properties');
    }
    if (!this.files.length) throw new Error(refused[0] || 'Cloak found no text in that document. If it is a scan or a picture, try a clearer copy.');
    for (const r of refused) this.notes.push(`Left out. ${r}`);
    if (this.files.reduce((n, f) => n + f.cloaked.length, 0) > MAX_CHARACTERS) throw new Error('That is too long for Quick mode, which is for letters and short documents. Use "Cloak a whole matter" instead.');
    for (const f of this.files) renderFile(this.session.matter, f);
    await this.settle();
  }

  /** Hide whatever Cloak is not sure of and whatever the double check finds, until neither has anything new. */
  async settle() {
    const s = this.session;
    const m = s.matter;
    let groups = [];
    for (let round = 0; round < 6; round++) {
      s.reapply();
      let changed = false;
      const marks = new Set();
      for (const u of this.files.flatMap((f) => f.unsure || [])) {
        if (plainWords(u.text)) marks.add(u.text);
        else changed = this.hideValue(u.text, { guess: true }) || changed;
      }
      if (changed) continue;
      groups = verdict(m, [inspect(m, this.files.map((f) => documentUnit(f)))], { approvals: this.approvals }).groups.filter((g) => g.undecided && g.check !== 'tag');
      const left = [];
      for (const g of groups) {
        if (g.check === 'name' && plainWords(g.value)) { marks.add(g.value); continue; }
        const before = JSON.stringify([m.cloak.entries.length, s.review.exactHides, m.facts.state()]);
        const fresh = g.check === 'name' && !m.cloak.byValue.has(norm(g.value).toLowerCase());
        const { token } = s.hideFinding(g, g.check === 'name' ? kindOf(g.value) : undefined);
        if (token) for (const p of g.places) s.addExactHide(p.excerpt.slice(p.mark[0], p.mark[1]), token);
        if (fresh && token) m.kinds.set(baseOf(token), GUESS);
        if (JSON.stringify([m.cloak.entries.length, s.review.exactHides, m.facts.state()]) !== before) changed = true;
        else left.push(g);
      }
      this.marks = [...marks];
      this.problems = left.map((g) => ({ key: g.key, value: g.value, what: g.what, places: g.places.map((p) => p.place) }));
      if (!changed) break;
    }
    await s.save();
  }

  /** Hide one value everywhere. False when it was already as hidden as it can be. */
  hideValue(value, { guess = false } = {}) {
    const s = this.session;
    const m = s.matter;
    const had = m.cloak.byValue.get(norm(value).toLowerCase());
    const token = review.addTerm(m, value, kindOf(value));
    const exact = (s.review.exactHides || []).length;
    // Hidden as written too: the name rules leave a word alone where it may be an ordinary one.
    s.addExactHide(value, token);
    if (guess && !had) m.kinds.set(baseOf(token), GUESS);
    return !had || (s.review.exactHides || []).length > exact;
  }

  snapshot() {
    return { state: JSON.stringify(this.session.matter.state()), exactHides: JSON.stringify(this.session.review.exactHides || []), approvals: JSON.stringify(this.approvals) };
  }

  /** A tag that has left the key may already be in an AI's answer: its value is kept for putting back. */
  retire(before) {
    const now = this.session.matter.cloak.byToken;
    const kept = (this.session.review.quickRetired ||= []);
    for (const e of JSON.parse(before.state).entries) if (!now.has(e.token) && !kept.some((k) => k.token === e.token)) kept.push({ token: e.token, value: e.value });
  }

  async change(what, fn, after = null) {
    const before = this.snapshot();
    const said = fn();
    await this.settle();
    for (let i = 0; after && i < 4 && after(); i++) await this.settle();
    this.retire(before);
    await this.session.save();
    this.undoStack.push({ before, said });
    this.undoStack = this.undoStack.slice(-30);
    this.copied = false;
    await this.session.log('quick-change', { change: what });
    return { ...this.view(), said };
  }

  /** The person clicked a word (or selected a few) that should be hidden. */
  hide(text, { typed = false } = {}) {
    const value = typed ? norm(text) : review.selectionToHide(text);
    if (value.length < 2) throw new Error('Type at least two letters or digits.');
    if (!this.files.some((f) => showing(value).test(outsideTags(bodyOf(f))))) throw new Error(`"${value}" is not showing in this document. Type it exactly as it appears, with the same capital letters.`);
    return this.change('hide', () => { this.hideValue(value); return { did: 'hidden', value }; });
  }

  /** The person clicked a black bar: show that value again, everywhere. */
  show(tag) {
    const m = this.session.matter;
    const base = baseOf(String(tag || ''));
    const entries = m.cloak.entries.filter((e) => baseOf(e.token) === base);
    if (!entries.length) throw new Error('That is not hidden any more.');
    const value = m.cloak.byToken.get(tag) || entries[0].value;
    const values = entries.map((e) => e.value);
    return this.change('show', () => {
      this.reveal(base);
      return { did: 'shown', value, also: [...new Set(values)].filter((v) => v !== value).length };
    }, () => {
      const inner = this.smallParts(value);
      for (const t of inner) this.reveal(t);
      return inner.length > 0;
    });
  }

  reveal(base) {
    const m = this.session.matter;
    const values = m.cloak.entries.filter((e) => baseOf(e.token) === base).map((e) => e.value);
    const fact = m.facts.on && m.facts.entries().find((e) => baseOf(e.token) === base);
    if (fact) m.facts.unblur(fact.kind, fact.key, this.session.user);
    else review.removeTerm(m, base);
    for (const v of values) review.markFine(m, v);
  }

  /** Tags still covering part of a value being shown (the town in an address). Only places, postcodes and guesses: a known name inside stays hidden. */
  smallParts(value) {
    const m = this.session.matter;
    const places = new Set(m.facts.on ? m.facts.entries().filter((e) => e.kind === 'place').map((e) => baseOf(e.token)) : []);
    const whole = new RegExp(norm(value).split(' ').map(escapeRe).join('\\s+'), 'gu');
    const found = new Set();
    for (const f of this.files) {
      let real = '';
      let at = 0;
      const spans = [];
      const text = bodyOf(f);
      for (const t of text.matchAll(TOKEN_RE)) {
        real += text.slice(at, t.index);
        const v = m.cloak.byToken.get(t[1]) ?? t[0];
        spans.push([real.length, real.length + v.length, baseOf(t[1])]);
        real += v;
        at = t.index + t[0].length;
      }
      real += text.slice(at);
      for (const w of real.matchAll(whole)) for (const [a, b, t] of spans) if (a >= w.index && b <= w.index + w[0].length && (places.has(t) || t.startsWith('POSTCODE_') || m.kinds.get(t) === GUESS)) found.add(t);
    }
    return [...found];
  }

  async undo() {
    const last = this.undoStack.pop();
    if (!last) throw new Error('There is nothing to undo.');
    const s = this.session;
    const now = this.snapshot();
    const counters = new Map(s.matter.cloak.counters);
    s.matter = Matter.fromState(JSON.parse(last.before.state));
    // Numbers are never used twice, even for something undone.
    for (const [k, n] of counters) if (n > (s.matter.cloak.counters.get(k) || 0)) s.matter.cloak.counters.set(k, n);
    s.review.exactHides = JSON.parse(last.before.exactHides);
    this.approvals = JSON.parse(last.before.approvals);
    await this.settle();
    this.retire(now);
    await s.save();
    this.copied = false;
    await s.log('quick-change', { change: 'undo' });
    return { ...this.view(), said: { did: 'undone', value: last.said.value } };
  }

  /** Something the double check found that Cloak could not hide: the person says it may stay. */
  leave(key) {
    const p = this.problems.find((x) => x.key === key);
    if (!p) throw new Error('That is no longer waiting.');
    return this.change('leave', () => { this.approvals[key] = { by: this.session.user, when: new Date().toISOString(), places: p.places }; return { did: 'left', value: p.value }; });
  }

  /** What the page shows. Real values: they never leave this computer. */
  view() {
    const m = this.session.matter;
    const used = new Set(this.files.flatMap((f) => [...bodyOf(f).matchAll(TOKEN_RE)].map((x) => x[1])));
    const values = {};
    const guesses = [];
    for (const e of m.cloak.entries) {
      if (!used.has(e.token)) continue;
      values[e.token] = e.value;
      if (m.kinds.get(baseOf(e.token)) === GUESS) guesses.push(e.token);
    }
    return {
      id: this.id, title: this.title, level: m.options.level, testMatter: this.testMatter,
      docs: this.files.map((f) => ({ name: f.rel, text: bodyOf(f) })),
      values, guesses, marks: this.marks.filter((w) => this.files.some((f) => showing(w).test(outsideTags(bodyOf(f))))), problems: this.problems.map(({ key, value, what }) => ({ key, value, what })),
      shown: m.keep.filter((k) => this.files.some((f) => showing(k).test(outsideTags(bodyOf(f))))),
      notes: this.notes, hidden: new Set([...used].map(baseOf)).size, canUndo: this.undoStack.length > 0, copied: this.copied,
    };
  }

  /** The text for the AI. Refused while something found is still undecided, and by the licence rule every export has. */
  async textForAI({ licence, testMatter, as = 'copied' } = {}) {
    if (testMatter !== undefined) this.testMatter = !!testMatter;
    this.session.testMatter = this.testMatter;
    assertLicenceAllowsExport({ licence, testMatter: this.testMatter });
    if (this.problems.length) throw new Error(`Decide the ${this.problems.length === 1 ? 'thing' : `${this.problems.length} things`} at the top of the page first.`);
    const files = this.files;
    const text = files.length === 1 ? bodyOf(files[0]) : files.map((f) => f.cloaked.trimEnd()).join('\n\n----------\n\n') + '\n';
    const strict = this.session.matter.facts.on ? ' Do not calculate with amount tags or guess real dates.' : '';
    this.copied = true;
    await this.session.save();
    await this.session.log(`quick-${as}`, { files: files.length, hidden: this.view().hidden, test_matter: this.testMatter });
    return `Note: real names and numbers below are replaced by tags such as {{PERSON_1}}. Keep every tag exactly as written, with its double braces.${strict}\n\n${text}`;
  }
}

/** Put the real names back into an AI's answer, from an open quick key. */
function restoreWith(session, draft) {
  const m = Matter.fromState(JSON.parse(JSON.stringify(session.matter.state())));
  for (const r of session.review.quickRetired || []) if (!m.cloak.byToken.has(r.token)) m.cloak.register(r.token, r.value, { match: false });
  const r = restoreCheck(m, draft);
  const report = restoreReport(m, draft);
  return { text: r.restored, marks: r.marks, tagsRestored: report.tagsRestored, notInKey: report.notInKey, issues: r.issues.map((i) => ({ level: i.level, what: i.what, paragraph: i.paragraph })) };
}

export class QuickDesk {
  /** `crypto` is { encrypt, decrypt } from the system's protected store, or nulls where there is none. */
  constructor({ dir, crypto = {} }) {
    this.dir = dir;
    this.crypto = crypto;
    this.current = null;
  }

  get keeps() { return !!(this.crypto.encrypt && this.crypto.decrypt); }

  async index() {
    if (!this.keeps) return [];
    let raw;
    try { raw = await readFile(path.join(this.dir, INDEX), 'utf8'); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    try { return JSON.parse(this.crypto.decrypt(Buffer.from(JSON.parse(raw).data, 'base64'))); } catch { throw new Error('Cloak could not open its list of quick documents with this login\'s protected store, so names from earlier quick documents cannot be put back. The list was not changed.'); }
  }

  async writeIndex(list) {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, INDEX);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 1, encrypted: true, data: Buffer.from(this.crypto.encrypt(JSON.stringify(list))).toString('base64') }), { mode: 0o600 });
    await rename(tmp, file);
  }

  /** Earlier quick documents whose names can still be put back, newest first. */
  async list() {
    return (await this.index()).map(({ id, title, when }) => ({ id, title, whenText: formatDate(when) })).reverse();
  }

  async start({ files = null, text = null, level = 'standard', user, firmWords = [], onProgress = () => {} }) {
    if (files && files.length > MAX_FILES) throw new Error(`Quick mode takes up to ${MAX_FILES} files at a time. Use "Cloak a whole matter" for more.`);
    if (!files?.length && !String(text || '').trim()) throw new Error('Paste some text or choose a file first.');
    // A list that cannot be read must not be written over: find out before any work is done.
    const before = await this.index();
    await this.close();
    const id = randomUUID();
    const dir = path.join(this.dir, id);
    const password = randomBytes(32).toString('base64');
    const title = files?.length ? path.basename(files[0]) + (files.length > 1 ? ` and ${files.length - 1} more` : '') : `Pasted text: ${norm(text).slice(0, 40)}`;
    let doc = null;
    try {
      const { session } = await createMatter({ dir, name: title, password, user, kdf: KDF, options: { level: level === 'strict' ? 'strict' : 'standard' } });
      doc = new QuickDocument({ id, title, session });
      await doc.read({ files, texts: files?.length ? null : [{ name: PASTED, text }], firmWords, onProgress });
      // The reading is not needed again, and it is the whole document: only the key is kept.
      await session.clearCache();
      if (this.keeps) await this.writeIndex([...before, { id, title, when: new Date().toISOString(), password }]);
    } catch (err) {
      await doc?.session.close().catch(() => {});
      await rm(dir, { recursive: true, force: true });
      throw err;
    }
    this.current = doc;
    return doc.view();
  }

  need() {
    if (!this.current) throw new Error('No quick document is open. Start again from Home.');
    return this.current;
  }

  /** The AI's answer with the real names back: for the document on the page, or an earlier one. */
  async restore({ id, draft }) {
    if (!String(draft || '').trim()) throw new Error('Paste the AI\'s answer into the box first.');
    if (this.current && (!id || id === this.current.id)) {
      const r = restoreWith(this.current.session, draft);
      await this.current.session.log('quick-restored', { tags_restored: r.tagsRestored });
      return r;
    }
    const e = (await this.index()).find((x) => x.id === id);
    if (!e) throw new Error('That quick document is not on this computer any more, so its names cannot be put back.');
    const session = await openMatter({ dir: path.join(this.dir, e.id), password: e.password, takeOver: true });
    try {
      const r = restoreWith(session, draft);
      await session.log('quick-restored', { tags_restored: r.tagsRestored });
      return r;
    } finally { await session.close(); }
  }

  /** Delete one document's key. Its names can never be put back after this. */
  async remove(id) {
    const list = await this.index();
    if (!list.some((x) => x.id === id)) return this.list();
    if (this.current?.id === id) await this.close();
    await rm(path.join(this.dir, id), { recursive: true, force: true });
    await this.writeIndex(list.filter((x) => x.id !== id));
    return this.list();
  }

  async close() {
    const doc = this.current;
    this.current = null;
    if (!doc) return;
    await doc.session.close();
    // With no protected store the password was only ever in memory: the key could not be opened again.
    if (!this.keeps) await rm(path.join(this.dir, doc.id), { recursive: true, force: true });
  }
}
