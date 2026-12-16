# Cloak landing page: "The Art of Disappearing"

A static site: plain HTML, CSS and three small JS files. No build step, no framework, no third-party requests. Fonts are bundled in `assets/fonts/`, each with its OFL licence.

**The idea:** the whole site is an experience of being redacted. The black redaction bar is the signature mark. Racing green, antique ivory, a little champagne gold, classical marble with modern interventions, film grain and a fine halftone.

1. **The opening.** Lady Justice in marble on racing green, eyes open. A black bar slides across her eyes as "Justice is blind. / Your AI should be too." rises, then the bar types `{{PERSON_1}}`. The statue follows the cursor; the bar is inside the same box as the image, positioned in percentages of it, so it stays on her eyes at every size and tilt.
2. **The letter.** On scroll the statue, drawn in thousands of characters from a made-up letter of demand, comes apart and each character flies to its place in the letter (one canvas, `dissolve.js`). "Now you see it. / Now you don't." Visitors drag a black bar down the letter (or press "Redact all", tap a detail, or use the arrow keys on the focused bar); each detail becomes a black bar with its tag. "Reset" puts them back. The letter has exactly 24 details; the counter and the chat in section 3 both say 24.
3. **The planned connector (labelled "Planned connector / Coming soon").** An illustrated exchange: Lawyer, Cloak ("24 sensitive details detected. Review before sharing."), Claude's tagged draft, then "[ Restore identities ]" fills the real details into a separate preview labelled "On your computer". Claude is named in plain text only; no Anthropic logo.
4. **Privacy.** A marble head that turns as you scroll (a perspective rotation of a flat image with a moving light), crossfading to the blindfolded version, with redacted paper slips drifting at different depths. Four plain lines, then the honest small print.
5. **The close.** Black, ivory type: "Your client's name is / none of AI's business." and "[ Request pilot access ]".

```
index.html     the page                      404.html      "This page has been redacted." (absolute paths)
styles.css     all styling                   privacy.html  terms.html   DRAFT, for review by an advocate
boot.js        runs first: js class, reduced motion, loading screen once per session
main.js        contact email, header, hero, cursor, redaction demo, chat, head, closing
dissolve.js    the canvas statue-to-letter dissolve
noscript.css   loaded only without JavaScript: every end state, no controls that need a script
_headers       security headers + CSP, for Netlify and Cloudflare Pages
assets/img/    hero-*.{avif,webp,jpg} (960/1440/1920), head-open-*, head-veiled-* (600/960), hero-map.png
assets/fonts/  Cormorant Garamond (variable, roman + italic), Instrument Sans, IBM Plex Mono
preview/       screenshots from the last visual check
```

Images: the source PNGs (1280x720) were toned onto the page greens (shadows fall into green) and exported as AVIF, WebP and JPEG; the blindfolded head was cut out of its grey background first. `hero-map.png` is a 320x180 brightness map the dissolve samples. The source PNGs are not part of the site and are not committed.

## Things the owner must fill in

1. **Contact email: ONE constant.** In `main.js`, set `CONTACT_EMAIL` at the top (now `hello@YOUR-DOMAIN`). Every "Request pilot access" link and the address shown on the closing screen are filled from it. Without JavaScript the links jump to the closing screen.
2. **Domain in the share image tag.** In `index.html`, replace `https://YOUR-DOMAIN/assets/og-image.jpg` in the `og:image` meta tag.
3. **Privacy and terms** are DRAFT, flagged "Draft, for review by an advocate". Have an advocate review and complete them (including governing law), then remove the flag and the note.
4. **The connector for Claude is planned, not built.** Keep the "Planned connector / Coming soon" label until it ships. The terms page says the same.

## Keeping it true

No price, no detection percentage, never "compliant", "certified" or "guaranteed", nothing saying Cloak satisfies the Bar's guidance or the PDPA. Only made-up names (Tan Ah Kow, Nurul Huda binti Rahmat, Gudang Lima Sdn Bhd, the firm Contoh, Rekaan & Rakan); the NRIC 690230 is deliberately impossible (30 February). If you change the letter, keep the number of `.pii` spans equal to the 24 in the counter, the slider text and the Cloak message (with its breakdown: 5 people, 4 company names, 3 amounts, 3 addresses, 2 NRIC numbers, 7 other). Before publishing, run this and fix any hit that is not a negation, and check there are no em dashes:

```
grep -rniE "99 ?%|guarantee|certified|compliant|seamless|everything you need" landing/*.html landing/*.js
```

## Engineering notes

- **CSP** (`_headers`): `default-src 'self'`, no inline scripts or styles. Dynamic values are set with `element.style.setProperty` (CSSOM), which the CSP allows; never add `style="..."` or `<script>` blocks. The grain and paper textures are SVG `data:` images in `styles.css` (`img-src 'self' data:`).
- **Motion** runs on `requestAnimationFrame` only while its section is on screen, and stops when it settles. The dissolve is one canvas, devicePixelRatio aware (capped at 2), with about 5,200 statue cells on wide screens, 3,000 on tablets, 1,700 on phones, and 30% fewer on machines with 4 cores or fewer.
- **Reduced motion:** no animation; the bar is on her eyes with its tag, the statue is a still drawing in characters, the letter is readable at once, the chat is complete (restore still works), the head is still.
- **Accessibility:** real headings and text throughout; the canvas, statue and slips are `aria-hidden` with a text equivalent; the redaction bar is a keyboard slider (arrows, Page Up/Down, Home/End) with a spoken count; the restore button has `aria-pressed` and a polite live result. Contrast meets AA.
- **The loading screen** ("Protecting identities...") shows only on the first visit in a browser session, only until the statue is decoded, and for at most about 1.5s (a CSS fallback hides it at 1.8s even if the script fails).

## Publish

The folder to publish is `landing/` itself. **Netlify:** drag the folder onto app.netlify.com/drop, or connect the repo with base directory `landing`, no build command, publish directory `landing`. `_headers` and `404.html` are applied automatically. **Cloudflare Pages:** output directory `landing`; `_headers` and `404.html` work the same. GitHub Pages ignores `_headers`, so prefer the other two.

## Visual check

`preview/` holds the last screenshots: 1440x900 (desktop), 820x1180 (tablet) and 390x844 (phone) of every section and the key states (loading screen, eyes open, bar across, tag typed, statue in characters, mid-dissolve, the letter, dragged redaction, all redacted, chat before and after restore, the turning head, the closing screen, 404, privacy, terms), plus reduced motion. Taken with Playwright against a local server sending the real `_headers` CSP: no console errors, no CSP violations, no other-origin requests, no horizontal scroll.
