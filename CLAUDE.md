# Design system — the single source of design truth for the public sites and the dashboard

**This file bootstraps a separate repository**, `verdanttongues/design-system`. It is the design
for the design tokens three sites build from — the [marketing site](marketing-site.md), the
[documentation site](documentation-site.md) and the [dashboard](tenant-dashboard.md)
([A531](decisions.md)) — and that the [Sanity Studio](sanity-studio.md)
reads for its theme-colour choices: where design is made, how it enters the repository, what the
repository produces, and how the sites take it. Copy it into the new repository as `CLAUDE.md`,
and [`design-system.env.example`](design-system.env.example) beside it as `.env.example`
([A382](decisions.md)).

**Links in this file point into `core`'s `docs/`** and do not resolve in the design-system
repository.

**Claude Code setup ([A378](decisions.md)).** This file becomes the new repository's `CLAUDE.md` and
stays its master: edit it here and re-copy it byte-identical, never edit the copy
([A382](decisions.md)). Commit a `.claude/settings.json` holding `core`'s git deny list and the
`vt-shared` plugin entries ([local-setup.md](local-setup.md) → §9; [A379](decisions.md)) beside this
repository's own rules — here, a deny on `Read`, `Edit` and `Write` of `./.env`, so a session never
reads a developer's local values (§6). Launch Claude inside this repository; to follow a link into `core`, run
`claude --add-dir ../core`. Commit a `design-system.code-workspace` listing `.` first and `../core`
second.

**Decided 2026-11-13 ([A388](decisions.md)); the repository was created and scaffolded the same
day**. The Figma file exists, on the Starter plan, and the pipeline below is built, the import
included; the first design was imported and released on 2026-12-29 (§8). **The
repository's own decisions** — its token layout, mode selector and stack — are `DS<n>` rows in its
`docs/decisions.md`, never here.

## 0. What is already fixed

1. **This repository is the source of design truth.** Not Figma, not Sanity, not either site. A
   value both sites render — a colour, a type size, a spacing step, a shadow, a font file, an icon —
   is defined here once, in a reviewed change, and nowhere else.
2. **Design happens in Figma, and flows one way: Figma → this repository → the sites.** A decided
   design change in Figma becomes a pull request here. Figma is never written back to by this
   repository, and a value edited only in Figma is not shipped until it arrives here.
3. **Sanity holds no design** ([A386](decisions.md)). No stylesheet, script, font or icon field
   exists in the Studio. The Studio *reads* this repository's colour tokens so the theme-colour
   field can only name a brand colour ([A389](decisions.md)).
4. **Everything ships in each site's own bundle, same-origin.** `/register`, `/claim` and
   `/connected` load no third-party origin under their CSP ([marketing-site.md](marketing-site.md)
   → §6.1), so no font CDN, no remote stylesheet and no `url()` to another host — on any page, so the
   rule never needs a per-page exception.

## 1. The pipeline

```
Figma (Variables — colours, sizes, and typography and shadows as variable groups)
  ├─ A: built-in variable export, one zip per  ──┐
  │     collection, downloaded by hand           ├─► npm run import → tokens/*.tokens.json (DTCG) ─► PR, review
  └─ C: screenshots — findings only, never values┘                        │
     (B, the REST API, is out until a paid plan — A398)                   ▼
                                                     Style Dictionary build (CI)
                                                       ├─ dist/tokens.css      CSS custom properties
                                                       ├─ dist/tokens.json     flat values (Studio, tests)
                                                       ├─ fonts/, icons/       self-hosted assets
                                                       └─ style guide          generated documentation
                                                                  │
                         marketing-site · documentation-site · sanity-studio
                         install it as a git dependency pinned to a commit SHA
```

## 2. Importing from Figma — one source of values

| Source | What it gives | Role |
|---|---|---|
| **A — Figma's built-in variable export** | One zip per collection, named after it, holding one `<mode>.tokens.json` per mode: values, names, groups, aliases, descriptions, scopes | **The only source of values** ([A398](decisions.md)). Downloaded by hand and handed to the import unchanged |
| **B — Figma's REST API** | Text and effect styles, and which values the frames use | **Out until a paid plan** ([A398](decisions.md)). Typography and shadows are variables instead (below) |
| **C — Screenshots** | How the design looks: colours used, contrast in place | **Findings only, never values.** Sampled colours are approximate (compression, colour profiles) |

**What Figma's export actually contains, and the import's handling of each part, is the
repository's `docs/figma-export.md`** — observed from test exports, re-checked when Figma changes.

**Rules:**

1. **A value comes from A — never from C.**
2. **A disagreement is reported, never resolved.** An alias's copied value that differs from its
   target's, or two names that rename alike, goes in the import's report; a human fixes Figma.
3. **C produces findings**: a colour in the design that no token holds, a token no frame uses, a
   pair that fails contrast as rendered.
