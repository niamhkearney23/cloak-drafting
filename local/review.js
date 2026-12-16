// What a person can do on the review screen, and what the screen shows.
//
// Every change is applied to the shared name map, so it takes effect in every
// file of the matter at once.

import { createHash } from 'node:crypto';
import { Cloak, FIRM_KIND, Matter, TOKEN_RE, norm, personKey, companyKey } from './engine.js';

const baseOf = (token) => token.split('.')[0];
const typeOf = (token) => baseOf(token).replace(/_\d+$/, '');

/** Replace the map's entries, keeping the counters so numbers are never reused. */
function rebuild(matter, entries) {
  const counters = new Map(matter.cloak.counters);
  matter.cloak = Cloak.fromJSON({ entries });
  for (const [k, n] of counters) if (n > (matter.cloak.counters.get(k) || 0)) matter.cloak.counters.set(k, n);
}

function freeName(taken, wanted) {
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n++) if (!taken.has(`${wanted}${n}`)) return `${wanted}${n}`;
}

// What a number typed into a group of the "Confirm what is hidden" step is hidden as.
const MYKAD = /^\d{6}[-\s]?\d{2}[-\s]?\d{4}$/;
const TYPED_KINDS = {
  ADDRESS: () => 'ADDRESS',
  ID: (v) => (MYKAD.test(v) ? 'NRIC' : 'PASSPORT'),
  CONTACT: (v) => (v.includes('@') ? 'EMAIL' : 'PHONE'),
  NUMBER: (v) => (/^[\d\s-]+$/.test(v) ? 'ACCOUNT' : 'CASE'),
};

/**
 * Hide a term the tool missed. kind: PERSON, COMPANY or OTHER; or, from the
 * "Confirm what is hidden" step, ADDRESS, ID (IC or passport), CONTACT (phone
 * or email) or NUMBER (bank or case number), hidden as that kind of number.
 */
export function addTerm(matter, text, kind = 'OTHER') {
  const value = norm(text);
  if (value.length < 2) throw new Error('Type the word or name to hide.');
  if (TOKEN_RE.test(value)) { TOKEN_RE.lastIndex = 0; throw new Error('That is already a tag.'); }
  TOKEN_RE.lastIndex = 0;
  // Taking a word back off the "leave as it is" lists.
  matter.keep = matter.keep.filter((k) => k.toLowerCase() !== value.toLowerCase());
  matter.safeWords = matter.safeWords.filter((k) => k.toLowerCase() !== value.toLowerCase());
  const existing = matter.cloak.byValue.get(value.toLowerCase());
  if (existing) return existing;
  let token;
  if (kind === 'PERSON') { token = matter.addPerson(value, 'added in review'); matter.linkCommonFirstNames(); }
  else if (kind === 'COMPANY') token = matter.addCompany(value);
  else if (TYPED_KINDS[kind]) token = matter.addId(TYPED_KINDS[kind](value), value);
  else token = matter.cloak.register(matter.cloak.nextToken('TERM'), value);
  if (!matter.kinds.has(baseOf(token))) matter.kinds.set(baseOf(token), 'added in review');
  return token;
}

