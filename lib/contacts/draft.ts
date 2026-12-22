// Reads a drafted message. The AI is told to write only the message, but may
// still start with a remark to the user, for example about odd text in a note.
// A remark must not end up in something they send. Pure and client-safe.

export type DraftChannel = "email" | "message";

const SUBJECT = /^[ \t]*subject:[ \t]*(.*)$/im;
const GREETING = /^[ \t]*(?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\b/im;

/** `started` is false until the message itself begins, so a remark never shows while the draft is being written. */
export function parseDraft(text: string, channel: DraftChannel): { subject: string; body: string; started: boolean } {
  if (channel === "email") {
    const match = SUBJECT.exec(text);
    return match ? { subject: match[1].trim(), body: text.slice(match.index + match[0].length).trim(), started: true } : { subject: "", body: text.trim(), started: false };
  }
  const greeting = GREETING.exec(text);
  return { subject: "", body: text.slice(greeting?.index ?? 0).trim(), started: greeting !== null };
}
