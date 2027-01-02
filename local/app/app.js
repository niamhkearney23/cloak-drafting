// The window. It only draws what the engine tells it and passes clicks back.
(function () {
  'use strict';
  const main = document.getElementById('main');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // A tag is a redaction bar: the braces and the ending are dimmer than the name. `code` is already escaped, without braces.
  const tagSafe = (code) => { const [base, ...rest] = code.split('.'); return `<span class="tag"><span class="b">{{</span>${base}${rest.length ? `<span class="b">.${rest.join('.')}</span>` : ''}<span class="b">}}</span></span>`; };
  const tagHtml = (code) => tagSafe(esc(code));
  const tags = (s) => esc(s).replace(/\{\{([^}]+)\}\}/g, (m, code) => tagSafe(code));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const icon = (name, size = 'sm') => `<svg class="i i-${size}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
  // Runs of Jawi, Tamil or Chinese text get a lang attribute so the right face and line height are used. `html` is already escaped.
  const SCRIPT = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFC\\u0B80-\\u0BFF\\u3400-\\u9FFF\\uF900-\\uFAFF';
  const SCRIPT_RUN = new RegExp(`[${SCRIPT}]+(?:[ \\u00A0\\u3000-\\u303F\\uFF00-\\uFFEF,.;:!?()-]*[${SCRIPT}]+)*`, 'gu');
  const scriptLang = (run) => (/[\u0600-\u08FF\uFB50-\uFEFC]/.test(run) ? { lang: 'ms-Arab', dir: ' dir="rtl"' } : /[\u0B80-\u0BFF]/.test(run) ? { lang: 'ta', dir: '' } : { lang: 'zh-Hans', dir: '' });
  const langRuns = (html, cls = '') => html.replace(SCRIPT_RUN, (run) => { const l = scriptLang(run); return `<span${cls ? ` class="${cls}"` : ''} lang="${l.lang}"${l.dir}>${run}</span>`; });
  const escL = (s) => langRuns(esc(s));
  // The same date form the engine writes: 12 Nov 2026, 9:19 am.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nowText = () => { const d = new Date(); const h = d.getHours(); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

  // How many calls to the app are still running. Closing the matter waits until it is zero.
  let pending = 0;
  async function call(name, args) {
    pending++;
    let r;
    try { r = await window.cloak.call(name, args); } finally { pending--; }
    if (r.error) throw Object.assign(new Error(withNextStep(r.error, r.code)), { code: r.code });
    return r.ok;
  }
  // What to do next, for errors whose message only says what happened. Keyed by the error's code.
  const NEXT_STEP = {
    WRONG_SECRET: (m) => (/recovery code/i.test(m) ? 'Check the code on the printed sheet and type it again. Spaces, dashes and capital letters do not matter.' : 'Check that Caps Lock is off and type it again. If the password is lost, use the recovery code instead.'),
    // DOUBLE_CHECK (export refused by the double check) says what to do next itself, and opens the Double check tab.
  };
  const withNextStep = (text, code) => (NEXT_STEP[code] ? `${text} ${NEXT_STEP[code](text)}` : text);

  const state = { info: null, folder: null, files: [], matterDir: null, matter: null, options: { dates: false, amounts: false, provisions: false, unusual: false }, progress: new Map(), review: null, tab: 'unsure', filter: '', busy: false, exported: null, manualSource: '', location: null, recovery: null, showAll: false, client: '', others: '', testMatter: false, clientAddress: '', clientIds: '', level: 'strict', afterOpen: null, showUndated: false, chrono: null, draft: '', docsFolder: null, restoreResult: null, check: null, checking: false, fileFilter: 'all', fileSearch: '', showAllFiles: false, matterExists: null, openTag: null, draftName: '', stage: null, reviewTotal: null };

  // The top bar names the open matter, its level and whether it holds made-up test documents.
  // "Matter settings" in the bar: drawing a screen withdraws it, and each screen that can be come back to offers it
  // again once it is drawn (offerSettings, with the way back).
  let settingsReturn = null;
  function setBar() {
    const open = !!state.matter;
    document.getElementById('bar-matter').hidden = !open;
    document.getElementById('matter-name').textContent = open ? (state.matter.name || 'Matter open') : '';
    const level = document.getElementById('matter-level');
    level.hidden = !open;
    level.textContent = state.level === 'standard' ? 'Standard' : 'Strict';
    document.getElementById('matter-test').hidden = !(open && state.testMatter);
    document.getElementById('bar-settings').hidden = !(open && settingsReturn);
  }
  // A new screen eases in: sideways when moving forward or back through the set-up steps, up and in otherwise.
  // (CSS only; reduced motion shows it at once. Nothing waits for the animation.)
  function show(html) {
    settingsReturn = null;
    main.innerHTML = html;
    main.scrollTop = 0;
    const page = main.firstElementChild;
    if (page && !page.classList.contains('welcome')) page.classList.add('enter', state.dir === 'back' ? 'from-left' : state.dir === 'fwd' ? 'from-right' : 'from-below');
    state.dir = null;
    setBar();
  }
  function offerSettings(back) { settingsReturn = back; setBar(); }
  function on(selector, event, fn) { main.querySelectorAll(selector).forEach((el) => el.addEventListener(event, fn)); }
  const message = (text, kind = 'bad') => `<div class="msg ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${esc(text)}</div>`;
  // The page behind a dialog cannot be reached while it is open.
  const lockMain = (on_) => { main.inert = on_; };

  // The five steps of a cloaking run. `at` is the current step (1 to 5); `count` is a short note on the current step.
  const STEPS = ['Set up', 'Read', 'Review', 'Double check', 'Export'];
  function stepper(at, count, done = 0) {
    return `<ol class="stepper" aria-label="Where you are">${STEPS.map((label, i) => {
      const n = i + 1;
      const isDone = n < at || n <= done;
      return `<li class="${isDone ? 'done' : ''}"${n === at && !isDone ? ' aria-current="step"' : ''}><span class="dot" aria-hidden="true">${isDone ? '' : n}</span><span>${label}</span>${isDone ? '<span class="vh"> (done)</span>' : ''}${n === at && count ? `<span class="count">${esc(count)}</span>` : ''}</li>`;
    }).join('')}</ol>`;
  }
  // Where am I, in words: "Step 2 of 5: Read." and what comes after. `n` is 1 to 5.
  const stepLine = (n, label, next) => `<p class="where"><b>Step ${n} of 5: ${esc(label)}.</b>${next ? ` <span class="then">${esc(next)}</span>` : ''}</p>`;
  // One short sentence under the heading: what to do on this screen.
  const lead = (text) => `<p class="leadline">${text}</p>`;
  // The longer explanation, closed until someone asks for it.
  const whatIs = (html, label = 'What is this?') => `<details class="whatis"><summary>${esc(label)}</summary><div class="whatis-body">${html}</div></details>`;
  // The bar at the foot of a screen: the reason the next step is blocked (or what happens next), then the buttons. The dark button is last.
  const actionBar = (note, buttons) => `<div class="startbar actionbar"><div class="finish-note">${note}</div><div class="row">${buttons}</div></div>`;
  // Heading block. `at` is { where, lead, what } and goes above, under and after the title.
  const pageHead = (title, steps, meta = [], at = {}) => `<div class="pagehead"><div>${at.where || ''}<h1>${esc(title)}</h1>${at.lead ? lead(at.lead) : ''}${at.what ? whatIs(at.what) : ''}${meta.length ? `<div class="meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>` : ''}</div>${steps || ''}</div>`;
  // A reason the dark button is locked, always written next to it.
  const reason = (text) => `<span class="why-locked" role="status">${icon('lock')}${esc(text)}</span>`;

  // A question that needs a deliberate yes. Cancel is the default and has the focus.
  // Options: step (1 or 2 of 2), kind (a chip), ledger ([[label, value, isReal]]), leaves (what leaves the computer, in the dashed grammar),
  // callout ({ icon, html }), notes ([{ icon, html }]), small (smaller body text), no (the label of the Cancel button).
  function confirmDialog({ title, body, yes, danger, no = 'Cancel', step, kind, ledger, leaves, callout, notes, small }) {
    return new Promise((resolve) => {
      const o = document.createElement('div');
      o.className = 'overlay';
      const steps = step ? `<div class="dialog-steps"><span>Question ${step} of 2</span><span class="bars" aria-hidden="true"><i class="on"></i><i${step === 2 ? ' class="on"' : ''}></i></span></div>` : '';
      const head = kind ? `<div class="dialog-kind"><h2 id="dt">${esc(title)}</h2>${kind}</div>` : `<h2 id="dt">${esc(title)}</h2>`;
      o.innerHTML = `<div class="dialog narrow-dialog" role="alertdialog" aria-modal="true" aria-labelledby="dt">${steps}${head}${body ? `<p${small ? ' class="small"' : ''}>${body}</p>` : ''}${ledger ? `<dl class="ledger">${ledger.map(([k, v, real]) => `<dt>${esc(k)}</dt><dd${real ? ' class="real"' : ''}>${v}</dd>`).join('')}</dl>` : ''}${leaves ? `<div class="callout leaves-callout">${icon('out', 'md')}<div>${leaves}</div></div>` : ''}${callout ? `<div class="callout">${icon(callout.icon, 'md')}<div>${callout.html}</div></div>` : ''}${notes?.length ? `<ul class="consequences">${notes.map((n) => `<li>${icon(n.icon)}<span>${n.html}</span></li>`).join('')}</ul>` : ''}<div class="row"><button class="btn" id="no" type="button">${esc(no)}</button><button class="btn primary ${danger ? 'danger-fill' : ''}" id="yes" type="button">${esc(yes)}</button></div></div>`;
      document.body.appendChild(o);
      lockMain(true);
      const done = (v) => { document.removeEventListener('keydown', onKey); lockMain(false); o.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(false); };
      document.addEventListener('keydown', onKey);
      o.querySelector('#no').addEventListener('click', () => done(false));
      o.querySelector('#yes').addEventListener('click', () => done(true));
      o.querySelector('#no').focus();
    });
  }
  // "Recorded as NAME, TIME": every decision says who made it and when.
  const recorded = () => ({ icon: 'user', html: `The matter records who did this and when: <b>${esc(state.info?.who || '')}, ${esc(nowText())}.</b>` });
  // The pasted draft and the restored text hold real details: they are never kept once the matter is closed.
  const DRAFT_NOT_KEPT = 'The pasted draft and the restored text are not kept: copy or save the restored text first.';
  const draftAtRisk = () => !!(state.draft?.trim() || state.restoreResult);
  const TYPE_WORDS = { ACCOUNT: 'bank account number', NRIC: 'NRIC or ID number', PASSPORT: 'passport number', PHONE: 'phone number', EMAIL: 'email address', ADDRESS: 'address', CASE: 'court case number', LAND: 'land title', VEHICLE: 'vehicle plate', COMPANY_NO: 'company number', UEN: 'company number', LOCATION: 'location', ID_NUMBER: 'ID or reference number', POSTCODE: 'postcode', NUMBER: 'long number', TAX_NO: 'tax number', CARD: 'card number' };

  // ------------------------------------------------------------------ first run

  function nameScreen(error, then) {
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Before you start.</b> <span class="then">One question, asked once.</span></p>
      <h1>What is your full name?</h1>
      <p class="leadline">Cloak signs each decision with it, so it is clear who checked what.</p>
      ${whatIs('Cloak writes your name next to your computer login on every sign-off and in the log. It stays on this computer.')}
      ${error ? message(error) : ''}
      <div class="card mt-4">
        <div class="field"><label for="full-name">Full name</label><input type="text" id="full-name" value="${esc(state.info.fullName)}" autocomplete="off" placeholder="e.g. Siti Aminah binti Yusof"></div>
        <p class="small muted mb-0">Computer login: <b class="ink">${esc(state.info.login)}</b></p>
      </div>
      </div>
      ${actionBar(`<span id="save-why"${state.info.fullName ? ' hidden' : ''}>${reason('Type your name first')}</span>`, `<button class="btn primary" id="save-name" type="button"${state.info.fullName ? '' : ' disabled'}>${state.info.fullName ? '' : icon('lock')}Save and continue</button>`)}
    </div>`);
    const save = async () => {
      try { const r = await call('setName', { fullName: document.getElementById('full-name').value }); state.info = { ...state.info, ...(await call('info')), who: r.who }; home(); } catch (err) { nameScreen(err.message); }
    };
    on('#save-name', 'click', save);
    on('#full-name', 'keydown', (e) => { if (e.key === 'Enter') save(); });
    on('#full-name', 'input', (e) => {
      const ok = !!e.target.value.trim();
      const b = document.getElementById('save-name');
      b.disabled = !ok;
      b.querySelector('svg')?.toggleAttribute('hidden', ok);
      document.getElementById('save-why').hidden = ok;
    });
    document.getElementById('full-name').focus();
  }

  // ------------------------------------------------------------------ home

  function home() {
    // The welcome appears one piece at a time the first time in a session; coming back Home shows it at once.
    const settled = state.homeSeen ? ' settled' : '';
    state.homeSeen = true;
    show(`<div class="home welcome${settled}">
      ${tip('home')}
      <svg class="logo-mark big reveal r1" aria-hidden="true" focusable="false"><use href="#i-logo"/></svg>
      <h1 class="reveal r1" id="h">Hi, welcome to <span class="redact">Cloak.</span></h1>
      <p class="lead reveal r2">Cloak hides the <span class="redact">names</span> and <span class="redact second">numbers</span> in your documents before you use an AI, and puts them back afterwards.</p>
      <div class="reveal r3"><button class="btn primary big" id="go-quick" type="button">Cloak one document${icon('arrow', 'md')}</button>
        <p class="alt-choose"><button class="link" id="go-cloak" type="button">Cloak a whole matter</button><span class="sep"></span><button class="link" id="go-files" type="button">Or choose individual files</button></p>
        <p class="drop-hint small muted" id="drop-hint">Drop documents here</p></div>
      <div class="reveal r4 quiet">
        <ul class="also">
          <li><button id="go-restore" type="button"><b>Restore a draft</b>Put the real names back in what the AI wrote.</button></li>
          <li><button id="go-sample" data-go-sample type="button"><b>Try a sample matter</b>Ten made-up files, to see how it works.</button></li>
          <li><button id="go-firm" type="button"><b>Firm word list</b>Words to hide in every matter.</button></li>
          <li><button id="go-claude" type="button"><b>Claude Desktop</b>Let Claude read the cloaked copies only.</button></li>
        </ul>
        <p class="signed help-links">Signed in as <b>${esc(state.info.who)}</b><span class="sep"></span><button class="link" id="change-name" type="button">Change name</button><span class="sep"></span><button class="link" data-help="data" type="button">Your data</button><span class="sep"></span><button class="link" id="go-licence" type="button">Licence</button><span class="sep"></span><button class="link" data-help="about" type="button">About</button></p>
      </div>
    </div>`);
    on('#go-quick', 'click', () => quickStart());
    on('#go-cloak', 'click', () => chooseDocuments().catch((err) => setup(err.message)));
    on('#go-files', 'click', () => chooseFiles().catch((err) => setup(err.message)));
    on('#go-restore', 'click', () => restoreStart());
    on('#change-name', 'click', () => nameScreen());
    on('#go-licence', 'click', () => licenceScreen());
    on('#go-claude', 'click', () => connectorScreen());
    on('#go-firm', 'click', () => firmScreen());
  }

  // ------------------------------------------------------------------ Quick mode
  //
  // One document on one page (quick.js): paste or open it, read it once, copy it for the AI, and put the real
  // names back in the answer. Everything unsure starts hidden. A click on a black bar shows it, a click on a word hides it.

  const quickState = { view: null, draft: '', text: '', strict: true, licensed: false, keeps: true, from: null, answer: null };

  async function quickStart(error) {
    Object.assign(quickState, { view: null, from: null, answer: null, draft: '' });
    let got = { keeps: true, documents: [], licensed: false };
    let problem = null;
    try { await call('quickClose'); got = await call('quickList'); } catch (err) { problem = err.message; }
    quickState.licensed = got.licensed;
    quickState.keeps = got.keeps;
    const docs = got.documents;
    show(`<div class="wide has-finish q-screen" id="quick-start"><div class="stage-body">
      <div class="q-rail"><h1>Paste it <span class="q-block">here</span></h1><p class="leadline">A letter, an email or a WhatsApp chat.</p>
        <p class="q-or"><button class="btn" id="q-files" type="button">${icon('file')}Choose a file</button><span>or drop one on this window.</span></p>
        <label class="q-option"><input type="checkbox" id="q-strict" ${quickState.strict ? 'checked' : ''}><span>Hide dates, amounts and places too</span></label></div>
      <div class="q-paper">${error ? message(error) : ''}${problem ? message(problem) : ''}
      <label class="vh" for="q-text">The text to cloak</label>
      <textarea id="q-text" class="q-paste" spellcheck="false">${esc(quickState.text)}</textarea>
      ${docs.length ? `<section class="q-earlier" aria-labelledby="q-earlier-h"><h2 id="q-earlier-h">Waiting for the AI's answer?</h2>
        <ul id="q-docs">${docs.slice(0, 30).map((d) => `<li><span class="q-title">${escL(d.title)}</span><span class="muted small">${esc(d.whenText)}</span><button class="btn small" type="button" data-q-answer="${esc(d.id)}" data-title="${esc(d.title)}">Put the names back</button><button class="link" type="button" data-q-remove="${esc(d.id)}" data-title="${esc(d.title)}">Delete</button></li>`).join('')}</ul></section>` : ''}
      ${whatIs(`<p>Cloak makes an encrypted key for each quick document, so it can put the real names back later. ${got.keeps ? 'The key stays on this computer, locked by the computer\'s own protected store. There is no password to remember, and no recovery code: if this computer is lost, the key is lost too. Delete a document above to delete its key.' : '<b>This computer has no protected store, so the key is not kept.</b> It is deleted when you leave the page.'}</p><p>The document itself is not kept. For a big file, or work you share with others, use "Cloak a whole matter" on the home screen.</p>`, 'What does Cloak keep?')}
      </div></div>${actionBar('', `<button class="btn" id="q-home" type="button">Back</button><button class="btn primary" id="q-go" type="button" ${quickState.text.trim() ? '' : 'disabled'}>Cloak it</button>`)}</div>`);
    const box = document.getElementById('q-text');
    on('#q-text', 'input', () => { quickState.text = box.value; document.getElementById('q-go').disabled = !box.value.trim(); });
    on('#q-strict', 'change', (e) => { quickState.strict = e.target.checked; });
    on('#q-go', 'click', () => quickRead({ text: box.value }));
    on('#q-files', 'click', async () => { try { const f = await call('pickFiles', { title: 'Choose a document' }); if (f?.length) await quickRead({ files: f }); } catch (err) { quickStart(err.message); } });
    on('#q-home', 'click', () => { quickState.text = ''; home(); });
    on('[data-q-answer]', 'click', (e) => { quickState.from = { id: e.currentTarget.dataset.qAnswer, title: e.currentTarget.dataset.title }; quickAnswer(); });
    on('[data-q-remove]', 'click', async (e) => {
      const { qRemove, title } = e.currentTarget.dataset;
      if (!(await confirmDialog({ title: 'Delete this key?', small: true, danger: true, body: `"${esc(title)}". After this, the real names can never be put back in an answer made from it.`, yes: 'Delete the key', no: 'Keep it' }))) return;
      try { await call('quickRemove', { id: qRemove }); quickStart(); } catch (err) { quickStart(err.message); }
    });
    box.focus();
  }

  async function quickRead({ text = '', files = null }) {
    if (pending) return;
    show('<div class="wide q-screen" id="quick-reading"><div class="stage-body"><div class="q-rail"><h1>Reading <span class="q-block">it</span></h1><p class="leadline" role="status">A scan takes longer than a letter.</p></div><div class="q-paper"><div class="q-sheet q-wait" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div></div></div>');
    try {
      // A file dropped on the welcome screen comes straight here: learn first whether the key can be kept, and the licence.
      const desk = await call('quickList');
      Object.assign(quickState, { keeps: desk.keeps, licensed: desk.licensed, from: null, answer: null, draft: '' });
      const view = await call('quickStart', { text, files, level: quickState.strict ? 'strict' : 'standard' });
      quickState.text = '';
      quickState.said = null;
      quickPage(view);
    } catch (err) { quickStart(err.message); }
  }

  // A word is what a click hides: letters and digits with what joins them (B-12-3, 012-345, a.b@c.my), without a closing 's.
  const Q_WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’./@_-]*[\p{L}\p{M}\p{N}]|[\p{L}\p{N}]/gu;
  function quickText(v, text) {
    const marks = new Set(v.marks.flatMap((m) => m.split(/\s+/)));
    const shown = new Set(v.shown.flatMap((m) => m.split(/\s+/)));
    const words = (s) => {
      let out = '';
      let at = 0;
      for (const m of s.matchAll(Q_WORD)) {
        const w = m[0].replace(/['’]s$/, '');
        out += `${esc(s.slice(at, m.index))}<span class="w${marks.has(w) ? ' noticed' : shown.has(w) ? ' shown' : ''}">${esc(w)}</span>`;
        at = m.index + w.length;
      }
      return out + esc(s.slice(at));
    };
    const guesses = new Set(v.guesses);
    let html = '';
    let at = 0;
    for (const m of text.matchAll(/\{\{([^}]+)\}\}/g)) {
      const real = v.values[m[1]];
      html += words(text.slice(at, m.index));
      html += real === undefined ? esc(m[0]) : `<button type="button" class="qbar${guesses.has(m[1]) ? ' guess' : ''}" data-tag="${esc(m[1])}" aria-label="Hidden: ${esc(real)}${guesses.has(m[1]) ? ', hidden to be safe' : ''}. Press to show it.">${escL(real)}</button>`;
      at = m.index + m[0].length;
    }
    return html + words(text.slice(at));
  }

  function quickPage(view) {
    quickState.view = view;
    const v = view;
    const said = v.said && ({ hidden: `"${v.said.value}" is hidden everywhere.`, shown: `"${v.said.value}" is showing again.`, left: 'Left as it is.', undone: 'Undone.' }[v.said.did]);
    const old = document.getElementById('quick-page');
    const scroll = main.scrollTop;
    const docScroll = window.scrollY;
    const peek = !!old?.classList.contains('peek');
    const test = old ? !!document.getElementById('q-test')?.checked : v.testMatter;
    const needTest = !quickState.licensed;
    show(`<div class="wide has-finish q-screen${peek ? ' peek' : ''}" id="quick-page"><div class="stage-body">
      <div class="q-paper">
      ${v.problems.length ? `<div class="msg warn" id="q-problems"><b>Cloak could not hide ${v.problems.length === 1 ? 'this' : 'these'}. Check ${v.problems.length === 1 ? 'it' : 'them'} before you copy.</b><ul>${v.problems.map((p) => `<li>"${escL(p.value)}" <span class="muted">${esc(p.what)}</span> <button class="link" type="button" data-q-leave="${esc(p.key)}">It may stay</button></li>`).join('')}</ul></div>` : ''}
      ${v.notes.length ? `<div class="msg warn" id="q-notes">${v.notes.map((n) => `<p>${escL(n)}</p>`).join('')}</div>` : ''}
      <div class="q-docs">${v.docs.map((d) => `<article class="q-sheet"><p class="q-file"><span>${v.docs.length > 1 || d.name !== 'Pasted text.txt' ? escL(d.name) : 'Pasted text'}</span><span>${v.level === 'standard' ? 'Dates, amounts and places showing' : 'Dates, amounts and places hidden'}</span></p><div class="q-text">${quickText(v, d.text)}</div></article>`).join('')}</div>
      </div>
      <div class="q-rail">
        <h1>Read it <span class="q-block">once</span></h1>
        <p class="leadline"><b>Click a word</b> to hide it.<br><b>Click a black bar</b> to show it.</p>
        <p class="q-count"><b id="q-hidden">${num(v.hidden)}</b><span>hidden</span></p>
        <button class="btn" id="q-peek" type="button" aria-pressed="${peek}">${icon(peek ? 'eyeoff' : 'eye')}<span>${peek ? 'Cover the bars' : 'See under the bars'}</span></button>
        ${v.guesses.length || v.marks.length ? `<div class="q-keys">${v.guesses.length ? '<p class="q-key"><span class="qbar guess" aria-hidden="true">Aa</span>Not sure, so hidden</p>' : ''}${v.marks.length ? '<p class="q-key"><span class="noticed" aria-hidden="true">Aa</span>Ordinary word, so showing</p>' : ''}</div>` : ''}
        <div class="q-type"><label for="q-type">Hide another word or name</label>
        <div class="q-add"><input type="text" id="q-type" spellcheck="false" autocomplete="off"><button class="btn" id="q-type-go" type="button">Hide</button></div></div>
      </div></div>
      <div class="q-status" id="q-status" role="status">${said ? `<span>${esc(said)}</span>` : ''}${said && v.canUndo ? '<button class="link" id="q-undo" type="button">Undo</button>' : ''}</div>
      ${actionBar(`<b>Cloak can miss a name.</b> Read the page before you copy it.${needTest ? `<label class="q-option" id="q-test-row"><input type="checkbox" id="q-test" ${test ? 'checked' : ''}><span>This is a made-up test document <span class="muted">(this copy of Cloak has no licence yet)</span></span></label>` : ''}`,
        `<button class="btn" id="q-again" type="button">Start again</button><button class="btn" id="q-save" type="button">${icon('save')}Save as a file</button><button class="btn primary" id="q-copy" type="button">${icon('copy')}Copy for AI</button>`)}
    </div>`);
    const page = document.getElementById('quick-page');
    if (old) { page.classList.remove('enter', 'from-below'); main.scrollTop = scroll; window.scrollTo(0, docScroll); }
    // The bars are drawn over the names: all of them, top to bottom, the first time; afterwards only what was just hidden.
    const had = new Set(old && quickState.drawn ? quickState.drawn : []);
    if (!v.revisit) [...page.querySelectorAll('.q-text .qbar')].filter((b) => !had.has(b.dataset.tag)).forEach((b, i) => { b.classList.add('sweep'); b.style.animationDelay = `${old ? 0 : 250 + Math.min(i * 55, 1100)}ms`; });
    quickState.drawn = Object.keys(v.values);
    const tell = (text) => { document.getElementById('q-status').innerHTML = `<span class="bad">${esc(text)}</span>`; };
    const doIt = async (name, args) => {
      if (pending) return;
      try { quickPage(await call(name, args)); return true; } catch (err) { tell(err.message); return false; }
    };
    const picked = () => { const s = window.getSelection(); return s && !s.isCollapsed ? s.toString().trim() : ''; };
    // Selecting several words offers to hide them together; a plain click hides one.
    page.querySelector('.q-docs').addEventListener('mouseup', () => setTimeout(() => {
      const text = picked();
      if (!text || !document.getElementById('q-status') || document.getElementById('quick-page') !== page) return;
      document.getElementById('q-status').innerHTML = `<button class="btn small" id="q-hide-sel" type="button">${icon('hide')}Hide "${esc(text.length > 50 ? `${text.slice(0, 50)}…` : text)}"</button>`;
      on('#q-hide-sel', 'click', () => doIt('quickHide', { text }));
    }, 0));
    page.querySelector('.q-docs').addEventListener('click', (e) => {
      if (picked()) return;
      const bar = e.target.closest('.qbar');
      if (bar) return doIt('quickShow', { tag: bar.dataset.tag });
      const w = e.target.closest('.w');
      if (w) doIt('quickHide', { text: w.textContent, typed: true });
    });
    on('#q-undo', 'click', () => doIt('quickUndo'));
    on('[data-q-leave]', 'click', (e) => doIt('quickLeave', { key: e.currentTarget.dataset.qLeave }));
    const type = async () => { const i = document.getElementById('q-type'); if (!i.value.trim()) return i.focus(); if (await doIt('quickHide', { text: i.value, typed: true })) document.getElementById('q-type').focus(); };
    on('#q-type-go', 'click', type);
    on('#q-type', 'keydown', (e) => { if (e.key === 'Enter') type(); });
    on('#q-peek', 'click', (e) => {
      const open = page.classList.toggle('peek');
      e.currentTarget.setAttribute('aria-pressed', String(open));
      e.currentTarget.innerHTML = `${icon(open ? 'eyeoff' : 'eye')}<span>${open ? 'Cover the bars' : 'See under the bars'}</span>`;
    });
    on('#q-again', 'click', async () => { if (await quickLeaveOk()) quickStart(); });
    const ready = () => {
      if (!needTest || document.getElementById('q-test').checked) return true;
      document.getElementById('q-test-row').classList.add('needed');
      document.getElementById('q-test').focus();
      tell('Tick the box first. Without a licence, Cloak gives out made-up test documents only.');
      return false;
    };
    on('#q-test', 'change', () => { document.getElementById('q-test-row').classList.remove('needed'); document.getElementById('q-status').innerHTML = ''; });
    const testMatter = () => !!document.getElementById('q-test')?.checked;
    on('#q-copy', 'click', async () => {
      if (pending || !ready()) return;
      try { await call('quickCopy', { testMatter: testMatter() }); } catch (err) { return tell(err.message); }
      quickState.from = { id: v.id, title: v.title, here: true };
      quickAnswer();
    });
    on('#q-save', 'click', async () => {
      if (pending || !ready()) return;
      try { const r = await call('quickSave', { testMatter: testMatter() }); if (r.saved) document.getElementById('q-status').innerHTML = '<span>Saved. The file holds the cloaked text only.</span>'; } catch (err) { tell(err.message); }
    });
  }

  // Leaving the page. With nowhere safe to keep the key, leaving deletes it: say so first.
  async function quickLeaveOk() {
    if (!quickState.view || quickState.keeps) return true;
    return confirmDialog({ title: 'Leave this document?', small: true, danger: true, body: 'This computer has no protected store, so Cloak cannot keep the key. Once you leave, the real names can never be put back in the AI\'s answer.', yes: 'Leave and delete the key', no: 'Stay here' });
  }

  // The last step: the AI's answer goes in, the real names come back.
  function quickAnswer(error) {
    const from = quickState.from;
    const r = quickState.answer;
    const fails = r ? r.issues.filter((i) => i.level === 'fail') : [];
    const flagged = new Set((r?.issues || []).filter((i) => i.paragraph != null).map((i) => String(i.paragraph)));
    const none = r && !r.tagsRestored;
    show(r ? `<div class="wide has-finish q-screen" id="quick-answer"><div class="stage-body">
        <div class="q-rail"><h1>${none ? 'Nothing to put <span class="q-block">back</span>' : 'The names are <span class="q-lift">back</span>'}</h1><p class="leadline">${none ? (r.notInKey.length ? 'The tags in this text are not from this document. Check that you chose the right one.' : 'There are no Cloak tags in this text. Check that you pasted the AI\'s answer.') : `${plural(r.tagsRestored, 'place', 'places')} filled in, marked in green. Read it through before it goes out.`}</p></div><div class="q-paper">
        ${r.issues.length && !none ? `<div class="msg ${fails.length ? 'bad' : 'warn'}" id="q-issues"><b>${fails.length ? 'Check this before you use it' : 'Worth a look'}</b><ul>${r.issues.slice(0, 12).map((i) => `<li>${esc(i.what)}</li>`).join('')}${r.issues.length > 12 ? `<li>and ${r.issues.length - 12} more</li>` : ''}</ul></div>` : ''}
        <article class="q-sheet docpage-body" id="q-restored">${draftPage(r.text, r.marks || [], flagged)}</article>
      </div></div>${actionBar('<b>This has the real names in it.</b> Do not paste it back into an AI.', `<button class="btn" id="q-redo" type="button">Paste another answer</button><button class="btn" id="q-done" type="button">Done</button><button class="btn primary" id="q-copy-real" type="button">${icon('copy')}Copy it</button>`)}</div>`
      : `<div class="wide has-finish q-screen" id="quick-answer"><div class="stage-body">
        <div class="q-rail">${from?.here ? `<p class="q-copied" id="q-copied" role="status">${icon('check', 'md')}Copied. Paste it into Claude or ChatGPT.</p>` : ''}<h1>Now paste the <span class="q-block">answer</span></h1><p class="leadline">Cloak puts the real names back in.${from?.here ? (quickState.keeps ? ' You can close Cloak and come back to this later.' : ' <b>Keep this page open:</b> this computer has no safe place to keep the key.') : ` For <b>${escL(from?.title || '')}</b>.`}</p></div>
        <div class="q-paper">${error ? message(error) : ''}
        <label class="vh" for="q-answer">The AI's answer</label><textarea id="q-answer" class="q-paste" spellcheck="false">${esc(quickState.draft)}</textarea>
      </div></div>${actionBar('', `<button class="btn" id="q-back" type="button">${from?.here ? 'Back to the page' : 'Back'}</button><button class="btn primary" id="q-restore" type="button" ${quickState.draft.trim() ? '' : 'disabled'}>Put the names back</button>`)}</div>`);
    // The bars lift off the names, one after another.
    if (r) document.querySelectorAll('#q-restored .restored').forEach((b, i) => { b.classList.add('lift'); b.style.animationDelay = `${450 + Math.min(i * 90, 1300)}ms`; });
    on('#q-answer', 'input', (e) => { quickState.draft = e.target.value; document.getElementById('q-restore').disabled = !e.target.value.trim(); });
    on('#q-restore', 'click', async () => {
      if (pending) return;
      try { quickState.answer = await call('quickRestore', { id: from.id, draft: quickState.draft }); quickAnswer(); } catch (err) { quickAnswer(err.message); }
    });
    on('#q-back', 'click', () => (from?.here ? quickPage({ ...quickState.view, testMatter: true, said: null, revisit: true }) : quickStart()));
    on('#q-redo', 'click', () => { quickState.answer = null; quickState.draft = ''; quickAnswer(); });
    on('#q-copy-real', 'click', async (e) => {
      const btn = e.currentTarget;
      const text = quickState.answer.text;
      try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      btn.innerHTML = `${icon('check')}Copied`;
    });
    on('#q-done', 'click', () => goHome());
    document.getElementById('q-answer')?.focus();
  }

  // ---------------------------------------------------------------- setup
  //
  // A guided path, one thing on each screen: the documents are chosen on the welcome screen, then
  // "What Cloak does" (the disclosure), the matter, the people, and Start cloaking.

  // Where the set-up path is: part k of 4 (the documents were part 1).
  const setupHead = (title, k, next, leadText, what) => pageHead(title, stepper(1), [], { where: stepLine(1, 'Set up', `Part ${k} of 4. ${next}`), lead: leadText, what });
  // The documents folder and the matter, as one quiet line.
  const nameOf = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p);
  // Two chosen files with one name show the name of their folder too, as they will in the run.
  const shownName = (f) => (state.files.filter((x) => nameOf(x) === nameOf(f)).length > 1 ? String(f).split(/[\\/]/).filter(Boolean).slice(-2).join('/') : nameOf(f));
  const plainFiles = (n) => `${n} ${n === 1 ? 'file' : 'files'}`;
  // What was chosen, in a few words: the folder's path, "3 files", or both.
  const sourceLabel = () => (state.folder ? state.folder + (state.files.length ? ` and ${plainFiles(state.files.length)}` : '') : plainFiles(state.files.length));
  const hasSource = () => !!(state.folder || state.files.length);
  const fileList = () => (state.files.length ? `<ul class="chosen-files small" id="chosen-files">${state.files.slice(0, 12).map((f) => `<li>${escL(shownName(f))}</li>`).join('')}${state.files.length > 12 ? `<li class="muted">and ${state.files.length - 12} more</li>` : ''}</ul>` : '');
  const crumbs = () => `<p class="crumbs">Documents: <span class="path inline" id="folder-path">${esc(sourceLabel())}</span>${state.location ? ` <span class="chip kind">${esc(state.location.label)}, read only</span>` : ''}${state.matter ? `<span class="sep" aria-hidden="true"></span>Matter: <b>${esc(state.matter.name || 'open')}</b>` : ''}</p>`;

  // What Cloak can miss, as written for Help and for the disclosure screen.
  function canMiss() {
    return `<p>Cloak works by rules and word lists, not by an AI model. It is not perfect: the review is what makes it safe.</p>
      <ul>
        <li><b>Files it cannot read</b> are blocked and listed, and never exported: old Word (.doc), .rtf, old Excel (.xls), PowerPoint, iPhone photos (.heic), archives other than zip, Outlook mailboxes (.pst, .ost), audio, video, and anything password-protected or damaged.</li>
        <li><b>Parts it does not read</b> are left out of the cloaked copy: email routing headers, the name in a PDF's digital signature, stamps drawn on a page, barcodes and QR codes, a signature or a few handwritten words on a typed page, small or faint text in pictures, and fonts and layout.</li>
        <li><b>Text it reads but may get wrong:</b> anything read by OCR (scans and pictures), and the reading order of PDF pages set in columns or tables.</li>
        <li><b>Names it can miss:</b> a name with no clue around it (no title, no bin, binti, a/l or a/p, no ID number beside it) goes on the Not sure list for you to decide; one-word names and nicknames; people described but not named ("the only cardiologist in Kuantan"); names written in Chinese, Tamil or Jawi script (the file is held for a manual check); places and organisations without a company ending, unless they are part of an address.</li>
        <li><b>Facts Strict can miss:</b> places that are not on its list and have no word such as Taman or Mukim before them; amounts and dates written in words; relative dates ("14 days after the letter"); a month on its own ("in March").</li>
        <li><b>Not tested yet:</b> Outlook .msg files, scanned Tamil pages, and files kept only in the cloud by OneDrive or Google Drive.</li>
      </ul>`;
  }

  // Choose the documents (the welcome screen's button), then go on to "What Cloak does".
  async function chooseDocuments() {
    state.afterOpen = null;
    const p = await call('pickFolder', { title: 'Choose the folder of documents' });
    if (!p) return;
    await takeSource({ folder: p });
  }

  // Individual files instead of a folder (the "Or choose individual files" link).
  async function chooseFiles() {
    state.afterOpen = null;
    const picked = await call('pickFiles', { title: 'Choose the documents to cloak' });
    if (!picked || !picked.length) return;
    await takeSource({ files: picked });
  }

  // A new source replaces the old one: a folder, or some files. Nothing is opened here.
  async function takeSource({ folder = null, files = [] }) {
    state.folder = folder;
    state.files = [...new Set(files)];
    state.manualSource = '';
    await refreshSource();
    state.stage = 'about';
    setup();
  }

  // Something dropped on the window (welcome screen and "What Cloak does" only).
  async function dropped(paths, count) {
    if (pending || state.busy) return;
    const quickHere = !!document.getElementById('quick-start');
    const here = quickHere || document.getElementById('drop-hint') || document.getElementById('pick-folder');
    if (!here) return;
    try {
      if (!paths.length) throw new Error(count ? 'Cloak could not tell where the dropped items are kept on this computer. Use "Cloak a whole matter" instead.' : 'Nothing was dropped.');
      const got = await call('classifyPaths', { paths });
      if (quickHere && got.folder) throw new Error('That is a folder. Drop a file here, or use "Cloak a whole matter" on the home screen for a folder.');
      // One or a few files dropped on the page or the welcome: the quick way. A folder is a matter.
      if (got.files?.length && !document.getElementById('pick-folder')) return await quickRead({ files: got.files });
      if (got.folder) await takeSource({ folder: got.folder });
      else if (got.files.length) await takeSource({ files: got.files });
    } catch (err) {
      if (quickHere) quickStart(err.message); else setup(err.message);
    }
  }
  window.cloak.onDrop((paths, count) => { document.body.classList.remove('dragging'); dropped(paths, count); });
  // A calm outline while something is over the window; only where dropping works.
  let dragDepth = 0;
  const dropHere = () => !!(document.getElementById('quick-start') || document.getElementById('drop-hint') || document.getElementById('pick-folder'));
  window.addEventListener('dragenter', () => { dragDepth++; if (dropHere()) document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', () => { dragDepth = 0; document.body.classList.remove('dragging'); });

  // Which screen comes next: the matter once the disclosure is read, the people once a matter is open.
  function setup(error) {
    if (!hasSource()) return home();
    if (state.matter) return setupStage('people', error);
    setupStage(state.stage === 'about' ? 'about' : 'matter', error);
  }

  const STAGE_ORDER = ['about', 'matter', 'people'];
  function setupStage(stage, error) {
    const before = STAGE_ORDER.indexOf(state.stage);
    state.dir = before < 0 || STAGE_ORDER.indexOf(stage) === before ? null : STAGE_ORDER.indexOf(stage) > before ? 'fwd' : 'back';
    state.stage = stage;
    if (stage === 'about') return aboutScreen(error);
    if (stage === 'matter') return matterScreen(error);
    peopleScreen(error);
  }

  // Part 2: what Cloak does, and that a person must check the result.
  function aboutScreen(error) {
    show(`<div class="wide has-finish">
      <div class="stage-body">
      ${setupHead('What Cloak does', 2, 'Next: the matter.', 'Cloak hides names, numbers and other identifying details, so the documents can go into an AI tool without telling it who the client is. Afterwards it puts them back.')}
      ${error ? message(error) : ''}
      <div class="notice" id="disclosure" role="note">${icon('warn', 'lg')}<p><b>Cloak cannot promise that every personal detail is found.</b> It finds most of them, but a person must check the result before anything goes to an AI.</p></div>
      ${whatIs(canMiss(), 'What it can miss')}
      ${crumbs()}
      ${fileList()}
      <div class="row"><button class="link" id="pick-folder" type="button">Choose a different folder</button><button class="link" id="pick-files" type="button">${state.files.length ? 'choose different files' : 'choose files instead'}</button>
      <details class="inline-more"${state.manualSource ? ' open' : ''}><summary>${state.folder || !state.files.length ? 'Is this folder synced? Tell Cloak' : 'Are these files synced? Tell Cloak'}</summary><div class="field"><label for="manual-src">${state.folder || !state.files.length ? 'Where is this folder?' : 'Where are these files?'}</label><select id="manual-src"><option value="">Work it out automatically</option><option value="imanage" ${state.manualSource === 'imanage' ? 'selected' : ''}>It is on iManage Drive</option><option value="onedrive" ${state.manualSource === 'onedrive' ? 'selected' : ''}>It is in OneDrive</option><option value="googledrive" ${state.manualSource === 'googledrive' ? 'selected' : ''}>It is in Google Drive</option></select><span class="small hint">Choose one if Cloak did not recognise ${state.folder || !state.files.length ? 'the folder' : 'the files'} as synced.</span></div></details></div>
      ${state.location ? `<div class="msg ok" id="source-note"><b>${state.folder || !state.files.length ? 'This folder is' : 'These files are'} in ${esc(state.location.label)}.</b> Cloak only reads it, and saves nothing of the matter there.${state.location.workspacePath ? `<div class="small">Workspace path: <b>${esc(state.location.workspacePath)}</b></div>` : ''}<div class="small">Recognised from: ${esc(state.location.how)}.</div></div>` : ''}
      </div>
      ${actionBar('', '<button class="btn" id="back" type="button">Back</button><button class="btn primary" id="understand" type="button">I understand, continue</button>')}
    </div>`);
    on('#back', 'click', async () => { if (pending) return; await call('closeMatter').catch(() => {}); matterClosed(); state.stage = null; home(); });
    on('#understand', 'click', () => setupStage('matter'));
    on('#pick-folder', 'click', async () => {
      const p = await call('pickFolder', { title: 'Choose the folder of documents' });
      if (!p) return;
      state.folder = p;
      state.files = [];
      state.manualSource = '';
      await refreshSource();
      setup();
    });
    on('#pick-files', 'click', async () => {
      const picked = await call('pickFiles', { title: 'Choose the documents to cloak' });
      if (!picked.length) return;
      state.folder = null;
      state.files = [...new Set(picked)];
      state.manualSource = '';
      await refreshSource();
      setup();
    });
    on('#manual-src', 'change', async (e) => { state.manualSource = e.target.value; await refreshSource(); setup(); });
  }

  // Part 3: the matter. Its password fields appear only after its folder is chosen.
  function matterScreen(error) {
    show(`<div class="wide has-finish">
      <div class="stage-body">
      ${setupHead('Open or create the matter', 3, 'Next: the people.', 'The matter is a folder that keeps this job\'s encrypted key.', 'The matter is its own folder, not inside the documents folder. It holds the encrypted key (which tag stands for which real name), the log of who decided what, and a cache. Keep it on the firm\'s shared drive. Pick a new empty folder to create a matter, or the folder of an existing one to open it.')}
      ${screenNote('setup')}
      ${error ? message(error) : ''}
      ${state.matterDir ? `<p class="crumbs">Matter folder: <span class="path inline" id="matter-path">${esc(state.matterDir)}</span> <button class="link" id="pick-matter" type="button">Choose a different folder</button></p>`
        : `<div class="row"><button class="btn primary" id="pick-matter" type="button">${icon('key', 'md')}Choose the matter folder…</button></div>`}
      <div id="matter-form" class="mt-3"></div>
      </div>
      ${actionBar(state.matter ? '' : '<span id="finish-note">' + (state.matterDir ? '' : reason('Choose the matter folder first')) + '</span>', `<button class="btn" id="back" type="button">Back</button>${state.matter ? '<button class="btn primary" id="matter-next" type="button">Continue</button>' : ''}`)}
    </div>`);
    on('#back', 'click', () => setupStage('about'));
    on('#matter-next', 'click', () => setupStage('people'));
    on('#pick-matter', 'click', async () => {
      const p = await call('pickFolder', { title: 'Choose the matter folder (new or existing)' });
      if (!p) return;
      try {
        // The key and the matter may not sit where a sync app would upload them.
        await call('checkLocation', { dir: p, what: 'The matter folder', folder: state.folder, files: state.files, manual: state.manualSource });
      } catch (err) { return setupStage('matter', err.message); }
      await call('closeMatter').catch(() => {});
      matterClosed();
      state.matterDir = p;
      state.matterExists = null;
      setupStage('matter');
    });
    if (state.matter) matterOpenNote(); else if (state.matterDir) matterForm();
  }

  // Part 4: who is in the matter (optional), then Start cloaking.
  function peopleScreen(error) {
    const o = state.options;
    show(`<div class="wide has-finish">
      <div class="stage-body">
      ${setupHead('Who is in this matter?', 4, 'Next, Cloak reads your files.', 'Name the client and the other parties so they are hidden everywhere. You can skip this.', 'Every way a name is written, separated by ; goes in the first box, so each form is hidden in the text and in file names. Put one other party per line, with forms separated by ;. Start a line with person: or company: if Cloak should be told which. The client\'s address and IC or passport number are optional: each way they are written, separated by ;, is hidden from the start. Cloak also looks for names and numbers by itself, but naming them is the surest way.')}
      ${screenNote('setup')}
      ${error ? message(error) : ''}
      ${crumbs()}
      <div class="grid-2">
        <div class="field"><label for="client-name">Who is the client?</label><textarea id="client-name" rows="2" autocomplete="off">${esc(state.client)}</textarea><span class="small hint">Every way it is written, separated by ;</span></div>
        <div class="field"><label for="other-parties">Who are the other parties?</label><textarea id="other-parties" rows="3" autocomplete="off">${esc(state.others)}</textarea><span class="small hint">One per line. Start with person: or company: if needed.</span></div>
        <div class="field"><label for="client-address">Client's address <span class="muted small">(optional)</span></label><textarea id="client-address" rows="2" autocomplete="off">${esc(state.clientAddress)}</textarea><span class="small hint">Every way it is written, separated by ;</span></div>
        <div class="field"><label for="client-ids">Client's IC / passport number <span class="muted small">(optional)</span></label><input type="text" id="client-ids" autocomplete="off" value="${esc(state.clientIds)}"><span class="small hint">Every way it is written, separated by ;</span></div>
      </div>
      ${state.level === 'standard' ? `<p class="small muted" id="keep-note">This matter is <b class="ink">Standard</b>. Dates, amounts and legal provisions are kept unless you tick them:</p>
        <label class="check"><input type="checkbox" data-opt="dates" ${o.dates ? 'checked' : ''}><span>Also hide dates</span></label>
        <label class="check"><input type="checkbox" data-opt="amounts" ${o.amounts ? 'checked' : ''}><span>Also hide amounts of money</span></label>
        <label class="check"><input type="checkbox" data-opt="provisions" ${o.provisions ? 'checked' : ''}><span>Also hide legal provisions (sections, Acts)</span></label>` : '<p class="small muted mb-0" id="keep-note">This matter is <b class="ink">Strict</b>: dates, amounts, places and titles are hidden as well as names and numbers.</p>'}
      <div class="unusual-opt"><label class="check"><input type="checkbox" data-opt="unusual" id="opt-unusual" aria-describedby="unusual-why" ${o.unusual ? 'checked' : ''}><span>Hide anything unusual <span class="small muted">(off unless you tick it)</span></span></label>
        <p class="small muted" id="unusual-why">Also hides every capitalised word that is not an ordinary English or Malay word or a common legal term (a nickname such as "Ucop", a place, a code name), and every number, date, web address and email. It hides far more than it needs to, so the AI gets less to work with and the review takes longer: every hidden word is listed for you to check.</p></div>
      <details class="more" id="more-people"><summary>More</summary><label class="check"><input type="checkbox" id="test-matter" ${state.testMatter ? 'checked' : ''}><span>This matter holds made-up test documents only <span class="small muted">(the export report records it)</span></span></label></details>
      </div>
      ${actionBar('', '<button class="btn" id="back" type="button">Back</button><button class="btn" id="skip-people" type="button">Skip</button><button class="btn primary" id="start" type="button">Start cloaking</button>')}
    </div>`);
    on('#client-name', 'input', (e) => { state.client = e.target.value; });
    on('#other-parties', 'input', (e) => { state.others = e.target.value; });
    on('#client-address', 'input', (e) => { state.clientAddress = e.target.value; });
    on('#client-ids', 'input', (e) => { state.clientIds = e.target.value; });
    on('#test-matter', 'change', (e) => { state.testMatter = e.target.checked; setBar(); });
    on('#back', 'click', () => setupStage('matter'));
    on('[data-opt]', 'change', (e) => { o[e.target.dataset.opt] = e.target.checked; });
    on('#skip-people', 'click', () => { state.client = ''; state.others = ''; state.clientAddress = ''; state.clientIds = ''; runCloak(); });
    on('#start', 'click', () => runCloak());
    offerSettings(() => setup());
  }

  async function refreshSource() {
    try { state.location = (await call('inspectSource', { folder: state.folder, files: state.files, manual: state.manualSource })).location; } catch { state.location = null; }
  }

  function matterOpenNote() {
    document.getElementById('matter-form').innerHTML = `<div class="msg ok">Matter open${state.matter.name ? `: <b>${esc(state.matter.name)}</b>` : ''}.</div>`;
    offerSettings(() => setup());
  }
  async function matterForm(error, mode, kind = 'bad') {
    const box = document.getElementById('matter-form');
    let info;
    try { info = await call('inspectMatter', { dir: state.matterDir }); } catch (err) { box.innerHTML = message(err.message); return; }
    state.matterExists = info.exists;
    if (!info.exists && state.afterOpen) { box.innerHTML = message('There is no matter in this folder. Choose the folder that holds the matter key (matter.cloakkey).'); return; }
    if (!info.exists) {
      const mismatch = !!error && /do not match/.test(error);
      box.innerHTML = `${error ? message(error) : ''}
        <div class="pair"><div class="field"><label for="m-name">Matter name (optional)</label><input type="text" id="m-name" autocomplete="off"></div>
        <div class="field"><label for="m-level">How much to hide</label><select id="m-level"><option value="strict" ${state.level === 'strict' ? 'selected' : ''}>Strict (recommended)</option><option value="standard" ${state.level === 'standard' ? 'selected' : ''}>Standard</option></select><span class="small hint">Strict also hides dates, amounts and places.</span></div></div>
        <div class="pair"><div class="field"><label for="m-pw">Matter password <span class="muted small">(10 characters or more)</span></label><input type="password" id="m-pw" autocomplete="new-password"></div>
        <div class="field"><label for="m-pw2">Type it again</label><input type="password" id="m-pw2" autocomplete="new-password"${mismatch ? ' class="invalid" aria-invalid="true"' : ''}></div></div>
        <div class="row"><button class="btn primary" id="m-create" type="button" disabled>${icon('lock')}Create matter</button><span id="m-create-why">${reason('Type the password in both boxes')}</span></div>`;
      const typed = () => {
        const ok = !!(document.getElementById('m-pw').value && document.getElementById('m-pw2').value);
        const b = document.getElementById('m-create');
        b.disabled = !ok;
        b.querySelector('svg')?.toggleAttribute('hidden', ok);
        document.getElementById('m-create-why').hidden = ok;
      };
      on('#m-pw', 'input', typed);
      on('#m-pw2', 'input', typed);
      on('#m-create', 'click', async () => {
        const pw = document.getElementById('m-pw').value;
        if (pw !== document.getElementById('m-pw2').value) return matterForm('The two passwords do not match. Type the same password in both boxes.');
        try {
          state.level = document.getElementById('m-level').value;
          const made = await call('createMatter', { dir: state.matterDir, name: document.getElementById('m-name').value.trim(), password: pw, level: state.level });
          state.matter = { name: made.name };
          recoveryCode(made);
        } catch (err) { matterForm(err.message); }
      });
      return;
    }
    const recovery = mode === 'recovery';
    box.innerHTML = `${error ? message(error, kind) : ''}
      ${info.remembered && !recovery ? '<p class="small muted mb-3">The password for this matter is remembered on this computer.</p><div class="row"><button class="btn primary" id="m-open-remembered" type="button">Open matter</button><button class="link" id="m-forget" type="button">Forget it</button></div>' : `
      <div class="field"><label for="m-secret">${recovery ? 'Recovery code' : 'Matter password'}</label><input type="${recovery ? 'text' : 'password'}" id="m-secret" autocomplete="off"${error && kind === 'bad' ? ' class="invalid" aria-invalid="true"' : ''}></div>
      ${state.info.canRemember && !recovery ? '<label class="check"><input type="checkbox" id="m-remember"><span>Remember the password on this computer</span></label>' : ''}
      <div class="row mt-3"><button class="btn primary" id="m-open" type="button" disabled>${icon('lock')}Open matter</button><span id="m-open-why">${reason(recovery ? 'Type the recovery code first' : 'Type the password first')}</span><button class="link" id="m-switch" type="button">${recovery ? 'Use the password instead' : 'Forgot the password? Use the recovery code'}</button></div>`}
      <div id="m-locked" class="mt-3"></div>`;
    const open = async (args) => {
      try {
        const r = await call('openMatter', { dir: state.matterDir, ...args });
        state.matter = { name: r.name };
        state.level = r.level || 'strict';
        state.options.unusual = !!r.unusual;
        if (r.setup) { state.client = r.setup.client || ''; state.others = r.setup.others || ''; state.clientAddress = r.setup.address || ''; state.clientIds = r.setup.ids || ''; }
        state.testMatter = !!r.testMatter;
        const next = state.afterOpen || setup;
        // Opened with the recovery code: offer to set a new password before anything else.
        if (r.openedWith === 'recovery') matterSettings({ back: next, recovered: true }); else next();
      } catch (err) {
        if (err.code !== 'LOCKED') return matterForm(err.message, mode);
        await matterForm(err.message, mode, 'warn');
        document.getElementById('m-locked').innerHTML = '<p class="small">If that person has finished (or their computer crashed), you can take the matter over. This is recorded in the log.</p><button class="btn danger small" id="m-takeover" type="button">Take over</button>';
        on('#m-takeover', 'click', () => open(lastSecret === null ? { useRemembered: true, takeOver: true } : { [recovery ? 'recoveryCode' : 'password']: lastSecret, takeOver: true }));
      }
    };
    // What was typed, kept for "Take over" (null when the remembered password was used).
    let lastSecret = null;
    on('#m-open', 'click', () => { lastSecret = document.getElementById('m-secret').value; open({ [recovery ? 'recoveryCode' : 'password']: lastSecret, rememberIt: !!document.getElementById('m-remember')?.checked }); });
    on('#m-secret', 'input', (e) => {
      const ok = !!e.target.value.trim();
      const b = document.getElementById('m-open');
      b.disabled = !ok;
      b.querySelector('svg')?.toggleAttribute('hidden', ok);
      document.getElementById('m-open-why').hidden = ok;
    });
    on('#m-secret', 'keydown', (e) => { if (e.key === 'Enter') document.getElementById('m-open').click(); });
    on('#m-open-remembered', 'click', () => open({ useRemembered: true }));
    on('#m-forget', 'click', async () => { await call('forgetPassword', { dir: state.matterDir }); matterForm(); });
    on('#m-switch', 'click', () => matterForm(null, recovery ? 'password' : 'recovery'));
  }

  function recoveryCode(made) {
    state.recovery = made;
    // A new code for a matter that is already open (Matter settings), rather than for a new matter.
    const replaced = !!made.replacedText;
    show(`<div class="narrow has-finish">
      <div class="print-sheet-head"><svg class="logo-mark" aria-hidden="true" focusable="false"><use href="#i-logo"/></svg>Cloak by Lawgistics: matter recovery code</div>
      <div class="stage-body">
      ${replaced ? '' : `<span class="no-print">${stepLine(1, 'Set up', 'Last thing before the next part.')}</span>`}
      <h1>Write down the ${replaced ? 'new ' : ''}recovery code</h1>
      <p class="leadline">It is shown only once. Print it or write it down, then tick the box.</p>
      <div class="no-print">${whatIs('This code opens the matter if the password is forgotten. Keep it on the paper file or in the safe, not with the cloaked copies. <b>If both the password and this code are lost, nobody can open the key.</b> There is no back door.')}</div>
      <p class="print-only">This code opens the matter if the password is forgotten. If both the password and this code are lost, the key cannot be opened by anyone. There is no back door.</p>
      ${replaced ? '<div class="msg ok no-print" id="old-code-gone"><b>The old recovery code no longer works.</b> Destroy the old sheet.</div>' : ''}
      <dl class="code-meta"><dt>Matter</dt><dd>${esc(made.name || '(no name)')}</dd>${replaced ? `<dt>Replaced</dt><dd>${esc(made.replacedText)}, by ${esc(made.who)}</dd>` : `<dt>Created</dt><dd>${esc(made.createdText)}, by ${esc(made.who)}</dd>`}</dl>
      <div class="code" id="recovery-code" aria-label="Recovery code">${esc(made.recoveryCode)}</div>
      <p class="print-only small">Do not keep this sheet with the cloaked copies or in the matter folder on the computer.</p>
      <div class="row no-print"><button class="btn" id="print" type="button">${icon('print', 'md')}Print this page</button></div>
      <p class="msg warn no-print" id="recovery-wait" hidden>Write the recovery code down first and tick the box. It is shown only once, so Cloak cannot go back to the home screen yet.</p>
      <label class="check no-print mt-4"><input type="checkbox" id="wrote"><span>I have written the ${replaced ? 'new ' : ''}recovery code down</span></label>
      </div>
      ${actionBar('<span id="continue-why">' + reason('Tick the box to continue') + '</span>', `<button class="btn primary" id="continue" type="button" disabled>${icon('lock')}Continue</button>`)}
    </div>`);
    on('#print', 'click', () => window.print());
    on('#wrote', 'change', (e) => { const c = document.getElementById('continue'); c.disabled = !e.target.checked; c.querySelector('svg').toggleAttribute('hidden', e.target.checked); document.getElementById('continue-why').hidden = e.target.checked; });
    on('#continue', 'click', () => { state.recovery = null; (made.then || state.afterOpen || setup)(); });
  }

  // --------------------------------------------------------------- running

  const STAGE = { reading: 'Reading…', read: 'Read', cloaked: 'Done' };
  function drawProgress() {
    const rows = [...state.progress.values()].sort((a, b) => a.index - b.index);
    const done = rows.filter((r) => r.stage !== 'reading').length;
    const total = rows[0]?.total || 0;
    const box = document.getElementById('progress');
    if (!box) return;
    document.getElementById('progress-head').innerHTML = total
      ? `<div class="bigcount"><span class="n">${done}</span><span class="of" id="progress-count">of ${total} files read</span></div><progress value="${done}" max="${total}" aria-label="Files read"></progress>`
      : '<p class="muted" id="progress-count">Looking at the documents…</p>';
    box.innerHTML = rows.slice(-4).map((r) => `<tr${r.stage === 'reading' ? ' class="is-active"' : ''}><td class="num">${r.index}</td><td>${escL(r.file)}</td><td>${r.ocr ? '<span class="chip ocr">OCR</span>' : ''}</td><td class="stage">${r.stage === 'reading' ? '<span class="spinner" aria-hidden="true"></span> ' : ''}${STAGE[r.stage]}</td></tr>`).join('');
  }

  async function runCloak() {
    state.progress.clear();
    show(`<div class="wide">
      ${pageHead('Reading your files', stepper(2, '', 1), [], { where: stepLine(2, 'Read', 'Next, you review what Cloak found.'), lead: 'Cloak is reading every part of every file. Nothing leaves this computer.' })}
      <p class="waitnote" role="status"><span class="spinner" aria-hidden="true"></span><b>Nothing for you to do now.</b> This screen moves on by itself when reading is finished.</p>
      <div id="progress-head"></div>
      <div class="mt-4"><table class="progress-table"><caption class="vh">The files being read</caption><tbody id="progress"></tbody></table></div>
    </div>`);
    drawProgress();
    try {
      const r = await call('cloak', { folder: state.folder, files: state.files, options: state.options, manualSource: state.manualSource, setup: { client: state.client, others: state.others, address: state.clientAddress, ids: state.clientIds, testMatter: state.testMatter } });
      state.review = r.review;
      state.reviewTotal = null;
      state.seconds = r.seconds;
      state.tab = r.review.unsure.length ? 'unsure' : r.review.merges.length + r.review.shortForms.length ? 'joined' : 'files';
      review();
    } catch (err) {
      setup(err.message);
    }
  }
  window.cloak.onProgress((p) => { state.progress.set(p.index, p); drawProgress(); });

  // ---------------------------------------------------------------- review

  async function act(action) {
    if (state.busy) return;
    state.busy = true;
    try { state.review = await call('action', action); state.exported = null; state.check = null; review(); } catch (err) { review(err.message); } finally { state.busy = false; }
  }

  const STATUS = { cloaked: 'Cloaked', manual: 'Needs manual check', partial: 'Partly read – blocked', unreadable: 'Unreadable – blocked', container: 'Archive opened' };
  const num = (n) => Number(n).toLocaleString('en-GB');

  // An empty state says why it is empty, and what to do.
  const empty = (ic, title, text, button = '') => `<div class="empty">${icon(ic, 'xl')}<h2>${esc(title)}</h2><p>${text}</p>${button}</div>`;

  // What stops the review from being finished, as buttons that jump to the work.
  function blockerList(d) {
    const list = [];
    if (d.unsure.length) list.push({ n: d.unsure.length, label: 'not sure', aria: `${plural(d.unsure.length, 'word', 'words')} on the Not sure list`, tab: 'unsure' });
    if (d.merges.length) list.push({ n: d.merges.length, label: d.merges.length === 1 ? 'joined name' : 'joined names', aria: `${plural(d.merges.length, 'joined name', 'joined names')} to confirm`, tab: 'joined' });
    if (d.shortForms.length) list.push({ n: d.shortForms.length, label: d.shortForms.length === 1 ? 'short form' : 'short forms', aria: `${plural(d.shortForms.length, 'short form', 'short forms')} to check`, tab: 'joined' });
    return list;
  }

  function review(error, notice) {
    const d = state.review;
    const joined = d.merges.length + d.shortForms.length;
    const c = d.doubleCheck || { ran: false };
    const passed = !!(d.complete && c.ran && c.passed);
    const toDecide = d.unsure.length + joined;
    // Groups of "Confirm what is hidden" still to tick. Export waits for them.
    const toConfirm = d.confirm?.toConfirm || 0;
    // The one thing to do now, and which tab it is on.
    const now = !d.complete
      ? (d.unsure.length ? { text: `decide the ${plural(d.unsure.length, 'word', 'words')} Cloak is not sure about`, tab: 'unsure' }
        : joined ? { text: `confirm the ${plural(joined, 'joined name', 'joined names')}`, tab: 'joined' }
        : { text: 'finish the review', tab: null })
      : state.exported ? { text: 'read every cloaked copy before you share it. Names can still be missed', tab: null, done: true }
      : !c.ran ? { text: 'run the double check', tab: 'check' }
      : !c.passed ? { text: `decide the ${plural(c.counts.undecided, 'finding', 'findings')} the double check found`, tab: 'check' }
      : toConfirm ? { text: `confirm what is hidden: tick ${plural(toConfirm, 'group', 'groups')}`, tab: 'confirm' }
      : { text: 'export the cloaked copies', tab: null };
    const tab = (id, label, n, todo, short) => {
      const cls = `${todo && typeof n === 'number' ? (n ? 'todo' : 'done') : ''}${id === now.tab ? ' next' : ''}`;
      return `<button class="tab ${cls}" type="button" role="tab" data-tab="${id}" aria-selected="${state.tab === id}">${short ? `<span class="t-full">${label}</span><span class="t-short">${short}</span>` : label}${n === '' ? '' : `<span class="n"><span>${typeof n === 'number' ? num(n) : n}</span></span>`}</button>`;
    };
    const willExport = d.files.filter((f) => f.willExport).length;
    const blocked = d.files.filter((f) => !f.willExport && f.status !== 'container').length;
    const [at, count] = !d.complete ? [3, toDecide ? `${toDecide} to decide` : ''] : state.exported ? [6, ''] : passed ? [5, toConfirm ? `${toConfirm} to confirm` : ''] : [4, c.ran && c.counts.undecided ? `${c.counts.undecided} to decide` : ''];
    if (state.reviewTotal == null || toDecide > state.reviewTotal) state.reviewTotal = toDecide;
    const needCheck = d.files.filter((f) => f.status === 'manual' && !f.checkedBy).length;
    const meta = [`${icon('file')}${plural(d.files.length, 'file', 'files')} read in ${state.seconds.toFixed(1)} seconds`];
    if (d.source && d.source.label) meta.push(`${icon('cloud')}Source: ${esc(d.source.kind)}${d.source.workspace_path ? `, workspace path ${esc(d.source.workspace_path)}` : ''}, read only`);
    meta.push(state.exported ? `${icon('out')}Exported` : `${icon('out')}Nothing has been exported`);
    const REVIEW_HEAD = {
      3: ['Check the result', stepLine(3, 'Review', 'After this: the double check.')],
      4: [c.ran ? 'Decide the findings' : 'Run the double check', stepLine(4, 'Double check', 'After this: export.')],
      5: [toConfirm ? 'Confirm what is hidden' : 'Export the cloaked copies', stepLine(5, 'Export', 'After this: use your AI, then Restore a draft.')],
      6: ['Your cloaked copies are ready', '<p class="where"><b>All 5 steps are done.</b> <span class="then">Next: use the cloaked copies with your AI, then Restore a draft.</span></p>'],
    }[at];
    const nowLine = `<b>${now.done ? 'Done' : 'Now'}:</b> ${esc(now.text)}.${now.tab && now.tab !== state.tab ? ` <button class="link" type="button" data-blocker-tab="${now.tab}">Open it</button>` : ''}${needCheck && !now.done ? ` <span class="nowsub">${plural(needCheck, 'file needs', 'files need')} a manual check (<button class="link" type="button" data-blocker-tab="files">see</button>); unchecked files are held back.</span>` : ''}`;
    const total = Math.max(state.reviewTotal || 0, toDecide);
    const decidedN = total - toDecide;
    const prog = !d.complete && total ? `<div class="reviewprog"><progress value="${decidedN}" max="${total}" aria-label="Decided so far"></progress><span class="num" id="review-progress">${num(decidedN)} of ${num(total)} decided</span></div>` : '';
    show(`<div class="wide has-finish">
      ${pageHead(REVIEW_HEAD[0], stepper(at, count), meta, { where: REVIEW_HEAD[1], lead: nowLine })}
      ${prog}
      ${screenNote('review')}
      ${error ? message(error) : ''}${notice ? message(notice, 'warn') : ''}
      <div class="card slim">
        <div class="addbar"><label for="add-text">Add a word or name the tool missed</label><input type="text" id="add-text" placeholder="Type it exactly as it appears" autocomplete="off">
          <select id="add-kind" aria-label="What it is"><option value="PERSON">A person</option><option value="COMPANY">A company</option><option value="OTHER">Something else</option></select>
          <button class="btn" id="add-go" type="button">Hide it in every file</button><span class="addbar-sep" aria-hidden="true"></span><button class="btn" id="add-document" type="button" title="Add one or more files to this matter. What you have decided stays.">${icon('file', 'md')}Add a document</button></div>
      </div>
      <div class="tabs" role="tablist">
        ${tab('unsure', 'Not sure', d.unsure.length, true)}${tab('joined', 'Joined names', joined, true)}${tab('terms', 'Everything replaced', d.terms.length, false, 'Replaced')}${d.facts?.length ? tab('facts', 'Hidden facts', d.facts.length, false, 'Facts') : ''}${tab('chrono', 'Chronology', state.chrono ? state.chrono.dated : '')}${tab('files', 'Files', d.files.length)}${tab('check', 'Double check', d.doubleCheck?.ran ? d.doubleCheck.counts.undecided : '', true)}${tab('confirm', 'Confirm hidden', toConfirm, true, 'Confirm')}
      </div>
      <div id="panel"></div>
      ${state.exported ? `<div class="msg ok" id="exported" role="status">${plural(state.exported.written.length, 'cloaked copy', 'cloaked copies')} written to <b>${esc(state.exported.outDir)}</b>.${state.exported.heldBack ? ` ${plural(state.exported.heldBack, 'file was', 'files were')} held back.` : ''} ${esc(state.exported.doubleCheck?.statement || '')}${state.exported.connector?.id ? ` <span id="exported-claude">Claude Desktop, if connected, sees this export as <b class="mono">${esc(state.exported.connector.id)}</b>.</span>` : ''}</div>` : ''}
      ${finishBar(d, willExport, blocked)}
    </div>`);
    on('.tab', 'click', (e) => { state.tab = e.currentTarget.dataset.tab; review(); });
    on('[data-blocker-tab]', 'click', (e) => { state.tab = e.currentTarget.dataset.blockerTab; review(); });
    offerSettings(() => review());
    const add = () => { const text = document.getElementById('add-text').value.trim(); if (text) act({ type: 'add', text, kind: document.getElementById('add-kind').value }); };
    on('#add-go', 'click', add);
    // More documents: cloak again with the same source plus the new files. The matter keeps the key, the tags,
    // the numbers of the files already in it and every decision; the new file's items come up to decide.
    on('#add-document', 'click', async () => {
      if (state.busy) return;
      const picked = await call('pickFiles', { title: 'Choose the documents to add' }).catch((err) => { review(err.message); return []; });
      if (!picked || !picked.length) return;
      state.files = [...new Set([...state.files, ...picked])];
      state.exported = null;
      state.check = null;
      runCloak();
    });
    on('#add-text', 'keydown', (e) => { if (e.key === 'Enter') add(); });
    on('#finish', 'click', async () => { try { state.review = await call('complete'); state.check = null; review(); } catch (err) { review(err.message); } });
    // Export runs the double check first. If anything is left to decide, nothing is written and the Double check tab opens.
    const doExport = (only) => async () => {
      const outDir = await call('pickFolder', { title: 'Choose where to save the cloaked copies' });
      if (!outDir) return;
      try {
        state.exported = await call('export', { outDir, only });
        state.review = await call('review');
        state.check = await call('doubleCheckView');
        review();
      } catch (err) {
        if (err.code === 'DOUBLE_CHECK') {
          state.check = await call('doubleCheckView').catch(() => null);
          state.review = await call('review').catch(() => state.review);
          state.tab = 'check';
        }
        if (err.code === 'CONFIRM_HIDDEN') {
          state.check = await call('doubleCheckView').catch(() => null);
          state.review = await call('review').catch(() => state.review);
          state.tab = 'confirm';
        }
        review(err.message);
      }
    };
    on('#export', 'click', doExport('all'));
    on('#export-chrono', 'click', doExport('chronology'));
    on('#run-check', 'click', () => { state.tab = 'check'; runCheck(); });
    on('#finish-home', 'click', () => goHome());
    ({ unsure: panelUnsure, joined: panelJoined, terms: panelTerms, facts: panelFacts, chrono: panelChronology, files: panelFiles, check: panelCheck, confirm: panelConfirm })[state.tab]();
  }

  // The finish bar, always at the foot: what is left, what will leave the computer, and the one next step in the dark button.
  function finishBar(d, willExport, blocked) {
    const leaves = `<div class="leaves"><span>On export</span><b>${plural(willExport, 'file leaves', 'files leave')}</b>${blocked ? `<span>${blocked} held back</span>` : ''}</div>`;
    if (!d.complete) {
      const list = blockerList(d);
      const buttons = list.map((b) => `<button class="blocker" type="button" data-blocker-tab="${b.tab}" aria-label="${esc(b.aria)}"><b>${num(b.n)}</b> ${b.label}</button>`).join('');
      const more = list.length > 1 ? `<button class="blocker more" type="button" data-blocker-tab="${list[0].tab}" aria-label="${list.length - 1} more things to finish. Open the first."><b>+${list.length - 1}</b> more</button>` : '';
      const n = d.unsure.length + d.merges.length + d.shortForms.length;
      const label = !list.length ? 'Finish review' : d.unsure.length && n === d.unsure.length ? `Decide ${n} more ${n === 1 ? 'word' : 'words'}` : !d.unsure.length ? `Confirm ${n} more ${n === 1 ? 'joined name' : 'joined names'}` : `Decide ${n} more ${n === 1 ? 'thing' : 'things'}`;
      return `<div class="finish ${list.length ? 'is-blocked' : 'is-ready'}${list.length > 2 ? ' many' : ''}">
        <div class="finish-note" id="finish-note">${list.length ? `<span class="finish-lead">Before you can finish</span><div class="blockers">${buttons}${more}</div>` : `<span class="finish-lead">Everything is decided</span><span>${plural(willExport, 'file', 'files')} will be exported${blocked ? ` and ${blocked} held back` : ''}.</span>`}</div>
        ${leaves}
        <div class="row"><button class="btn primary" id="finish" type="button" ${list.length ? 'disabled' : ''}>${list.length ? icon('lock') : ''}${label}</button></div></div>`;
    }
    const c = d.doubleCheck || { ran: false };
    const passed = c.ran && c.passed;
    const undecided = c.ran && !c.passed ? c.counts.undecided : 0;
    const toConfirm = d.confirm?.toConfirm || 0;
    const note = !c.ran ? '<span class="long" id="check-state">Next: the double check. It also runs when you export.</span>'
      : passed ? `<span class="chip cloaked" id="check-state">Double check passed</span><span class="long">${esc(c.whenText)}.${c.counts.places ? ` ${plural(c.counts.places, 'finding', 'findings')} marked fine by a person.` : ' Nothing left to decide.'}${c.hidden ? ` ${plural(c.hidden, 'finding', 'findings')} hidden during the check.` : ''}</span>`
        : `<span class="long" id="check-state">Double check: ${c.counts.undecided} to decide.</span>`;
    // The export buttons: the dark one only when export is the next step.
    const dis = undecided || toConfirm ? ' disabled' : '';
    const primaryExport = passed && !toConfirm && !state.exported;
    const exporting = state.chrono?.confirmed
      ? `<button class="btn" id="export" type="button"${dis}><span class="c-full">Export all files…</span><span class="c-short">All files…</span></button><button class="btn ${primaryExport ? 'primary' : ''}" id="export-chrono" type="button"${dis}>${icon('out')}<span class="c-full">Export the chronology only (recommended)</span><span class="c-short">Chronology only</span></button>`
      : `<button class="btn ${primaryExport ? 'primary' : ''}" id="export" type="button"${dis}>${icon('out')}<span class="c-full">${state.exported ? 'Export again…' : 'Export cloaked copies…'}</span><span class="c-short">Export…</span></button>`;
    const lead = state.exported ? 'Exported' : undecided || toConfirm ? 'Export waits' : 'Review finished';
    const by = state.exported || undecided || passed || toConfirm ? '' : `<span class="long">by ${esc(d.complete.by)} on ${esc(d.complete.whenText)}.</span>`;
    const confirmBlocker = toConfirm ? `<button class="blocker" type="button" data-blocker-tab="confirm" aria-label="${plural(toConfirm, 'group', 'groups')} of hidden values to confirm"><b>${toConfirm}</b> ${toConfirm === 1 ? 'group' : 'groups'} to confirm</button>` : '';
    const blockersHtml = undecided || toConfirm ? `<div class="blockers">${undecided ? `<button class="blocker" type="button" data-blocker-tab="check" aria-label="${plural(undecided, 'finding', 'findings')} in ${plural(c.counts.filesFailing, 'file', 'files')} to decide"><b>${undecided}</b> ${undecided === 1 ? 'finding' : 'findings'} in ${plural(c.counts.filesFailing, 'file', 'files')}</button>` : ''}${confirmBlocker}</div>` : '';
    const again = `<button class="btn" id="run-check" type="button" ${state.checking ? 'disabled' : ''}>${c.ran ? 'Run the double check again' : 'Run the double check'}</button>`;
    let buttons;
    if (state.exported) buttons = `${again}${exporting}<button class="btn primary" id="finish-home" type="button">Finish and go Home</button>`;
    else if (!c.ran) buttons = `${exporting}<button class="btn primary" id="run-check" type="button" ${state.checking ? 'disabled' : ''}>Run the double check</button>`;
    else if (undecided) buttons = `${again}${state.tab === 'check' ? `<button class="btn primary" id="decide-findings" type="button" disabled>${icon('lock')}Decide ${undecided} more ${undecided === 1 ? 'finding' : 'findings'}</button>` : `<button class="btn primary" id="decide-findings" type="button" data-blocker-tab="check">Decide ${undecided} ${undecided === 1 ? 'finding' : 'findings'}</button>`}`;
    else if (toConfirm) buttons = `${again}${exporting}${state.tab === 'confirm' ? `<button class="btn primary" id="confirm-groups" type="button" disabled>${icon('lock')}Tick ${toConfirm} more ${toConfirm === 1 ? 'group' : 'groups'}</button>` : `<button class="btn primary" id="confirm-groups" type="button" data-blocker-tab="confirm">Confirm what is hidden</button>`}`;
    else buttons = `${again}${exporting}`;
    return `<div class="finish ${state.exported ? 'is-exported' : undecided || (passed && toConfirm) ? 'is-blocked' : passed ? 'is-ready' : 'is-done'}">
      <div class="finish-note" id="finish-note"><span class="finish-lead">${lead}</span>${by}${note}${blockersHtml}</div>
      ${leaves}
      <div class="row">${buttons}</div></div>`;
  }

  function panel(html) { document.getElementById('panel').innerHTML = html; }

  // The few words around the word to decide, with the word marked. The engine already cuts the excerpt to about 100 characters.
  function excerpt(text, word) {
    // The engine cuts at a fixed length: a tag cut in half at either end is dropped.
    text = text.replace(/\{\{[^}]*$/, '…').replace(/^…?[^{]*?\}\}/, (m) => (m.includes('{{') ? m : '…'));
    const at = text.indexOf(word);
    if (at < 0) return langRuns(tags(text));
    return langRuns(`${tags(text.slice(0, at))}<mark>${esc(word)}</mark>${tags(text.slice(at + word.length))}`);
  }
  const scriptChip = (word) => (/[؀-ࣿﭐ-ﻼ]/.test(word) ? '<span class="chip kind">Jawi script</span>' : /[஀-௿]/.test(word) ? '<span class="chip kind">Tamil script</span>' : /[㐀-鿿豈-﫿]/.test(word) ? '<span class="chip kind">Chinese script</span>' : '');

  function panelUnsure() {
    const d = state.review;
    if (!d.unsure.length) return panel(empty('check', 'Nothing left to decide', 'Nothing left that the tool is unsure about.'));
    panel(`<div class="decide">
      <div class="decide-head"><span><b>${plural(d.unsure.length, 'word', 'words')}</b> to decide. Each answer applies to every file.</span></div>
      ${d.unsure.map((u, i) => `<div class="decide-row"><div class="what"><div class="word"><b>${escL(u.text)}</b>${scriptChip(u.text)}</div>
        ${u.examples.slice(0, 1).map((x) => `<div class="example">${excerpt(x, u.text)}</div>`).join('')}
        <div class="meta">${u.where ? `<span class="where">${escL(u.where)}${u.files > 1 ? ` and ${u.files - 1} more` : ''}</span>` : ''}<span><b>${num(u.places)}</b> ${u.places === 1 ? 'place' : 'places'} in <b>${num(u.files)}</b> ${u.files === 1 ? 'file' : 'files'}</span></div></div>
        <div class="actions"><span class="seg-label" id="hl${i}">Hide as</span><div class="seg" role="group" aria-labelledby="hl${i}"><button type="button" data-hide="${i}" data-kind="PERSON">Person</button><button type="button" data-hide="${i}" data-kind="COMPANY">Company</button><button type="button" data-hide="${i}" data-kind="OTHER">Other</button></div><span class="fine"><button class="btn" type="button" data-fine="${i}">It's fine</button></span></div></div>`).join('')}
    </div>`);
    on('[data-hide]', 'click', (e) => act({ type: 'add', text: d.unsure[+e.currentTarget.dataset.hide].text, kind: e.currentTarget.dataset.kind }));
    on('[data-fine]', 'click', (e) => act({ type: 'fine', text: d.unsure[+e.currentTarget.dataset.fine].text }));
  }

  function panelJoined() {
    const d = state.review;
    if (!d.merges.length && !d.shortForms.length) return panel(empty('check', 'No joined names waiting', 'No joined names waiting to be checked.'));
    // Variants that differ only in punctuation or spacing can be confirmed together.
    // "(M)", a different ending or a different spelling is always its own decision.
    const groups = new Map();
    for (const m of d.merges.filter((x) => x.onlyPunctuation)) groups.set(m.into, [...(groups.get(m.into) || []), m]);
    const grouped = new Set([...groups].filter(([, list]) => list.length >= 2).map(([into]) => into));
    const single = d.merges.filter((m) => !(m.onlyPunctuation && grouped.has(m.into)));
    const acts = (yes, no) => `<td class="act"><div class="row tight">${yes}${no}</div></td>`;
    panel(`<p class="muted small mb-3 panel-intro">These got the same tag because they look alike. Confirm each one, or split it off.</p>
      ${[...grouped].map((into) => { const list = groups.get(into); return `<div class="card group-card"><div class="row between"><div><b>${plural(list.length, 'variant', 'variants')} of ${escL(list[0].intoValue)}</b> ${tagHtml(into)}
        <div class="small muted mt-2 gc-sub">These differ only in punctuation or spacing:</div>
        <div class="taglist mt-2">${list.map((m) => `<span class="chip kind">${escL(m.value)}</span>`).join('')}</div></div>
        <button class="btn small suggest" data-group="${esc(into)}" type="button">Confirm all ${list.length} in this group</button></div></div>`; }).join('')}
      ${single.length || d.shortForms.length ? `<table class="joined-table"><thead><tr><th>This</th><th>was joined to</th><th>Why</th><th></th></tr></thead><tbody>
      ${single.map((m) => `<tr><td><b>${escL(m.value)}</b><br>${tagHtml(m.tag)}</td><td>${escL(m.intoValue)}<br>${tagHtml(m.into)}</td><td class="small why">${esc(m.reason)}</td>
        ${acts(`<button class="btn small suggest" data-same="${esc(m.tag)}" type="button">Same</button>`, `<button class="btn small" data-split="${esc(m.tag)}" type="button">Different: split</button>`)}</tr>`).join('')}
      ${d.shortForms.map((a, i) => `<tr><td><b>${escL(a.value)}</b><br>${tagHtml(a.tag)}</td><td>${escL(a.belongsToValue)}<br>${tagHtml(a.belongsTo)}</td><td class="small why">This short form could also mean ${escL(a.alsoValue)}.</td>
        ${acts(`<button class="btn small suggest" data-short-ok="${i}" type="button">That's right</button>`, `<button class="btn small" data-short-split="${i}" type="button">Give it its own tag</button>`)}</tr>`).join('')}
      </tbody></table>` : ''}`);
    on('[data-group]', 'click', (e) => act({ type: 'confirmGroup', into: e.currentTarget.dataset.group }));
    on('[data-same]', 'click', (e) => act({ type: 'confirmMerge', tag: e.currentTarget.dataset.same }));
    on('[data-split]', 'click', (e) => act({ type: 'split', tag: e.currentTarget.dataset.split }));
    on('[data-short-ok]', 'click', (e) => { const a = d.shortForms[+e.currentTarget.dataset.shortOk]; act({ type: 'confirmShortForm', tag: a.tag, also: a.also }); });
    on('[data-short-split]', 'click', (e) => act({ type: 'split', tag: d.shortForms[+e.currentTarget.dataset.shortSplit].tag }));
  }

  // "Don't hide" needs a deliberate yes. Numbers and IDs found by a pattern ask twice.
  async function removeTerm(tag) {
    const d = state.review;
    const base = tag.split('.')[0];
    const term = d.terms.find((t) => t.tag === base);
    if (!term) return;
    const form = term.forms.find((f) => f.tag === tag);
    const value = form?.value ?? term.value;
    const whole = !tag.includes('.');
    const places = form ? form.places : term.places;
    const files = form ? form.files : term.files;
    const where = `${plural(places, 'place', 'places')} in ${plural(files, 'file', 'files')}`;
    const yes = await confirmDialog({
      title: 'Stop hiding this?',
      step: term.patternRule ? 1 : 0,
      kind: term.patternRule ? '<span class="chip manual">Number or ID</span>' : '',
      ledger: [['Hidden now as', tagHtml(tag)], ['Will be shown as', escL(value), true], ['Where', where]],
      leaves: `<b>It will leave this computer.</b> It will be in the exported copies, in ${whole ? 'every place it appears' : 'every place this form of it appears'}.`,
      notes: [...(term.patternRule ? [{ icon: 'info', html: `Cloak found it because it looks like ${esc(TYPE_WORDS[term.type] ? `a ${TYPE_WORDS[term.type]}` : 'a number or identifier')}. <b>You will be asked once more.</b>` }] : []), recorded()],
      yes: 'Yes, stop hiding it',
    });
    if (!yes) return;
    let confirmations = 1;
    if (term.patternRule) {
      const sure = await confirmDialog({ title: 'Are you sure?', step: 2, body: `Cloak found <b>${esc(value)}</b> because it looks like a ${esc(TYPE_WORDS[term.type] || 'number or identifier')}. That kind of detail identifies a person or an account. If you go ahead it goes out in the exported copies.`, leaves: `<b>Leaves this computer:</b> ${esc(value)}, in ${where}.`, yes: 'Yes, show it', danger: true });
      if (!sure) return;
      confirmations = 2;
    }
    act({ type: 'remove', tag, confirmations });
  }

  function panelTerms() {
    const d = state.review;
    const q = state.filter.toLowerCase();
    const matching = d.terms.filter((t) => !q || t.tag.toLowerCase().includes(q) || t.forms.some((f) => f.value.toLowerCase().includes(q)));
    // A big matter can have thousands of terms: show the first part, search for the rest.
    const LIMIT = 300;
    const list = state.showAll || matching.length <= LIMIT ? matching : matching.slice(0, LIMIT);
    panel(`<div class="tablebar"><label class="vh" for="filter">Search by name or tag</label><input type="search" id="filter" placeholder="Search ${num(d.terms.length)} names and tags" value="${esc(state.filter)}" autocomplete="off"></div>
      ${list.length ? `<table><thead><tr><th>Tag</th><th>Real value</th><th>Found by</th><th class="num">Places</th><th class="num">Files</th><th></th></tr></thead><tbody>
      ${list.map((t) => `<tr>
        <td class="nowrap">${tagHtml(t.tag)}</td>
        <td><b>${escL(t.value)}</b>${t.forms.length > 1 ? ` <button class="link small" data-open="${esc(t.tag)}" type="button">${state.openTag === t.tag ? 'hide' : `+ ${t.forms.length - 1} other form${t.forms.length > 2 ? 's' : ''}`}</button>` : ''}</td>
        <td class="small muted">${esc(t.how)}${t.patternRule ? ' <span class="chip kind">Asks twice</span>' : ''}</td><td class="num">${num(t.places)}</td><td class="num">${num(t.files)}</td>
        <td class="act"><div class="row tight"><button class="btn small ${t.patternRule ? 'danger' : 'quiet'}" data-remove="${esc(t.tag)}" type="button">${icon('eyeoff')}Don't hide</button>
          <select class="merge" data-merge="${esc(t.tag)}" aria-label="Merge ${esc(t.value)} into another tag"><option value="">Same as…</option>${d.terms.filter((o) => o.type === t.type && o.tag !== t.tag).map((o) => `<option value="${esc(o.tag)}">${esc(o.value)} (${esc(o.tag)})</option>`).join('')}</select></div></td></tr>
        ${state.openTag === t.tag ? t.forms.filter((f) => f.tag !== t.tag).map((f) => `<tr class="sub"><td>${tagHtml(f.tag)}</td><td>${escL(f.value)}</td><td></td><td class="num">${num(f.places)}</td><td class="num">${num(f.files)}</td>
          <td class="act"><div class="row tight"><button class="btn small quiet" data-remove="${esc(f.tag)}" type="button">Don't hide this form</button><button class="btn small" data-split-form="${esc(f.tag)}" type="button">Split off</button></div></td></tr>`).join('') : ''}`).join('')}
      </tbody></table>` : empty('search', `No name or tag matches “${state.filter}”`, 'Try part of the name, or clear the search to see everything that was replaced.', '<button class="btn small mt-2" id="clear-filter" type="button">Clear the search</button>')}
      ${list.length < matching.length ? `<p class="tablefoot">Showing ${num(list.length)} of ${num(matching.length)}. Use the search box, or <button class="link" id="show-all" type="button">show them all</button>.</p>` : ''}
      ${d.kept.length ? `<p class="small muted">Left as they are, at a reviewer's request: ${d.kept.map(esc).join(', ')}. To hide one again, add it in the box above.</p>` : ''}`);
    on('#filter', 'input', (e) => { state.filter = e.target.value; const at = e.target.selectionStart; panelTerms(); const f = document.getElementById('filter'); f.focus(); f.setSelectionRange(at, at); });
    on('#clear-filter', 'click', () => { state.filter = ''; panelTerms(); });
    on('[data-open]', 'click', (e) => { state.openTag = state.openTag === e.currentTarget.dataset.open ? null : e.currentTarget.dataset.open; panelTerms(); });
    on('#show-all', 'click', () => { state.showAll = true; panelTerms(); });
    on('[data-remove]', 'click', (e) => removeTerm(e.currentTarget.dataset.remove));
    on('[data-split-form]', 'click', (e) => act({ type: 'split', tag: e.currentTarget.dataset.splitForm }));
    on('[data-merge]', 'change', (e) => { if (e.target.value) act({ type: 'merge', from: e.target.dataset.merge, into: e.target.value }); });
  }

  // ------------------------------------------------- confirm what is hidden
  //
  // The last step before export: everything that will be hidden, one group at a time. Tick a group once it has been
  // read; untick a value to stop hiding it ("Don't hide", with its questions); "Anything missing?" hides one more.
  // Any change to a group takes its tick away. Export waits until every group is ticked.

  async function confirmGroup(group, confirmed) {
    if (state.busy) return;
    state.busy = true;
    try { state.review = await call('confirmHidden', { group, confirmed }); state.exported = null; review(); } catch (err) { review(err.message); } finally { state.busy = false; }
  }

  function panelConfirm() {
    const d = state.review;
    const conf = d.confirm || { groups: [], toConfirm: 0 };
    if (!conf.groups.length) return panel(empty('check', 'Nothing is hidden yet', 'Nothing in these files is hidden. If something should be, add it in the box above.'));
    const LIMIT = 80;
    const valueRow = (g, v) => `<li><label class="cg-value"><input type="checkbox" checked data-cg-hide="${esc(v.tag)}"><span class="cg-v"><b>${escL(v.value)}</b>${v.forms.length ? `<span class="cg-forms">also written ${v.forms.map(escL).join(', ')}</span>` : ''}</span><span class="cg-where">${plural(v.places, 'place', 'places')} in ${plural(v.files, 'file', 'files')}</span></label></li>`;
    panel(`<div class="confirm-step">
      <p class="muted small mb-3 panel-intro">Everything below will be hidden in the exported copies. Read each group, untick anything that should not be hidden, then tick the group. Export waits until every group is ticked. Any change takes that group's tick away.</p>
      ${conf.groups.map((g) => {
        const open = state.showAllGroup === g.id;
        const list = open || g.values.length <= LIMIT ? g.values : g.values.slice(0, LIMIT);
        return `<section class="cgroup${g.confirmed ? ' is-confirmed' : ''}" id="cg-${g.id}" aria-labelledby="cg-t-${g.id}">
        <div class="cg-head"><label class="cg-tick"><input type="checkbox" data-cg="${g.id}"${g.confirmed ? ' checked' : ''}><span class="cg-title" id="cg-t-${g.id}">${esc(g.label)}</span><span class="cg-n">${plural(g.values.length, 'value', 'values')}, ${plural(g.places, 'place', 'places')}</span></label>
          <span class="cg-state small">${g.confirmed ? `<span class="chip cloaked">Confirmed</span> ${esc(g.confirmed.by)}, ${esc(g.confirmed.whenText)}` : g.changed ? '<span class="chip manual">Changed since it was ticked</span>' : '<span class="chip manual">Not ticked yet</span>'}</span></div>
        <ul class="cg-values">${list.map((v) => valueRow(g, v)).join('')}</ul>
        ${list.length < g.values.length ? `<p class="tablefoot">Showing ${num(list.length)} of ${num(g.values.length)}. <button class="link" type="button" data-cg-all="${g.id}">Show them all</button></p>` : ''}
        <div class="cg-add"><label for="cg-add-${g.id}">Anything missing?</label><input type="text" id="cg-add-${g.id}" data-cg-input="${g.id}" placeholder="Type ${esc(g.hint)} exactly as written" autocomplete="off"><button class="btn small" type="button" data-cg-add="${g.id}" data-kind="${esc(g.add)}">Hide it</button></div>
      </section>`;
      }).join('')}
      ${d.facts?.length ? '<p class="small muted">Dates, amounts, places and other facts that Strict blurs are not listed here: they are on the Hidden facts tab.</p>' : ''}
    </div>`);
    on('[data-cg]', 'change', (e) => { if (state.busy) { e.target.checked = !e.target.checked; return; } state.focusAfter = `[data-cg="${e.target.dataset.cg}"]`; confirmGroup(e.target.dataset.cg, e.target.checked); });
    // Unticking a value is "Don't hide": the box stays ticked until the question is answered yes.
    on('[data-cg-hide]', 'change', (e) => { e.target.checked = true; removeTerm(e.target.dataset.cgHide); });
    on('[data-cg-all]', 'click', (e) => { state.showAllGroup = e.currentTarget.dataset.cgAll; panelConfirm(); });
    const add = (id) => {
      const input = main.querySelector(`[data-cg-input="${id}"]`);
      const text = input.value.trim();
      if (!text) return input.focus();
      state.focusAfter = `[data-cg-input="${id}"]`;
      act({ type: 'add', text, kind: main.querySelector(`[data-cg-add="${id}"]`).dataset.kind });
    };
    on('[data-cg-add]', 'click', (e) => add(e.currentTarget.dataset.cgAdd));
    on('[data-cg-input]', 'keydown', (e) => { if (e.key === 'Enter') add(e.target.dataset.cgInput); });
    if (state.focusAfter) { main.querySelector(state.focusAfter)?.focus(); state.focusAfter = null; }
  }

  const FILE_FILTERS = [['all', 'All', () => true], ['check', 'To check', (f) => f.status === 'manual' && !f.checkedBy], ['blocked', 'Blocked', (f) => !f.willExport && f.status !== 'container'], ['ocr', 'OCR', (f) => f.ocr.length > 0]];

  function panelFiles() {
    const d = state.review;
    const q = state.fileSearch.trim().toLowerCase();
    const filter = FILE_FILTERS.find((x) => x[0] === state.fileFilter) || FILE_FILTERS[0];
    const shown = d.files.filter((f) => filter[2](f) && (!q || f.name.toLowerCase().includes(q) || String(f.number).includes(q)));
    const LIMIT = 300;
    const list = state.showAllFiles || shown.length <= LIMIT ? shown : shown.slice(0, LIMIT);
    const row = (f) => `<tr>
      <td class="num">${f.number}</td>
      <td>${escL(f.name)}${f.inside ? `<span class="reason">${esc(f.inside)}</span>` : ''}${f.reasons.map((r) => `<span class="reason">${esc(r)}</span>`).join('')}</td>
      <td class="nowrap res"><span class="chip ${f.status}">${STATUS[f.status] || esc(f.status)}</span>${f.nonLatinShowing ? `<div class="mt-2"><span class="chip manual">${f.nonLatinShowing} non-Latin character${f.nonLatinShowing === 1 ? '' : 's'} showing</span></div>` : ''}${f.nonLatinHidden ? '<div class="mt-2"><span class="chip cloaked">Non-Latin text hidden</span></div>' : ''}${f.checkedBy ? `<span class="reason">Checked by ${esc(f.checkedBy.by)}<br>${esc(f.checkedBy.whenText)}</span>` : ''}</td>
      <td class="small nowrap read">${f.found ? `<span class="rd">${f.read} of ${f.found} ${esc(f.unit)}</span>` : ''}${f.characters ? `<span class="rd">${f.characters.toLocaleString()} characters</span>` : ''}${f.ocr.length ? `<span class="rd"><span class="chip ocr">OCR</span> ${esc(f.ocr.join(', '))}</span>` : ''}${f.fromCache ? '<span class="rd muted">not re-read (unchanged)</span>' : ''}</td>
      <td>${f.nonLatinShowing ? `<div class="row tight"><button class="btn small suggest" data-hide-nl="${f.number}" type="button">Hide all non-Latin text</button>` : ''}${f.status === 'manual' && !f.checkedBy ? `<button class="btn small ${f.nonLatinShowing ? '' : 'suggest'}" data-check="${f.number}" type="button">Check this file…</button>` : f.status === 'cloaked' || f.checkedBy ? `<button class="btn small" data-view="${f.number}" type="button">View cloaked text</button>` : ''}${f.nonLatinShowing ? '</div>' : ''}</td></tr>`;
    panel(`<div class="tablebar"><label class="vh" for="filesearch">Find a file</label><input type="search" id="filesearch" placeholder="Find a file by name" value="${esc(state.fileSearch)}" autocomplete="off"><div class="filters" role="group" aria-label="Show">${FILE_FILTERS.map(([id, label, test]) => `<button class="filter" type="button" data-file-filter="${id}" aria-pressed="${filter[0] === id}">${label}<b>${num(d.files.filter(test).length)}</b></button>`).join('')}</div></div>
      ${list.length ? `<table class="files-table"><thead><tr><th class="num">#</th><th>File</th><th>Result</th><th>Read</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`
        : empty('search', q ? `No file matches “${state.fileSearch}”` : 'No files here', q ? `Try part of the file name, or clear the filter to see all ${num(d.files.length)} files.` : 'No file is in this group.', '<button class="btn small mt-2" id="clear-files" type="button">Clear the search</button>')}
      ${list.length < shown.length ? `<p class="tablefoot">Showing ${num(list.length)} of ${num(shown.length)}. Use the search box or a filter to find the rest, or <button class="link" id="show-all-files" type="button">show them all</button>.</p>` : ''}`);
    on('#filesearch', 'input', (e) => { state.fileSearch = e.target.value; const at = e.target.selectionStart; panelFiles(); const f = document.getElementById('filesearch'); f.focus(); f.setSelectionRange(at, at); });
    on('[data-file-filter]', 'click', (e) => { state.fileFilter = e.currentTarget.dataset.fileFilter; panelFiles(); });
    on('#clear-files', 'click', () => { state.fileSearch = ''; state.fileFilter = 'all'; panelFiles(); });
    on('#show-all-files', 'click', () => { state.showAllFiles = true; panelFiles(); });
    on('[data-hide-nl]', 'click', (e) => act({ type: 'hideNonLatin', number: +e.currentTarget.dataset.hideNl }));
    on('[data-check]', 'click', (e) => viewFile(+e.currentTarget.dataset.check, true));
    on('[data-view]', 'click', (e) => viewFile(+e.currentTarget.dataset.view, false));
  }

  async function viewFile(number, approve) {
    let f;
    try { f = await call('fileText', { number }); } catch (err) { return review(err.message); }
    const row = state.review.files.find((x) => x.number === number);
    const showing = row?.nonLatinShowing || 0;
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const lock = icon('lock');
    overlay.innerHTML = `<div class="dialog viewer" role="dialog" aria-modal="true" aria-labelledby="vt">
      <div class="viewer-head"><div><h2 id="vt">${escL(f.name)}</h2>${row ? `<span class="chip ${showing && approve ? 'manual' : row.status}">${showing && approve ? `${showing} non-Latin character${showing === 1 ? '' : 's'} showing` : STATUS[row.status] || esc(row.status)}</span>` : ''}</div></div>
      ${f.reasons.map((r) => message(r, 'warn')).join('')}
      ${approve ? '<p class="small">This is the cloaked text as it would be exported. Read it against the original.</p>' : ''}
      <p class="small muted hidesel-hint" id="hidesel-hint">Something still showing that should be hidden? Select it and press <b>Hide this</b>, or the <span class="kbd">H</span> key. It is hidden in every file of the matter.</p>
      <div class="filewrap"><pre class="filetext" id="filetext" tabindex="0" aria-label="Cloaked text of ${esc(f.name)}" aria-describedby="hidesel-hint">${langRuns(tags(f.text), 'nonlatin')}</pre>
        <button class="btn small hidesel" id="hide-sel" type="button" aria-keyshortcuts="H" hidden>${icon('eyeoff')}Hide this<span class="kbd" aria-hidden="true">H</span></button></div>
      <div id="hide-status" class="hide-status" role="status" aria-live="polite"></div>
      ${approve && showing ? `<div class="msg warn"><b>${showing} character${showing === 1 ? '' : 's'} of non-Latin text (Chinese, Tamil or similar) ${showing === 1 ? 'is' : 'are'} still showing.</b> Cloak cannot check names in those scripts. The safe choice is to hide every passage: each becomes one tag and is put back when you restore a draft.</div>
        <div class="row mt-3" id="safe-row"><button class="btn primary" id="hide-nl" type="button">Hide all non-Latin text in this file</button><button class="btn" id="close" type="button">Close</button></div>
        <details class="more" open><summary>Approve it with the non-Latin text showing</summary>
          <p class="small">The text will go out as written. Only do this if you have read it and it identifies no one. Type <b>APPROVE</b> to confirm.</p>
          <div class="typed"><label class="vh" for="typed">Type APPROVE</label><input type="text" id="typed" autocomplete="off" placeholder="APPROVE"><button class="btn" id="approve" type="button" disabled>${lock}Approve this file</button></div></details>`
    : approve ? `<label class="check"><input type="checkbox" id="checked"><span>I have read this file against the original and it is safe to export</span></label>
        <div class="row"><button class="btn" id="close" type="button">Close</button><button class="btn primary" id="approve" type="button" disabled>${lock}Approve this file</button></div>`
      : '<div class="row"><button class="btn" id="close" type="button">Close</button></div>'}</div>`;
    document.body.appendChild(overlay);
    lockMain(true);
    // A hide or an Undo in here changes the review behind: it is drawn again when the viewer closes.
    let changed = false;
    const close = () => { lockMain(false); document.removeEventListener('keydown', onKey); document.removeEventListener('selectionchange', onSelect); overlay.remove(); if (changed) review(); };
    const onKey = (e) => {
      if (e.key === 'Escape') return close();
      // H hides the selected text, unless the person is typing in a box.
      if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && picked()) { e.preventDefault(); hideIt(); }
    };
    document.addEventListener('keydown', onKey);

    // ---- Select to hide. The text in the box is the file's cloaked text, character for character (tags included),
    // so a selection maps to the same place in the text.
    const pre = overlay.querySelector('#filetext');
    const wrap = overlay.querySelector('.filewrap');
    const hideBtn = overlay.querySelector('#hide-sel');
    const status = overlay.querySelector('#hide-status');
    const WORD = /[\p{L}\p{N}]/u;
    const TAG_IN_TEXT = /\{\{[^{}]*\}\}/g;
    // What is selected in the text, widened to whole words; or a reason it cannot be hidden.
    const picked = () => {
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const r = sel.getRangeAt(0);
      if (!pre.contains(r.startContainer) || !pre.contains(r.endContainer)) return null;
      const at = (node, off) => { const x = document.createRange(); x.selectNodeContents(pre); x.setEnd(node, off); return x.toString().length; };
      const text = pre.textContent;
      let start = at(r.startContainer, r.startOffset);
      let end = at(r.endContainer, r.endOffset);
      const touchesTag = () => [...text.matchAll(TAG_IN_TEXT)].some((m) => start < m.index + m[0].length && end > m.index);
      if (touchesTag()) return { refuse: 'Your selection includes part of a tag that is already hidden. Select only words that are still showing.', range: r };
      // Part of a word is widened to the whole word: Cloak hides whole words.
      while (start > 0 && WORD.test(text[start - 1]) && WORD.test(text[start])) start--;
      while (end < text.length && WORD.test(text[end]) && WORD.test(text[end - 1])) end++;
      if (touchesTag()) return { refuse: 'Your selection includes part of a tag that is already hidden. Select only words that are still showing.', range: r };
      return { text: text.slice(start, end), range: r };
    };
    // The button sits just under the end of the selection.
    function onSelect() {
      const p = picked();
      hideBtn.hidden = !p;
      // A screen reader hears what will be hidden.
      hideBtn.setAttribute('aria-label', p?.text ? `Hide this: ${p.text.trim().slice(0, 80)}` : 'Hide this');
      if (!p || !p.range) return;
      const rects = p.range.getClientRects();
      const last = rects[rects.length - 1] || p.range.getBoundingClientRect();
      const box = wrap.getBoundingClientRect();
      const x = Math.max(0, Math.min(last.right - box.left - 40, box.width - hideBtn.offsetWidth - 4));
      const y = Math.min(Math.max(0, last.bottom - box.top + 6), box.height - hideBtn.offsetHeight - 4);
      hideBtn.style.setProperty('--sel-x', `${Math.round(x)}px`);
      hideBtn.style.setProperty('--sel-y', `${Math.round(y)}px`);
    }
    document.addEventListener('selectionchange', onSelect);
    pre.addEventListener('scroll', () => { hideBtn.hidden = true; });
    // The cloaked text again, after a hide or an Undo; where the person was reading stays in view.
    const redraw = async () => {
      const top = pre.scrollTop;
      const g = await call('fileText', { number });
      pre.innerHTML = langRuns(tags(g.text), 'nonlatin');
      pre.scrollTop = top;
      document.getSelection()?.removeAllRanges();
      hideBtn.hidden = true;
    };
    const say = (html, kind) => { status.innerHTML = `<div class="msg ${kind}">${/^<span>/.test(html) ? html : `<span>${html}</span>`}</div>`; };
    let hiding = false;
    async function hideIt() {
      const p = picked();
      if (!p || hiding) return;
      if (p.refuse) { say(esc(p.refuse), 'warn'); return; }
      hiding = true;
      try {
        const r = await call('hideSelection', { text: p.text });
        state.review = r.review; state.exported = null; state.check = null; changed = true;
        await redraw();
        const again = r.wasSignedOff ? ' The review is open again: finish it and run the double check again before export.' : '';
        say(`<span><b>Hidden in ${plural(r.places, 'place', 'places')} across ${plural(r.files, 'file', 'files')}</b> as ${tagHtml(r.tag)}: “${escL(r.value)}”.${esc(again)}</span><button class="btn small" id="undo-hide" type="button">Undo</button>`, 'ok');
        pre.focus({ preventScroll: true }); // the button has gone: the reader carries on in the text; Tab reaches Undo
        status.querySelector('#undo-hide').addEventListener('click', async (e) => {
          e.currentTarget.disabled = true;
          try {
            const u = await call('undoHide', { id: r.id });
            state.review = u.review; state.exported = null; state.check = null;
            await redraw();
            say(`<span><b>Undone.</b> “${escL(u.value)}” is showing again.${r.wasSignedOff ? ' The review stays open: finish it and run the double check again before export.' : ''}</span>`, 'ok');
          } catch (err) { say(esc(err.message), 'bad'); }
          pre.focus();
        });
      } catch (err) {
        say(esc(err.message), err.code === 'SELECTION' ? 'warn' : 'bad');
      } finally { hiding = false; }
    }
    hideBtn.addEventListener('mousedown', (e) => e.preventDefault()); // pressing the button keeps the selection
    hideBtn.addEventListener('click', hideIt);
    // The lock shows only while Approve is locked.
    const setApprove = (ok) => { const b = overlay.querySelector('#approve'); b.disabled = !ok; b.querySelector('svg')?.toggleAttribute('hidden', ok); };
    overlay.querySelector('#close').addEventListener('click', close);
    overlay.querySelector('#checked')?.addEventListener('change', (e) => setApprove(e.target.checked));
    overlay.querySelector('#typed')?.addEventListener('input', (e) => setApprove(e.target.value.trim().toUpperCase() === 'APPROVE'));
    overlay.querySelector('#hide-nl')?.addEventListener('click', async () => {
      try { state.review = await call('action', { type: 'hideNonLatin', number }); close(); viewFile(number, true); } catch (err) { close(); review(err.message); }
    });
    overlay.querySelector('#approve')?.addEventListener('click', async () => {
      try { state.review = await call('approve', { number, confirmation: overlay.querySelector('#typed')?.value || '' }); close(); review(); } catch (err) { close(); review(err.message); }
    });
    (overlay.querySelector('#close') || overlay).focus();
  }


  // ------------------------------------------------------- hidden facts

  const KIND_WORDS = { date: 'Date', amount: 'Amount', ref: 'Reference number', percent: 'Percentage', place: 'Place', project: 'Project name', job: 'Job title', court: 'Court or judge' };

  async function panelFacts() {
    const d = state.review;
    panel(`<p class="muted small mb-3 panel-intro">Hidden because this matter is Strict. Show one only if a draft needs it; the matter records who did it.</p>
      <table><thead><tr><th>Tag</th><th>What</th><th>As written</th><th class="num">Where</th><th></th></tr></thead><tbody>${d.facts.map((r, i) => `<tr>
        <td class="nowrap">${tagHtml(r.tag)}</td><td>${esc(KIND_WORDS[r.kind] || r.kind)}</td>
        <td>${r.forms.map((f) => `${escL(f.surface)} <span class="muted small">${plural(f.count, 'place', 'places')}</span>`).join('<br>')}</td>
        <td class="num">${plural(r.count, 'place', 'places')}</td>
        <td class="act">${r.unblurred ? `<span class="chip manual">Shown</span> <button class="btn small" data-reblur="${i}" type="button">Hide again</button>` : `<button class="btn small" data-unblur="${i}" type="button">Show this one</button>`}</td></tr>`).join('')}</tbody></table>`);
    on('[data-unblur]', 'click', async (e) => {
      const r = d.facts[+e.currentTarget.dataset.unblur];
      const surface = r.forms.map((f) => f.surface).join(' · ');
      const yes = await confirmDialog({ title: 'Show this fact?', ledger: [['Hidden now as', tagHtml(r.tag)], ['Will be shown as', escL(surface), true], ['Where', plural(r.count, 'place', 'places')]], leaves: '<b>It will leave this computer</b> as written, in every file and in the exported copies.', notes: [recorded()], yes: 'Yes, show it', danger: true });
      if (yes) act({ type: 'unblurFact', kind: r.kind, key: r.key });
    });
    on('[data-reblur]', 'click', (e) => { const r = d.facts[+e.currentTarget.dataset.reblur]; act({ type: 'reblurFact', kind: r.kind, key: r.key }); });
  }

  // ----------------------------------------------------------- chronology

  // A small form in a dialog. Returns the values, or null when cancelled.
  function formDialog({ title, fields, yes }) {
    return new Promise((resolve) => {
      const o = document.createElement('div');
      o.className = 'overlay';
      // "Date (for example ...)": the example is a quiet hint after the label.
      const label = (text) => { const m = /^(.*?)\s*(\(.*\))$/.exec(text); return m ? `${esc(m[1])} <span class="muted small">${esc(m[2])}</span>` : esc(text); };
      o.innerHTML = `<div class="dialog narrow-dialog" role="alertdialog" aria-modal="true" aria-labelledby="dt"><h2 id="dt">${esc(title)}</h2>${fields.map((f) => `<div class="field"><label for="fd-${f.id}">${label(f.label)}</label>${f.rows ? `<textarea id="fd-${f.id}" rows="${f.rows}" class="serif">${esc(f.value || '')}</textarea>` : `<input type="text" id="fd-${f.id}" value="${esc(f.value || '')}" autocomplete="off">`}</div>`).join('')}<div class="row"><button class="btn" id="fd-no" type="button">Cancel</button><button class="btn primary" id="fd-yes" type="button">${esc(yes)}</button></div></div>`;
      document.body.appendChild(o);
      lockMain(true);
      const done = (v) => { document.removeEventListener('keydown', onKey); lockMain(false); o.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      o.querySelector('#fd-no').addEventListener('click', () => done(null));
      o.querySelector('#fd-yes').addEventListener('click', () => done(Object.fromEntries(fields.map((f) => [f.id, o.querySelector(`#fd-${f.id}`).value]))));
      o.querySelector('input,textarea')?.focus();
    });
  }

  async function chronoCall(action) {
    const r = await call('chronologyAction', { action, undated: state.showUndated });
    state.chrono = r.view;
    state.review = r.review;
    state.exported = null;
    state.check = null;
    review();
  }

  async function panelChronology() {
    panel('<p class="muted"><span class="spinner" aria-hidden="true"></span> Loading…</p>');
    try { state.chrono = await call('chronology', { undated: state.showUndated }); } catch (err) { return panel(message(err.message)); }
    drawChronology();
  }

  function drawChronology(error) {
    const c = state.chrono;
    if (!c) {
      panel(`${empty('clock', 'No chronology yet', 'Cloak can put every dated sentence in one table, sorted by date.', '<button class="btn primary mt-3" id="chrono-build" type="button">Build the chronology</button>')}${whatIs('Cloak reads every sentence with a date, an amount of money or a named person or company, and puts them in one table sorted by date. Rows about the same event are grouped, and rows that disagree are flagged. No AI is used.')}`);
      return on('#chrono-build', 'click', async () => {
        try { state.chrono = await call('chronology', { build: true, undated: state.showUndated }); state.review = await call('review'); review(); } catch (err) { drawChronology(); panel(`${message(err.message)}${document.getElementById('panel').innerHTML}`); }
      });
    }
    const people = (r) => (r.people.length ? r.people.map((p) => `<span class="pn">${escL(p)}</span>`).join('') : '<span class="pn"><span class="muted">-</span></span>');
    panel(`${error ? message(error) : ''}
      ${c.missing.length ? `<div class="msg warn" id="chrono-missing"><details><summary><b>Events in these files are missing from this chronology.</b> <span class="sum-link">Show the ${plural(c.missing.length, 'file', 'files')}</span></summary><ul>${c.missing.map((m) => `<li>${escL(m.file)} <span class="muted">(${esc(m.why)})</span></li>`).join('')}</ul></details></div>` : ''}
      <div class="chrono-bar"><span>${plural(c.dated, 'row', 'rows')} with a date${c.notUnderstood ? `, ${plural(c.notUnderstood, 'row', 'rows')} whose date Cloak could not read (read them by hand)` : ''}${c.conflicts ? `, ${plural(c.conflicts, 'row', 'rows')} that may conflict` : ''}. ${c.undated ? `${plural(c.undated, 'row', 'rows')} with no date ${state.showUndated ? 'are shown below' : 'are hidden'}. <button class="link" id="toggle-undated" type="button">${state.showUndated ? 'Hide them' : `Show the ${c.undated} rows with no date`}</button>` : ''}</span></div>
      <div class="chrono-bar"><button class="btn small" id="chrono-merge" type="button" disabled>Merge selected rows</button><button class="btn small" id="chrono-add" type="button">${icon('plus')}Add a row</button><span class="spacer"></span><span class="chrono-key" aria-label="What the chips mean"><span class="chip group">same event</span><span class="chip partial">possible conflict</span><span class="chip manual">no year</span><span class="chip partial">date not understood</span><span class="chip container">range</span></span></div>
      <table id="chrono-table"><thead><tr><th><span class="vh">Select</span></th><th>Date</th><th>What happened</th><th>People</th><th>Source</th><th></th></tr></thead><tbody>${c.rows.map((r) => `<tr data-row="${esc(r.id)}"${r.conflict ? ' class="is-conflict"' : ''}>
        <td><input type="checkbox" data-pick="${esc(r.id)}" aria-label="Select this row"></td>
        <td class="date">${r.date ? esc(r.date) : '<span class="muted">no date</span>'}${r.dateNote ? '<span class="chip partial">date not understood</span>' : ''}${r.precision === 'dm' ? '<span class="chip manual">no year</span>' : ''}${r.precision === 'range' ? '<span class="chip container">range</span>' : ''}</td>
        <td class="event">${escL(r.event)}${r.group ? ` <span class="chip group">same event ${esc(r.group)}</span>` : ''}${r.conflict ? `<div class="conflict">possible conflict: ${esc(r.conflict.why.join('; '))}</div>` : ''}${r.relative.length ? `<div class="small muted">relative date: ${esc(r.relative.join('; '))}</div>` : ''}</td>
        <td class="people">${people(r)}</td><td class="source">${r.source.map(escL).join('<br>')}</td>
        <td><div class="row-actions"><button class="btn small" data-edit="${esc(r.id)}" type="button">Edit</button><button class="btn small danger" data-delete="${esc(r.id)}" type="button">Delete</button></div></td></tr>`).join('')}</tbody></table>
      <div class="card confirm-card" id="chrono-confirm">${c.confirmed ? `<span class="chip cloaked">Confirmed</span> by ${esc(c.confirmed.by)} on ${esc(c.confirmed.whenText)}. Any change takes the confirmation away.` : `<p><b>Now:</b> check the rows, then confirm the chronology.${whatIs('The confirmed table is exported as its own cloaked document, and is the recommended thing to send for drafting. Any change takes the confirmation away.')}</p><button class="btn primary" id="chrono-confirm-go" type="button">Confirm the chronology</button>`}</div>`);
    on('#toggle-undated', 'click', () => { state.showUndated = !state.showUndated; panelChronology(); });
    const picked = () => [...main.querySelectorAll('[data-pick]:checked')].map((x) => x.dataset.pick);
    on('[data-pick]', 'change', (e) => {
      e.target.closest('tr').classList.toggle('is-selected', e.target.checked);
      const n = picked().length;
      const merge = document.getElementById('chrono-merge');
      merge.disabled = n < 2;
      merge.textContent = n >= 2 ? `Merge ${n} selected rows` : 'Merge selected rows';
    });
    const guard = (fn) => async (...a) => { try { await fn(...a); } catch (err) { drawChronology(err.message); } };
    on('#chrono-merge', 'click', guard(() => chronoCall({ type: 'merge', ids: picked() })));
    on('#chrono-confirm-go', 'click', guard(() => chronoCall({ type: 'confirm' })));
    on('[data-delete]', 'click', guard(async (e) => {
      const id = e.currentTarget.dataset.delete;
      const row = c.rows.find((r) => r.id === id);
      const yes = await confirmDialog({ title: 'Delete this row?', small: true, body: 'It is taken out of the chronology. It is kept in the matter (so it can be put back) but is not exported.', notes: [...(row ? [{ icon: 'clock', html: `${row.date ? `${esc(row.date)}. ` : ''}${escL(row.event)}` }] : []), recorded()], yes: 'Delete the row' });
      if (yes) await chronoCall({ type: 'remove', id });
    }));
    on('[data-edit]', 'click', guard(async (e) => {
      const row = c.rows.find((r) => r.id === e.currentTarget.dataset.edit);
      const v = await formDialog({ title: 'Edit this row', yes: 'Save', fields: [{ id: 'date', label: 'Date (for example 3 July 2025 or 03/07/2025; leave empty for no date)', value: row.dateNote ? '' : row.date }, { id: 'text', label: 'What happened', value: row.event, rows: 4 }] });
      if (v) await chronoCall({ type: 'edit', id: row.id, patch: { dateText: v.date, text: v.text } });
    }));
    on('#chrono-add', 'click', guard(async () => {
      const v = await formDialog({ title: 'Add a row', yes: 'Add', fields: [{ id: 'date', label: 'Date (for example 3 July 2025; leave empty for no date)', value: '' }, { id: 'text', label: 'What happened', value: '', rows: 4 }, { id: 'source', label: 'Where it comes from (for example: client instructions)', value: '' }] });
      if (v) await chronoCall({ type: 'add', row: { dateText: v.date, text: v.text, source: v.source || 'added by hand' } });
    }));
  }

  // ------------------------------------------------------- the double check

  // A second check of everything that would be exported. Its findings show the real words, on this screen only.
  async function runCheck() {
    if (state.busy) return;
    state.busy = true;
    state.checking = true;
    review();
    try {
      state.check = await call('doubleCheck');
      state.review = await call('review');
      state.checking = false;
      review();
    } catch (err) {
      state.checking = false;
      review(err.message);
    } finally { state.busy = false; }
  }

  async function decide(key, decision, kind) {
    if (state.busy) return;
    state.busy = true;
    try {
      const r = await call('decideFinding', { key, decision, kind });
      state.check = r.check;
      state.review = r.review;
      state.exported = null;
      if (r.reopened) {
        state.tab = r.review.unsure.length ? 'unsure' : r.review.merges.length + r.review.shortForms.length ? 'joined' : 'check';
        review(null, 'Hiding it gave the review something new to decide. Decide it, finish the review, then run the double check again.');
      } else review();
    } catch (err) { review(err.message); } finally { state.busy = false; }
  }

  const CHECK_WORDS = { key: 'In the key', fact: 'Fact', pattern: 'Number or ID', name: 'Possible name', tag: 'Tag problem' };

  async function panelCheck() {
    const d = state.review;
    if (!d.complete) return panel('<div class="msg warn" id="check-wait" role="status">Finish the review first. The double check reads exactly what would be exported.</div>');
    if (state.checking) return panel('<p id="check-running"><span class="spinner" aria-hidden="true"></span> Running the double check on every file that would be exported…</p>');
    if (!state.check) {
      try { state.check = await call('doubleCheckView'); } catch (err) { return panel(message(err.message)); }
    }
    drawCheck();
  }

  function drawCheck() {
    const c = state.check?.ran ? state.check : null;
    const intro = whatIs('A second, separate check of everything that would be exported: each cloaked copy, the context sheet, the chronology, the file names and the report. It looks again for every value in the key (in any format), for numbers that look like an NRIC, phone, account or case number, and for anything that still looks like a name, in every part of every file. No AI is used. For each finding, hide it or say it is fine. Export waits until every file passes or every finding is decided.', 'What is the double check?');
    if (!c) {
      panel(`<div class="result is-todo" id="check-idle"><p class="result-line">Not run yet.</p><p class="result-sub">Press <b>Run the double check</b> below. It reads exactly what would be exported.</p></div>${intro}`);
      return;
    }
    const where = (p) => `<div class="place"><div class="loc"><b>${escL(p.title)}</b><span class="vh"> · </span>${esc(p.part)} · line ${p.line}</div><div class="excerpt">${langRuns(`${tags(p.excerpt.slice(0, p.mark[0]))}<span class="found">${esc(p.excerpt.slice(p.mark[0], p.mark[1]))}</span>${tags(p.excerpt.slice(p.mark[1]))}`)}</div></div>`;
    const decided = (g) => g.places.find((p) => p.decided)?.decided;
    // Files that fail come first; the findings come before the list of files.
    const units = [...c.units.filter((u) => u.status === 'fail'), ...c.units.filter((u) => u.status !== 'fail')];
    const failing = c.counts.filesFailing;
    panel(`<div id="check-summary" class="result ${c.passed ? 'is-pass' : 'is-todo'}">${c.passed ? '<span class="chip cloaked">Checked</span>' : '<span class="chip partial">Not finished yet</span>'}
        <p class="result-line">${c.passed ? 'The double check found nothing more to decide.' : `${plural(c.counts.undecided, 'thing', 'things')} to decide.`}</p>
        <p class="result-sub">${c.passed ? 'It is not perfect and can miss a name. Read every cloaked copy yourself before you share it.' : 'Hide each one, or say it is fine. Export waits until every one is decided.'} <span class="muted">Checked ${esc(c.whenText)} by ${esc(c.by)}: ${plural(c.counts.files, 'file', 'files')}, ${plural(c.counts.places, 'finding', 'findings')}.</span></p></div>
      ${intro}
      <div class="dc-stats"><div class="dc-stat"><span class="n">${num(c.counts.files)}</span><span class="l">files checked</span></div><div class="dc-stat good"><span class="n">${num(c.counts.files - failing)}</span><span class="l">passed</span></div><div class="dc-stat"><span class="n">${num(failing)}</span><span class="l">failed</span></div><div class="dc-stat${c.counts.undecided ? ' todo' : ''}"><span class="n">${num(c.counts.undecided)}</span><span class="l">findings still to decide</span></div></div>
      <p class="show-real mb-3">${icon('eye', 'md')}The real words show on this screen only. Nothing here is exported.</p>
      <div class="dc-layout"><aside class="dc-files" aria-label="Files"><div class="head"><span>Files</span><span>fails first</span></div>
        <ul id="check-files">${units.map((u) => `<li data-unit="${esc(u.title)}"><span class="nm">${escL(u.id)}</span>${u.status === 'pass' ? '<span class="stamp pass">Pass</span>' : '<span class="stamp fail">Fail</span>'}<span class="sub2">${esc(u.title)}${u.status === 'pass' ? (u.findings ? ' · every finding decided' : '') : ` · ${plural(u.undecided, 'finding', 'findings')} to decide`}</span></li>`).join('')}</ul></aside>
      <div id="check-findings">${c.groups.length ? c.groups.map((g, i) => `<article class="finding ${g.undecided ? 'is-open' : 'is-decided'}" data-finding="${i}" data-titles="${esc(JSON.stringify(g.places.map((p) => p.title)))}"><div class="top"><div class="what"><div class="value"><span class="chip ${g.undecided ? 'manual' : 'kind'}">${esc(CHECK_WORDS[g.check] || g.check)}</span><b class="serif">${escL(g.value)}</b></div>
          <div class="why">${tags(g.what)}</div></div>
          ${g.undecided ? `<div class="row tight">${g.fixable ? `${g.check === 'name' ? `<label class="vh" for="dck${i}">Hide it as</label><select class="merge" id="dck${i}" data-dc-kind="${i}"><option value="PERSON" ${g.hideAs === 'PERSON' ? 'selected' : ''}>as a person</option><option value="COMPANY" ${g.hideAs === 'COMPANY' ? 'selected' : ''}>as a company</option><option value="OTHER" ${g.hideAs === 'OTHER' ? 'selected' : ''}>as something else</option></select>` : ''}<button class="btn primary small" data-dc-hide="${i}" type="button">Hide it</button>` : ''}<button class="btn small" data-dc-fine="${i}" type="button">It is fine</button></div>`
          : `<div class="receipt"><span class="chip pass">Marked fine</span>${decided(g) ? `<span><b>${esc(decided(g).by)}</b>, ${esc(decided(g).whenText)}</span>` : ''}</div>`}</div>
        <div class="places">${g.places.map(where).join('')}${g.more ? `<div class="place"><div class="loc">and ${g.more} more</div></div>` : ''}</div></article>`).join('') : `<div id="check-clean">${empty('shield', 'No findings', 'This check found nothing more. Names can still be missed, so read every cloaked copy.')}</div>`}</div></div>`);
    on('[data-dc-hide]', 'click', (e) => {
      const i = +e.currentTarget.dataset.dcHide;
      decide(c.groups[i].key, 'hide', main.querySelector(`[data-dc-kind="${i}"]`)?.value);
    });
    on('[data-dc-fine]', 'click', async (e) => {
      const g = c.groups[+e.currentTarget.dataset.dcFine];
      const yes = await confirmDialog({ title: 'Is this fine to send?', body: `<b>${esc(g.value)}</b> will go out as written in ${plural(g.undecided, 'place', 'places')}. The matter records that you decided this, and when.`, leaves: '<b>It will leave this computer</b> as written.', notes: [recorded()], yes: 'Yes, it is fine' });
      if (yes) decide(g.key, 'fine');
    });
    // A file in the list takes you to its first finding.
    on('#check-files li', 'click', (e) => {
      const title = e.currentTarget.dataset.unit;
      main.querySelectorAll('#check-files li').forEach((li) => li.classList.toggle('is-current', li === e.currentTarget));
      const hit = [...main.querySelectorAll('#check-findings .finding')].find((a) => JSON.parse(a.dataset.titles || '[]').includes(title));
      hit?.scrollIntoView({ block: 'nearest' });
    });
  }

  // ---------------------------------------------------------------- restore

  function restoreStart(error) {
    state.afterOpen = restoreScreen;
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Restore a draft, step 1 of 2.</b> <span class="then">Next: paste the draft.</span></p>
      <h1>Open the matter</h1>
      <p class="leadline">Choose the matter folder the draft was made from, then open it.</p>
      ${whatIs('The matter folder holds the key that says which tag stands for which real detail. Choose it, then open it with the matter password or the recovery code. This runs on this computer only.')}
      ${tip('restore')}
      ${error ? message(error) : ''}
      ${state.matterDir ? `<p class="crumbs">Matter folder: <span class="path inline" id="matter-path">${esc(state.matterDir)}</span> <button class="link" id="pick-matter" type="button">Choose a different folder</button></p>`
        : `<div class="row"><button class="btn primary" id="pick-matter" type="button">${icon('key', 'md')}Choose the matter folder…</button></div>`}
      <div id="matter-form" class="mt-3"></div>
      </div>
      ${actionBar('', '<button class="btn" id="back" type="button">Back</button>')}
    </div>`);
    on('#back', 'click', async () => { if (pending) return; await call('closeMatter').catch(() => {}); matterClosed(); state.afterOpen = null; home(); });
    on('#pick-matter', 'click', async () => {
      const p = await call('pickFolder', { title: 'Choose the matter folder' });
      if (!p) return;
      try { await call('checkLocation', { dir: p, what: 'The matter folder' }); } catch (err) { return restoreStart(err.message); }
      await call('closeMatter').catch(() => {});
      matterClosed();
      state.matterDir = p;
      restoreStart();
    });
    if (state.matter) restoreScreen(); else if (state.matterDir) matterForm();
  }

  const RESULT_WORDS = { pass: 'Passed', warn: 'Warnings', fail: 'Failed', skipped: 'Not run' };
  const RESULT_CHIP = { pass: 'cloaked', warn: 'manual', fail: 'partial', skipped: '' };
  const RESULT_STAMP = { pass: 'pass', warn: 'warn', fail: 'fail', skipped: 'plain' };
  const baseName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');

  // Paragraph by paragraph, the way the checks number them: an "N." at the start of a line, else the line. Put-back values are marked.
  function draftPage(text, marks, flagged, asPasted) {
    const out = [];
    let current = null;
    let pos = 0;
    String(text).split('\n').forEach((line, i) => {
      const start = pos;
      pos += line.length + 1;
      if (!line.trim()) return;
      const m = /^\s*(\d+)\.\s/.exec(line);
      if (m) current = Number(m[1]);
      const key = m ? current : current ?? `line ${i + 1}`;
      const skip = m ? m[0].length : 0;
      let html = '';
      let at = start + skip;
      const piece = (a, b, cls) => { if (b <= a) return; const raw = text.slice(a, b); html += cls ? `<span class="${cls}">${esc(raw)}</span>` : esc(raw).replace(/\{\{([^}]+)\}\}/g, (x, c) => `<span class="flagged">${tagSafe(c)}</span>`); };
      for (const [a, b] of marks.filter(([a, b]) => b > start + skip && a < start + line.length)) {
        piece(at, Math.max(a, at), '');
        piece(Math.max(a, at), Math.min(b, start + line.length), 'restored');
        at = Math.min(b, start + line.length);
      }
      piece(at, start + line.length, '');
      const id = `p-${String(key).replace(/\s+/g, '-')}`;
      const bad = flagged.has(String(key));
      out.push(`<div class="para${bad ? ' is-flagged' : ''}" id="${id}"><span class="pn">${esc(String(key).replace(/^line /, ''))}</span>${langRuns(html)}</div>`);
    });
    return out.join('');
  }

  function restoreScreen(error) {
    const r = state.restoreResult;
    const hasDraft = !!state.draft.trim();
    show(`<div class="wide has-finish">
      <div class="stage-body">
      ${pageHead(r ? 'The result' : 'Paste the draft', '', [], { where: r ? '<p class="where"><b>Restore a draft: the result.</b></p>' : '<p class="where"><b>Restore a draft, step 2 of 2.</b> <span class="then">Next: read the result.</span></p>', lead: r ? '' : 'Paste what the AI wrote, with its tags, or choose a file (.txt, .md or .docx).', what: r ? '' : 'Cloak puts the real details back from the matter\'s key and checks the draft: tags left over or made up, facts that are not in the documents, and sums or dates that do not add up. Choosing the documents folder is optional: it lets Cloak check the draft against the documents. Without it, that check is skipped.' })}
      ${r ? '' : screenNote('draft')}
      ${error ? message(error) : ''}
      <p class="crumbs">Matter: <b>${esc(state.matter?.name || 'open')}</b>${state.docsFolder ? `<span class="sep" aria-hidden="true"></span>Documents folder: <span class="path inline" id="docs-path">${esc(state.docsFolder)}</span>` : ''}</p>
      ${r ? '' : `<div class="field"><label class="vh" for="draft">The draft</label><textarea id="draft" class="draft-input" rows="10" placeholder="Paste the draft here">${esc(state.draft)}</textarea></div>
        <div class="row"><button class="btn" id="pick-draft" type="button">${icon('file', 'md')}Choose a file…</button>
          <button class="btn" id="pick-docs" type="button">${icon('folder', 'md')}${state.docsFolder ? 'Choose another documents folder…' : 'Choose the documents folder (optional)…'}</button></div>`}
      <div id="restore-result">${r ? restoreResultHtml(r) : ''}</div>
      </div>
      ${r ? actionBar('', '<button class="btn" id="restore-back" type="button">Done</button>')
        : actionBar(`<span id="restore-why"${hasDraft ? ' hidden' : ''}>${reason('Paste the draft first')}</span>`, `<button class="btn" id="restore-back" type="button">Back</button><button class="btn primary" id="do-restore" type="button"${hasDraft ? '' : ' disabled'}>${hasDraft ? '' : icon('lock')}Check and restore</button>`)}
    </div>`);
    on('#draft', 'input', (e) => {
      state.draft = e.target.value;
      state.draftName = '';
      const ok = !!e.target.value.trim();
      const b = document.getElementById('do-restore');
      b.disabled = !ok;
      b.querySelector('svg')?.toggleAttribute('hidden', ok);
      document.getElementById('restore-why').hidden = ok;
    });
    on('#change-draft', 'click', () => { state.restoreResult = null; restoreScreen(); });
    offerSettings(() => restoreScreen());
    on('#restore-back', 'click', async () => {
      if (pending) return;
      if (draftAtRisk() && !(await confirmDialog({ title: 'Finish with this draft?', small: true, body: `This closes the matter. ${DRAFT_NOT_KEPT}`, callout: { icon: 'save', html: '<b>The restored text has not been copied or saved.</b> Once you close the matter it cannot be made again without the draft.' }, no: 'Go back to the draft', yes: 'Done' }))) return;
      if (pending) return;
      await call('closeMatter').catch(() => {}); matterClosed(); state.afterOpen = null; state.restoreResult = null; state.draft = ''; state.draftName = ''; home(); });
    on('#pick-draft', 'click', async () => {
      try { const f = await call('pickDraftFile'); if (f) { state.draft = f.text; state.draftName = f.name || ''; restoreScreen(); } } catch (err) { restoreScreen(err.message); }
    });
    on('#pick-docs', 'click', async () => {
      state.draft = document.getElementById('draft').value;
      const p = await call('pickFolder', { title: 'Choose the folder of documents (for the source check)' });
      if (p) { state.docsFolder = p; restoreScreen(); }
    });
    on('#do-restore', 'click', async () => {
      state.draft = document.getElementById('draft').value;
      if (!state.draft.trim()) return restoreScreen('There is no draft to check yet. Paste the draft into the box, or choose a file.');
      document.getElementById('restore-result').innerHTML = '<p><span class="spinner" aria-hidden="true"></span> Checking…</p>';
      try { state.restoreResult = await call('restoreDraft', { draft: state.draft, folder: state.docsFolder }); restoreScreen(); } catch (err) { restoreScreen(err.message); }
    });
    on('#copy-restored', 'click', async (e) => {
      const text = state.restoreResult.restored;
      try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      e.currentTarget.innerHTML = `${icon('check')}Copied`;
    });
    on('#save-restored', 'click', async () => { try { await call('saveText', { text: state.restoreResult.restored, name: 'restored-draft.txt' }); } catch (err) { restoreScreen(err.message); } });
    on('#other-matter', 'click', async () => {
      if (pending) return;
      await call('closeMatter').catch(() => {}); matterClosed(); state.restoreResult = null; restoreStart();
    });
    on('[data-para]', 'click', (e) => document.getElementById(e.currentTarget.dataset.para)?.scrollIntoView({ block: 'center' }));
  }

  function restoreResultHtml(r) {
    const rep = r.report;
    const tagList = (items, n = 6) => `<div class="taglist">${items.slice(0, n).map((t) => tagHtml(String(t).replace(/^\{\{|\}\}$/g, ''))).join('')}${items.length > n ? `<span class="chip kind">and ${items.length - n} more</span>` : ''}</div>`;
    const issues = r.checks.flatMap((c) => c.issues);
    const fails = issues.filter((i) => i.level === 'fail').length;
    const warns = issues.length - fails;
    // A draft made from another matter: none of its tags are in this key.
    const mismatch = r.result === 'fail' && rep.tagsRestored === 0 && rep.notInKey.length > 0;
    const flagged = new Set(issues.filter((i) => i.paragraph != null).map((i) => String(i.paragraph)));
    const big = mismatch ? 'This draft does not match this matter\'s key.'
      : r.result === 'fail' ? `Do not send this draft yet: ${plural(fails, 'problem', 'problems')} to fix.`
      : r.result === 'warn' ? `${plural(warns, 'place needs', 'places need')} your eye.`
      : 'No check found a problem.';
    const sub = mismatch ? `None of its ${plural(rep.notInKey.length, 'tag', 'tags')} are in the key, so nothing was put back. It was probably made from another matter.`
      : r.result === 'fail' ? `${warns ? `${plural(warns, 'more place', 'more places')} need${warns === 1 ? 's' : ''} your eye. ` : ''}The checks beside the draft say where.`
      : r.result === 'warn' ? 'No check failed. Read the marked places, then copy the draft.'
      : 'Read the draft through yourself before it goes out.';
    const copyBtn = (primary) => `<button class="btn ${primary ? 'primary' : ''}" id="copy-restored" type="button">${icon('copy')}Copy the restored draft</button>`;
    const saveBtn = `<button class="btn" id="save-restored" type="button">${icon('save')}Save as…</button>`;
    const changeBtn = (primary) => `<button class="btn ${primary ? 'primary' : ''}" id="change-draft" type="button">Change the draft and check again</button>`;
    const actions = mismatch ? '<button class="btn primary" id="other-matter" type="button">Choose another matter</button>'
      : r.result === 'fail' ? `${copyBtn(false)}${saveBtn}${changeBtn(true)}`
      : `${changeBtn(false)}${saveBtn}${copyBtn(true)}`;
    const fig = (n, cls) => `fig num${cls === 'bad' ? ' bad' : n === 0 ? ' zero' : cls ? ` ${cls}` : ''}`;
    const para = (i) => (i.paragraph == null ? '' : `<button class="pchip${i.level === 'fail' ? ' bad' : ''}" type="button" data-para="p-${esc(String(i.paragraph).replace(/\s+/g, '-'))}">${/^line /.test(String(i.paragraph)) ? 'Line' : 'Paragraph'} ${esc(String(i.paragraph).replace(/^line /, ''))}</button>`);
    const checks = mismatch ? r.checks.filter((c) => c.issues.length).slice(0, 1) : r.checks;
    return `<div id="restore-report"><div class="verdict is-${r.result === 'skipped' ? 'warn' : r.result}"><div class="headline"><span class="stamp ${RESULT_STAMP[r.result]} lg" id="restore-overall">${RESULT_WORDS[r.result]}</span><p class="result-line">${big}</p><p class="result-sub">${sub}</p><div class="row verdict-actions">${actions}</div></div>
        <div><span class="${fig(rep.tagsRestored, mismatch ? 'bad' : '')}">${num(rep.tagsRestored)}</span><span class="figl">${plural(rep.tagsRestored, 'tag', 'tags')} put back<br>${plural(rep.distinctTags, 'different tag', 'different tags')}</span></div>
        <div><span class="${fig(rep.inKeyNotInDraft.length, 'some')}">${num(rep.inKeyNotInDraft.length)}</span><span class="figl">${rep.inKeyNotInDraft.length === 1 ? 'tag' : 'tags'} in the key, not in the draft${rep.inKeyNotInDraft.length ? tagList(rep.inKeyNotInDraft) : ''}</span></div>
        <div><span class="${fig(rep.notInKey.length, mismatch ? 'bad' : 'some')}">${num(rep.notInKey.length)}</span><span class="figl">${rep.notInKey.length ? 'Tag-like text that is not in the key' : 'No tag-like text outside the key'}${rep.notInKey.length ? tagList(rep.notInKey) : ''}</span></div></div>
      <div class="restore-grid">
        <section class="docpage" aria-labelledby="rd"><div class="docpage-head"><h2 id="rd">${mismatch ? 'The draft as you pasted it' : 'The restored draft'}</h2>
          <span class="legend">${mismatch ? '<span><span class="flagged">Not in the key</span></span>' : '<span><span class="restored">Put back</span> from the key</span><span><span class="flagged">Flagged</span> by a check</span>'}</span>
          </div>
          <div class="docpage-body" id="restored-text">${draftPage(r.restored, mismatch ? [] : r.marks || [], flagged)}</div></section>
        <div class="checks">${checks.map((c, ci) => `<section class="check-card"><div class="hd"><span>${esc(c.name)}</span><span class="stamp ${RESULT_STAMP[c.result]}">${RESULT_WORDS[c.result]}</span></div>${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}${ci === 0 && c.translated?.length ? `<p class="note">${plural(c.translated.length, 'form', 'forms')} put back in the language of their sentence (month names, job titles, court names).</p>` : ''}${c.issues.length ? `<ul class="issues">${c.issues.map((i) => `<li>${para(i)}<span>${tags(i.what)}</span></li>`).join('')}</ul>` : ''}${mismatch ? '<p class="note">The other checks were not run: they need the real values.</p>' : ''}</section>`).join('')}</div>
      </div></div>`;
  }

  // ------------------------------------------------------- matter settings
  //
  // The open matter's password, recovery code and cache. Reached from "Matter
  // settings" in the bar, beside the matter's name (on the setup, review and
  // restore screens), and straight after a matter is opened with its recovery code.

  function matterSettings({ back, recovered = false }) {
    let askForPassword = recovered; // the note asking for a new password, until one is set
    const draw = ({ error, done } = {}) => {
      show(`<div class="narrow has-finish" id="matter-settings">
        <div class="stage-body">
        <p class="where"><b>Matter settings.</b> <span class="then">Optional: nothing here has to be done.</span></p>
        <h1>Matter settings</h1>
        <p class="leadline">${state.matter?.name ? `<b>${esc(state.matter.name)}</b>. ` : ''}Change the password, replace the recovery code, or clear the cache.</p>
        ${whatIs('Each change takes effect straight away and is recorded in the matter\'s log with your name. The log never holds the password or the recovery code.')}
        ${askForPassword ? '<div class="msg warn" id="recovered-note"><b>You opened this matter with the recovery code.</b> Set a new password now, and tell the people who work on the matter. The recovery code has been out of the safe, so consider replacing it too.</div>' : ''}
        ${error ? message(error) : ''}
        ${done ? `<div class="msg ok" role="status" id="settings-done">${done}</div>` : ''}
        <div class="card">
          <h2>Change the password</h2>
          <p class="muted small">The new password opens the matter for everyone and the old one stops working. Tell the people who work on it yourself.</p>
          <div class="pair"><div class="field"><label for="s-pw">New password (${state.info.minPasswordLength || 10} characters or more)</label><input type="password" id="s-pw" autocomplete="new-password"></div>
          <div class="field"><label for="s-pw2">Type the new password again</label><input type="password" id="s-pw2" autocomplete="new-password"></div></div>
          <div class="row"><button class="btn ${askForPassword ? 'primary' : ''}" id="s-change" type="button" disabled>${icon('lock')}Change the password</button><span id="s-change-why">${reason('Type the new password twice')}</span></div>
        </div>
        <div class="card">
          <h2>Replace the recovery code</h2>
          <p class="muted small">Do this if the printed code may have been seen, or once it has been used. The old code stops working straight away.</p>
          <button class="btn" id="s-recovery" type="button">Replace the recovery code…</button>
        </div>
        <div class="card">
          <h2>Clear the cache</h2>
          <p class="muted small">Frees space. Nothing in the key or the review changes.</p>
          ${whatIs('The cache keeps what was read from each file, encrypted, so that files that have not changed are not read again. After clearing it, the next time the folder is cloaked every file is read again, and scans and pictures go through OCR again, which can take much longer.')}
          <button class="btn mt-3" id="s-cache" type="button">Clear the cache…</button>
        </div>
        </div>
        ${actionBar('', `<button class="btn ${askForPassword ? '' : 'primary'}" id="s-back" type="button">${recovered ? 'Continue' : 'Done'}</button>`)}
      </div>`);
      const typed = () => {
        const ok = !!(document.getElementById('s-pw').value && document.getElementById('s-pw2').value);
        const b = document.getElementById('s-change');
        b.disabled = !ok;
        b.querySelector('svg')?.toggleAttribute('hidden', ok);
        document.getElementById('s-change-why').hidden = ok;
      };
      on('#s-pw', 'input', typed);
      on('#s-pw2', 'input', typed);
      on('#s-back', 'click', () => back());
      on('#s-change', 'click', changePassword);
      on('#s-pw2', 'keydown', (e) => { if (e.key === 'Enter') changePassword(); });
      on('#s-recovery', 'click', replaceCode);
      on('#s-cache', 'click', clearCache);
      if (askForPassword) document.getElementById('s-pw').focus();
    };
    // While a change is being saved, nothing else can be pressed or typed. Every outcome draws the screen again.
    const wait = (id, text) => {
      main.querySelectorAll('#matter-settings button, #matter-settings input').forEach((b) => { b.disabled = true; });
      document.getElementById(id).textContent = text;
    };
    async function changePassword() {
      if (document.getElementById('s-change').disabled) return;
      const password = document.getElementById('s-pw').value;
      const again = document.getElementById('s-pw2').value;
      wait('s-change', 'Changing the password…');
      try {
        const r = await call('changePassword', { password, again });
        askForPassword = false;
        const kept = { updated: ' The password remembered on this computer has been updated.', forgotten: ' The password remembered on this computer has been forgotten: type the new one next time.' }[r.remembered] || '';
        draw({ done: `<b>The password has been changed.</b> The old password no longer opens this matter.${kept}` });
      } catch (err) { draw({ error: err.message }); }
    }
    async function replaceCode() {
      const yes = await confirmDialog({ title: 'Replace the recovery code?', body: 'Cloak makes a new recovery code and shows it once, to print or write down. <b>The old code stops working straight away.</b>', yes: 'Replace the recovery code' });
      if (!yes) return;
      wait('s-recovery', 'Replacing…');
      try {
        const r = await call('newRecoveryCode');
        recoveryCode({ ...r, then: () => draw({ done: '<b>The recovery code has been replaced.</b> The old code no longer opens this matter.' }) });
      } catch (err) { draw({ error: err.message }); }
    }
    async function clearCache() {
      const yes = await confirmDialog({ title: 'Clear the cache?', body: 'Nothing in the key or the review changes. <b>The next time the folder is cloaked, every file is read again</b>, and scans and pictures go through OCR again, which can take much longer.', yes: 'Clear the cache' });
      if (!yes) return;
      wait('s-cache', 'Clearing…');
      try {
        await call('clearCache');
        draw({ done: '<b>The cache has been cleared.</b> The next time the folder is cloaked, every file is read again.' });
      } catch (err) { draw({ error: err.message }); }
    }
    draw();
  }

  // ------------------------------------------------------------ first run
  //
  // The first-time tips, the sample matter, the help screens and the support
  // file. Other screens only draw what tip(), screenNote() and homeExtras() return.

  // A short note on each main screen until it is closed. Closing it is remembered on this computer.
  const TIPS = {
    home: '<b>Start here.</b> New to Cloak? Try the sample matter first.',
    review: '<b>Work through the amber tabs, then finish.</b> Nothing leaves until you export.',
    restore: '<b>Open the matter, then paste the draft.</b> It all happens on this computer.',
  };
  // While the sample matter is open, these take the place of the tips.
  const SAMPLE_NOTES = {
    setup: '<b>This is the sample matter.</b> It is all filled in: press <b>Start cloaking</b>.',
    review: '<b>Sample matter.</b> Hide the names, mark the rest fine, confirm the joined names, check the WhatsApp chat on Files, then finish.',
    draft: '<b>Trying the sample?</b> Paste a few cloaked lines from the Cloaked copies folder, then press <b>Check and restore</b>.',
  };
  const TIPS_KEY = 'cloak.tipsClosed';
  const tipsClosed = () => { try { return JSON.parse(localStorage.getItem(TIPS_KEY) || '[]'); } catch { return []; } };
  // The tips for setup, review and restore (and the note on the sample restore screen) have no designed screen. They use the tip
  // component; in a short window (860x600) only the bold first sentence shows, so the first rows of the list stay above the finish bar.
  const compactTip = (text) => { const i = text.indexOf('</b>'); return i < 0 ? text : `${text.slice(0, i + 4)}<span class="tip-more">${text.slice(i + 4)}</span>`; };
  function tip(id) {
    if (!TIPS[id] || tipsClosed().includes(id)) return '';
    const compact = id !== 'home';
    return `<div class="tip${compact ? ' compact' : ''}" role="note" id="tip-${id}"><span>${compact ? compactTip(TIPS[id]) : TIPS[id]}</span><button class="link" type="button" data-tip-close="${id}">Got it</button></div>`;
  }
  function closeTip(id) {
    try { localStorage.setItem(TIPS_KEY, JSON.stringify([...new Set([...tipsClosed(), id])])); } catch { /* not remembered: it shows again next time */ }
    document.getElementById(`tip-${id}`)?.remove();
  }
  const isSample = () => !!state.sample && state.matterDir === state.sample.matterDir;
  // The matter is closed. If it was the sample, nothing of it (its folders, its parties, the "made-up test documents" tick) carries into the next matter.
  function matterClosed() {
    if (isSample()) Object.assign(state, { folder: null, files: [], matterDir: null, client: '', others: '', clientAddress: '', clientIds: '', testMatter: false, level: 'strict', manualSource: '', location: null, review: null, chrono: null, exported: null });
    state.matter = null;
  }
  function screenNote(id) {
    if (isSample() && SAMPLE_NOTES[id]) return `<div class="tip sample-note${id === 'draft' ? ' compact' : ''}" role="note" id="sample-note-${id}"><span>${id === 'draft' ? compactTip(SAMPLE_NOTES[id]) : SAMPLE_NOTES[id]}</span></div>`;
    return tip(id);
  }


  // "Try a sample matter": where to put it and a password; Cloak does the rest.
  async function sampleScreen(error) {
    let s;
    try { s = await call('sampleStart', { parent: state.sampleParent || null }); } catch (err) { s = { refused: err.message }; }
    if (s.parent) state.sampleParent = s.parent;
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Sample matter, step 1 of 2.</b> <span class="then">Next: you see the recovery code.</span></p>
      <h1>Try a sample matter</h1>
      <p class="leadline">Ten made-up documents to try Cloak on. Choose a password and Cloak does the rest.</p>
      ${whatIs(`${esc(s.about || '')} Cloak copies them into a new folder, creates a test matter for them with the people already filled in, and takes you through cloaking and the review. Nothing already in that folder is changed.`)}
      ${error ? message(error) : ''}
      <p class="crumbs">It will be made in <span class="path inline" id="sample-path">${esc(s.folder || '')}</span> <button class="link" id="sample-place" type="button">Choose another place</button></p>
      ${s.refused ? `<div class="msg warn" id="sample-refused" role="status">${esc(s.refused)}</div>` : ''}
      <div class="pair mt-3"><div class="field"><label for="sample-pw">Password <span class="muted small">(10 characters or more)</span></label><input type="password" id="sample-pw" autocomplete="new-password"></div>
        <div class="field"><label for="sample-pw2">Type it again</label><input type="password" id="sample-pw2" autocomplete="new-password"></div></div>
      </div>
      ${actionBar(`<span id="sample-why"${s.refused ? '' : ''}>${reason(s.refused ? 'Choose another place first' : 'Type the password in both boxes')}</span>`, `<button class="btn" id="back" type="button">Back</button><button class="btn primary" id="sample-create" type="button" disabled>${icon('lock')}Create the sample matter</button>`)}
    </div>`);
    const typedSample = () => {
      const ok = !s.refused && !!(document.getElementById('sample-pw').value && document.getElementById('sample-pw2').value);
      const b = document.getElementById('sample-create');
      b.disabled = !ok;
      b.querySelector('svg')?.toggleAttribute('hidden', ok);
      document.getElementById('sample-why').hidden = ok;
    };
    on('#sample-pw', 'input', typedSample);
    on('#sample-pw2', 'input', typedSample);
    on('#back', 'click', () => home());
    on('#sample-place', 'click', async () => {
      const p = await call('pickFolder', { title: 'Choose where to put the sample matter' });
      if (p) { state.sampleParent = p; sampleScreen(); }
    });
    on('#sample-pw2', 'keydown', (e) => { if (e.key === 'Enter') document.getElementById('sample-create').click(); });
    on('#sample-create', 'click', async (e) => {
      const pw = document.getElementById('sample-pw').value;
      if (pw !== document.getElementById('sample-pw2').value) return sampleScreen('The two passwords do not match. Type the same password in both boxes.');
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = 'Creating…';
      try {
        const made = await call('sampleCreate', { parent: state.sampleParent, password: pw });
        Object.assign(state, { folder: made.docs, files: [], matterDir: made.matterDir, matter: { name: made.name }, client: made.client, others: made.others, clientAddress: '', clientIds: '', testMatter: true, level: made.level, manualSource: '', location: null, afterOpen: null, review: null, chrono: null, exported: null, sample: { folder: made.folder, matterDir: made.matterDir, outDir: made.outDir } });
        sampleCreated(made);
      } catch (err) { sampleScreen(err.message); }
    });
    document.getElementById(s.refused ? 'sample-place' : 'sample-pw').focus();
  }

  function sampleCreated(made) {
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Sample matter, step 2 of 2.</b> <span class="then">Next: set-up, already filled in.</span></p>
      <h1>The sample matter is ready</h1>
      <p class="leadline">Cloak made this folder. Press Continue to start.</p>
      <div class="path mb-3" id="sample-folder">${esc(made.folder)}</div>
      ${whatIs('<b>Documents</b>: the ten made-up files. Open them in Word, Excel or a PDF viewer to compare with the cloaked copies later. <b>Matter key</b>: the matter, with its encrypted key, its cache and its log. <b>Cloaked copies</b>: empty for now; you export the cloaked copies here at the end.', 'What is in the folder?')}
      <h2 class="h-minor mt-4">The recovery code</h2>
      <p class="small muted">It opens the matter if the password is forgotten and is shown only once. For a real matter you would print it. For the sample you do not need to keep it.</p>
      <div class="code" id="recovery-code">${esc(made.recoveryCode)}</div>
      </div>
      ${actionBar('', '<button class="btn primary" id="sample-continue" type="button">Continue</button>')}
    </div>`);
    on('#sample-continue', 'click', () => setup());
  }

  // ------------------------------------------------------------- help

  const HELP_TABS = [['how', 'How Cloak works'], ['data', 'Your data'], ['about', 'About']];
  let closeHelp = null;

  async function helpScreen(tab = 'how') {
    closeHelp?.();
    const o = document.createElement('div');
    o.className = 'overlay help-overlay';
    o.innerHTML = `<div class="dialog help" role="dialog" aria-modal="true" aria-label="Help">
      <div class="help-head"><div class="tabs in-dialog" role="tablist">${HELP_TABS.map(([id, label]) => `<button class="tab" type="button" role="tab" data-help="${id}" aria-selected="${tab === id}">${label}</button>`).join('')}</div><button class="btn small" id="help-close" type="button">Close</button></div>
      <div id="help-body"><p class="muted">Loading…</p></div></div>`;
    document.body.appendChild(o);
    lockMain(true);
    const onKey = (e) => { if (e.key === 'Escape') closeHelp?.(); };
    closeHelp = () => { document.removeEventListener('keydown', onKey); lockMain(false); o.remove(); closeHelp = null; };
    document.addEventListener('keydown', onKey);
    o.querySelector('#help-close').addEventListener('click', () => closeHelp?.());
    o.addEventListener('click', (e) => { if (e.target === o) closeHelp?.(); });
    o.querySelector('[aria-selected="true"]').focus();
    const body = o.querySelector('#help-body');
    if (tab === 'data') body.innerHTML = helpData(await call('dataPlaces').catch(() => ({})));
    else if (tab === 'about') {
      body.innerHTML = helpAbout(await call('about').catch(() => ({})));
      body.querySelector('#save-support').addEventListener('click', saveSupport);
    } else {
      body.innerHTML = helpHow();
      body.querySelector('#tips-again').addEventListener('click', (e) => {
        try { localStorage.removeItem(TIPS_KEY); } catch { /* nothing to clear */ }
        e.currentTarget.replaceWith(Object.assign(document.createElement('span'), { className: 'small muted', textContent: 'Done. Each screen will show its tip again.' }));
      });
    }
  }

  const code = (s) => `<code>${esc(s)}</code>`;

  function helpHow() {
    return `<h2>How Cloak works</h2>
      <p class="leadline">Hide the details, use your AI, put them back. Everything happens on this computer.</p>
      <ol class="short-steps">
        <li><b>1</b> Choose a folder of documents, or individual files. Cloak replaces names and numbers with tags.</li>
        <li><b>2</b> Review what it found. Nothing leaves until a person has checked it.</li>
        <li><b>3</b> Run the double check, confirm what is hidden, then export the cloaked copies.</li>
        <li><b>4</b> Give the cloaked copies to your AI tool.</li>
        <li><b>5</b> Paste its draft into Restore a draft to put the real details back.</li>
      </ol>
      <details class="more"><summary>Each step in detail</summary>
      <ol class="steps">
        <li><b>Cloak.</b> Choose a folder of documents, or choose one or more individual files ("Or choose individual files"), or drop them onto the window. Files from different folders are fine, and you can add another document after the first run ("Add a document" on the review screen): what you decided stays. Cloak reads every part of every file (Word, PDF, Excel, emails, pictures and text files, with their headers, footnotes, comments, tracked changes and document details) and replaces names and numbers with tags such as ${tagHtml('PERSON_1')} or ${tagHtml('NRIC_2')}. The same person gets the same tag in every file. The originals are only read, never changed.</li>
        <li><b>Review.</b> Nothing leaves until a person has checked it. Decide each word Cloak was not sure about, confirm names it joined together, and read any file that needs a manual check. If something is still showing when you view a file, select it and press <b>Hide this</b> (or the H key): it is hidden in every file, and Undo takes it back. Then finish the review. Your name and the time are recorded.</li>
        <li><b>Double check.</b> A second, separate check of everything that would be exported: each cloaked copy, the context sheet, the chronology, the file names and the report. It looks again for every value in the key (dates and amounts in any format), for numbers that look like an NRIC, phone, account or case number, and for anything that still looks like a name, in every part of every file. Press <b>Run the double check</b> in the bar at the bottom of the review; it also runs by itself when you export. Each finding shows the words, the file and the line. Hide it, or say it is fine: your name and the time are kept in the matter, and only counts go in the log. Nothing is exported until every file passes or every finding is decided. No AI is used.</li>
        <li><b>Confirm what is hidden.</b> The Confirm tab lists everything that will be hidden, in groups: people, addresses, IC and passport numbers, phone numbers and emails, companies, bank and case numbers, and other. Untick anything that should not be hidden, add anything missing, and tick each group. Export waits until every group is ticked; any change to a group takes its tick away.</li>
        <li><b>Export.</b> Cloak writes the cloaked copies as plain text files to a folder you choose, with a report of what was read in each file and who reviewed and double-checked it. A Strict matter also gets a context sheet that explains the tags to the AI.</li>
        <li><b>Use your AI tool.</b> Give it the cloaked copies only, and ask it to keep every tag exactly as written. It never sees the real details. Its own terms still apply to what you send it, so follow your firm's policy.</li>
        <li><b>Restore.</b> Paste the AI's draft into <b>Restore a draft</b>. Cloak puts the real details back from the matter's key and checks the draft: tags left over or made up, facts that are not in the documents, and sums or dates that do not add up.</li>
      </ol>
      </details>
      <details class="more"><summary>Strict and Standard</summary>
      <table><tbody>
        <tr><td>Standard</td><td>Hides people, companies, NRIC and passport numbers, addresses, phone numbers, email addresses, bank accounts, case numbers, land titles and vehicle plates. Dates, amounts and legal provisions are kept unless you tick them.</td></tr>
        <tr><td>Strict (the default)</td><td>Hides all of that, and also blurs facts that could tie the text to a real dispute: dates, amounts of money, reference numbers (contract, invoice, cheque, policy, claim), towns and places, project names, job titles that point to one person, and court and judge names.</td></tr>
        <tr><td>Hide anything unusual (off unless ticked)</td><td>Either level, plus every capitalised word that is not an ordinary English or Malay word or a common legal term, and every number, date, web address and email. It catches a nickname or code name with nothing around it, but hides far more than needed and makes the review longer. Ticked on the "Who is in this matter?" screen.</td></tr>
      </tbody></table>
      <p class="small">Even Strict cannot hide the shape of a dispute: who sued whom, for what, and in what order. Someone who knows the case may still recognise it. Strict lowers that chance; it does not remove it.</p>
      </details>
      <details class="more"><summary>What Cloak cannot see</summary>
      ${canMiss()}
      </details>
      <p><button class="btn small" id="tips-again" type="button">Show the first-time tips again</button></p>`;
  }

  function helpData(p) {
    const path = (s) => (s ? `<span class="path inline">${esc(s)}</span>` : '');
    return `<h2>Your data</h2>
      <p class="leadline">What Cloak keeps, and where. Open a group to see it.</p>
      <div class="msg ok"><b>Nothing leaves this computer.</b> Cloak makes no network connection of any kind. The window can only load its own files, name lookups are switched off, and there is no automatic update and no usage reporting.</div>
      <details class="more"><summary>In each matter folder (the folder you chose for the matter)</summary>
      <table><tbody>
        <tr><td>${code('matter.cloakkey')}</td><td>The key: every tag and the real value it stands for. <b>Encrypted</b> (AES-256-GCM). It opens only with the matter password or the recovery code.</td></tr>
        <tr><td>${code('matter.cloakkey.bak')}</td><td>The previous save of the key, encrypted the same way.</td></tr>
        <tr><td>${code('cache')}</td><td>What was read from each file, so unchanged files are not read again. <b>Encrypted</b> with the matter key; the file names in it are scrambled.</td></tr>
        <tr><td>${code('log.jsonl')}</td><td>Who did what and when, with counts. <b>Not encrypted.</b> It never holds names, numbers or text from the documents.</td></tr>
        <tr><td>${code('matter.lock')}</td><td>Who has the matter open now: their name and the computer's name. Not encrypted. Removed when the matter is closed.</td></tr>
      </tbody></table>
      ${p.matterDir ? `<p class="small">The open matter's folder: ${path(p.matterDir)}</p>` : ''}</details>
      <details class="more"><summary>On this computer</summary>
      <table><tbody>
        <tr><td>Your full name</td><td>In ${code('profile.json')} in Cloak's own folder${p.appData ? `: ${path(p.appData)}` : ''}. Not encrypted.</td></tr>
        <tr><td>Remembered passwords</td><td>Only if you tick "Remember the password on this computer". Kept in ${code('remembered.json')} in the same folder, locked by Windows or macOS for your login.</td></tr>
        <tr><td>Firm word list</td><td>Only if you add words to it (Firm word list on the welcome screen). Kept in ${code('firm-word-list.json')} in the same folder, locked by Windows or macOS for your login. Never written to a log or the support file.</td></tr>
        <tr><td>Exports Claude Desktop may read</td><td>In ${code('connector/exports.json')} in the same folder: for each matter's newest export, the export folder, who reviewed and double-checked it and when, and a fingerprint of each file. No names or text from the documents. Not encrypted.</td></tr>
        <tr><td>Which tips you closed</td><td>In the window's own storage, in the same folder.</td></tr>
        <tr><td>OCR language data</td><td>Copied from the app to ${p.ocrData ? path(p.ocrData) : 'a temporary folder'}. Language data only, no documents.</td></tr>
      </tbody></table></details>
      <details class="more"><summary>Where you choose</summary>
      <ul>
        <li><b>Your documents</b> are only read: never changed, moved or copied.</li>
        <li><b>Cloaked copies</b> and their report are plain text in the folder you export to. They hold tags, not real details, and are not encrypted: they are meant to go to the AI tool.</li>
        <li><b>Restored drafts</b> that you save hold the real details again, and are <b>not encrypted</b>. Keep them with the matter's other documents.</li>
        <li><b>Support files</b> are saved where you choose and never sent by Cloak.</li>
        <li><b>Claude Desktop's settings file</b> is changed only if you press Connect on the Claude Desktop screen: Cloak adds its own entry and copies the old file first.</li>
      </ul></details>
      <details class="more"><summary>What Cloak cannot protect</summary>
      <ul>
        <li>While a matter is open, its key is in this computer's memory.</li>
        <li>Anyone who gets a copy of ${code('matter.cloakkey')} can try passwords against it for as long as they like. A long password is what protects it.</li>
        <li>A new password or recovery code (Matter settings) locks the old one out of the key in the matter folder, not out of older copies. Someone who kept a copy of the key file and knows the old password or code can still open that copy.</li>
        <li>If both the password and the recovery code are lost, nobody can open the key. There is no back door.</li>
        <li>Once you paste cloaked text into an AI tool, that tool's own terms apply.</li>
      </ul></details>`;
  }

  function helpAbout(a) {
    return `<h2>About Cloak</h2>
      <table><tbody>
        <tr><td>Version</td><td id="about-version">${esc(a.version || state.info?.version || '')}</td></tr>
        <tr><td>Made by</td><td>Lawgistics</td></tr>
        <tr><td>Support</td><td>${esc(a.support || '')}</td></tr>
        <tr><td>Open-source parts</td><td>Cloak is built with open-source software, including the Electron window, the Tesseract OCR engine and its language data, and PDF.js. Their licences are listed in ${code(a.noticesName || 'THIRD-PARTY-NOTICES.txt')} in the folder where the file is kept${a.noticesFolder || a.installFolder ? `: <span class="path inline" id="notices-folder">${esc(a.noticesFolder || a.installFolder)}</span>` : ''}.${a.notices ? '' : ' <span class="muted" id="notices-missing">That file is not in this copy of Cloak.</span>'}</td></tr>
        <tr><td>Fonts</td><td>Familjen Grotesk, Newsreader, Instrument Sans, IBM Plex Mono, Noto Sans Tamil and Noto Naskh Arabic, under the SIL Open Font Licence 1.1. Their licences are in the same file.</td></tr>
        <tr><td>Running on</td><td>${esc(a.system || '')}${a.electron ? ` · Electron ${esc(a.electron)}` : ''}</td></tr>
      </tbody></table>
      <h3>Save a support file</h3>
      <p>If something is not working, save a support file and send it to your supplier yourself. Cloak never sends it anywhere.</p>
      ${whatIs(`It holds the version, the operating system, a self-test (does the OCR engine start, does the open matter's key open) and the open matter's log, which records actions, counts and the names of the people who worked on the matter, but no client details. As a second guard, anything in it that matches a value in the matter key is replaced by its tag. ${a.matterOpen ? 'The open matter\'s log will be included.' : 'No matter is open, so no matter log will be included. If the problem is with one matter, open it first.'}`, 'What is in the support file?')}
      <button class="btn primary" id="save-support" type="button">${icon('save', 'md')}Save a support file…</button>
      <div id="support-result"></div>`;
  }

  async function saveSupport(e) {
    const btn = e.currentTarget;
    const box = document.getElementById('support-result');
    btn.disabled = true;
    box.innerHTML = '<p class="small"><span class="spinner" aria-hidden="true"></span> Choose where to save it. Cloak then checks the OCR engine and the matter key, which takes a few seconds.</p>';
    try {
      const r = await call('saveSupportFile');
      if (!r.saved) { box.innerHTML = '<p class="small muted">Not saved.</p>'; return; }
      const word = (t) => (t.ok === true ? ['cloaked', 'Passed'] : t.ok === false ? ['partial', 'Failed'] : ['', 'Not run']);
      box.innerHTML = `<div class="msg ok" id="support-saved" role="status">Support file saved to <b>${esc(r.file)}</b>. Cloak has not sent it anywhere.${r.replaced ? ` ${plural(r.replaced, 'value', 'values')} from the matter key ${r.replaced === 1 ? 'was' : 'were'} found in it and replaced by tags.` : ''}</div>
        <table class="self-test" id="self-test"><tbody>${r.test.map((t) => `<tr><td>${esc(t.check)}</td><td><span class="chip ${word(t)[0]}">${word(t)[1]}</span> ${esc(t.what)}</td></tr>`).join('')}</tbody></table>`;
    } catch (err) {
      box.innerHTML = message(err.message);
    } finally {
      btn.disabled = false;
    }
  }

  // A way back to the home screen from any screen (the review screen has no Back button).
  async function goHome() {
    if (state.recovery) { // the recovery code is shown only once: it must be written down first
      document.getElementById('recovery-wait')?.removeAttribute('hidden');
      document.getElementById('wrote')?.focus();
      return;
    }
    if (document.getElementById('progress') || pending) return; // cloaking or a save is running: wait until it has finished
    closeHelp?.();
    if (!state.info?.fullName) return nameScreen();
    if (quickState.view) {
      if (!(await quickLeaveOk()) || pending) return;
      await call('quickClose').catch(() => {});
      Object.assign(quickState, { view: null, answer: null, draft: '', from: null });
    }
    if (state.matter) {
      const yes = await confirmDialog({ title: 'Go to the home screen?', small: true, body: 'This closes the matter.' + (draftAtRisk() ? ` ${DRAFT_NOT_KEPT}` : ''), notes: [{ icon: 'check', html: '<b>Saved:</b> everything you decided, in the matter.' }, ...(state.review && !state.exported ? [{ icon: 'out', html: `<b>Not exported yet:</b> ${plural(state.review.files.filter((f) => f.willExport).length, 'cloaked copy', 'cloaked copies')}. They are not kept.` }] : [])], no: 'Stay in the matter', yes: 'Close the matter' });
      if (!yes) return;
      if (pending) return;
      await call('closeMatter').catch(() => {});
      matterClosed();
      Object.assign(state, { afterOpen: null, review: null, chrono: null, exported: null, restoreResult: null, draft: '' });
    }
    home();
  }

  // The clicks every screen shares: Home and Help in the top bar, tips, the sample matter.
  // Matter settings, from the bar: not while a call is running or a dialog is open.
  document.getElementById('bar-settings').addEventListener('click', () => {
    if (pending || !settingsReturn || document.querySelector('.overlay')) return;
    matterSettings({ back: settingsReturn });
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tip-close], [data-help], [data-go-sample], [data-go-home]');
    if (!t) return;
    if (t.dataset.tipClose) closeTip(t.dataset.tipClose);
    else if (t.dataset.help) helpScreen(t.dataset.help);
    else if (t.hasAttribute('data-go-home')) goHome();
    else sampleScreen();
  });

  // ---------------------------------------------------------------- licence
  // The licence is checked by the app on this computer. Without one (or after
  // it ends) this is an evaluation copy: export is limited to test matters.
  // Restoring drafts always works.

  function licenceBar(v) {
    const el = document.getElementById('licence-bar');
    if (!el || !v) return;
    const ending = v.licensed && v.daysLeft <= 30;
    el.className = `licence-bar${v.licensed ? (ending ? ' is-ending' : '') : ' is-eval'}`;
    el.innerHTML = v.licensed ? `<span class="lead-in">Licensed to</span> <b>${esc(v.firm)}</b>${ending ? ` <span class="chip manual">${v.daysLeft ? `Ends in ${plural(v.daysLeft, 'day', 'days')}` : 'Ends today'}</span>` : ''}` : 'Evaluation copy';
    el.title = v.licensed ? `Licence ${v.id}. Ends ${v.expires}.` : 'No licence: cloaked copies can be exported only from test matters. Restoring drafts always works.';
  }
  // Facts as a label and a value. The colon after each label is read out but not drawn.
  const factList = (pairs) => `<dl class="code-meta">${pairs.map(([k, v]) => `<dt>${k}<span class="vh">:</span></dt> <dd>${v}</dd>`).join('')}</dl>`;

  async function licenceScreen(error, note) {
    let v = null;
    try { v = await call('licence'); } catch (err) { error = error || err.message; }
    licenceBar(v);
    const ending = v?.licensed && v.daysLeft <= 30;
    const ends = ending ? ` <span class="chip manual">${v.daysLeft ? `in ${plural(v.daysLeft, 'day', 'days')}` : 'today'}</span>` : '';
    const licensed = !!v?.licensed;
    const showForm = !licensed || ending;
    const form = `<div class="field"><label for="licence-text">Licence text</label><textarea id="licence-text" rows="4" class="mono" autocomplete="off" spellcheck="false" placeholder="-----BEGIN CLOAK LICENCE-----"></textarea></div>
        <div class="row"><button class="btn" id="licence-file" type="button">Choose the licence file…</button><span class="small muted">Checked on this computer. Nothing is sent anywhere.</span></div>`;
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Licence.</b> <span class="then">${licensed ? (ending ? 'It ends soon: add a new one.' : 'Nothing to do.') : 'Optional: add your licence.'}</span></p>
      <h1>Licence</h1>
      ${error ? message(error) : ''}${note ? message(note, 'ok') : ''}
      ${ending ? `<div class="msg warn" role="status" id="licence-ending"><b>This licence ends ${v.daysLeft ? `in ${plural(v.daysLeft, 'day', 'days')}` : 'today'}.</b> Ask your supplier for a new one, then paste it below. Cloak keeps working until the end date.</div>` : ''}
      ${v?.developmentKey ? message('This copy of Cloak was built for testing. It has the development licence key, so no licence will work in it. Ask your supplier for the copy built for sale.', 'warn') : ''}
      <div class="card result ${licensed ? 'is-pass' : 'is-todo'}" id="licence-status">${licensed ? `
        <h2 class="result-line">Licensed to ${esc(v.firm)}</h2>
        ${factList([['Licence ID', `<b class="ink">${esc(v.id)}</b>`], ['Seats', `<b class="ink">${esc(v.seats)}</b> <span class="muted">(for your records: Cloak does not count or limit seats)</span>`], ['Issued', esc(v.issued)], ['Ends', `<b class="ink">${esc(v.expires)}</b>${ends}`]])}
        <p class="small muted">${v.where === 'computer' ? 'Installed for everyone on this computer.' : 'Kept in your own user folder on this computer.'} It was checked on this computer. Nothing is sent anywhere.</p>`
    : `<h2 class="result-line">Evaluation copy</h2>
        <p>Everything works, but cloaked copies can be exported only from matters ticked as made-up test documents. Restoring drafts always works, with or without a licence.</p>
        ${v && v.status !== 'none' ? `<div class="msg ${v.status === 'expired' ? 'bad' : 'warn'}" id="licence-problem" role="status">${esc(v.reason)}</div>` : ''}`}
      </div>
      ${licensed && v.where === 'user' ? '<p><button class="link" id="licence-remove" type="button">Remove the licence from this computer</button></p>' : ''}
      ${showForm ? `<h2 class="h-minor">${licensed ? 'Replace the licence' : 'Add the licence'}</h2><p class="small muted">Paste the licence text, from BEGIN CLOAK LICENCE to END CLOAK LICENCE, or choose the licence file.</p>${form}` : `<details class="more"><summary>Replace the licence</summary>${form}</details>`}
      </div>
      ${actionBar(showForm ? `<span id="licence-why">${reason('Paste the licence text, or choose the file')}</span>` : '', showForm ? '<button class="btn" id="licence-back" type="button">Back</button><button class="btn primary" id="licence-use" type="button" disabled>' + icon('lock') + 'Use this licence</button>' : '<button class="btn primary" id="licence-back" type="button">Done</button><button class="btn" id="licence-use" type="button" disabled hidden>Use this licence</button>')}
    </div>`);
    on('#licence-text', 'input', (e) => {
      const ok = !!e.target.value.trim();
      const b = document.getElementById('licence-use');
      b.disabled = !ok;
      b.querySelector('svg')?.toggleAttribute('hidden', ok);
      b.hidden = !ok && !showForm;
      const why = document.getElementById('licence-why');
      if (why) why.hidden = ok;
    });
    const install = async (text) => {
      try {
        const r = await call('installLicence', { text });
        licenceScreen(null, `Licence added. Cloak is licensed to ${r.firm} until ${r.expires}.`);
      } catch (err) { licenceScreen(err.message); }
    };
    on('#licence-use', 'click', () => {
      const text = document.getElementById('licence-text').value;
      if (!text.trim()) return licenceScreen('Paste the licence text first, or choose the licence file.');
      install(text);
    });
    on('#licence-file', 'click', async () => {
      try { const f = await call('pickLicenceFile'); if (f) install(f.text); } catch (err) { licenceScreen(err.message); }
    });
    on('#licence-back', 'click', () => home());
    on('#licence-remove', 'click', async () => {
      const yes = await confirmDialog({ title: 'Remove the licence?', small: true, body: 'Cloak goes back to being an evaluation copy for you on this computer: cloaked copies can then be exported only from test matters. Restoring drafts keeps working.', notes: [{ icon: 'info', html: 'The licence stays valid. You can add it again from the licence file.' }], yes: 'Remove the licence' });
      if (!yes) return;
      try { await call('removeLicence'); licenceScreen(null, 'The licence was removed from this computer.'); } catch (err) { licenceScreen(err.message); }
    });
  }

  // ---------------------------------------------------------- Claude Desktop (feature 6)
  // The local connector: Claude Desktop on this computer reads the exported cloaked copies, nothing else.
  // Cloak changes Claude Desktop's settings file only after the person has seen the entry and said yes.

  async function connectorScreen(error, note) {
    let v = null;
    try { v = await call('connector'); } catch (err) { error = error || err.message; }
    const supported = !!v?.supported;
    const connected = !!v?.connected;
    const list = v?.exports || [];
    const rows = list.map((x) => `<tr><td class="mono">${esc(x.id)}${v.openMatter === x.id ? ' <span class="chip kind">This matter</span>' : ''}</td><td>${esc(x.exportedText)}</td><td>${plural(x.files, 'file', 'files')}${x.testMatter ? ' <span class="chip kind">Test documents</span>' : ''}</td><td class="small muted">${esc(x.folder)}</td><td><button class="link" type="button" data-forget="${esc(x.id)}">Stop sharing</button></td></tr>`).join('');
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Claude Desktop.</b> <span class="then">${connected ? (v.upToDate ? 'Connected. Nothing to do.' : 'Connected to an older copy of Cloak: connect again.') : 'Optional: let Claude Desktop read your cloaked copies.'}</span></p>
      <h1>Connect Claude Desktop</h1>
      ${lead('Claude Desktop on this computer can then read the cloaked copies you have exported, without you copying and pasting them.')}
      ${error ? message(error) : ''}${note ? message(note, 'ok') : ''}
      <div class="card" id="claude-sees">
        <h2 class="h-minor">What Claude can see</h2>
        <ul class="consequences">
          <li>${icon('check')}<span>Only the cloaked copies Cloak exported after the review was finished and the double check passed. Names and numbers show as tags such as ${tagHtml('PERSON_1')}.</span></li>
          <li>${icon('check')}<span>Only while each copy is exactly as exported. A copy changed afterwards, or a file added to the folder, is refused.</span></li>
          <li>${icon('lock')}<span>Never the matter key, the real names, the original documents, or anything else on this computer. Claude cannot put the real names back: that stays in Cloak (Restore a draft).</span></li>
          <li>${icon('shield')}<span>Nothing goes online from Cloak. Claude Desktop starts Cloak's connector on this computer and talks to it directly. What Claude then sends to Anthropic is the cloaked text, as when you paste it.</span></li>
          ${v && !v.licensed ? `<li>${icon('info')}<span>This is an evaluation copy, so Claude can read test matters only, just as only test matters can be exported.</span></li>` : ''}
        </ul>
      </div>
      ${!v ? '' : !supported ? message('Claude Desktop is made for Windows and Mac only, so there is nothing to connect on this computer.', 'warn') : `
      <div class="card result ${connected && v.upToDate ? 'is-pass' : 'is-todo'}" id="claude-status">
        <h2 class="result-line">${connected ? (v.upToDate ? 'Connected' : 'Connected to an older copy of Cloak') : 'Not connected'}</h2>
        ${v.problem ? `<div class="msg bad" role="alert" id="claude-problem">${esc(v.problem)}</div>` : ''}
        <p class="small">${connected && v.upToDate ? 'Cloak\'s entry is in' : 'Pressing Connect writes this entry into'} Claude Desktop's settings file, <b class="ink">${esc(v.file)}</b>.${v.exists ? ` The file is copied first, and ${v.otherServers ? `the ${plural(v.otherServers, 'other connector', 'other connectors')} in it ${v.otherServers === 1 ? 'is' : 'are'} kept as ${v.otherServers === 1 ? 'it is' : 'they are'}` : 'everything else in it is kept'}.` : ' The file does not exist yet: Cloak creates it.'}</p>
        <pre class="filetext" id="claude-entry">${esc(v.entryText)}</pre>
        <p class="small muted">Then quit Claude Desktop completely and open it again. To take it out later, come back here and press Disconnect.</p>
      </div>`}
      <h2 class="h-minor">Exported matters Claude can read</h2>
      ${list.length ? `<table class="self-test" id="claude-exports"><tbody>${rows}</tbody></table><p class="small muted">Claude sees each matter by its ID only, never by its name. The newest export of each matter is the one shared.</p>` : '<p class="small muted" id="claude-none">None yet. Export a matter after review and the double check, and it appears here.</p>'}
      </div>
      ${actionBar('', `<button class="btn" id="claude-back" type="button">Back</button>${supported && connected ? '<button class="btn" id="claude-disconnect" type="button">Disconnect</button>' : ''}${supported && !v.problem && !(connected && v.upToDate) ? `<button class="btn primary" id="claude-connect" type="button">${connected ? 'Connect again' : 'Connect Claude Desktop'}</button>` : ''}`)}
    </div>`);
    on('#claude-back', 'click', () => home());
    on('#claude-connect', 'click', async () => {
      const yes = await confirmDialog({ title: 'Change Claude Desktop\'s settings?', small: true, body: `Cloak adds the entry shown on this screen to <b>${esc(v.file)}</b>.`, notes: [{ icon: 'copy', html: v.exists ? 'The file is copied first, next to it. Other connectors and settings are kept.' : 'The file is created.' }, { icon: 'info', html: 'Then quit Claude Desktop completely and open it again.' }], yes: 'Connect' });
      if (!yes) return;
      try { const r = await call('connectClaude', { version: v.version }); connectorScreen(null, `Connected. ${r.backup ? `The old settings file was copied to ${r.backup}. ` : ''}Quit Claude Desktop completely and open it again.`); } catch (err) { connectorScreen(err.message); }
    });
    on('#claude-disconnect', 'click', async () => {
      const yes = await confirmDialog({ title: 'Disconnect Claude Desktop?', small: true, body: 'Cloak takes its own entry out of Claude Desktop\'s settings file. Nothing else in the file changes.', notes: [{ icon: 'copy', html: 'The file is copied first, next to it.' }], yes: 'Disconnect' });
      if (!yes) return;
      try { const r = await call('disconnectClaude', { version: v.version }); connectorScreen(null, `${r.removed ? 'Disconnected.' : 'Cloak\'s entry was not in the file.'} ${r.backup ? `The old settings file was copied to ${r.backup}. ` : ''}Quit Claude Desktop completely and open it again.`); } catch (err) { connectorScreen(err.message); }
    });
    on('[data-forget]', 'click', async (e) => {
      const id = e.currentTarget.dataset.forget;
      const yes = await confirmDialog({ title: 'Stop sharing this matter?', small: true, body: `Claude Desktop will no longer be able to read <b>${esc(id)}</b>. The exported copies stay in their folder. Export the matter again to share it again.`, yes: 'Stop sharing' });
      if (!yes) return;
      try { await call('forgetExport', { id }); connectorScreen(null, `Claude Desktop can no longer read ${id}.`); } catch (err) { connectorScreen(err.message); }
    });
  }

  // ------------------------------------------------------- firm word list
  //
  // Words and names the firm always wants hidden. Kept on this computer, not in a matter, and used by every new cloak run.

  async function firmScreen(error, note, focus) {
    let v = null;
    try { v = await call('firmList'); } catch (err) { error = error || err.message; }
    const words = v?.words || [];
    const where = v ? `${v.folder}${v.folder.includes('\\') ? '\\' : '/'}${v.fileName}` : '';
    show(`<div class="narrow has-finish">
      <div class="stage-body">
      <p class="where"><b>Firm word list.</b> <span class="then">Optional. Used by every new cloak run on this computer.</span></p>
      <h1>Firm word list</h1>
      ${lead('Words and names your firm always wants hidden: client nicknames, project code names, family names. Cloak hides each one wherever it appears in documents you cloak from now on.')}
      ${error ? message(error) : ''}${note ? message(note, 'ok') : ''}${v?.problem ? message(v.problem) : ''}
      <div class="card">
        <label for="firm-add">Add a word or name</label>
        <div class="firm-add"><input type="text" id="firm-add" autocomplete="off" spellcheck="false" placeholder="One word or name, as it is written"><button class="btn" id="firm-add-btn" type="button">Add</button></div>
        <p class="small muted">Or add many at once from a text file with one word or name on each line. <button class="link" id="firm-import" type="button">Import from a .txt file</button></p>
      </div>
      <h2 class="h-minor">${words.length ? `${plural(words.length, 'word', 'words')} in the list` : 'The list is empty'}</h2>
      ${words.length ? `<ul class="firm-words" id="firm-words">${words.map((w) => `<li><span class="firm-w">${escL(w)}</span><button class="link" type="button" data-firm-remove="${esc(w)}" aria-label="Remove ${esc(w)}">Remove</button></li>`).join('')}</ul>` : '<p class="small muted" id="firm-none">Nothing yet. Words you add show here.</p>'}
      <div class="card">
        <ul class="consequences">
          <li>${icon('check')}<span>Each word is hidden as a tag such as ${tagHtml('TERM_1')}, and put back by Restore a draft like any other. On the review screen the words found are listed under "From the firm word list", where any one of them can still be left readable for one matter.</span></li>
          <li>${icon('info')}<span>A word is matched whole. Typed in small letters (ucop) it is hidden however it is written; typed with a capital (Rose) it is not hidden where it is all in small letters (rose). Changes apply to the next cloak run, not to a matter already open.</span></li>
          <li>${icon('lock')}<span>${v?.encrypted ? 'The list is encrypted by this computer\'s protected store for your login.' : 'This computer has no protected store Cloak can use, so the list is kept as plain text that only your login can read.'} It is never written to a log or a support file. It is kept in <span class="path inline" id="firm-file">${esc(where)}</span>.</span></li>
        </ul>
      </div>
      </div>
      ${actionBar('', '<button class="btn" id="firm-back" type="button">Back</button>')}
    </div>`);
    on('#firm-back', 'click', () => home());
    const add = async () => {
      const input = document.getElementById('firm-add');
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      try { await call('addFirmWords', { text }); firmScreen(null, `Added. The list has it now.`, '#firm-add'); } catch (err) { firmScreen(err.message, null, '#firm-add'); }
    };
    on('#firm-add-btn', 'click', add);
    on('#firm-add', 'keydown', (e) => { if (e.key === 'Enter') add(); });
    on('#firm-import', 'click', async () => {
      try {
        const r = await call('importFirmList');
        if (!r.imported) return;
        firmScreen(null, `Read ${plural(r.imported.read, 'word', 'words')} from the file. ${r.imported.added === r.imported.read ? 'All were added.' : `${plural(r.imported.added, 'new word was', 'new words were')} added; the rest were already in the list.`}`);
      } catch (err) { firmScreen(err.message); }
    });
    on('[data-firm-remove]', 'click', async (e) => {
      try { await call('removeFirmWord', { word: e.currentTarget.dataset.firmRemove }); firmScreen(null, 'Removed from the list.', '#firm-add'); } catch (err) { firmScreen(err.message); }
    });
    if (focus) document.querySelector(focus)?.focus();
  }

  call('info').then((info) => {
    state.info = info;
    document.getElementById('version').textContent = `Version ${info.version}`;
    if (info.fullName) home(); else nameScreen();
    call('licence').then(licenceBar, () => {});
  });
})();
