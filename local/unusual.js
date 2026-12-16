// "Hide anything unusual": an extra mode, off unless a person switches it on.
//
// On top of everything Cloak hides anyway, it hides every capitalised or
// ALL-CAPS word, every number, every web address and every email that is not
// an ordinary English or Malay word or a common legal term. It over-hides on
// purpose: a nickname or a code name with no clue around it ("ask Ucop to
// sign") is hidden too, and the review takes longer.
//
// Ordinary English: the SCOWL word lists, sizes 10 to 35 (about 40,000 common
// words and their forms), from the wordlist-english package (MIT; SCOWL's own
// notice is in THIRD-PARTY-NOTICES.txt). Ordinary Malay and legal words: a
// short hand-written list (ordinary-words.js). Titles and document words come
// from Cloak's own lists. Everything is on this computer; nothing is looked up.

import { createRequire } from 'node:module';
import { MALAY, LEGAL, PROPER_ORDINARY } from './ordinary-words.js';
import { GENERIC_TITLES, HONOURS, KIN_TITLES, NOT_NAMES, ROLE_NOUNS, LABEL_WORDS } from './names.js';

const require = createRequire(import.meta.url);
const SIZES = [10, 20, 35];
const SPELLINGS = ['english', 'british', 'american'];

let dictionary = null;
/** The ordinary words, lowercased. Loaded the first time the mode is used. */
export function ordinaryWords() {
  if (dictionary) return dictionary;
  const set = new Set();
  for (const size of SIZES) for (const s of SPELLINGS) for (const w of require(`wordlist-english/${s}-words-${size}.json`)) set.add(w.toLowerCase());
  for (const w of [...MALAY, ...LEGAL, ...PROPER_ORDINARY, ...NOT_NAMES, ...ROLE_NOUNS, ...LABEL_WORDS]) set.add(w);
  for (const t of [...GENERIC_TITLES, ...HONOURS, ...KIN_TITLES]) for (const w of t.split(/\s+/)) set.add(w.toLowerCase().replace(/['’]/g, ''));
  dictionary = set;
  return set;
}

const plain = (w) => w.toLowerCase().replace(/['’]s$/, '').replace(/['’.]+$/, '');

/** Is this one word an ordinary English or Malay word, a legal term or a title? */
export function isOrdinary(word) {
  const d = ordinaryWords();
  const low = plain(word);
  if (d.has(low) || d.has(low.replace(/['’]/g, ''))) return true;
  // Malay doubling ("kanak-kanak", "syarat-syarat") and words joined by a hyphen: ordinary when every part is.
  if (low.includes('-')) return low.split('-').every((p) => !p || d.has(p));
  return false;
}

const URL_RE = /(?<![\w@./-])(?:https?:\/\/[^\s<>"'()[\]{}]+|www\.[^\s<>"'()[\]{}]+|[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|gov|edu|my|sg|io|co|biz|info|asia|uk|au)(?:\.[a-z]{2})?(?:\/[^\s<>"'()[\]{}]*)?)(?![\w@])/gi;
const EMAIL_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A run with at least one digit, and its separators inside it: 12, 2025, 12/2025, A-12-3, 3.5, 12,000.
const NUMBER_RE = /(?<![\p{L}\p{N}_])\p{L}*\p{N}[\p{L}\p{N}]*(?:[/.,:-][\p{L}\p{N}]+)*/gu;
// A capitalised or ALL-CAPS word (a hyphen ends it, so each part is looked at on its own).
const WORD_RE = /(?<![\p{L}\p{N}_])\p{Lu}[\p{L}\p{M}'’]*/gu;
// Not worth a tag: one digit ("1."), and ordinals up to two digits ("1st Defendant", "2hb").
const TOO_SMALL = /^(?:\d|\d{1,2}(?:st|nd|rd|th|hb))$/i;

/**
 * What this mode would hide in a text: [{ kind: 'URL' | 'EMAIL' | 'NUMBER' | 'WORD', value }],
 * each value once. The text should already have what Cloak knows blanked out.
 */
export function findUnusual(text) {
  let rest = String(text || '');
  const out = new Map();
  const take = (re, kind, ok = () => true) => {
    rest = rest.replace(re, (m) => {
      const value = m.replace(/[.,:;'’]+$/, '');
      if (value.length >= 2 && ok(value) && !out.has(value.toLowerCase())) out.set(value.toLowerCase(), { kind, value });
      return ' '.repeat(m.length);
    });
  };
  take(EMAIL_RE, 'EMAIL');
  take(URL_RE, 'URL', (v) => /[a-z]{2,}/i.test(v.split('.').pop()));
  take(NUMBER_RE, 'NUMBER', (v) => !TOO_SMALL.test(v));
  take(WORD_RE, 'WORD', (v) => plain(v).length >= 2 && !isOrdinary(v.replace(/['’]s$/, '')));
  // A possessive is hidden as the name: "Ucop's" as "Ucop".
  return [...out.values()].map((u) => (u.kind === 'WORD' ? { ...u, value: u.value.replace(/['’]s$/, '') } : u));
}
