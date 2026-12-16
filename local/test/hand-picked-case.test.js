import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matter } from '../engine.js';
import { addTerm } from '../review.js';

// A word a person chose to hide is hidden however it is written. Made-up text only.
test('a word added by hand is hidden in capitals, small letters and as typed', () => {
  const m = new Matter();
  const tag = addTerm(m, 'Project Halcyon');
  for (const s of ['Project Halcyon is late.', 'see project halcyon notes', 'PROJECT HALCYON', 'Project  Halcyon']) {
    const out = m.known(s, { context: true });
    assert.ok(out.includes(`{{${tag}}}`), `not hidden in: ${s} -> ${out}`);
    assert.ok(!/halcyon/i.test(out), `still showing in: ${out}`);
  }
});

test('a firm word list entry is hidden even where the documents write it in small letters only', () => {
  const m = new Matter();
  const added = m.addFirmWords(['Kribo'], ['the file mentions kribo once.']);
  assert.equal(added, 1);
  assert.ok(!/kribo/i.test(m.known('ask kribo about it', { context: true })));
});
