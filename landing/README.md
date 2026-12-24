# Cloak landing page

A static site: plain HTML, CSS and three small JS files. No build step, no framework, no third-party requests. Fonts are bundled in `assets/fonts/`, each with its OFL licence.

**The look:** flat forest green (#0E2A1C), black (#0A0A0A), off-white (#F2F2EE) and one electric lime (#D4FF3A) used only for cursor states, the active redaction, the opened sliver of the hero bar and the focus ring. Familjen Grotesk (bold, tight) for all type, IBM Plex Mono for tags. The black redaction bar is the signature.

1. **The opening.** "Justice is blind. / AI should be too." set huge on the left; a grainy close-up of a marble face in a hard-edged block on the right, bleeding off the edge. A black bar, tilted to her eye line, covers her eyes and runs off both edges of the screen, carrying `{{PERSON_1}}`. Where the cursor (or a finger) touches the bar it opens a sliver with lime edges and closes again. The bar sits in the photo's own coordinate box (eye line measured in the crop: `--eye-x`, `--eye-y`, `--eye-band`, `--eye-tilt` in `styles.css`), so it stays on her eyes at every size.
   **She comes apart** (`apart.js`). The hero holds for about one screen of scrolling while the photo turns into several thousand characters taken from the letter below, and the headline becomes "Now you see it." then "Now you don't." The characters drift, then each flies to its own place in the letter, and the bar over her eyes straightens and lands as the bar you drag. Skipped with reduced motion, without JavaScript, or if anything in it fails (`no-apart` on `<html>`).
2. **The letter.** "Redact a letter of demand." Drag the black bar down a made-up letter (or press "Redact all", tap a detail, or use the arrow keys on the focused bar). Each detail flashes lime, then becomes a black tag. "Reset" puts them back. Exactly 24 details; the counter and the Cloak message in section 3 both say 24.
3. **With Claude, labelled "In testing".** Three lines: Lawyer, Cloak ("24 sensitive details detected. Review before sharing."), Claude's tagged draft. "Restore identities" opens the local version with the real details. Claude is named in plain text only; no Anthropic logo.
4. **Privacy.** "Some things are better left unseen." with a bar behind "unseen.", then the four points, each with its key phrase on a black bar, and "Cloak cannot promise to find every detail. A person checks before anything is shared."
5. **The close.** Black: "Your client's name is none of AI's business." and "Request pilot access".

```
index.html     the page                     404.html      "This page has been redacted." (absolute paths)
styles.css     all styling                  privacy.html  terms.html   DRAFT, for review by an advocate
boot.js        runs first: js class, reduced motion, loading screen once per session
main.js        contact email, header, opening, bar sliver, cursor, letter demo, restore, reveals
apart.js       the photo that breaks into the letter: one canvas, drawn only while something moves
noscript.css   loaded only without JavaScript: every end state, no controls that need a script
_headers       security headers + CSP, for Netlify and Cloudflare Pages
assets/img/    face-{800,1300,1900}.{avif,webp,jpg} (home), face-alt-{800,1400}.* (404 only)
assets/        logo.svg (the CL[bar]AK wordmark, dark), favicon.svg, og-image.jpg
assets/fonts/  Familjen Grotesk (variable 400 to 700), IBM Plex Mono 400 and 500
preview/       screenshots from the last visual check, and wordmark-variants.jpg
```

**Images:** made from `face-closeup.png` (crop x 140 to 960 of 1280) and `face-closeup-alt.png` (crop x 150 to 900): contrast raised, shadows toned into the green, fresh film grain added at each output size. The source PNGs are not used by the site and are not committed; leave them out of an upload.

**Wordmark:** the word CLOAK in Familjen Grotesk Bold outlines, with the O replaced by a solid black bar. Three variants are in `preview/wordmark-variants.jpg`; A was chosen because it stays readable, works on green and on white, and the bar redacts a letter of the name itself. On hover the bar stretches over the whole word, then returns. The favicon is the C and the bar, black on off-white, which still reads at 16px.

## Things the owner must fill in

1. **Contact email: ONE constant.** In `main.js`, set `CONTACT_EMAIL` at the top (now `support@lawgistics.my`; the links in `index.html` carry the same address for visitors without JavaScript, so change both). Every "Request pilot access" link and the address on the closing screen are filled from it. The buttons open a small panel (Gmail, Outlook, mail app, or copy the address), because a plain `mailto:` link does nothing on a computer with no mail app. The panel collects nothing. Without JavaScript the links are plain `mailto:` links.
2. **Domain in the share image tag.** In `index.html`, change `https://cloak-by-lawgistics.netlify.app/assets/og-image.jpg` to the real domain once it is connected, in the `og:image` meta tag.
3. **Privacy and terms** are DRAFT, flagged "Draft, for review by an advocate". Have an advocate review and complete them (including governing law), then remove the flag and the note.
4. **The connector for Claude is built but not released.** Keep the "In testing" label until it has passed the owner's test and shipped. The terms page says the same.

## Keeping it true

No price, no detection percentage, never "compliant", "certified" or "guaranteed", nothing saying Cloak satisfies the Bar's guidance or the PDPA. Only made-up names (Tan Ah Kow, Nurul Huda binti Rahmat, Gudang Lima Sdn Bhd, the firm Contoh, Rekaan & Rakan); the NRIC 690230 is deliberately impossible (30 February). If you change the letter, keep the number of `.pii` spans equal to the 24 in the counter, the slider text and the Cloak message. Before publishing, run this and fix any hit that is not a negation, and check there are no em dashes:

```
grep -rniE "99 ?%|guarantee|certified|compliant|seamless|everything you need" landing/*.html landing/*.js
```

## Engineering notes

- **CSP** (`_headers`): `default-src 'self'`, no inline scripts or styles. Runtime values are set with `element.style.setProperty` (CSSOM), which the CSP allows; never add `style="..."` or `<script>` blocks.
- **Motion** is CSS transitions plus two requestAnimationFrame loops (the bar sliver, and the characters in `apart.js`), which stop when they settle. The bar's slide-in uses a registered custom property (`@property --in`); browsers without it show the bar in place.
- **Reduced motion:** no animation anywhere; the bar is on her eyes with its tag, every section shows its end state, and the demo and restore still work.
- **Accessibility:** real headings and text; the photo and bar are `aria-hidden` with a text description; the letter's bar is a keyboard slider (arrows, Page Up/Down, Home/End) with a spoken count; the restore button has `aria-expanded`. Contrast (WCAG): off-white on green 13.7:1, lime on green 13.3:1, secondary text on green 8.0:1, secondary text on off-white 8.5:1. Hover effects apply only on devices that hover.
- **Loading screen** ("Protecting identities", a bar sweeps over it) shows only on the first visit in a browser session, only until the photo is decoded, and for at most about 1.5s (a CSS fallback hides it at 2s even if the script fails).
- **Weight:** about 50 KB of fonts, 33 to 87 KB for the hero photo in AVIF depending on screen size, about 36 KB of CSS and JS.

## Publish

The folder to publish is `landing/` itself. **Netlify:** drag the folder onto app.netlify.com/drop, or connect the repo with base directory `landing`, no build command, publish directory `landing`. `_headers` and `404.html` are applied automatically. **Cloudflare Pages:** output directory `landing`; `_headers` and `404.html` work the same. GitHub Pages ignores `_headers`, so prefer the other two.

## Visual check

`preview/` holds key states at 1440x900, 820x1180 and 390x844 (loading, opening, the bar opened by cursor and by tap, the letter dragged and fully redacted, Claude before and after restore, privacy, the close, 404, reduced motion) plus the wordmark sheet. Taken with Playwright against a local server sending the real `_headers`: no console errors, no CSP violations, no other-origin requests, no horizontal scroll; also checked at 2560x1440 and 1280x720.