// Quick manual redaction: text a reviewer selected in the document viewer.
const SELECTION_MAX = 200;
const OPENERS = { '(': ')', '[': ']' };
const CLOSERS = { ')': '(', ']': '[' };
const EDGE_JUNK = /[\s"'“”‘’«»,.;:!?*•·–—_/\\|-]/u;
const refuse = (text) => Object.assign(new Error(text), { code: 'SELECTION' });

/**
 * What to hide from a selection, or a plain refusal. The selection is trimmed of
 * spaces and of punctuation at its ends (a bracket stays when its partner is
 * inside: "Maju (M)"). Refused: a selection that holds part of a tag, runs over
 * more than one line, has no letter or digit, or is shorter than 3 characters.
 */
export function selectionToHide(raw) {
  let s = String(raw ?? '');
  if (/[{}]/.test(s)) throw refuse('Your selection includes part of a tag that is already hidden. Select only words that are still showing.');
  s = s.trim();
  if (/[\r\n\u2028\u2029\v\f]/.test(s)) throw refuse('Your selection runs over more than one line. Select the words on one line, then hide the next line on its own.');
  while (s) {
    const a = s[0];
    const z = s[s.length - 1];
    if (a && (EDGE_JUNK.test(a) || (OPENERS[a] && !s.includes(OPENERS[a])))) s = s.slice(1);
    else if (z && (EDGE_JUNK.test(z) || (CLOSERS[z] && !s.includes(CLOSERS[z])))) s = s.slice(0, -1);
    else if (s.length > 1 && OPENERS[a] === z && !/[()[\]]/.test(s.slice(1, -1))) s = s.slice(1, -1); // "(Ahmad)": the word inside
    else break;
  }
  if (!/[\p{L}\p{N}]/u.test(s)) throw refuse('There is nothing to hide in that selection: it is only spaces or punctuation.');
  if ([...s].length < 3) throw refuse('That is too short to hide (1 or 2 characters): it would hide those letters wherever they stand alone. Select the whole word or name. To hide a two-letter initial on purpose, type it in the box at the top of the review screen.');
  if (s.length > SELECTION_MAX) throw refuse(`That selection is too long (more than ${SELECTION_MAX} characters). Select a name, number or short phrase, not a passage.`);
  return norm(s);
}

/**
 * Undo one addTerm: the tag it made (if it made one) goes, and the "leave as it
 * is" lists are put back as they were. Unlike removeTerm, nothing is
 * remembered as "do not hide", and the tag number is still never reused.
 */
export function undoAdd(matter, { token = null, keep, safeWords }) {
  matter.resetIndexes();
  if (token) {
    rebuild(matter, matter.cloak.toJSON().entries.filter((e) => baseOf(e.token) !== token));
    matter.kinds.delete(token);
  }
  matter.keep = [...keep];
  matter.safeWords = [...safeWords];
}

// ------------------------------------------------- "Confirm what is hidden"
//
// Everything the export will hide, grouped by what it is. A reviewer ticks each
// group to confirm it. The tick is kept with a fingerprint of what the group
// held, so any change to a group (a value added or taken off, by any path) takes
// its tick away by itself.

export const HIDDEN_GROUPS = [
  { id: 'people', label: 'People', add: 'PERSON', hint: 'a name' },
  { id: 'addresses', label: 'Addresses', add: 'ADDRESS', hint: 'an address' },
  { id: 'ids', label: 'IC and passport numbers', add: 'ID', hint: 'an IC or passport number' },
  { id: 'contacts', label: 'Phone numbers and emails', add: 'CONTACT', hint: 'a phone number or email' },
  { id: 'companies', label: 'Companies', add: 'COMPANY', hint: 'a company' },
  { id: 'numbers', label: 'Bank, case and other numbers', add: 'NUMBER', hint: 'a bank or case number' },
  { id: 'other', label: 'Other', add: 'OTHER', hint: 'a word to hide' },
  { id: 'unusual', label: 'Unusual words and web addresses', add: 'OTHER', hint: 'a word to hide' },
  { id: 'firm', label: 'From the firm word list', add: 'OTHER', hint: 'a word to hide' },
];
const GROUP_OF_TYPE = {
  PERSON: 'people', COMPANY: 'companies',
  ADDRESS: 'addresses', POSTCODE: 'addresses', LOCATION: 'addresses', EIRCODE: 'addresses',
  NRIC: 'ids', MY_IC: 'ids', SG_NRIC: 'ids', PASSPORT: 'ids', ID_NUMBER: 'ids', PPSN: 'ids', NINO: 'ids',
  PHONE: 'contacts', EMAIL: 'contacts',
  ACCOUNT: 'numbers', CARD: 'numbers', IBAN: 'numbers', CASE: 'numbers', CASE_NO: 'numbers', LAND: 'numbers', VEHICLE: 'numbers', COMPANY_NO: 'numbers', UEN: 'numbers', TAX_NO: 'numbers', NUMBER: 'numbers',
};
// Words and web addresses found only by "Hide anything unusual" are a group of their own, to read quickly for over-hiding;
// numbers and emails it found go with the other numbers and emails.
const groupOf = (t) => (t.how === FIRM_KIND ? 'firm' : t.type === 'WORD' || t.type === 'URL' ? 'unusual' : GROUP_OF_TYPE[t.type] || 'other');

/**
 * The groups of the "Confirm what is hidden" step, from the review screen's
 * terms. Only values that are hidden somewhere in the files are listed. Each
 * group carries a fingerprint of its values and their tags.
 */
export function hiddenGroups(terms, confirmed = {}) {
  const groups = HIDDEN_GROUPS.map((g) => ({ ...g, values: [] }));
  const byId = new Map(groups.map((g) => [g.id, g]));
  for (const t of terms) if (t.places > 0) byId.get(groupOf(t)).values.push(t);
  return groups.filter((g) => g.values.length).map((g) => {
    const sig = createHash('sha256').update(JSON.stringify(g.values.flatMap((t) => t.forms.map((f) => [f.tag, f.value])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)))).digest('hex');
    const tick = confirmed[g.id];
    return {
      id: g.id, label: g.label, add: g.add, hint: g.hint, sig,
      places: g.values.reduce((n, t) => n + t.places, 0),
      values: g.values.map((t) => ({ tag: t.tag, type: t.type, value: t.value, forms: t.forms.filter((f) => f.tag !== t.tag && f.places).map((f) => f.value), places: t.places, files: t.files, how: t.how, patternRule: t.patternRule })),
      confirmed: tick && tick.sig === sig ? { by: tick.by, when: tick.when } : null,
      // Ticked once, but what it holds has changed since.
      changed: !!(tick && tick.sig !== sig),
    };
  });
}

