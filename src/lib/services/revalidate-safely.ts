import { revalidatePath } from "next/cache";

/**
 * Revalidates after a commit. A cache failure is logged and swallowed: it must never turn a committed write into a 500,
 * or replace the answer a refusal maps to. The next request reads current rows anyway.
 */
export function revalidateSafely(paths: string[]): void {
  try {
    for (const path of paths) revalidatePath(path);
  } catch (error) {
    console.warn(`Could not revalidate ${paths.join(", ")}`, error);
  }
}
