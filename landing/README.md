# Cloak landing page

A static site: plain HTML, CSS and one small JS file. No build step, no framework, no third-party requests (fonts are bundled in `assets/fonts/`, each with its OFL licence).

```
index.html   styles.css   main.js   privacy.html   terms.html
_headers     (security headers + CSP, for Netlify and Cloudflare Pages)
assets/      logo.svg  favicon.svg  og-image.png  fonts/
preview/     screenshots from the last visual check
```

## Things the owner must fill in

1. **Contact email: ONE constant.** Open `main.js` and set `CONTACT_EMAIL` at the top (currently `hello@YOUR-DOMAIN`). Every "Request a pilot" button and the address shown in the pilot section are filled from it. (Without JavaScript the buttons jump to the pilot section instead of opening an email.)
2. **Domain in the share image tag.** In `index.html`, replace `https://YOUR-DOMAIN/assets/og-image.png` in the `og:image` meta tag with the real address.
3. **Privacy and terms** are DRAFT stubs, marked "DRAFT: for review by an advocate". Have an advocate review and complete them (including governing law), then remove the draft flag.
4. **Announcement bar** ("Pilot places open") is the `<div class="announce">` block at the top of `index.html`. Delete it to remove it. Keep it true: no prices, discounts or countdowns.
5. Pricing is deliberately not stated on the page.

## Publish

The folder to publish is `landing/` itself.

**Netlify**: drag the `landing` folder onto app.netlify.com/drop, or connect the repo with base directory `landing`, build command empty, publish directory `landing`. `_headers` is applied automatically. Domain: Site configuration, Domain management, Add a domain, then add the DNS records Netlify shows (a CNAME for `www`, and ALIAS/A record or Netlify DNS for the apex).

**Cloudflare Pages**: Workers & Pages, Create, Pages, connect the repo, build command empty, output directory `landing`. `_headers` is applied automatically. Domain: Custom domains, Set up a domain; if the domain is on Cloudflare DNS the records are added for you.

**GitHub Pages**: publish the contents of `landing/` (for example copy them to a `gh-pages` branch, or use a Pages workflow that uploads `landing/`). Settings, Pages, then Custom domain, and add a CNAME record at your DNS provider pointing to `<user>.github.io`. GitHub Pages cannot send custom headers, so `_headers` is ignored there; the site still works, but you lose the CSP and other headers. Prefer Netlify or Cloudflare Pages if you can.

After pointing the domain, check that HTTPS is on, then open the page and confirm `main.js` set the email (the pilot section should show your real address).

## Security notes

`_headers` sets `Content-Security-Policy: default-src 'self'` (plus `frame-ancestors 'none'`, `connect-src 'none'`, `form-action 'none'`) and other headers. The page therefore uses no inline scripts or styles: keep it that way (no `style="..."` attributes, no `<script>` blocks). Nothing loads from another origin.

## Editing the demo

The tabbed demo in `index.html` is plain markup: each step is a `.step`, each slide an `<li class="slide">`. Tags are written as `<span class="tag"><span class="br">{{</span>PERSON_1<span class="br">}}</span></span>`. All names, numbers and companies on the page are made up.