4. **The import normalises before it commits**: maps each collection to a tier, renames to this
   repository's naming, types each number and string from its scope, rounds, **rebuilds every alias
   into another collection from `com.figma.aliasData`** (by collection and name — Figma writes such
   an alias as a copied value), keeps descriptions, and strips every `com.figma.*` key. The
   committed `tokens/` files are DTCG and readable without Figma.
5. **Re-importing into Figma is not relied on.** Figma's DTCG import has reported failures; Figma
   is kept in step by a designer, not by a round trip.

**Two token tiers.** *Primitive* tokens are the palette and scales (`color.green.600`, `space.4`).
*Semantic* tokens name a use and alias a primitive (`color.text.default`, `color.surface.brand`).
Sites style with semantic tokens only, so a palette change is one alias edit.

**The Figma file's shape** ([A396](decisions.md) for the plan, [A398](decisions.md) for the
import). Figma's own naming is kept; the import renames:

| In Figma | Holds | Becomes |
|---|---|---|
| A **primitive** variable collection | The palette and scales as raw values: `Color/Green/600`, `Space/4` (number, scoped) | `tokens/primitive/` |
| A **semantic** variable collection | Uses, **each an alias of a primitive variable**, never a raw value, each with a description: `Color/Text/Default` | `tokens/semantic/` |
| Variable groups `Type/<name>/` and `Shadow/<name>/` | Typography as Font Family, Font Size, Font Weight, Line Height, Letter Spacing (DS7); shadows as Color, X, Y, Blur, Spread — each group combined into one token | `tokens/primitive/` |
| Variable group `Breakpoint/` in the primitive collection | The six breakpoints as numbers scoped Width/height: `XS` 375, `SM` 640, `MD` 768, `LG` 1024, `XL` 1280, `2XL` 1536 ([A531](decisions.md); §4) | `tokens/primitive/`, as `breakpoint.xs` … `breakpoint.2xl` |
| A **Contrast pairs** frame on the Semantic page | Each text-on-background pair a site renders, and its size (body, large, UI) | `tokens/contrast-pairs.json`, kept by hand: the export holds no frames |
| The **Icons** page | Favicon, app icons, logo marks as vector frames, each marked VT-made or licensed | `icons/` and `icons/licences.json` |

**Every variable has a specific scope** — the scope is how a bare number becomes a size, and
`ALL_SCOPES` is refused. Names may use Figma's capitals and spaces, but two that rename alike are
refused, and a rename in Figma renames the token. A semantic name says its use, never its colour
(`Surface/Default`, not `Surface/White`), so a later mode re-points aliases and renames nothing
([A396](decisions.md)). One file holds the design system.

## 3. What this repository produces

- **`dist/tokens.css`** — every token as a CSS custom property on `:root`, with each mode (e.g.
  dark) as a `[data-mode="<mode>"]` block of its overrides (DS3). Each site imports it into its own
  CSS, so it is bundled and hashed with the site. **Until GA there is no mode**: every site ships
  light only, and dark mode is a GA deliverable ([A396](decisions.md)), since the Starter plan has
  no variable modes.
- **`dist/tokens.json`** — flat name → value, for the Studio's theme-colour list and for tests; one
  `dist/tokens.<mode>.json` per mode. **`dist/` is committed** (§5.2).
- **`fonts/`** — self-hosted WOFF2 files and their `@font-face` rules, with each font's licence
  file beside it. **A font's licence must allow self-hosting and embedding in a website**, and is
  an item under [L20](decisions.md) (third-party licences) before the first font ships — for Mulish
  and DM Mono, met by the risk accepted on 2026-12-29 (§8).
- **`icons/`** — the favicon set, the app icons, the logo marks and the interface icons. **A site
  places an icon or logo as inline SVG in its HTML, never as an image** (DS11), so one file is coloured
  from the tokens in every state; the favicon and app icons are files. Sites copy them into their
  build output; they are never served from Sanity's CDN.
- **The style guide** — a static page generated from the tokens: colour swatches with the contrast
  of each declared text/background pair, the type scale, spacing, shadows, fonts and icons.
  **Internal**: built by CI as an artifact and locally on demand, never deployed to a public host.
  It is the design system's documentation, and it cannot drift from what ships because it is built
  from the same files.

## 4. How the sites and the Studio take it

- **A git dependency pinned to a commit SHA**, e.g.
  `"@verdanttongues/design-system": "github:verdanttongues/design-system#<sha>"` — the same rule as
  pinned actions ([A307](decisions.md)). `package.json` holds no comment, so the release tag is named in
  the message of the commit that sets the pin. The SHA is the commit's, from
  `git rev-parse "design-v<version>^{commit}"`, never the tag object's. A design change reaches a
  site only when that site bumps the SHA in a reviewed change.
- **Releases are tagged `design-v<major>.<minor>.<patch>`.** Removing or renaming a semantic token is
  a major release.
- **The marketing site, the docs site and the dashboard** import `dist/tokens.css` and the
  `@font-face` rules, inline the SVGs from `icons/` and copy its favicon and app icons ([A531](decisions.md) adds the dashboard). None defines a
  colour, size, font or breakpoint of its own outside its components' use of tokens.
