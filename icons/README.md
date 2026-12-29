# icons/

The favicon set, the app icons and the logo marks (CLAUDE.md → §3). Sites copy them into their
build output; they are never served from Sanity's CDN.

- **Every file here is listed in `licences.json`**, keyed by its path under `icons/`:
  `{ "source": "vt" }` for VT-made, or `{ "source": "licensed", "licence": "<path under icons/>" }`.
  An unlisted file, a listed file that is missing, or a missing licence fails `npm test`.
- **An SVG is self-contained**: no `<script>`, and no `href` or `url()` other than to a fragment
  (`#id`) in the same file.

## Using an icon in a site (DS11)

**An icon or logo is inline SVG: the `<svg>` element itself in the page's HTML**, inserted when the
site builds. Never an `<img>`, a CSS `background-image` or an icon font, because CSS cannot recolour
those on hover, press or focus. The favicon and app icons are the exception: browsers load them as
files.

Every icon but the logo starts with two `<rect>`s, the circle and then its outline, and `npm test`
holds that. A site colours them with tokens, which override the colours in the file:

```css
.nav-item .icon rect:nth-of-type(1)        { fill: var(--color-surface-nav-icon-default); }
.nav-item:hover .icon rect:nth-of-type(1)  { fill: var(--color-surface-nav-icon-hover); }
.nav-item:active .icon rect:nth-of-type(1) { fill: var(--color-surface-nav-icon-press); }
.nav-item .icon rect:nth-of-type(2)        { stroke: var(--color-border-nav-default); }
```

| Icon | Used for | Circle tokens |
|---|---|---|
| `about`, `blog`, `connect` | Main menu rows | `--color-surface-nav-icon-*` |
| `contact` | Header contact button | `--color-surface-nav-icon-*` |
| `terms`, `privacy` | Secondary menu rows | `--color-surface-nav-icon-secondary-*` |
| `menu-toggle_state-closed`, `-open` | Menu button | `--color-surface-nav-toggle-closed-*`, `-open-*`; its lines (`path`) take `stroke: var(--color-text-nav-label-*)` |
| `logo-XS-default`, `-hover` | Header logo | None: put both in the page and show one |

- **Accessibility.** An icon beside text is decoration: `aria-hidden="true"` on the `<svg>`. A control
  with only an icon (menu button, contact, logo) carries its name on the button or link, as
  `aria-label`.
- **Colour in CSS, never a `style` attribute**, which a strict content security policy blocks.
