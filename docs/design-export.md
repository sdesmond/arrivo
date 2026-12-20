# Design export

`design/tokens.json` is Arrivo's design tokens in a form React Native can read. The web keeps its tokens in CSS (`var()`, `oklch()`, `hsl()`, `color-mix()`, `rem`, `calc()`), TS constants and Tailwind variables, which the mobile app cannot parse. The export resolves them all:

- Colours are sRGB `#RRGGBBAA`. Translucent colours keep their alpha; they are not pre-composited.
- Lengths are px numbers. `rem` counts 16 px, so `--radius` is 10.
- Text sizes are unscaled base px (`fs-13-5` is 13.5). The app multiplies by `text.scales` once.
- CSS names are kept as keys (`fg-3`, `shadow-1`, `fs-14`), without the `--`. Tailwind cover colours under `covers.colors` keep it (`--color-indigo-400`), because a stored `graphic:` string names them that way.

Sections: `colors` (`light`, `dark`, `categories`), `text`, `radius`, `shadows`, `status`, `covers`, `fonts`, `contrast`. `design/tokens.schema.json` describes the shape, and `formatVersion` is a constant in it.

`design/fonts/` holds static TTFs named `<Family>-<Weight>.ttf` (Manrope, DMSans, JetBrainsMono; Regular, Medium, Semibold, Bold, Extrabold, matching `FontWeightScale`) and each family's `OFL-<Family>.txt` licence.

## Regenerate

After changing a token in `src/app/globals.css`, a cover colour or pattern, a trip tint, a chart colour, the text scale or the contrast pair list:

```sh
npm run design:export
```

Commit `design/tokens.json`. Never edit it by hand. `src/lib/design-export.test.ts` rebuilds the export from the live sources and fails, naming the differing key, when the committed file is behind.

Fonts change rarely (a new weight in `FontWeightScale`, a new family). Rebuild them with:

```sh
npm run design:fonts
```

This needs [uv](https://docs.astral.sh/uv/) and network access. It instances static TTFs from the full-charset variable fonts in `google/fonts` at a pinned commit (DM Sans `opsz` fixed at 14). The test never fetches anything; it only checks that every family and weight file exists and is a TrueType file.

## Changing the shape

Bump `DESIGN_EXPORT_FORMAT_VERSION` in `src/lib/design-export.ts` and the `formatVersion` const in the schema whenever a section or key is added, removed or renamed. A new token inside an existing map is not a shape change.

## How arrivo-mobile uses it

arrivo-mobile never imports Arrivo source. It copies `design/` from a tagged Arrivo release and checks `formatVersion` before reading it.