/**
 * Stop hiding something that is not confidential. A whole tag (PERSON_3) or
 * one form of it (PERSON_3.SURNAME). The value is remembered so it is not
 * picked up again on the next run.
 */
export function removeTerm(matter, token) {
  matter.resetIndexes();
  const whole = !token.includes('.');
  const gone = matter.cloak.entries.filter((e) => (whole ? baseOf(e.token) === token : e.token === token));
  if (!gone.length) throw new Error('That tag is not in this matter.');
  for (const e of gone) if (e.match !== false && !matter.keep.some((k) => k.toLowerCase() === e.value.toLowerCase())) matter.keep.push(e.value);
  rebuild(matter, matter.cloak.toJSON().entries.filter((e) => !gone.some((g) => g.token === e.token)));
  if (whole) {
    for (const map of [matter.people, matter.companies, matter.ids]) for (const [k, v] of [...map]) if (baseOf(v) === token) map.delete(k);
    matter.kinds.delete(token);
  }
  matter.merges = matter.merges.filter((m) => !gone.some((g) => g.token === m.token) && m.into !== (whole ? token : null));
  matter.ambiguous = matter.ambiguous.filter((a) => !gone.some((g) => g.token === a.token) && !(whole && (a.also === token || baseOf(a.token) === token)));
}

/** Two tags are the same person or company: fold `from` into `into`. */
export function mergeTags(matter, from, into) {
  matter.resetIndexes();
  from = baseOf(from);
  into = baseOf(into);
  if (from === into) throw new Error('Those are already the same tag.');
  const entries = matter.cloak.toJSON().entries;
  if (!entries.some((e) => e.token === from) || !entries.some((e) => e.token === into)) throw new Error('That tag is not in this matter.');
  const taken = new Set(entries.filter((e) => baseOf(e.token) !== from).map((e) => e.token));
  let mainToken = null;
  const renamed = entries.map((e) => {
    if (baseOf(e.token) !== from) return e;
    const ending = e.token === from ? 'ALT' : e.token.slice(from.length + 1).replace(/\d+$/, '');
    const name = freeName(taken, `${into}.${ending}`);
    taken.add(name);
    if (e.token === from) mainToken = name;
    return { ...e, token: name };
  });
  rebuild(matter, renamed);
  for (const map of [matter.people, matter.companies, matter.ids]) for (const [k, v] of [...map]) if (baseOf(v) === from) map.set(k, into);
  matter.kinds.delete(from);
  matter.merges = matter.merges.filter((m) => baseOf(m.token || '') !== from && m.into !== from);
  matter.merges.push({ token: mainToken, into, reason: 'merged by a reviewer', confirmed: true });
  matter.ambiguous = matter.ambiguous.filter((a) => !((baseOf(a.token) === from && a.also === into) || (baseOf(a.token) === into && a.also === from)));
  return mainToken;
}

/** A form that was joined to a tag is really someone else: give it its own tag. */
export function splitForm(matter, token) {
  matter.resetIndexes();
  if (!token.includes('.')) throw new Error('Pick one form of the name to split off.');
  const entries = matter.cloak.toJSON().entries;
  const entry = entries.find((e) => e.token === token);
  if (!entry) throw new Error('That tag is not in this matter.');
  const type = typeOf(token);
  const fresh = matter.cloak.nextToken(type);
  rebuild(matter, entries.map((e) => (e.token === token ? { ...e, token: fresh } : e)));
  // Remember it under its own key so the next run does not join them again.
  if (type === 'PERSON') matter.people.set(personKey(entry.value), fresh);
  else if (type === 'COMPANY') matter.companies.set(companyKey(entry.value), fresh);
  else for (const [k, v] of [...matter.ids]) if (v === baseOf(token) && k.startsWith(`${type}|`) && k.toLowerCase().includes(entry.value.toLowerCase().replace(/\W/g, ''))) matter.ids.delete(k);
  matter.kinds.set(fresh, 'split off by a reviewer');
  matter.merges = matter.merges.filter((m) => m.token !== token);
  matter.splits = [...(matter.splits || []), { value: entry.value, from: baseOf(token), to: fresh }];
  return fresh;
}

