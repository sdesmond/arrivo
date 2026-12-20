import { ContrastRole, type ContrastPair } from "./contrast";

const { Text, Ui } = ContrastRole;

/**
 * Every foreground/background token pair the apps must keep legible, in light and dark.
 * Source: arrivo-mobile DESIGN.md "Contrast" table, plus the pairs for tokens added with it.
 * Checked by `contrast.test.ts`; the design export imports this list.
 */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  { fg: "fg", bg: "bg", role: Text, where: "titles, body" },
  { fg: "fg", bg: "surface", role: Text, where: "titles, body on cards" },
  { fg: "fg-2", bg: "bg", role: Text, where: "secondary values" },
  { fg: "fg-2", bg: "surface-2", role: Text, where: "Not on phone badge, muted badges" },
  { fg: "fg-3", bg: "bg", role: Text, where: "meta, sync marker, notes" },
  { fg: "fg-3", bg: "surface", role: Text, where: "inactive tab labels, form hints, profile values" },
  { fg: "fg-3", bg: "surface-2", role: Text, where: "sheet list rows on a muted fill" },
  { fg: "fg-3", bg: "accent-soft", role: Text, where: "stop count in today's day-card header" },
  { fg: "fg-4", bg: "bg", role: Text, where: "section labels, placeholders" },
  { fg: "fg-4", bg: "surface", role: Ui, where: "doc row download icon" },
  { fg: "muted-foreground", bg: "muted", role: Text, where: "shadcn muted text on muted fills" },
  { fg: "muted-foreground", bg: "bg", role: Text, where: "shadcn muted text on the page" },
  { fg: "primary-foreground", bg: "primary", role: Text, where: "shadcn default button" },
  { fg: "accent-brand", bg: "bg", role: Text, where: "link buttons, active segment" },
  { fg: "accent-brand", bg: "surface", role: Text, where: "active tab label" },
  { fg: "accent-fg", bg: "accent-brand", role: Text, where: "primary button" },
  { fg: "fg-on-accent", bg: "accent-brand", role: Text, where: "auth submit button, recovery codes button" },
  { fg: "accent-ink", bg: "accent-soft", role: Text, where: "countdown badge" },
  { fg: "warning-ink", bg: "warning-soft", role: Text, where: "files-missing badge, warning banner" },
  { fg: "warning", bg: "surface", role: Ui, where: "paused sync indicator" },
  { fg: "bg", bg: "warning", role: Text, where: "sync count badge numeral" },
  { fg: "danger-ink", bg: "danger-soft", role: Text, where: "danger banner, refusal reason" },
  { fg: "danger", bg: "bg", role: Text, where: "Not saved marker, Sign out row" },
  { fg: "danger", bg: "surface", role: Text, where: "form error line inside the auth card" },
  { fg: "danger-fg", bg: "danger", role: Text, where: "text on a danger fill" },
  { fg: "badge-success-fg", bg: "badge-success-bg", role: Text, where: "All on phone badge" },
  {
    fg: "cover-text",
    bg: "cover-light",
    layers: ["cover-scrim-top-color"],
    role: Text,
    where: "crumb and status text over the lightest cover, under the top scrim",
  },
  { fg: "accent-brand", bg: "bg", role: Ui, where: "active segment and tab-strip underline" },
  { fg: "accent-brand", bg: "surface", role: Ui, where: "active tab underline on a card" },
  { fg: "toggle-knob", bg: "accent-brand", role: Ui, where: "toggle knob on its checked track" },
  {
    fg: "fg-2",
    bg: "bg",
    layers: ["overlay-scrim"],
    role: Text,
    where: "page content dimmed behind a sheet or dialog",
  },
  { fg: "line-strong", bg: "bg", role: Ui, where: "input border, outline button border" },
  { fg: "line-strong", bg: "surface", role: Ui, where: "selected segment outline, borders on a card" },
];
