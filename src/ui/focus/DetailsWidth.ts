import { SaveWidth, savedWidth } from "../saved-width.ts";

const KEY = "tailnet-explorer:details-width";

/** Remembers the details column's width; null forgets it, back to the default. */
export const saveDetailsWidth = (width: number | null) =>
  SaveWidth.make({ key: KEY, width });

/** What `saveDetailsWidth` kept, or null when nothing usable was saved. */
export const savedDetailsWidth = (): number | null => savedWidth(KEY);
