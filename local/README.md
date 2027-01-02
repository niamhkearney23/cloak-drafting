# Cloak for the desktop (in progress)

Cloaks a whole folder of documents, or individual files you choose (from one folder or several), on this computer. Nothing is sent anywhere:
the code in this folder makes no network calls, and OCR runs locally with
language data that ships with the app.

Built so far: **feature 1, cloak a folder**, **feature 2, the key**,
**feature 3, the review screen**, **feature 4, the double checker** and
**feature 6, the local connector for Claude Desktop**, in one app window, with
restoring a draft. Exported
copies come with a report and a marker file (`REVIEWED-AND-DOUBLE-CHECKED.txt`)
saying who reviewed them and who double-checked them, and when.

## What it does

- Reads `.docx`, `.pdf`, `.xlsx`, `.txt`, `.eml`, `.msg`, `.jpg`, `.png`, `.tif`.
  Scanned PDF pages and pictures go through OCR; pages with a text layer do not.
- Replaces people, companies, NRIC and passport numbers, addresses, phones,
  emails, bank accounts, case numbers, land titles and vehicle plates with
  tags in the website's format: `{{PERSON_1}}`, `{{PERSON_1.SURNAME}}`,
  `{{COMPANY_2}}`, `{{NRIC_1}}`.
- One name map for the whole folder, so the same person or number gets the
  same tag number in every file, including other spellings and short forms.
- Dates, amounts and legal provisions are kept unless switched on.
- **Quick mode** ("Cloak one document" on the welcome screen): paste text, or
  choose or drop up to ten files, and read one page. Everything Cloak finds,
  is not sure of, or finds in the double check starts hidden; a click on a
  black bar shows it, a click on a word hides it, and Undo takes back one
  change at a time. "Copy for AI" puts the tagged text on the clipboard. Paste
  the answer back to get the real names. Ordinary document words Cloak would
  ask about in a matter ("Tenancy") are left showing, with a dotted line.
  A person must still read the page. See `docs/quick-mode.md`.
- **A folder or individual files.** On the welcome screen, "Or choose individual files" opens the system's file chooser (several files at once); files or a folder can also be dropped onto the window. Chosen files are read exactly like files in a folder. They are called by their file name; where two share a name, the name of the folder each sits in is put in front. After a run, "Add a document" on the review screen cloaks again with the same source plus the new files: the key, tags, file numbers and decisions stay. Cloaked copies are never written beside a chosen file.
- Writes cloaked copies as text files to a new folder. Originals are only
  ever opened for reading.

## The completeness rule

Every part of every file is read, or the file is blocked and listed with the
reason. A file that was only partly read is never exported.

- **Every file:** sub-folders, hidden files, files inside zip archives, email
  attachments, and files embedded in Word, Excel or PDF. Each is read as a
  file in its own right and listed separately.
- **Word:** body, tables, text boxes, headers, footers, footnotes, endnotes,
  comments and who wrote them, tracked changes (inserted and deleted text and
  who made them), embedded pictures (OCR), document properties, document
  variables, WordArt, form-control labels, bookmark names, links.
- **PDF:** every page; pages with little or no text layer and pages with
  pictures are also read as pictures (OCR); notes and their authors, form
  fields, bookmarks, attached files, document properties.
- **Excel:** every sheet including hidden ones, hidden rows and columns, cell
  comments and their authors, formulas, sheet names, defined names, page
  headers and footers, drop-down lists, text boxes, charts, stored pivot data,
  links to other workbooks, pictures (OCR), document properties.
- **Emails (.eml, .msg):** subject, sender, to, cc, bcc, reply-to, the whole
  body including quoted earlier emails and signatures, the formatted version
  where it says more than the plain one, and every attachment.
- **Pictures:** OCR on the whole picture, plus the details stored in it:
  GPS position, device, date, author, captions.
- **File and folder names.**

`cloak-report.json` gives proof of reading for each file: pages or sheets
found, pages or sheets read, characters extracted, which pages went through
OCR, and anything that could not be read.

| Result | Meaning |
|---|---|
| cloaked | every part was read; a cloaked text copy was written |
| needs manual check | a page in a non-Latin script, OCR that came out uncertain, or a page with marks but almost no text. Not written out. |
| partly read - blocked | some part could not be read. Not written out. |
| unreadable - blocked | nothing could be read. |

