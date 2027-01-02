# Quick mode

For one letter, email or chat. A matter with many files, or one shared with
other people, belongs in "Cloak a whole matter".

## What is different from a matter

| | Matter | Quick mode |
|---|---|---|
| Words Cloak is not sure of | asks about each one | hides them (lime edge) |
| Ordinary words it looked at ("Tenancy") | asks | leaves them, dotted line |
| Double check | run by a person, each finding decided | runs after every change, hides what it finds |
| Names it joined, short forms, groups to confirm | asks | accepted without asking |
| Sign-off | finish, double check, confirm, export | reading the page and pressing Copy or Save |
| Password | chosen by a person, with a recovery code | made by Cloak, kept by the computer |

Two guards are the same: a file that cannot be read in full is left out and
named, or held with its reason shown, and an evaluation copy gives out made-up
test documents only.

## What is kept

- One folder for each document in Cloak's data folder (`quick/`): the encrypted
  key (`matter.cloakkey`), its backup and a log of counts. Never the document,
  and never the cloaked text. The cached reading is deleted straight away.
- `quick/index.json`: the titles, dates and passwords of those keys, encrypted by
  the operating system's protected store (macOS Keychain, Windows DPAPI).
- There is no recovery code. If the computer or its login is lost, so is the key.
- Where there is no protected store (Linux without a keyring), nothing is kept.
  The key is deleted when the page is left, and Cloak says so first.
- Delete, on the "Paste it here" screen, deletes the key for good.

## What it can miss

The same things as a matter (see README), with no list of questions to catch
them. In particular: a name that is not on the lists and has no title or other
clue, and a name typed in lower case that is also an ordinary word ("ask rose").
It also leaves showing any words that are all in the English and Malay word
lists and are not names it knows, so a business or project called by ordinary
words can stay visible. Cloaked text on the clipboard, and what is pasted into an
AI, is outside Cloak.