const squash = (v) => String(v || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const onlyPunctuation = (a, b) => squash(a) === squash(b);

/** Confirm every form joined to `into` that differs only in punctuation or spacing. */
export function confirmGroup(matter, into) {
  const valueOf = new Map(matter.cloak.entries.map((e) => [e.token, e.value]));
  let n = 0;
  for (const m of matter.merges) {
    if (m.into === into && m.token && !m.confirmed && onlyPunctuation(valueOf.get(m.token), valueOf.get(m.into))) { m.confirmed = true; n++; }
  }
  return n;
}

/** A join the tool made is right. */
export function confirmMerge(matter, token) {
  const m = matter.merges.find((x) => x.token === token);
  if (m) m.confirmed = true;
}

/** A short form that could be two people is tagged correctly. */
export function confirmShortForm(matter, token, also) {
  const a = matter.ambiguous.find((x) => x.token === token && x.also === also);
  if (a) a.confirmed = true;
}

/** A "not sure" word is not a name. */
export function markFine(matter, word) {
  const value = norm(word);
  if (value && !matter.safeWords.some((w) => w.toLowerCase() === value.toLowerCase())) matter.safeWords.push(value);
}

/** Everything the review screen shows, computed from the current cloaked files. */
export function reviewData(matter, files) {
  const entries = matter.cloak.toJSON().entries;
  const valueOf = new Map(entries.map((e) => [e.token, e.value]));

  // Where each tag appears: places and files.
  const places = new Map();
  const inFiles = new Map();
  for (const f of files) {
    if (!f.cloaked) continue;
    const seen = new Set();
    for (const m of f.cloaked.matchAll(TOKEN_RE)) {
      places.set(m[1], (places.get(m[1]) || 0) + 1);
      for (const key of [m[1], baseOf(m[1])]) {
        if (seen.has(key)) continue;
        seen.add(key);
        inFiles.set(key, (inFiles.get(key) || 0) + 1);
      }
    }
  }

  const terms = new Map();
  const FACT_TYPES = new Set(['DATE', 'AMOUNT', 'PERCENT', 'REF']);
  for (const e of entries) {
    const base = baseOf(e.token);
    if (matter.facts.on && FACT_TYPES.has(typeOf(base))) continue;
    if (!terms.has(base)) terms.set(base, { tag: base, type: typeOf(base), value: valueOf.get(base) ?? e.value, how: matter.kinds.get(base) || 'pattern rule', patternRule: !matter.kinds.has(base), forms: [], places: 0, files: inFiles.get(base) || 0 });
    const t = terms.get(base);
    const n = places.get(e.token) || 0;
    t.forms.push({ tag: e.token, value: e.value, places: n, files: inFiles.get(e.token) || 0 });
    t.places += n;
  }

  // Each "not sure" word once, with where it appears.
  const unsure = new Map();
  for (const f of files) {
    for (const u of f.unsure || []) {
      if (!unsure.has(u.text)) unsure.set(u.text, { text: u.text, places: 0, files: 0, examples: [], where: f.rel || '' });
      const item = unsure.get(u.text);
      item.places += u.count;
      item.files++;
      if (item.examples.length < 2) {
        const i = f.cloaked.indexOf(u.text);
        if (i >= 0) item.examples.push(`…${f.cloaked.slice(Math.max(0, i - 50), i + u.text.length + 50).replace(/\s+/g, ' ')}…`);
      }
    }
  }

  // Forms that differ only in punctuation, spacing or capitals can be
  // confirmed as a group. Anything else ("(M)", a different company ending,
  // bin against b.) is decided one by one.
  const merges = matter.merges.filter((m) => m.token && !m.confirmed && valueOf.has(m.token)).map((m) => ({ ...m, trivial: onlyPunctuation(valueOf.get(m.token), valueOf.get(m.into)) })).map((m) => ({ tag: m.token, value: valueOf.get(m.token), into: m.into, intoValue: valueOf.get(m.into), reason: m.trivial ? 'differs only in punctuation or spacing' : m.reason, onlyPunctuation: m.trivial }));
  const shortForms = matter.ambiguous.filter((a) => !a.confirmed && valueOf.has(a.token) && valueOf.has(a.also)).map((a) => ({ tag: a.token, value: valueOf.get(a.token), belongsTo: baseOf(a.token), belongsToValue: valueOf.get(baseOf(a.token)), also: a.also, alsoValue: valueOf.get(a.also) }));

  return {
    terms: [...terms.values()].sort((a, b) => a.type.localeCompare(b.type) || Number(a.tag.match(/\d+$/)[0]) - Number(b.tag.match(/\d+$/)[0])),
    unsure: [...unsure.values()].sort((a, b) => b.places - a.places || a.text.localeCompare(b.text)),
    merges,
    shortForms,
    kept: matter.keep,
    fine: matter.safeWords,
    facts: matter.facts.on ? matter.facts.list(places) : [],
    unblurred: matter.facts.unblurred,
  };
}

export { Matter };