Cloaked copies are plain text rebuilt from what was read. The original is
never copied or edited.

## What it cannot read

**Whole files (blocked and listed):** old Word `.doc`, `.rtf`, old Excel
`.xls`, PowerPoint, iPhone `.heic` photos, archives other than zip (rar, 7z,
tar, gz), Outlook mailbox files (`.pst`, `.ost`), audio, video, and any type
not listed above. Anything password-protected or damaged.

**Parts that block the whole file:** objects embedded in Word or Excel in the
old OLE format, macros, EMF/WMF pictures, XFA forms in PDFs, an email attached
inside an Outlook `.msg`, an Outlook email whose body is stored only as rich
text, encrypted or signed-and-wrapped emails, `winmail.dat`.

**Parts that are not read and do not block the file.** They are not in the
cloaked copy, because the copy is built only from what was read:

- Email routing headers (the servers a message passed through, message IDs).
- The name in a digital signature on a PDF, PDF scripts, and stamps that are
  drawn rather than stored as a note.
- Barcodes and QR codes.
- A signature or a few handwritten words on an otherwise typed page. If OCR
  finds no word-like marks there, nothing flags them.
- Small or low-resolution text inside pictures that OCR does not pick up.
- Fonts, colours, layout and formatting.

**Read, but may be wrong:** OCR text (misread letters), the reading order of
PDF pages set in columns or tables, and file names inside a zip that were not
saved in UTF-8.

**Not tested yet:** Outlook `.msg` files and scanned Tamil pages (no test
file), and cloud-only files in OneDrive or Google Drive.

## The app and the review screen

```
npm install
npm run app          # open the window
npm run dist         # build the installer for this system
```

Installers for Windows and Mac are built by the "Desktop installer" workflow
on GitHub (Actions tab, Run workflow). They are not code-signed yet, so
Windows shows a "publisher unknown" warning.

The window has two buttons: **Cloak a folder** and **Restore a draft** (not
built yet). Cloaking goes: choose the documents, choose or create the matter,
watch the files being read, then review.

- **Nothing is written anywhere until the review is finished.** Cloaked text
  stays in memory. Export is refused until every item is decided.
- **Not sure:** each word once, with how many places and files. Hide it (as a
  person, a company or something else) or mark it fine.
- **Joined names:** forms the tool gave one tag. Confirm, or split one off.
  Forms that differ only in capitals, spacing or punctuation are not asked about.
- **Everything replaced:** each term once, with its other forms, places and
  files. "Don't hide" removes it everywhere and remembers that; "Same as…"
  merges two tags.
- **Select to hide:** in a file's cloaked text (Files, "View cloaked text"),
  select anything still showing and press **Hide this** or the H key. It is
  hidden in every file as a new tag, listed under Everything replaced, and
  Undo takes it back. Any hide after the review is finished reopens the review,
  so the double check has to run again before export.
- **Files:** every file with its result, what was read, and why it is blocked
  if it is. A file that needs a manual check can be read and approved by a
  person; who approved it is recorded.
- Any change after the review is finished, and any new file, means it has to
  be finished again.
- **Double check:** once the review is finished, a second check of everything
  an export would write (below). Export runs it too, and waits until every
  file passes or every finding is decided.
