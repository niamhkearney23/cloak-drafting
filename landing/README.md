# Cloak landing page

A static site: plain HTML, CSS and one small JS file. No build step, no framework, no third-party requests (fonts are bundled in `assets/fonts/`, each with its OFL licence).

**The idea:** the page is a legal letter being cloaked, photographed on a dark desk. The hero is a deep navy field with a made-up Malaysian letter of demand on a white A4 sheet (from a clearly fictional firm, *Contoh, Rekaan & Rakan*: "Example, Invented & Partners"); on load the sheet settles in and a black bar sweeps over each client detail, leaving its tag (`{{PERSON_1}}`, `{{NRIC_1}}` and so on). "How it works" is one sheet with a three-position switch (As written / What the AI sees / Restored): the bars slide in and out and the restored details appear in blue. It plays through once when it comes into view, then the reader drives it. Six short numbered clauses follow, with the red double margin rule, then "Execution" (the call to action and the stamp) on the navy field again.

Colours: white paper, deep navy ink and fields, one red (stamp, margin rule), one blue (restored values). Dark theme: the navy fields stay, the page goes near-black, and the sheets become a soft off-white.

```
index.html     the page            styles.css   all styling (light and dark)
main.js        contact email, header, the sweep, the switch, the review rows
noscript.css   loaded only without JavaScript: letter shown cloaked, sheet shows the AI's copy
privacy.html   terms.html          DRAFT stubs, same style
_headers       security headers + CSP, for Netlify and Cloudflare Pages
assets/        logo.svg  favicon.svg  og-image.png (a 1200x630 shot of the hero)  fonts/
preview/       screenshots (JPEG) from the last visual check
```

Fonts: Newsreader (variable weight and optical size, roman and italic) for all text, Instrument Sans for small labels and buttons, IBM Plex Mono only inside tags. The Newsreader files are the "standard" (wght + opsz) build from `@fontsource-variable/newsreader` 5.3.1, latin subset, OFL.

## Things the owner must fill in

1. **Contact email: ONE constant.** Open `main.js` and set `CONTACT_EMAIL` at the top (currently `hello@YOUR-DOMAIN`). Every "Request a pilot" link and the address shown under the signature block are filled from it. (Without JavaScript the links jump to the Execution section instead of opening an email.)
2. **Domain in the share image tag.** In `index.html`, replace `https://YOUR-DOMAIN/assets/og-image.png` in the `og:image` meta tag with the real address.
3. **Privacy and terms** are DRAFT stubs, flagged "Draft, for review by an advocate". Have an advocate review and complete them (including governing law), then remove the flag (`<aside class="note">` near the top of each).
4. **"Pilot places open"** appears in the Execution text ("with places open") and as the rubber stamp (the `<svg class="stamp">` in `index.html`). Delete both when it stops being true. Keep it true: no prices, discounts or countdowns.
5. Pricing is deliberately not stated on the page.

## Keeping it true

Every claim is taken from `local/README.md` and `sales/security-and-data-protection.md`. If the product changes, change the page. In particular: no detection percentages; never say compliant, certified or guaranteed; do not say Cloak makes AI use fit the Bar's guidance or the PDPA; only made-up names (the letter's NRIC is deliberately impossible: 690230 is the 30th of February). Before publishing, run:

```
grep -rniE "99 ?%|guarantee|certified|compliant|everything you need" landing/*.html
```

and fix any hit that is not a negation.

## Editing the page

- **The letter** (hero) is plain markup in `<figure class="stage" id="letter">`. A detail to be cloaked is `<span class="rd" data-tag="PERSON_1">Tan Ah Kow</span>`; the bar and tag are drawn by CSS from `data-tag`, and `main.js` sweeps them in document order. Each line of a multi-line detail gets its own bar: the first carries the tag, the rest are `class="rd rd-cont" data-tag=""` (a bar with no tag). If you change the letter, also change its screen-reader description (`#fig1-desc`). The sheet keeps A4 proportions on wide screens and scales its type with its width; on phones it is a crop of the top half.
- **The switch sheet** (`#tsheet`) holds each detail once: `<span class="x" data-tag="PERSON_1" data-i="1">Tan Ah Kow</span>`. `data-state` 0, 1 or 2 shows it as written, barred with its tag, or restored in blue; `data-i` staggers the bars. The `li.added` paragraph (written by the AI) keeps its space and is drawn in only in state 2. The three spoken descriptions are in `main.js` (`words`).
- **Clauses** are `<section class="clause">` with `<p class="no">` (the margin number), `<div class="ct">` (heading and at most two sentences) and `<div class="cv">` (the one visual). Add `wide` to put the visual under the text, full width.
- **Footnotes** in clause 5 are ordinary links (`#fn1` and back to `#fr1`).

## Publish

The folder to publish is `landing/` itself.

**Netlify**: drag the `landing` folder onto app.netlify.com/drop, or connect the repo with base directory `landing`, build command empty, publish directory `landing`. `_headers` is applied automatically. Domain: Site configuration, Domain management, Add a domain, then add the DNS records Netlify shows (a CNAME for `www`, and ALIAS/A record or Netlify DNS for the apex).

**Cloudflare Pages**: Workers & Pages, Create, Pages, connect the repo, build command empty, output directory `landing`. `_headers` is applied automatically. Domain: Custom domains, Set up a domain; if the domain is on Cloudflare DNS the records are added for you.

**GitHub Pages**: publish the contents of `landing/` (for example copy them to a `gh-pages` branch, or use a Pages workflow that uploads `landing/`). Settings, Pages, then Custom domain, and add a CNAME record at your DNS provider pointing to `<user>.github.io`. GitHub Pages cannot send custom headers, so `_headers` is ignored there; the site still works, but you lose the CSP and other headers. Prefer Netlify or Cloudflare Pages if you can.

After pointing the domain, check that HTTPS is on, then open the page and confirm `main.js` set the email (the Execution section should show your real address).

## Security and accessibility notes

`_headers` sets `Content-Security-Policy: default-src 'self'` (plus `frame-ancestors 'none'`, `connect-src 'none'`, `form-action 'none'`) and other headers. The page therefore uses no inline scripts or styles: keep it that way (no `style="..."` attributes, no `<script>` blocks). Nothing loads from another origin; the fibre and grain textures are SVG `data:` images in `styles.css`, allowed by `img-src 'self' data:`.

- `prefers-reduced-motion`: no animation at all. The letter appears already cloaked and the switch sheet does not play by itself.
- Without JavaScript: the letter is shown cloaked (`noscript.css`), the switch is hidden and the sheet shows what the AI sees, with the three notes beside it; the header scrolls away with the page.
- The animated letter and the switch sheet are hidden from screen readers (`aria-hidden`) and replaced by a written description; the switch is three buttons with `aria-pressed`, and after the first press a polite live region says in words what the sheet now shows, so the real and tagged text are never read out mixed together.
- Text colours meet WCAG AA in both themes.

## Visual check

`preview/` holds the last set of screenshots: 1440x900 (at 2x), 820x1180 and 390x844 (at 2x), light and dark: the hero mid-sweep and after, each of the three switch states, each clause, the review rows after pressing, the Execution section, the full page, privacy and terms; plus the sweep replaying when the letter is scrolled back to, reduced motion and no JavaScript. They were taken with Playwright against a local server sending the real `_headers` CSP, with no console errors, no CSP violations, no other-origin requests and no horizontal scroll at any size. Full page height at 1440 wide: about 5,200px.
