/**
 * Icon size constants — base px values for Lucide icon `size` props.
 * Keep in sync with the corresponding --fs-* CSS custom properties in globals.css.
 */
export const IconSize = {
  /** Event chip time/mono metadata icon — matches --fs-chip-meta */
  chipMeta: 11,
  /** Place-row action-bar chip icons — matches --fs-action-chip */
  actionChip: 12,
  /** Day card header stops-count icon — matches --fs-card-sub */
  cardSub: 13,
  /** Itinerary-row trailing action icons (drag handle, delete) — kept equal so they share a midline */
  rowAction: 18,
  /** Sidebar nav item icon */
  navItem: 18,
} as const;

/**
 * Text size scale — base px values. Each has a `--fs-<px>` token in globals.css
 * (`.` becomes `-`: 10.5 -> `--fs-10-5`) that already includes `--font-scale`.
 */
export const TextSizeScale = [
  9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 15, 16, 18, 20, 22, 26, 28, 32, 36, 52,
] as const;

/**
 * Font weight scale: name to numeric weight. Each has a `--fw-<name>` token in globals.css.
 * Use `"var(--fw-<name>)"` for inline `fontWeight`; a new weight is a deliberate addition here.
 */
export const FontWeightScale = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  extrabold: 800,
} as const;
