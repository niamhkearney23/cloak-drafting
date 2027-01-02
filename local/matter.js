// A matter folder: one encrypted key shared by everyone on the matter.
//
//   <matter folder>/
//     matter.cloakkey      the encrypted key (tag -> real value, and the
//                          matter's review state)
//     matter.cloakkey.bak  the previous save, also encrypted
//     matter.lock          who has the matter open right now
//     cache/               what was read from each file, encrypted with the
//                          matter key, so unchanged files are not re-read
//     log.jsonl            who did what and when. No real values.
//
// The folder belongs on the firm's own drive, outside the documents folder
// and outside the cloaked folder. A second lawyer opens the same folder and
// types the matter password. Only one person can have it open at a time.

import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Matter, TOKEN_RE, norm } from './engine.js';
import { KEY_FILE_NAME, cacheCrypto, createKeyFile, openKeyFile, replaceRecoveryCode, saveKeyFile, setPassword } from './keyfile.js';
import { buildReport, cloakFolder, listUnsure, renderFile, writeOutput } from './run.js';
import * as review from './review.js';
import { VERSION } from './version.js';
import { formatDate } from './dates.js';
import { NON_LATIN_CHARS } from './run.js';
import { assertNotSynced, locate } from './source.js';
import { Chronology } from './chronology.js';
import { contextSheet } from './context.js';
import { documentUnit, sheetUnit, reportUnit, markerUnit, namesUnit, inspect, verdict } from './doublecheck.js';
import { assertLicenceAllowsExport, licenceForReport } from './licence.js';
import { READER_VERSION } from './extract.js';
import { buildExportRecord } from './connector-record.js';

// Which readings in a matter's cache may be used again (see cache below).
const READER = `${VERSION}/reader-${READER_VERSION}`;

const LOCK_NAME = 'matter.lock';
// The marker file says what state the exported copies are in.
export const MARKER_NAME = 'REVIEWED-AND-DOUBLE-CHECKED.txt';
export const APPROVE_WORD = 'APPROVE';
// Messages used in more than one place: what happened, then what to do next.
const NOT_IN_RUN = 'That file is not in this run. The list may be out of date: cloak the folder again to see the files as they are now.';
const NOT_CLOAKED = 'No folder has been cloaked in this matter yet. Cloak the folder first, then come back to this step.';
const TRY_AGAIN = 'Close Cloak, open it again and try once more. If it happens again, save a support file (Help, then About) and send it to your supplier.';
const CLOSED = 'The matter is closed, so nothing more can be changed in it. Open it again first.';
// A lock older than this is treated as left behind by a crash.
const STALE_LOCK_MS = 12 * 60 * 60 * 1000;

const inside = (child, parent) => { const rel = path.relative(parent, child); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

async function writeLog(dir, entry) {
  // `t` is for sorting; `when` is how a person reads it.
  await appendFile(path.join(dir, 'log.jsonl'), `${JSON.stringify({ t: new Date().toISOString(), when: formatDate(new Date()), cloak_version: VERSION, ...entry })}\n`, 'utf8');
}

async function takeLock(dir, user, { takeOver = false } = {}) {
  const file = path.join(dir, LOCK_NAME);
  const mine = { user, computer: os.hostname(), since: new Date().toISOString(), pid: process.pid };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(file, JSON.stringify(mine), { flag: 'wx' });
      return mine;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const held = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
      const stale = !held.since || Date.now() - Date.parse(held.since) > STALE_LOCK_MS;
      if (!stale && !takeOver) {
        throw Object.assign(new Error(`${held.user} has this matter open on ${held.computer} (since ${formatDate(held.since)}). Only one person can work on a matter at a time. Ask them to close it in Cloak, or take it over if they have finished.`), { code: 'LOCKED', heldBy: held });
      }
      await writeLog(dir, { by: user, action: stale ? 'stale-lock-cleared' : 'lock-taken-over', from: held.user || 'unknown' });
      await rm(file, { force: true });
    }
  }
  throw new Error('Could not lock the matter: someone else opened it at the same moment. Wait a few seconds and try again.');
}

// ---------------------------------------------------------------- for the double checker

/** Why export was refused. No real value: the file and line of the first findings; the words are on the Double check tab. */
function refusal(result) {
  const open = result.groups.flatMap((g) => g.places.filter((p) => !p.decided));
  const n = result.counts.undecided;
  const files = result.counts.filesFailing;
  const where = open.slice(0, 3).map((p) => `${p.unit} line ${p.line}`).join('; ');
  return `The double check found ${n} thing${n === 1 ? '' : 's'} still to decide in ${files} file${files === 1 ? '' : 's'} (${where}${open.length > 3 ? '; …' : ''}). Nothing was exported. Open the Double check tab: each finding shows the words, the file and the line, with "Hide it" and "It is fine".`;
}

/** The exact text found at each place of a finding. */
const surfaces = (group) => [...new Set(group.places.map((p) => p.excerpt.slice(p.mark[0], p.mark[1])).filter(Boolean))];