- **Breakpoints reach a site as numbers held by a check** ([A531](decisions.md)), because a CSS
  custom property cannot appear in a media query:
  - **Each breakpoint is a minimum width.** A layout applies from its breakpoint up to, not
    including, the next: `SM` 640–767, `MD` 768–1023, `LG` 1024–1279, `XL` 1280–1535, `2XL` 1536 and
    above. **`XS` (375) is the design width, never a query** — the styles under no width query are
    `XS`'s, apply below 640 (narrower than 375 included), and 375 is the narrowest width designed
    and tested.
  - **A site writes them mobile-first, as a lower bound in `em` at 16 px, in range syntax**:
    `@media (width >= 40em)` `SM` · `48em` `MD` · `64em` `LG` · `80em` `XL` · `96em` `2XL`. Never an
    upper bound (`max-width`, `<`, `<=`), a `px` width, or a width between breakpoints. `em` follows
    a visitor's default text size; `px` would not.
  - **Each site's CI holds it**: it reads `dist/tokens.json` from the pinned design system and fails
    on any width condition in its built CSS's media queries that breaks the rule above. This
    repository's CI cannot see a site's CSS, so the check lives in each site.
  - **Script that needs a breakpoint** (`matchMedia`) imports it from `dist/tokens.json` at build,
    never as a literal.
  - **Changing a breakpoint** is a Figma change, a release here, and a SHA bump with its CSS edit in
    each site — the check fails a site until both land.
- **The Studio** imports `dist/tokens.json` to build the theme-colour list ([A389](decisions.md)).
  It ships nothing visual from here.

## 5. What its CI owes

Pin every workflow `uses:` to a commit SHA ([A307](decisions.md)).

1. **Valid DTCG.** Every file under `tokens/` parses, every alias resolves, no cycle.
2. **The build is reproducible.** **`dist/` is committed**, and CI rebuilds it and fails unless it
   matches byte for byte (`npm run check:dist`). Decided at scaffold (DS1): a git dependency pinned
   to a commit installs without building, and the CSS a change ships is in its diff.
3. **Contrast.** Every declared text/background pair meets **WCAG 2.2 AA** (4.5:1 body, 3:1 large
   text and UI), in every mode. A failing pair fails the build.
4. **No other origin.** Fail on any `@import`, `url()` or font source naming a host. Fonts and icons
   are files in this repository.
5. **Licences present.** Every font file has its licence file; every icon is VT-made or licensed.
6. **The style guide builds** and is uploaded as an artifact.

## 6. Secrets

- **None is held** ([A398](decisions.md)). The import reads downloaded export files, so no Figma
  token exists; CI builds from the committed tokens and needs no Figma access. If source B returns
  with a paid plan, its **read-only** token returns with it: the developer's uncommitted `.env`
  only, **never in CI, never committed, never in a session that writes it into a file.**
- Tokens, fonts and icons are published in both sites' bundles.

## 7. Legal

Figma holds VT's own design work and VT staff accounts — the same shape as Sanity
([L32](decisions.md)): no customer or data-subject data. **Never put customer material, analysis
output or a real person's image into the Figma file**; that would reopen the question for Figma as
L32's events reopen it for Sanity. Font licences are [L20](decisions.md)'s.

## 8. Status and open items

- **The Figma file exists** and holds the first design, the marketing site's `mono` theme, light only
  (DS9). Its export was imported on 2026-12-29.
- **The Figma plan is Starter** (recorded 2026-11-17, [A396](decisions.md)): no variable modes,
  one team, one folder, three files. The seat type is not recorded. **Starter exports variables**
  (confirmed 2026-11-18, [A398](decisions.md)); the REST API is not used.
- **The typefaces are Mulish and DM Mono**, both under the SIL Open Font License 1.1; the interface
  icons are drawn from Hugeicons' free set, MIT; the logo is VT's own (DS10). **They ship on the
  public sites before counsel answers [L20](decisions.md): the Researcher accepted the risk on
  2026-12-29.** Each site publishes a third-party licences page with their notices; the dashboard still
  waits for L20 ([open-source-licences](legal/open-source-licences.md), question 11).
- **The repository is scaffolded** (2026-11-13) and **the import (§2) is written** (2026-12-29),
  except for `Shadow/` groups, which it refuses until an export shows their shape. The first tokens,
  fonts and icons are in. **The first release is `design-v0.1.0`** (2026-12-29), commit
  `8d5bc21922ddfa4b63441d8dc642e76a9493086e`. **The favicon set and the app icons come in a later
  release.** The documentation site is not scaffolded.

## Commands

Verified 2026-12-29.

```sh
npm run build        # every check, then Style Dictionary → dist/ (commit what it writes)
npm test             # DTCG validity, contrast, no other origin, licences, and the build's own tests
npm run check:dist   # fails unless the committed dist/ equals a fresh build — CI runs it
npm run styleguide   # the generated style guide → build/styleguide/index.html
npm run import -- <folder of export zips>
                     # A → tokens/, plus build/import-report.md; one refusal and nothing is written
```