- **Confirm hidden** (the last step before export): everything that will be
  hidden, in groups (People, Addresses, IC and passport numbers, Phone numbers
  and emails, Companies, Bank, case and other numbers, Other). Each value is
  shown once with its places and files. Untick a value to stop hiding it (the
  same "Don't hide" questions); type into "Anything missing?" to hide one more.
  Tick each group once you have read it. Export stays locked until every group
  is ticked. Any later change to a group takes its tick away (only that
  group's), and, like any change, means finishing the review and running the
  double check again. Facts that Strict blurs are on the Hidden facts tab, not
  in this step.
- A tag number is never reused, even after its tag is removed.

The window can load only its own files. Network requests are refused, name
lookups are switched off, and there is no auto-update.

## The key

Each matter has its own folder, kept on the firm's own drive:

| File | What it is |
|---|---|
| `matter.cloakkey` | the key: every tag and its real value, encrypted |
| `matter.cloakkey.bak` | the previous save, also encrypted |
| `cache/` | what was read from each file, encrypted with the matter key, so unchanged files are not read or put through OCR again |
| `log.jsonl` | who did what and when. No real values. |
| `matter.lock` | who has the matter open right now |

- **Encryption:** AES-256-GCM under a random key made for the matter. That key
  is locked twice, once by the matter password and once by the recovery code
  (both stretched with scrypt). Either one opens the matter.
- **The password** is chosen when the matter is created (10 characters or
  more). It is never written to disk and never sent anywhere.
- **The recovery code** is shown once when the matter is created. Print it and
  keep it with the paper file or in the safe.
- **If both are lost, the key cannot be opened. There is no back door.** The
  originals are untouched, so the folder can be cloaked again under a new key,
  but drafts made with the old tags can no longer be restored automatically.
- **Sharing:** a second lawyer opens the same matter folder and types the
  password. Only one person can have a matter open at a time.
- **Matter settings** (in the top bar beside the matter's name, on the setup,
  review and restore screens once a matter is open):
  - **Change the password**, typed twice, 10 characters or more, for example
    when a lawyer leaves the matter or the firm. The old password stops
    opening the key at once, and so does the backup copy beside it
    (`matter.cloakkey.bak`). The same password again is refused. A password
    remembered on this computer is updated. On another computer, the
    remembered one no longer works: Cloak says so, forgets it and asks for
    the new one.
  - **Replace the recovery code** if the printed code may have been seen or
    has been used. Cloak asks first, then shows the new code once, with the
    same Print button as when the matter was made. The old code stops working.
  - **Clear the cache.** Nothing in the key or the review changes. The next
    run reads every file again and puts scans and pictures through OCR again.
  - A matter opened with the recovery code goes straight to Matter settings,
    to set a new password.
  - Each change is in the log (who and when), never the password or the code.
- **Adding files** to a matter reuses the key: the same person keeps the same
  tag, and files keep their output numbers.
- The matter folder must be outside the documents folder and outside the
  cloaked folder. Cloak refuses otherwise.

Limits to know about:

- The one-at-a-time lock works on a shared network drive. In a folder synced
  by OneDrive or Google Drive, two people on two computers can both open the
  matter before the sync catches up, and one person's changes will end up in
  a "conflicted copy". Use a real shared drive for matter folders.
- A lock left behind by a crash clears itself after 12 hours.
- Anyone who gets a copy of the key file can try passwords against it for as
  long as they like. A long password is what protects it.
- A new password or recovery code locks the old one out of the key file in
  the matter folder and its backup copy. It does not re-encrypt the matter
  under a new key. Someone who kept an older copy of the key file (a copy of
  the folder, or the firm's own backups) and knows the old password or code
  can still open that copy, and could read later versions of the key and the
  cache if they can still reach the matter folder. When someone leaves, also
  remove their access to the firm's drive. If they may have taken a copy and
  must not see what is added later, cloak the documents again into a new
  matter.
- While a matter is open, the key is in the computer's memory.

## Standard and Strict (fact blurring)

A matter is **Standard** (identifiers only: names, ID numbers, accounts, phones, addresses) or **Strict**, which is the default and also blurs distinctive facts, so the cloaked text cannot be tied to a real dispute. Strict blurs:

| What | Tag | Notes |
| --- | --- | --- |
| Dates | `{{DATE_n}}` | numbered in true time order across the whole matter; same date in different files = same tag |
| Amounts of money | `{{AMOUNT_n}}` | same amount = same tag in any format; `RM4.3 million` is the same tag as `RM 4,317,250.00` when exactly one amount fits |
| Contract, invoice, cheque, receipt, policy, claim numbers | `{{REF_n}}` | needs a cue word before the number |
| Towns, districts, islands (a list of about 70) and places after a cue word (Mukim, Pulau, Bandar, Taman, Bukit...) | `{{PLACE_n}}` | roads, buildings and street addresses are already `ADDRESS` |
| Project and development names ending in Residences, Heights, Towers, Park... | `{{PROJECT_n}}` | |
| Job titles that point to one person (Branch Manager, Finance Director, harbour master, pengarah urusan...) | `{{JOB_n}}` | plain "director" or "manager" is left |
| Court, judge and registry names | `{{COURT_n}}` | switch `courts` (on by default) |
| Percentages and shareholdings | `{{PERCENT_n}}` | switch `percentages` (off by default) |
| Property details | `{{LAND_n}}` | already hidden in Standard |

**Different ways of writing one fact** get one number and a letter: `{{DATE_1}}` is `3 Mac 2023`, `{{DATE_1.B}}` is `3 March 2023`, `{{DATE_1.C}}` is `03/07/2025`. This is so a restored draft shows each fact exactly as it was written. The cost: a draft that uses `{{DATE_1}}` in an English document restores a Malay month. Totals Cloak works out itself are written in the format of the first amount.

**Dates found**: `3 July 2025`, `3rd July 2025`, `July 3, 2025`, `21st day of July 2025`, `3hb Julai 2025`, `3 Mac 2025`, `03/07/2025`, `3-7-2025`, `3.7.25`, `2025-07-03`, `2025年7月3日`, `二零二五年七月三日`, `March 2024` and `Mac 2024` (month only, capital first letter), `5 June` (no year, numbered after all dated dates), and a year after a cue word (`in 2024`, `pada tahun 2024`). Numeric dates are read **day first**; when the month reading is also possible (03/07/2025) the date is flagged as ambiguous. **Not found**: a month with no year or day ("in March"), lowercase `mac 2024`, `mm/yyyy`, dates written in words ("the third of July"), Tamil, Arabic/Jawi and Thai dates, and a two-digit year with a hyphen.

**Relative and vague dates** ("last Friday", "within 14 days", "dalam masa tiga bulan", "end of June") are listed, never turned into a date, and stay visible in the cloaked text. They can carry a clue.

**Amounts found**: a currency sign or word with a number (`RM`, `MYR`, `S$`, `US$`, `$`, `€`, `£`, `ringgit`...), with `million`, `juta`, `ribu`, `k`; and bare numbers in a spreadsheet column called Amount, Paid, Balance, Total, Price, Jumlah, Harga... (taken as ringgit). **Not found**: amounts in words ("sixty thousand ringgit"), bare numbers in prose, and a bare number in a column with another name.

**Dates are renumbered when the set of dates changes.** Adding a file with a new date can change the numbers of later dates. `datesVersion` goes up each time and is in the report: a draft made before that must not be restored with the new key without a warning.

**What Strict still lets through.** Strict cannot see: places not on the list and without a cue word; products, brands and vessel names (not built); job titles other than the listed ones; unusual events and how something happened (free text, which is the lawyer's to judge: exact words can be hidden by selecting them in the file viewer, but a passage cannot be tagged as one described event); relative dates; amounts and dates written in words; anything in an image the OCR misread; names in Chinese, Tamil or Jawi script (flagged, or hidden whole as a passage); and the **shape** of the dispute: who sued whom for what and in what order, which a person who knows the case can recognise even with every value blurred. Strict lowers the chance of tying a text to a real dispute; it does not remove it.

**Hide anything unusual** (off unless ticked on the "Who is in this matter?" screen; either level). After everything else is found, Cloak looks at what is still readable and also hides every capitalised or ALL-CAPS word that is not an ordinary English or Malay word, a common legal term or a title (`{{WORD_n}}`), every number of two digits or more (`{{NUMBER_n}}`), every web address (`{{URL_n}}`) and email, and, in a Standard matter, every date and amount. It catches what the rules cannot, such as a one-word nickname with nothing around it ("ask Ucop to sign"). It over-hides on purpose: places, court locations, brand names and headings in capitals go too, the AI gets less to work with, and the review takes longer. Words and web addresses it hid are their own group on the Confirm step, to read for over-hiding; numbers and emails go with the others.

Ordinary English is the SCOWL word list, sizes 10 to 35 (about 40,000 words and their forms), from the `wordlist-english` package (MIT; SCOWL's own permissive notice is in `THIRD-PARTY-NOTICES.txt`). Ordinary Malay and legal words are a short hand-written list in `ordinary-words.js` (no permissively licensed Malay list without personal names was found on npm). All of it is on this computer. **What it still misses:** a name that is also an ordinary English word ("Rose", "Mark", "Grace", "Bob", "Lee", "Tan", "Along"); anything written all in small letters; single digits and ordinals ("2nd"); numbers that also appear inside a legal provision kept readable ("section 12"); and Malay words not on the short list are hidden even when ordinary.

**The review screen** lists blurred facts separately from names, with counts. A single fact can be un-blurred (`unblurFact`); the matter records who did it and when, and the report lists it. The double checker (below) reads every file again before export and looks for every fact in any format.

## The context sheet

Every Strict export comes with `000-context-sheet.cloaked.txt`: the rules for working with tags, a cast list (role and relationships only), a date table (time order and gaps in days, no real dates), an amount table (which is larger, which adds up to which), and what kind of thing each tag is (bank, court, property...). It is made from the cloaked text and checked by the double checker like any other file (job titles may show there, as each person's role).

The cast list's roles are read from the wording next to each tag by rules (a direct description such as "TAG, the estate agent" or "the wife of the Plaintiff, TAG"). They are precise but incomplete: many people get no role. A reviewer can correct them (`matter.roles`). Job titles that Strict hides are not brought back in the sheet ("company officer").

## The double checker

A second, separate check of everything an export would write: each cloaked copy (its `File:` line included), the context sheet, the chronology, the names of the exported files, `cloak-report.json` and the marker file. It runs from **Run the double check** in the review's finish bar, and again every time someone exports. No AI is used. Full details, and what it misses: `docs/double-checker.md`.

- **Key sweep:** every value the key holds, in every form (names, ID numbers, addresses, emails, phones, the folder names of a synced source), and every blurred fact in **any format**. Names of four letters or more in any letter case; three-letter short forms written with a capital; ordinary words in the key only as the key writes them.
- **Pattern sweep:** NRIC/MyKad, passports, phones, emails, bank and card numbers, case numbers, land titles, vehicle plates, postcode and town, company numbers, run again afresh.
- **Leftover names:** words after a title (Encik, Puan, Mr, Dato', Kak, Pak, Uncle...), names with bin, binti, a/l or a/p, words from the name lists, and capitalised words no one has marked as fine.
- **Every part of every file:** each finding says the file, the part (header, footer, comments, tracked changes, properties, sheet name, defined names, email headers, attachment name, file name) and the line, with a short excerpt.
- **Tags:** well formed, in the key, and one real value never under two tags.

For each finding a person chooses **Hide it** (hidden as on the review screen, then everything is cloaked and checked again) or **It is fine** (kept in the encrypted matter with who and when; the log gets counts only). Export waits until every file passes or every finding is decided. Any later change to the review starts the double check again. The real words are shown on the screen only, never in an exported file or the log.

## The chronology table

No AI. Every sentence that has a date, an amount or a named party becomes a row: date, text, people, source file and part. Sorted by date; undated rows come last. Rows about the same event are grouped (same day, and the same amount or mostly the same words, with a small English/Malay/Chinese list of event words: meeting, agreement, deposit, payment, letter...). Rows that read as the same event but give a different date or amount are flagged. A person can edit, merge, delete and add rows, then **confirm** the table; any change takes the confirmation away. The confirmed table is exported as its own cloaked document (`000-chronology.cloaked.txt`), saying it was confirmed by a named reviewer (the name and time are in the matter log, not in the file). "Send chronology only" is `export({ only: 'chronology' })`.

What it will miss or split: events whose rows use different words, languages with no entry in the word list, events described without a date, dates in words, relative dates ("14 days after the letter" is never worked out), and events that happened on the same day and read alike (they are joined). A conflict is only flagged when two rows are alike enough in wording. Measured results are in the session notes, not here, because they depend on the matter.

## Claude Desktop (feature 6, the local connector)

For lawyers who use the Claude Desktop app on the same computer. Once it is
connected, Claude can read your cloaked copies itself, so you do not have to
copy and paste them.

**What Claude can see.** Only cloaked copies that Cloak exported after a
person finished the review and the double check passed, and only while each
copy is exactly as it was exported. Names and numbers show as tags such as
`{{PERSON_1}}`. Each matter is shown to Claude by a short ID
(`matter-3f2a91c0b7d4`), never by its name; Cloak shows which ID is which
(Home, then **Claude Desktop**, and after each export). Only the newest
export of each matter is shared.

**What Claude cannot see.** The matter key, the real names and numbers, the
original documents, the matter folder, the report, folder names, or anything
else on the computer. A copy edited after export (say, a real name typed
back in), a file added to the export folder by hand, a file replaced by a
link, or a folder moved away is refused with a plain message, and none of
its text is given. Claude cannot put the real names back: you do that in
Cloak, with **Restore a draft**, as before. An evaluation copy of Cloak shares
test matters only, just as it exports only test matters.

**How to connect.** In Cloak, on the home screen, choose **Claude Desktop**.
The screen shows exactly what will be added to Claude Desktop's settings file
(`~/Library/Application Support/Claude/claude_desktop_config.json` on a Mac,
`%APPDATA%\Claude\claude_desktop_config.json` on Windows). Press **Connect
Claude Desktop** and confirm. Cloak copies the old file first (next to it, as
`claude_desktop_config.json.cloak-backup-<date>`), adds only its own entry
(`cloak`) and keeps every other connector and setting. Then quit Claude
Desktop completely and open it again. In Claude, ask for example "List my
Cloak matters" or "Read the cloaked files of matter-3f2a91c0b7d4".

**How to disconnect.** Same screen, **Disconnect**: Cloak takes out its own
entry and nothing else, after copying the file again. To stop sharing one
matter while staying connected, press **Stop sharing** next to it.

**How it works, for IT.** Claude Desktop starts Cloak's own program in Node
mode (`ELECTRON_RUN_AS_NODE=1`) on `connector-main.js` and talks to it over
standard input and output (MCP, newline-delimited JSON-RPC, written by hand:
no extra library). It opens no port and makes no network connection
(`test/connector.test.js` checks every module it loads and runs a whole
session with Node's network functions switched off). Tools:
`list_matters` (added because matters are named by ID only, so Claude needs a
way to find them), `list_matter_files`, `get_cloaked_file`,
`get_cloaked_folder`. All are read-only. At each export Cloak notes in its own
data folder (`connector/exports.json`) the export folder, who signed the
review off and when, who double-checked and when, whether it is a test
matter, and the size and SHA-256 fingerprint of every file written,
including `REVIEWED-AND-DOUBLE-CHECKED.txt`. The connector serves a file only
if it is on that record and matches it byte for byte.

**Limits.**

- Claude Desktop only, on Windows and Mac. ChatGPT and claude.ai in a browser
  would need a server on the internet that reaches into the computer, which
  breaks the rule that nothing leaves the machine, so they are not supported.
- Once Claude has read a cloaked copy, it is sent to Anthropic as part of your
  conversation, as when you paste it. That is the point of cloaking it; the
  connector itself sends nothing.
- The record and the fingerprints sit in your own user folder. They stop
  mistakes (an edited copy, a stray file, an unreviewed folder); they do not
  stop someone who can already change files in your user folder.
- The record holds the location of each export folder. Folder names can hold
  a client's name: the location stays on this computer and is never given to
  Claude.
- Copies exported before this version of Cloak are not on the record: export
  the matter again.
- Not tested with the real Claude Desktop in development (it does not run
  there). The protocol is tested with a test client that speaks it the same
  way. Claude Desktop installed from the Microsoft Store keeps its settings in
  a different folder, which Cloak does not look in yet.
- If Cloak is moved or updated to a new folder, the screen says "Connected to
  an older copy of Cloak": press **Connect again**.

## Checks on a draft (feature 8, checks 1 to 3, in the desktop app)

`draftcheck.js`, plain code, no AI, no network: **1 restore check** (no tag left, none invented or damaged, no real value written in), **2 source check** (every date, amount, reference and place found in the sources; every name too), **3 arithmetic and timeline** (day counts between two dates, totals and balances, dates running backwards). Each gives pass, warn or fail and the paragraph of each issue. A "TOTAL NEEDED: AMOUNT_1 - AMOUNT_2" note is worked out locally and given its own tag. **Check 4 (the offline AI read-through) and the internal server are not built.**

## Setup: client, other parties, test matter

The setup screen asks **Who is the client?** and **Who are the other parties?** (one party per line; several ways of writing one party separated by `;`; start a line with `person:` or `company:` to force the type). Every form typed is hidden everywhere, file and folder names included. Nothing is guessed from folder names. A company with no ending ("Seri Kembara") also gets its last distinctive word as a short form. Every company that is tagged also gets its short forms with each ending taken off, one at a time (Sdn Bhd, Berhad, (M), Enterprise, Trading, Holdings...). Words in file and folder names that are not ordinary document words go on the "not sure" list.

Two optional boxes, **Client's address** and **Client's IC / passport number**, take every way the client's address or number is written, separated by `;`. Each form is hidden from the start, like the client's name; a MyKad number is also hidden with dashes, spaces or neither. They are kept in the encrypted matter key; the log records only how many forms were typed.

**Test matters.** A matter can be ticked as "made-up test documents only". The tick is recorded in the export report. It is the person's own statement: Cloak cannot tell real documents from made-up ones. Export needs the double check to pass, for any matter; an evaluation copy (no licence) also limits export to test matters (`docs/licence.md`).

**"Don't hide"** is stored in the matter's key, so it applies to that matter only.

**Firm word list** (welcome screen, "Firm word list"). Words and names the firm always wants hidden: client nicknames, project code names, family names. Add one at a time, remove one, or import a `.txt` file with one word or name per line (blank lines and lines starting with `#` are skipped). Every new cloak run on this computer uses it: each word found in the documents as a whole word is hidden as a `{{TERM_n}}` tag, unless the matter already hides it or was told not to. Words not found in the documents do not go into the matter's key. A word typed in small letters (`ucop`) is hidden however it is written; a word typed with a capital (`Rose`) is hidden as `Rose` or `ROSE` but not as `rose`, so a name does not hide the ordinary word. On the review screen they are listed under "From the firm word list" and can be left readable for one matter like anything else. A change to the list applies to the next run, not to a matter already cloaked.

The list belongs to this computer and login, not to a matter. It is kept in `firm-word-list.json` in Cloak's own data folder (Help, Your data, shows where), encrypted by Windows or macOS for the login that saved it. Where the system has no protected store (some Linux desktops) it is kept as plain text readable by that login only, and the screen says so. Its words are never written to a log, a report or the support file; the log records only how many words the list had and how many were used. Another login, or another computer, does not see it: copy the words across with Import.

## The restore screen and the chronology screen

**Restore a draft** (home screen): open the matter, paste the draft (or choose a .txt, .md or .docx), optionally choose the documents folder for the source check, and press "Check and restore". The report gives tags put back, tags in the key that are not in the draft, tag-like text that is not in the key, the three checks with the paragraph of each issue, and the restored text to copy or save. Forms are put back in the language of their sentence (month names, job titles, court names), except inside a quotation. A bare spreadsheet number restores as an amount ("RM 0.00"). Drafting notes ("[FOR THE LAWYER", "to be confirmed by the lawyer") are flagged.

**Chronology tab** (review screen): build, read the list of files not read or held back ("Events in these files are missing from this chronology"), edit, merge, delete and add rows, confirm. Rows with no date are hidden behind a count and a button. After the review is finished, "Export the chronology only (recommended)" or "Export all files".

## What it will miss

It is rules and word lists, not an AI model, and it is not perfect.

- **Names with no clue around them.** A name with no title, no bin/binti or
  a/l / a/p, no NRIC beside it and no word from the name lists is not hidden
  automatically. It is put on the "not sure" list for a person to decide.
  Measured on made-up names (`node test/miss-rate.js`): see the numbers there.
- **One-word names and nicknames** ("Bob", "Along") unless they follow a title
  or match part of a full name found elsewhere in the folder.
- **People described but not named** ("the only cardiologist in Kuantan").
- **Names in Chinese, Tamil or Jawi script.** The file is blocked for a manual check.
- **Words inside pictures on a typed page** (stamps, letterheads, handwriting).
  They are not read and are not in the cloaked copy.
- **Handwriting and poor scans.** Low-confidence OCR blocks the file.
- **Attachments inside emails** are opened and read like any other file (see
  "The completeness rule" above). An attachment Cloak cannot read, such as
  an old .doc or a password-protected PDF, blocks the whole email.
- **Place names and organisations without a company ending** (a town, a
  school, a government office) are kept unless they are part of an address.
- **Unusual number formats** not covered by the patterns, and plates that are
  not three letters plus digits unless a word like "vehicle" comes first.

## Tests

```
npm install
npm test
```

All test documents are made up (`test/matter.js`). One test fails if any real
value from that matter shows up in a cloaked file, file name, report, log,
or any temp location.