const andList = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wholeWord = (w) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(w)}(?![\\p{L}\\p{N}_])`, 'u');
/** Whole words, exactly as written, outside tags, replaced by their tag. */
function replaceExact(text, list) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.map((h) => escapeRe(h.value)).join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
  const tokenOf = new Map(list.map((h) => [h.value, h.token]));
  return String(text).split(/(\{\{[^{}]*\}\})/).map((part, i) => (i % 2 ? part : part.replace(re, (m) => `{{${tokenOf.get(m)}}}`))).join('');
}

class Session {
  constructor({ dir, user, dataKey, contents, matterId, openedWith }) {
    Object.assign(this, { dir, user, dataKey, matterId, openedWith });
    this.keyFile = path.join(dir, KEY_FILE_NAME);
    this.name = contents.name;
    this.created = contents.created;
    this.files = contents.files || {};       // fingerprint of a file -> its number and status
    this.nextNumber = contents.nextNumber || 1;
    // Review state: who signed the review off, and files a person checked by hand.
    this.review = { complete: null, checked: {}, hideNonLatin: {}, ...contents.review };
    this.testMatter = !!contents.testMatter; // the person says this matter holds made-up test documents only
    this.sources = contents.sources || []; // where documents came from, kept in the encrypted key
    this.chronology = contents.chronology ? Chronology.fromJSON(contents.chronology) : null; // real text: it lives only in the encrypted key
    this.run = null; // the files of the current run, held in memory only
    this.matter = Matter.fromState(contents.state);
    this.crypto = cacheCrypto(dataKey);
    this.open = true;
    this.writing = Promise.resolve(); // the last write to the key file (see keyFileWrite)
  }

  /**
   * One write to the key file at a time. A new password or recovery code goes
   * straight into the file, so a save that read the file before it (the one
   * made when the window is closed halfway through, say) would put the old one
   * back. Each write starts once the one before it has finished.
   */
  keyFileWrite(fn) {
    const run = this.writing.then(() => {
      // Once the matter is closed its key is zeroed: sealing or locking anything with it would make the matter unreadable.
      if (!this.open) throw new Error(CLOSED);
      return fn();
    });
    this.writing = run.catch(() => {});
    return run;
  }

  contents() {
    return { name: this.name, created: this.created, state: this.matter.state(), files: this.files, nextNumber: this.nextNumber, review: this.review, sources: this.sources, testMatter: this.testMatter, chronology: this.chronology?.toJSON() };
  }

  log(action, details = {}) {
    return writeLog(this.dir, { by: this.user, action, ...details });
  }

  async save() {
    await this.keyFileWrite(() => saveKeyFile(this.keyFile, this.dataKey, this.contents()));
  }

  /** The same file always gets the same output number in this matter. */
  numberFor(fingerprint) {
    if (!this.files[fingerprint]) this.files[fingerprint] = { number: this.nextNumber++, first_cloaked: new Date().toISOString(), by: this.user };
    return this.files[fingerprint].number;
  }

  // What was read from a file, kept encrypted so an unchanged file is not
  // read (or put through OCR) again. A reading made by another version of
  // Cloak, or of its readers, is not used: the file is read again.
  cache = {
    get: async (fileHash) => {
      try {
        const entry = this.crypto.decrypt(await readFile(path.join(this.dir, 'cache', `${this.crypto.name(fileHash)}.enc`)));
        return entry.reader === READER ? entry.results : null;
      } catch {
        return null;
      }
    },
    put: async (fileHash, results) => {
      await mkdir(path.join(this.dir, 'cache'), { recursive: true });
      await writeFile(path.join(this.dir, 'cache', `${this.crypto.name(fileHash)}.enc`), this.crypto.encrypt({ reader: READER, results }), { mode: 0o600 });
    },
  };

  /**
   * What the person typed at setup: who the client is, who the other parties are,
   * and whether this matter holds made-up test documents only. The names are
   * kept in the encrypted key, never in the log.
   */
  async setSetup({ client, others, address, ids, testMatter } = {}) {
    const m = this.matter;
    const next = { client: String(client ?? m.setup.client ?? ''), others: String(others ?? m.setup.others ?? ''), address: String(address ?? m.setup.address ?? ''), ids: String(ids ?? m.setup.ids ?? '') };
    const changed = ['client', 'others', 'address', 'ids'].some((k) => next[k] !== (m.setup[k] ?? ''));
    m.setup = next;
    if (testMatter !== undefined) this.testMatter = !!testMatter;
    if (changed) this.review.complete = null;
    await this.save();
    const count = (t) => t.split(/[;\n]/).filter((l) => l.trim()).length;
    await this.log('setup-changed', { client_set: !!next.client.trim(), other_parties: next.others.split('\n').filter((l) => l.trim()).length, client_address_forms: count(next.address), client_id_forms: count(next.ids), test_matter: this.testMatter });
  }

  /**
   * Cloak a folder into this matter. New files reuse the existing key.
   * Nothing is written out: the cloaked text stays in memory until the review
   * is signed off and the copies are exported.
   */
  async cloakFolder({ folder = null, files = null, texts = null, manualSource = null, ...rest }) {
    // The documents: a folder, individual files, or a folder with files added to it.
    folder = folder ? path.resolve(folder) : null;
    files = (files || []).map((f) => path.resolve(f));
    if (!folder && !files.length && !texts?.length) throw new Error('Choose a folder or some files to cloak.');
    if (folder && inside(this.dir, folder)) throw new Error('The matter folder is inside the documents folder. Keep the matter folder (with the key) outside the documents folder: choose or create a matter folder somewhere else.');
    if (files.some((f) => inside(f, this.dir))) throw new Error('One of the chosen files is inside the matter folder. Keep the matter folder (with the key) apart from the documents: choose documents from somewhere else.');
    // Is the folder, or any chosen file, in iManage Drive, OneDrive or Google Drive? It is then a
    // read-only source, and nothing of the matter may sit in that location.
    const location = folder ? await locate(folder, { manual: manualSource }) : null;
    const fileLocations = [];
    for (const f of files) fileLocations.push(await locate(f, { manual: manualSource }));
    for (const loc of [location, ...fileLocations]) if (loc) await assertNotSynced(this.dir, 'The matter folder', { source: loc });
    const synced = [location, ...fileLocations].filter(Boolean).filter((l, i, all) => all.findIndex((x) => x.root === l.root) === i);
    const before = JSON.stringify(this.matter.state().entries);
    const known = new Set(Object.keys(this.files));
    const source = texts?.length ? { cloaked: { kind: 'pasted text', read_only: true }, real: { kind: 'pasted text' } } : files.length ? this.describeFileSource({ folder, files, location, synced }) : this.describeSource(location);
    const run = await cloakFolder({ folder, files, texts, user: this.user, matter: this.matter, session: this, write: false, source: source.cloaked, ...rest });
    run.location = location;
    run.locations = synced;
    run.sourceFolder = folder;
    run.sourceFiles = files;
    run.source = source;
    this.run = run;
    this.sources.push({ when: run.report.when, by: this.user, kind: source.cloaked.kind, folder, files: files.length ? files : undefined, workspace_path: location?.relative || null, how_recognised: location?.how || null });
    this.sources = this.sources.slice(-50);
    for (const f of run.files) {
      f.approved = f.fingerprint ? this.review.checked[f.fingerprint] : undefined;
      f.hideNonLatin = !!(f.fingerprint && this.review.hideNonLatin[f.fingerprint]);
      if (f.fingerprint && this.files[f.fingerprint]) Object.assign(this.files[f.fingerprint], { status: f.status, type: f.type, last_cloaked: run.report.when });
    }
    // New files or new terms mean the review has to be signed off again.
    const changed = before !== JSON.stringify(this.matter.state().entries) || run.files.some((f) => f.fingerprint && f.cloaked && !known.has(f.fingerprint));
    if (changed) this.review.complete = null;
    // Files the reviewer asked to have their non-Latin text hidden are cloaked again.
    for (const f of run.files) if (f.hideNonLatin) renderFile(this.matter, f);
    this.applyExactHides();
    await this.save();
    // Only how many: the firm word list is never written to a log.
    await this.log('cloak-folder', { ...run.report.totals, seconds: run.seconds, firm_words: rest.firmWords?.length ? { in_list: rest.firmWords.length, added: run.firmAdded } : undefined, hidden_as_unusual: this.matter.options.unusual ? run.unusualAdded : undefined });
    return run;
  }

  /**
   * What the report says about where the documents came from. The workspace
   * path usually holds client and matter names, so the report carries it as
   * tags; the real path is kept in the encrypted key and shown in the app.
   */
  describeSource(location) {
    if (!location) return { cloaked: { kind: 'ordinary folder', read_only: true }, real: { kind: 'ordinary folder' } };
    const generic = /^(?:workspace|workspaces|documents|emails|email|correspondence|pleadings|folders?|my drive|shared drives|inbox|sent|drafts|attachments)$/i;
    const m = this.matter;
    const segments = location.relative ? location.relative.split('/') : [];
    const cloaked = segments.map((seg) => {
      if (generic.test(seg)) return seg;
      const have = m.cloak.entries.find((e) => /^PATH_\d+$/.test(e.token) && e.value === seg);
      const token = have?.token || m.cloak.register(m.cloak.nextToken('PATH'), seg, { match: false });
      m.kinds.set(token, 'source folder path');
      return `{{${token}}}`;
    });
    return {
      cloaked: {
        kind: `${location.label} folder`,
        read_only: true,
        recognised_from: location.how.replace(/"[^"]*"/, '"…"'),
        workspace_path: cloaked.join('/'),
        note: 'The real path is kept in the encrypted matter key.',
      },
      real: { kind: `${location.label} folder`, label: location.label, root: location.root, workspace_path: location.relative, how: location.how },
    };
  }

  /**
   * The source when individual files are chosen (alone or with a folder).
   * Paths in a synced location become tags in the report, as for a folder.
   */
  describeFileSource({ folder, files, location, synced }) {
    const parts = synced.map((loc) => this.describeSource(loc));
    const anySynced = parts.length > 0;
    const what = folder ? `a folder and ${files.length} individual file${files.length === 1 ? '' : 's'}` : `${files.length} individual file${files.length === 1 ? '' : 's'}`;
    const first = parts[0]?.real;
    return {
      cloaked: {
        kind: anySynced ? `${what}, some in ${[...new Set(synced.map((l) => l.label))].join(' and ')}` : what,
        read_only: true,
        individual_files: files.length,
        ...(anySynced ? { locations: parts.map((p) => p.cloaked) } : {}),
        note: anySynced ? 'The real paths are kept in the encrypted matter key.' : undefined,
      },
      real: { kind: folder ? 'folder and individual files' : 'individual files', count: files.length, ...(first ? { label: first.label, root: first.root, workspace_path: first.workspace_path, how: first.how } : {}) },
    };
  }

  /** Re-cloak every file in memory after the name map changed. */
  reapply() {
    if (!this.run) return;
    // Anything a person typed into the chronology (a new date, amount or name) is learned first, so it is hidden like everything else.
    this.chronologyFile = null;
    if (this.chronology) {
      const text = this.chronology.document({ forExport: true });
      this.matter.register(this.matter.learn(text, { count: false }));
      this.matter.hideUnusual([text]);
    }
    this.matter.facts.finalize();
    this.matter.facts.syncInto(this.matter.cloak);
    for (const f of this.run.files) renderFile(this.matter, f);
    if (this.chronology) {
      this.chronology.setMissing(this.run.files);
      const cf = this.chronology.asFile();
      renderFile(this.matter, cf);
      cf.out = '000-chronology.cloaked.txt';
      this.chronologyFile = cf;
    }
    this.applyExactHides();
  }

  /** The files the review screen looks at: every file of the run, and the chronology. */
  reviewFiles() {
    const files = this.run?.files || [];
    return this.chronologyFile ? [...files, this.chronologyFile] : files;
  }

  /** What the review screen shows. Real values: this never leaves the machine. */
  reviewData() {
    const files = this.run?.files || [];
    // Words in the chronology that still look like names need a decision too.
    const data = review.reviewData(this.matter, this.reviewFiles());
    const waiting = files.filter((f) => f.status === 'manual' && !f.approved);
    const blockers = [];
    if (data.unsure.length) blockers.push(`${data.unsure.length} word(s) the tool is not sure about still need a decision.`);
    if (data.merges.length) blockers.push(`${data.merges.length} joined name(s) need to be confirmed or split.`);
    if (data.shortForms.length) blockers.push(`${data.shortForms.length} short form(s) that could be two people need to be confirmed.`);
    return {
      ...data,
      files: files.map((f) => ({
        number: f.index, name: f.rel, inside: f.inside, type: f.type, status: f.status, output: f.out || null,
        reasons: f.reasons, ocr: f.proof.ocr, fromCache: !!f.disk?.fromCache, characters: f.proof.characters,
        found: f.proof.found, read: f.proof.read, unit: f.proof.unit, notSure: f.unsure?.length || 0,
        nonLatinShowing: (f.cloaked?.match(NON_LATIN_CHARS) || []).length, nonLatinHidden: !!f.hideNonLatin,
        checkedBy: f.approved ? { ...f.approved, whenText: formatDate(f.approved.when) } : null, willExport: f.status === 'cloaked' || (f.status === 'manual' && !!f.approved),
      })),
      waitingForManualCheck: waiting.length,
      blockers,
      complete: this.review.complete && { ...this.review.complete, whenText: formatDate(this.review.complete.when) },
      source: this.run?.source?.real || null,
      doubleCheck: this.checkBrief(),
      confirm: this.confirmView(data.terms),
    };
  }

  // ------------------------------------------------------------ "Confirm what is hidden"
  //
  // The last step before export: everything that will be hidden, by group. A
  // person ticks each group. The tick is kept with a fingerprint of the group,
  // so a value added or taken off later (on the review screen, in this step or
  // by the double check) takes that group's tick away, and only that group's.

  /** The groups and their ticks. Real values: this never leaves the machine. */
  confirmView(terms = review.reviewData(this.matter, this.reviewFiles()).terms) {
    const groups = review.hiddenGroups(terms, this.review.confirmed || {}).map((g) => ({ ...g, confirmed: g.confirmed && { ...g.confirmed, whenText: formatDate(g.confirmed.when) } }));
    const waiting = groups.filter((g) => !g.confirmed);
    return { groups, toConfirm: waiting.length, waiting: waiting.map((g) => g.label), allConfirmed: !!this.run && !waiting.length };
  }

  /** A person ticks (or unticks) one group. The log records the group and how many values, never a value. */
  async confirmHidden(group, confirmed = true) {
    if (!this.run) throw new Error(NOT_CLOAKED);
    const g = this.confirmView().groups.find((x) => x.id === group);
    if (!g) throw new Error('That group has nothing hidden in it any more. Look at the list again.');
    const ticks = (this.review.confirmed ||= {});
    if (confirmed) ticks[group] = { by: this.user, when: new Date().toISOString(), sig: g.sig };
    else delete ticks[group];
    await this.save();
    await this.log(confirmed ? 'hidden-group-confirmed' : 'hidden-group-unticked', { group, values: g.values.length, places: g.places });
    return this.reviewData();
  }

  /** One change from the review screen, applied across all files. */
  async reviewAction(action) {
    const m = this.matter;
    const done = {
      add: () => {
        const written = norm(action.text);
        const had = m.cloak.byValue.get(written.toLowerCase());
        review.addTerm(m, action.text, action.kind);
        // A word the key already holds, but which was left readable where it may be an ordinary word
        // ("Abu drove the lorry", "bill was wrong"), is hidden as written: the person said to hide it.
        if (had && /^(?:PERSON|COMPANY)_/.test(had) && this.run?.files.some((f) => f.cloaked && wholeWord(written).test(f.cloaked.replace(TOKEN_RE, ' ')))) this.addExactHide(written, had);
      },
      remove: () => {
        // "Don't hide" must be confirmed; twice for numbers and IDs found by a pattern rule.
        const term = this.reviewData().terms.find((t) => t.tag === action.tag.split('.')[0]);
        const needed = term?.patternRule ? 2 : 1;
        if ((action.confirmations || 0) < needed) throw Object.assign(new Error(`Confirm ${needed === 2 ? 'twice ' : ''}before this stops being hidden. Press "Don't hide" again and answer yes${needed === 2 ? ' to both questions' : ''}.`), { code: 'CONFIRM', needed });
        review.removeTerm(m, action.tag);
      },
      merge: () => review.mergeTags(m, action.from, action.into),
      split: () => review.splitForm(m, action.tag),
      confirmMerge: () => review.confirmMerge(m, action.tag),
      confirmGroup: () => review.confirmGroup(m, action.into),
      hideNonLatin: () => {
        const f = this.run?.files.find((x) => x.index === action.number);
        if (!f?.fingerprint) throw new Error(NOT_IN_RUN);
        f.hideNonLatin = true;
        this.review.hideNonLatin[f.fingerprint] = true;
      },
      confirmShortForm: () => review.confirmShortForm(m, action.tag, action.also),
      fine: () => review.markFine(m, action.text),
      // A person chose to leave one blurred fact visible; the matter records who.
      unblurFact: () => { if (!m.facts.on) throw new Error('This matter is Standard, so it does not blur facts: there is nothing to show.'); m.facts.unblur(action.kind, action.key, this.user); },
      reblurFact: () => m.facts.reblur(action.kind, action.key),
    }[action.type];
    if (!done) throw new Error(`Cloak did not recognise that review action. ${TRY_AGAIN}`);
    done();
    this.review.complete = null;
    this.reapply();
    await this.save();
    // The log records what kind of change was made, never the value.
    await this.log('review-change', { change: action.type, tag: action.tag || action.into || undefined, file_number: action.number ? this.files[this.run.files.find((x) => x.index === action.number)?.fingerprint]?.number : undefined });
    return this.reviewData();
  }

  // ------------------------------------------------------------ quick manual redaction
  //
  // A reviewer selects text in the document viewer and presses "Hide this". It
  // goes through the same "add" as the box at the top of the review screen (as
  // "something else": the exact words), so it gets a tag, is listed under
  // Everything replaced and can be shown again with "Don't hide". Like every
  // review change it takes the sign-off away, and with it the double check:
  // the review is finished again and the double check run again before export.

  /** The parts of the matter a manual hide can change, as text, to compare and put back. */
  hideSnapshot() {
    const m = this.matter;
    return { state: JSON.stringify({ ...m.state(), counters: null }), keep: [...m.keep], safeWords: [...m.safeWords], exactHides: JSON.stringify(this.review.exactHides || []) };
  }

  /** Hide the selected text everywhere in the matter. Returns where it was hidden, and an id for Undo. */
  async hideSelection(text) {
    if (!this.run) throw new Error(NOT_CLOAKED);
    const value = review.selectionToHide(text);
    const outside = (f) => (f.cloaked ? f.cloaked.replace(TOKEN_RE, ' ') : '');
    const anyCase = new RegExp(wholeWord(value).source, 'iu');
    if (!this.run.files.some((f) => anyCase.test(outside(f)))) {
      throw Object.assign(new Error('Cloak cannot find that text as whole words still showing in the files. Select whole words that are not already hidden.'), { code: 'SELECTION' });
    }
    const before = this.hideSnapshot();
    const had = this.matter.cloak.byValue.get(value.toLowerCase());
    const count = (base) => this.run.files.map((f) => (f.cloaked ? [...f.cloaked.matchAll(TOKEN_RE)].filter((x) => x[1].split('.')[0] === base).length : 0));
    const was = had ? count(had.split('.')[0]) : null;
    const signedOff = !!this.review.complete;
    await this.reviewAction({ type: 'add', text: value, kind: 'OTHER' });
    const token = this.matter.cloak.byValue.get(value.toLowerCase());
    // Still showing as written (in lower case, or where the word reads as an ordinary word): its exact text goes under the same tag.
    if (token && this.run.files.some((f) => wholeWord(value).test(outside(f)))) {
      this.addExactHide(value, token);
      this.reapply();
      await this.save();
    }
    const base = token ? token.split('.')[0] : null;
    const now = base ? count(base) : this.run.files.map(() => 0);
    const added = now.map((n, i) => Math.max(0, n - (was ? was[i] : 0)));
    const places = added.reduce((a, b) => a + b, 0);
    const created = !had && base ? base : null;
    if (!places) {
      // Nothing was hidden after all: put everything back as it was (the review stays reopened, which is the safe side).
      review.undoAdd(this.matter, { token: created, keep: before.keep, safeWords: before.safeWords });
      this.review.exactHides = JSON.parse(before.exactHides);
      this.reapply();
      await this.save();
      throw Object.assign(new Error('Cloak could not hide that text: it is not found as whole words still showing. Select whole words, or type it in the box at the top of the review screen.'), { code: 'SELECTION' });
    }
    this.lastHide = { id: randomUUID(), value, token: created, before, after: this.hideSnapshot() };
    await this.log('manual-hide', { places, files: added.filter((n) => n > 0).length, new_tag: !!created });
    return { id: this.lastHide.id, value, tag: base, places, files: added.filter((n) => n > 0).length, wasSignedOff: signedOff, review: this.reviewData() };
  }

  /** Undo the last manual hide, and only that: refused once anything else has changed in the matter. */
  async undoHide(id) {
    const last = this.lastHide;
    if (!last || last.id !== id) throw new Error('There is nothing to undo: that hide was already undone, or another change came after it. To show a word again, find it on the Everything replaced tab and press "Don\'t hide".');
    const now = this.hideSnapshot();
    if (now.state !== last.after.state || now.exactHides !== last.after.exactHides) {
      this.lastHide = null;
      throw new Error('Something else in the matter has changed since, so Undo could take back more than that one hide. To show it again, find it on the Everything replaced tab and press "Don\'t hide".');
    }
    review.undoAdd(this.matter, { token: last.token, keep: last.before.keep, safeWords: last.before.safeWords });
    this.review.exactHides = JSON.parse(last.before.exactHides);
    this.lastHide = null;
    this.review.complete = null; // the sign-off is not given back: finish the review and run the double check again
    this.reapply();
    await this.save();
    await this.log('review-change', { change: 'undo-manual-hide' });
    return { value: last.value, review: this.reviewData() };
  }

  // ------------------------------------------------------------ chronology

  /** Build the first version of the chronology from every readable file of the run. */
  async buildChronology() {
    if (!this.run) throw new Error(NOT_CLOAKED);
    this.chronology = Chronology.build({ files: this.run.files, matter: this.matter });
    this.review.complete = null;
    this.reapply();
    await this.save();
    await this.log('chronology-built', { rows: this.chronology.active().length });
    return this.chronologyView();
  }

  /** The chronology as the screen shows it. Real text: it never leaves this machine. */
  chronologyView({ undated = false } = {}) {
    const c = this.chronology;
    if (!c) return null;
    return { rows: c.table({ undated }), missing: c.missing, notUnderstood: c.notUnderstood().length, confirmed: c.confirmed && { ...c.confirmed, whenText: formatDate(c.confirmed.when) }, dated: c.dated().length, undated: c.undated().length, conflicts: c.active().filter((r) => r.conflict).length, removed: c.rows.filter((r) => r.removed).length };
  }

  /** One change to the chronology. The log records the kind of change and who made it, never the text. */
  async chronologyAction(action) {
    const c = this.chronology;
    if (!c) throw new Error('There is no chronology yet. Press "Build the chronology" on the Chronology tab first.');
    const by = this.user;
    ({
      edit: () => c.edit(action.id, action.patch, by),
      merge: () => c.merge(action.ids, by),
      remove: () => c.remove(action.id, by),
      restore: () => c.restore(action.id, by),
      add: () => c.add(action.row, by),
      confirm: () => c.confirm(by),
    }[action.type] || (() => { throw new Error(`Cloak did not recognise that change to the chronology. ${TRY_AGAIN}`); }))();
    if (action.type !== 'confirm') this.review.complete = null;
    this.reapply();
    await this.save();
    await this.log(`chronology-${action.type}`);
    return this.chronologyView();
  }

  /** A person has read a file that needed a manual check and accepts it. */
  async approveFile(number, { confirmation } = {}) {
    const f = this.run?.files.find((x) => x.index === number);
    if (!f) throw new Error(NOT_IN_RUN);
    if (f.status !== 'manual') throw new Error(f.status === 'cloaked' ? 'That file does not need a manual check: it was read in full and will be exported.' : 'That file could not be fully read, so it cannot be approved. The Files tab says why. Save it in a form Cloak can read (for example, remove its password, or save it as .docx or PDF), put it back in the folder and cloak the folder again.');
    // Text in a script the tool cannot check is still showing: a tick is
    // not enough, the reviewer has to type the word.
    const showing = (f.cloaked?.match(NON_LATIN_CHARS) || []).length;
    if (showing && String(confirmation || '').trim().toUpperCase() !== APPROVE_WORD) {
      throw Object.assign(new Error(`This file still shows ${showing} character(s) of non-Latin text. Press "Hide all non-Latin text", or type ${APPROVE_WORD} to approve the file as it is.`), { code: 'TYPE_TO_CONFIRM' });
    }
    f.approved = { by: this.user, when: new Date().toISOString(), reasons: f.reasons, nonLatinShowing: showing };
    this.review.checked[f.fingerprint] = f.approved;
    this.lastCheck = null; // one more file will be exported: the double check must read it
    if (!f.out) f.out = `${String(this.numberFor(f.fingerprint)).padStart(3, '0')}-${f.type}.cloaked.txt`;
    await this.save();
    await this.log('file-checked-by-hand', { file_number: this.files[f.fingerprint].number, non_latin_text_showing: showing });
    return this.reviewData();
  }

  /** Sign the review off. Refused while anything is still undecided. */
  async completeReview() {
    const data = this.reviewData();
    if (!this.run) throw new Error(NOT_CLOAKED);
    if (data.blockers.length) throw new Error(`The review is not finished. ${data.blockers.join(' ')} Decide them on the tabs with an amber number, then press Finish review again.`);
    this.review.complete = { by: this.user, when: new Date().toISOString() };
    await this.save();
    await this.log('review-completed', { terms: data.terms.length, files: data.files.length });
    return this.reviewData();
  }

  /**
   * Write the cloaked copies to a folder. Only after the review is signed
   * off, only files that were fully read (or checked by hand), and only once
   * the double check has passed on exactly what is written: every file
   * passes, or a person has decided every finding.
   */
  async export({ outDir, only = 'all' }) {
    if (!this.run) throw new Error('Cloak a folder first.');
    if (!this.review.complete) throw new Error('Nothing can be exported until the review is finished.');
    // The licence, a rule of its own: an evaluation copy (no licence, or one
    // that has ended) exports test matters only, whatever any other check
    // says. The app sets this.licence from the licence on this computer;
    // unset means an evaluation copy. Restoring a draft never asks.
    assertLicenceAllowsExport({ licence: this.licence, testMatter: this.testMatter });
    if (only === 'chronology' && !this.chronology?.confirmed) throw new Error('Confirm the chronology first.');
    outDir = path.resolve(outDir);
    if (inside(this.dir, outDir) || inside(outDir, this.dir)) throw new Error('The cloaked copies must not go into the matter folder. The key must never sit with the cloaked files.');
    await assertNotSynced(outDir, 'The folder for the cloaked copies', { source: this.run.location });
    for (const loc of this.run.locations || []) await assertNotSynced(outDir, 'The folder for the cloaked copies', { source: loc });
    // Never beside a chosen file, or inside the folder the documents came from.
    if ((this.run.sourceFiles || []).some((f) => path.dirname(f) === outDir)) throw new Error('The cloaked copies must not go in the same folder as one of the documents you chose. Choose a different folder to save them in.');
    // The double check runs again on what is about to be written. It is one condition of its own: any other
    // condition on export (a licence that allows test matters only, for example) is checked as well, not instead.
    const checked = await this.checkExport(only);
    if (!checked.result.passed) {
      const c = checked.result.counts;
      await this.log('export-refused', { reason: 'double check', still_to_decide: c.undecided, files: c.filesFailing });
      throw Object.assign(new Error(refusal(checked.result)), { code: 'DOUBLE_CHECK', counts: c });
    }
    // What is hidden must have been confirmed by a person, group by group, as it is now.
    const confirm = this.confirmView();
    if (confirm.toConfirm) {
      await this.log('export-refused', { reason: 'not confirmed', groups: confirm.toConfirm });
      throw Object.assign(new Error(`Confirm what is hidden first. ${andList(confirm.waiting)} ${confirm.toConfirm === 1 ? 'is' : 'are'} not ticked yet. Open the Confirm tab, check each group and tick it. Nothing was exported.`), { code: 'CONFIRM_HIDDEN', waiting: confirm.waiting });
    }
    const { plan, report, marker, result } = checked;
    const written = await writeOutput(outDir, [...plan.files, ...plan.extra], report, marker, MARKER_NAME, (f) => plan.extra.includes(f) || plan.allowed(f));
    // Counts only: never a value.
    await this.log('exported', { only, files_written: written.length, files_held_back: only === 'chronology' ? 0 : plan.files.filter((f) => f.cloaked && !plan.allowed(f)).length, double_checked: true, found: result.counts.places, marked_fine: result.counts.markedFine, hidden_in_double_check: this.checkState().hidden, test_matter: this.testMatter });
    // For the local connector (feature 6): a fingerprint of every file as written, with the sign-off and the double
    // check it passed. The app keeps it in its own data folder; the connector serves nothing that does not match it.
    const connector = await buildExportRecord({ outDir, written, markerName: MARKER_NAME, matterId: this.matterId, testMatter: this.testMatter, level: this.matter.options.level, only, reviewed: this.review.complete, doubleCheck: report.double_check, cloakVersion: VERSION });
    return { outDir, written, heldBack: only === 'chronology' ? 0 : plan.files.filter((f) => !f.container && !plan.allowed(f)).length, doubleCheck: report.double_check, connector };
  }

  // ------------------------------------------------------------ the double checker (feature 4)
  //
  // A second, independent check of everything an export would write. Its
  // findings hold real text: they stay in memory and on this screen. The
  // approvals ("It is fine") are kept in the encrypted matter with who and
  // when; the log gets counts only. Any change to the review takes the
  // sign-off away, and with it the double check and its approvals.

  /** The double check of the current review sign-off. A new sign-off starts it again. */
  checkState() {
    const signedOff = this.review.complete?.when || null;
    if (!this.review.doubleCheck || this.review.doubleCheck.forReview !== signedOff) this.review.doubleCheck = { forReview: signedOff, approvals: {}, hidden: 0, last: null };
    return this.review.doubleCheck;
  }

  /** What an export would write: the files, the confirmed chronology, the context sheet, and one unit per file for the checker. */
  exportPlan(only = 'all') {
    const files = this.run.files;
    const allowed = (f) => only !== 'chronology' && (f.status === 'cloaked' || (f.status === 'manual' && !!f.approved));
    // The confirmed chronology is its own document, cloaked like any other file.
    const extra = [];
    if (this.chronology?.confirmed && this.chronologyFile) extra.push(this.chronologyFile);
    const toWrite = [...files.filter(allowed), ...extra];
    // Strict: the context sheet for the AI goes with every export.
    if (this.matter.facts.on) extra.push({ out: '000-context-sheet.cloaked.txt', cloaked: contextSheet(this.matter, toWrite.filter((f) => f.cloaked), { version: VERSION }), status: 'cloaked', sheet: true });
    const written = [...files.filter((f) => allowed(f) && f.out && f.cloaked), ...extra.filter((f) => f.out && f.cloaked)];
    const units = written.map((f) => (f.sheet ? sheetUnit(f) : f === this.chronologyFile ? documentUnit(f, { title: 'Chronology (confirmed)', label: 'Chronology' }) : documentUnit(f)));
    return { only, files, allowed, extra, written, units };
  }

  /** cloak-report.json for an export, saying who reviewed it and who double-checked it. */
  exportReport(plan, result, when) {
    const state = this.checkState();
    const approvers = [...new Set(result.groups.flatMap((g) => g.places.filter((p) => p.decided).map((p) => p.decided.by)))];
    const double = {
      statement: `Double-checked by ${this.user} on ${formatDate(when)}.`,
      by: this.user,
      when,
      when_text: formatDate(when),
      files_checked: result.counts.files,
      found: result.counts.places,
      marked_fine_by_a_person: result.counts.markedFine,
      hidden_during_the_double_check: state.hidden,
      fine_marked_by: approvers,
      checks: ['key sweep', 'pattern sweep', 'leftover names', 'every part of every file', 'tags'],
      ai_used: false,
    };
    const note = `Reviewed by ${this.review.complete.by} on ${formatDate(this.review.complete.when)}. ${double.statement}`;
    const report = buildReport({ matter: this.matter, files: plan.files, total: this.run.total, user: this.user, seconds: this.run.seconds, cached: this.run.cached, source: this.run.source.cloaked, review: note });
    // What the double check hid by its exact text is hidden in what the report says about each file too (part names, reasons).
    const hides = (this.review.exactHides || []).filter((h) => this.matter.cloak.byToken.has(h.token)).sort((a, b) => b.value.length - a.value.length);
    if (hides.length) {
      for (const e of report.files) {
        e.name = replaceExact(e.name, hides);
        e.reasons = e.reasons.map((r) => replaceExact(r, hides));
        e.proof.could_not_be_read = e.proof.could_not_be_read.map((r) => replaceExact(r, hides));
        e.proof.parts_read = e.proof.parts_read.map((r) => replaceExact(r, hides));
      }
    }
    report.level = this.matter.options.level;
    report.licence = licenceForReport(this.licence); // the licensee and licence ID, or "evaluation copy"
    if (this.matter.facts.on) report.facts = { dates_version: this.matter.facts.datesVersion, un_blurred: this.matter.facts.unblurred.map((u) => ({ kind: u.kind, by: u.by, when: u.when })) };
    // The person's own statement that the documents are made up. Cloak cannot tell.
    report.test_matter = this.testMatter;
    report.double_check = double;
    return report;
  }

  exportMarker(report) {
    const d = report.double_check;
    return `Cloak ${VERSION}\n\n${report.review.split(' Double-checked by ')[0]}\n${d.statement}\nChecked: ${d.files_checked} files. Found: ${d.found}. Marked as fine by a person: ${d.marked_fine_by_a_person}. Hidden during the double check: ${d.hidden_during_the_double_check}.\nMade-up test documents only: ${report.test_matter ? 'yes' : 'no'}.\nNo AI was used.\n`;
  }

  /**
   * Run the double check on what an export would write. The report and the
   * marker file are written last, with the counts, so they are read twice:
   * once to count, and again as they will be written.
   */
  async checkExport(only = 'all') {
    const state = this.checkState();
    const plan = this.exportPlan(only);
    const when = new Date().toISOString();
    const docs = inspect(this.matter, plan.units);
    const generated = (report, marker) => inspect(this.matter, [reportUnit(JSON.stringify(report, null, 2)), markerUnit(marker, MARKER_NAME), namesUnit([...plan.written.map((f) => f.out), 'cloak-report.json', MARKER_NAME])]);
    const options = { approvals: state.approvals };
    let report = this.exportReport(plan, verdict(this.matter, [docs], options), when);
    let result = verdict(this.matter, [docs, generated(report, this.exportMarker(report))], options);
    report = this.exportReport(plan, result, when);
    const marker = this.exportMarker(report);
    result = verdict(this.matter, [docs, generated(report, marker)], options);
    this.lastCheck = { result, when, by: this.user, only, forReview: state.forReview };
    state.last = { when, by: this.user, only, ...result.counts, passed: result.passed };
    await this.save();
    await this.log('double-check', { only, files_checked: result.counts.files, found: result.counts.places, distinct: result.counts.groups, still_to_decide: result.counts.undecided, marked_fine: result.counts.markedFine, passed: result.passed });
    return { plan, report, marker, result };
  }

  /** "Run the double check": everything an export of all files would write is checked. Nothing is written. */
  async doubleCheck({ only = 'all' } = {}) {
    if (!this.run) throw new Error('Cloak a folder first.');
    if (!this.review.complete) throw new Error('Finish the review first. The double check reads what would be exported.');
    await this.checkExport(only);
    return this.checkView();
  }

  /** The last double check as the screen shows it. Real text: it never leaves this machine. */
  checkView() {
    const last = this.lastCheck;
    if (!last || !this.review.complete || last.forReview !== this.checkState().forReview) return { ran: false };
    const r = last.result;
    const shown = (p) => ({ ...p, decided: p.decided && { ...p.decided, whenText: formatDate(p.decided.when) } });
    return {
      ran: true, passed: r.passed, only: last.only, by: last.by, whenText: formatDate(last.when), counts: r.counts, hidden: this.checkState().hidden,
      units: r.units,
      groups: r.groups.map((g) => ({ ...g, places: g.places.slice(0, 40).map(shown), more: Math.max(0, g.places.length - 40) })),
    };
  }

  /** For the finish bar: has the double check run on this sign-off, and what did it find. Counts only. */
  checkBrief() {
    if (!this.review.complete) return null;
    const view = this.checkView();
    return view.ran ? { ran: true, passed: view.passed, by: view.by, whenText: view.whenText, counts: view.counts, hidden: view.hidden } : { ran: false };
  }

  /**
   * A person decides one finding (everywhere it was found):
   *   fine  - it is not confidential; kept with who and when, for these places
   *   hide  - hide it like the review screen's "add" (kind: PERSON, COMPANY or
   *           OTHER for a possible name), cloak again and check again
   * Hiding keeps the review signed off unless it gives the review something
   * new to decide (a name joined to another, say): then the review must be
   * finished again, and the double check starts again.
   */
  async decideFinding({ key, decision, kind } = {}) {
    if (!this.run || !this.review.complete) throw new Error('Finish the review first.');
    if (!this.lastCheck || this.lastCheck.forReview !== this.checkState().forReview) await this.checkExport('all');
    const only = this.lastCheck.only;
    const group = this.lastCheck.result.groups.find((g) => g.key === key);
    if (!group) throw new Error('That finding is no longer there. Run the double check again.');
    const state = this.checkState();
    if (decision === 'fine') {
      const before = state.approvals[key];
      state.approvals[key] = { by: this.user, when: new Date().toISOString(), check: group.check, places: [...new Set([...(before?.places || []), ...group.places.map((p) => p.place)])] };
      await this.save();
      await this.log('double-check-fine', { check: group.check, places: group.places.length });
      await this.checkExport(only);
      return { check: this.checkView(), review: this.reviewData() };
    }
    if (decision !== 'hide') throw new Error('Choose "Hide it" or "It is fine".');
    if (!group.fixable) {
      throw new Error({
        tag: 'A tag problem cannot be hidden. Leave the file out, or mark it as fine if you are sure.',
        who: 'Cloak writes this name in the report on purpose: who reviewed, who double-checked, or the firm on the licence. Hiding cannot change it. Mark it as fine if it may go with the copies, or leave the report out when you send them.',
        generated: 'Cloak writes this from tags and numbers, so hiding cannot change it. Mark it as fine if you are sure.',
      }[group.whyNot] || 'This cannot be hidden. Mark it as fine if you are sure.');
    }
    // What the review has waiting before the change: only something new reopens it.
    const waiting = () => { const d = this.reviewData(); return new Set([...d.unsure.map((u) => `u|${u.text}`), ...d.merges.map((m) => `m|${m.tag}`), ...d.shortForms.map((a) => `s|${a.tag}|${a.also}`)]); };
    const before = waiting();
    const isNew = () => [...waiting()].some((k) => !before.has(k));
    const how = this.hideFinding(group, kind);
    this.reapply();
    state.hidden += 1;
    let reopened = isNew();
    let current = false;
    if (!reopened) {
      // If the same words still show (a name in lower case, for one), their exact text is hidden under the tag.
      await this.checkExport(only);
      current = true;
      const still = this.lastCheck.result.groups.find((g) => g.key === key && g.undecided);
      if (still && how.token) {
        for (const s of surfaces(still)) this.addExactHide(s, how.token);
        this.reapply();
        reopened = isNew();
        current = false;
      }
    }
    // Something new for the review to decide: it must be finished again, and the double check run again.
    if (reopened) this.review.complete = null;
    await this.save();
    await this.log('double-check-hide', { check: group.check, as: how.as, review_reopened: reopened });
    if (!reopened && !current) await this.checkExport(only);
    return { check: this.checkView(), review: this.reviewData(), reopened };
  }

  /** Hide what one finding found, the way the review screen would. Returns the tag it now has, when that is known. */
  hideFinding(group, kind) {
    const m = this.matter;
    if (group.check === 'name') {
      const as = ['PERSON', 'COMPANY', 'OTHER'].includes(kind) ? kind : group.hideAs || 'PERSON';
      return { as, token: review.addTerm(m, group.value, as) };
    }
    if (group.check === 'pattern') return { as: group.type, token: m.addId(group.type, group.value) };
    if (group.check === 'fact') {
      // The new way of writing it becomes another form of the same fact ({{DATE_1.C}}).
      for (const s of surfaces(group)) m.facts.learn(s);
      return { as: group.fact, token: null };
    }
    // A value the key holds but the text shows anyway (in lower case, or a folder name): its exact text is hidden under its tag.
    for (const s of surfaces(group)) this.addExactHide(s, group.token);
    return { as: 'key value', token: group.token };
  }

  addExactHide(value, token) {
    const list = (this.review.exactHides ||= []);
    if (value && token && !list.some((h) => h.value === value && h.token === token)) list.push({ value, token, by: this.user, when: new Date().toISOString() });
  }

  /** Exact text the double check was told to hide where the key search does not reach it. Applied after every cloaking. */
  applyExactHides() {
    const list = (this.review.exactHides || []).filter((h) => this.matter.cloak.byToken.has(h.token)).sort((a, b) => b.value.length - a.value.length);
    if (!list.length) return;
    for (const f of [...(this.run?.files || []), ...(this.chronologyFile ? [this.chronologyFile] : [])]) {
      if (f.name) f.name = replaceExact(f.name, list);
      if (!f.cloaked) continue;
      f.cloaked = replaceExact(f.cloaked, list);
      // What was hidden as written no longer waits on the "not sure" list.
      listUnsure(this.matter, f);
      f.tags = {};
      for (const t of f.cloaked.matchAll(/\{\{([A-Z][A-Z0-9_]*?)_(\d+)(?:\.[A-Z0-9_]+)?\}\}/g)) f.tags[`${t[1]}_${t[2]}`] = (f.tags[`${t[1]}_${t[2]}`] || 0) + 1;
    }
  }

  /** Set a new matter password. The old one stops working. The log records who, never the password. */
  async changePassword(newPassword) {
    await this.keyFileWrite(() => setPassword(this.keyFile, this.dataKey, newPassword));
    await this.log('password-changed');
  }

  /** Returns a new recovery code; the old one stops working. The log records who, never the code. */
  async newRecoveryCode() {
    const code = await this.keyFileWrite(() => replaceRecoveryCode(this.keyFile, this.dataKey));
    await this.log('recovery-code-replaced');
    return code;
  }

  /** Remove everything cached for this matter. */
  async clearCache() {
    if (!this.open) throw new Error(CLOSED);
    await rm(path.join(this.dir, 'cache'), { recursive: true, force: true });
    await this.log('cache-cleared');
  }

  async close() {
    if (this.closing) return this.closing;
    if (!this.open) return;
    this.closing = (async () => {
      try {
        // The last save. The matter counts as closed the moment it ends, in the same turn of the
        // key file queue, so no other write can start before the key is wiped below.
        await this.keyFileWrite(async () => {
          try {
            await saveKeyFile(this.keyFile, this.dataKey, this.contents());
          } finally {
            this.open = false;
          }
        });
        await this.log('closed');
      } finally {
        // Even if the last save fails: let go of the lock and wipe the key.
        this.open = false;
        // (Windows can refuse for a moment while another handle on the file is closing: try again.)
        await rm(path.join(this.dir, LOCK_NAME), { force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
        this.dataKey.fill(0);
      }
    })();
    return this.closing;
  }
}

/**
 * Start a new matter. Returns the open session and the recovery code, which
 * is shown once: print it and keep it with the matter file or in the safe.
 */
export async function createMatter({ dir, name = '', password, options = {}, user = os.userInfo().username, kdf, testMatter = false, client = '', others = '' }) {
  dir = path.resolve(dir);
  // The key must never be saved where a sync app would upload it.
  await assertNotSynced(dir, 'The matter folder');
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).includes(KEY_FILE_NAME)) throw new Error('This folder already holds a matter (it has a matter.cloakkey file). Open it with its password instead, or choose an empty folder for a new matter.');
  const first = new Matter({ options: { level: 'strict', ...options } });
  first.setup = { client, others };
  const contents = { name, created: new Date().toISOString(), state: first.state(), files: {}, nextNumber: 1, testMatter: !!testMatter };
  const { recoveryCode, dataKey, matterId } = await createKeyFile(path.join(dir, KEY_FILE_NAME), { password, contents, ...(kdf ? { kdf } : {}) });
  await writeLog(dir, { by: user, action: 'matter-created', matter: matterId });
  await takeLock(dir, user);
  return { session: new Session({ dir, user, dataKey, contents, matterId, openedWith: 'password' }), recoveryCode };
}

/** Open an existing matter with its password or its recovery code. */
export async function openMatter({ dir, password, recoveryCode, user = os.userInfo().username, takeOver = false }) {
  dir = path.resolve(dir);
  await assertNotSynced(dir, 'This matter folder');
  await stat(path.join(dir, KEY_FILE_NAME)).catch(() => { throw new Error('There is no matter key in this folder (no matter.cloakkey file). Choose the folder that holds it, or create a new matter.'); });
  let opened;
  try {
    opened = await openKeyFile(path.join(dir, KEY_FILE_NAME), { password, recoveryCode });
  } catch (err) {
    if (err.code === 'WRONG_SECRET') await writeLog(dir, { by: user, action: 'open-failed', with: recoveryCode ? 'recovery code' : 'password' });
    throw err;
  }
  await takeLock(dir, user, { takeOver });
  await writeLog(dir, { by: user, action: 'opened', with: opened.openedWith === 'recovery' ? 'recovery code' : 'password' });
  return new Session({ dir, user, ...opened });
}
