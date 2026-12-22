// Card text and notes can be written by anyone, so they may hold instructions
// aimed at the AI. The prompts say to treat them as data; these helpers stop
// them from posing as part of the prompt. Ordinary text passes through as is.

/** Characters nobody sees: tag letters (used to smuggle hidden text), direction overrides, zero-width spaces and control codes. */
const INVISIBLE = /[\u{E0000}-\u{E007F}\u202A-\u202E\u2060-\u2069\u200B\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;
/** The tags our prompts put around data. */
const TAGS = /<(\s*\/?\s*(?:context|note|stats|existing_topics)\b[^>]*)>/gi;

export const cleanText = (text: string) => text.replace(INVISIBLE, "");

/** A name or job title to use inside a sentence: one line, and too short for an essay. */
export const inLine = (text: string, max = 200) => cleanText(text).replace(/\s+/g, " ").trim().slice(0, max);

/** Data between tags, which the data itself can't close or open. */
export const inTag = (tag: "context" | "note" | "stats" | "existing_topics", text: string) => `<${tag}>\n${cleanText(text).replace(TAGS, "‹$1›")}\n</${tag}>`;

/** Cleans every string in a tool's result. */
export function cleanResult<T>(value: T): T {
  if (typeof value === "string") return cleanText(value) as T;
  if (Array.isArray(value)) return value.map(cleanResult) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanResult(v)])) as T;
  return value;
}
