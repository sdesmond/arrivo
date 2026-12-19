// @vitest-environment node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Run the repo's ESLint config against virtual src files so the font token rule cannot rot.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({ cwd: ROOT });

async function restrictedMessages(source) {
  const [result] = await eslint.lintText(source, { filePath: join(ROOT, "src/components/arrivo/sample.tsx") });
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages
    .filter((message) => message.ruleId === "no-restricted-syntax")
    .map((message) => message.message);
}

describe("the inline font token lint rule", { timeout: 60_000 }, () => {
  it.each([
    ["a numeric weight", "export const style = { fontWeight: 600 };"],
    ["a string weight", 'export const style = { fontWeight: "700" };'],
    ["a keyword weight", 'export const style = { fontWeight: "bold" };'],
    ["a ternary weight", "export const pick = (on: boolean) => ({ fontWeight: on ? 600 : 400 });"],
    ["an imperative weight", 'export function set(el: HTMLElement) { el.style.fontWeight = "700"; }'],
    [
      "a nested ternary weight",
      "export const pick = (a: boolean, b: boolean) => ({ fontWeight: a ? 500 : b ? 600 : 700 });",
    ],
    ["a ?? weight", "export const pick = (x?: number) => ({ fontWeight: x ?? 600 });"],
    ["a || weight", "export const pick = (x?: number) => ({ fontWeight: x || 600 });"],
    ["a quoted-key weight", 'export const style = { "fontWeight": 600 };'],
    ["a bracket-assigned weight", 'export function set(el: HTMLElement) { el.style["fontWeight"] = "700"; }'],
    [
      "a ternary weight assigned imperatively",
      'export function set(el: HTMLElement, on: boolean) { el.style.fontWeight = on ? "600" : "400"; }',
    ],
  ])("rejects %s and names --fw-*", async (_label, source) => {
    const messages = await restrictedMessages(source);
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) expect(message).toContain("--fw-*");
  });

  it.each([
    ["a rem size", 'export const style = { fontSize: "0.875rem" };'],
    ["a bare number size", "export const style = { fontSize: 13 };"],
    ["a px string size", 'export const style = { fontSize: "13px" };'],
    ["a ternary size", 'export const pick = (on: boolean) => ({ fontSize: on ? "12px" : "var(--fs-12)" });'],
    ["an imperative size", 'export function set(el: HTMLElement) { el.style.fontSize = "12px"; }'],
    [
      "a nested ternary size",
      'export const pick = (a: boolean, b: boolean) => ({ fontSize: a ? "var(--fs-12)" : b ? "var(--fs-13)" : 14 });',
    ],
    ["a ?? size", 'export const pick = (x?: string) => ({ fontSize: x ?? "12px" });'],
    ["a quoted-key size", 'export const style = { "fontSize": 13 };'],
    ["a bracket-assigned size", 'export function set(el: HTMLElement) { el.style["fontSize"] = "12px"; }'],
  ])("rejects %s and names --fs-*", async (_label, source) => {
    const messages = await restrictedMessages(source);
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) expect(message).toContain("--fs-*");
  });

  it.each([
    ["a weight token", 'export const style = { fontWeight: "var(--fw-bold)" };'],
    [
      "a ternary of weight tokens",
      'export const pick = (on: boolean) => ({ fontWeight: on ? "var(--fw-semibold)" : "var(--fw-regular)" });',
    ],
    ["a size token", 'export const style = { fontSize: "var(--fs-13)" };'],
    ["a semantic size token", 'export const style = { fontSize: "var(--fs-card-title)" };'],
    [
      "an imperative token",
      'export function set(el: HTMLElement) { el.style.fontWeight = "var(--fw-bold)"; el.style.fontSize = "var(--fs-12)"; }',
    ],
    [
      "a ternary on a literal test",
      'export const pick = (mode: string) => ({ fontWeight: mode === "bold" ? "var(--fw-bold)" : "var(--fw-regular)" });',
    ],
    ["a ?? fallback to a token", 'export const pick = (x?: string) => ({ fontSize: x ?? "var(--fs-12)" });'],
    ["a computed size", "export const style = (size: number) => ({ fontSize: `${size}px` });"],
  ])("accepts %s", async (_label, source) => {
    expect(await restrictedMessages(source)).toEqual([]);
  });
});
