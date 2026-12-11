/**
 * Finds the human messages from one user that contain given approval words.
 *
 * A user-role message is human only when it has text and carries none of the
 * markers Amp sets on relayed, automated or tool-made messages. Its author is
 * its `meta.fromUserID`, or the thread's creator when it has none.
 *
 * @module
 */
import type { ExportMessage, ThreadExport } from "./amp.ts";

/** `meta` keys that mark a user-role message as not typed by a person. */
export const NOT_HUMAN_MARKERS = [
  "fromExecutorThreadID",
  "fromToolUseID",
  "fromPuck",
  "fromAutomation",
  "fromSubagentToolUseID",
  "automationType",
] as const;

/** The text of a message's text blocks, joined by newlines. */
export function messageText(m: ExportMessage): string {
  return (m.content ?? [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}

/** `from…` keys a message a person typed may carry. */
const HUMAN_FROM_KEYS = new Set(["fromUserID", "fromDeviceID"]);

function set(v: unknown): boolean {
  return v !== undefined && v !== null && v !== false;
}

/**
 * Whether a message was typed by a person: a user-role message with text and
 * no marker of a relay, an automation or a tool. Any `from…` key other than
 * `fromUserID` and `fromDeviceID` counts as a marker, so a new kind of relay
 * is never taken for a person.
 */
export function isHuman(m: ExportMessage): boolean {
  if (m.role !== "user") return false;
  const meta = m.meta ?? {};
  if (NOT_HUMAN_MARKERS.some((k) => set(meta[k]))) return false;
  const relayed = Object.keys(meta).some((k) =>
    k.startsWith("from") && !HUMAN_FROM_KEYS.has(k) && set(meta[k])
  );
  if (relayed) return false;
  return messageText(m).trim() !== "";
}

/** The Amp user ID that wrote a human message. */
export function author(m: ExportMessage, thread: ThreadExport): string {
  const from = m.meta?.fromUserID;
  return typeof from === "string" && from !== ""
    ? from
    : thread.creatorUserID ?? "";
}

/** Parses the `people` setting: `name=user_…` pairs separated by commas. */
export function parsePeople(setting: string): Map<string, string> {
  const people = new Map<string, string>();
  for (const entry of setting.split(",")) {
    const eq = entry.indexOf("=");
    if (eq < 1) continue;
    const name = entry.slice(0, eq).trim().toLowerCase();
    const id = entry.slice(eq + 1).trim();
    if (name !== "" && id !== "") people.set(name, id);
  }
  return people;
}

/**
 * The Amp user ID a `user` input names: an ID as given, a name from `people`,
 * or the thread's creator when it is empty. Null when it names no one.
 */
export function resolveUser(
  user: string,
  people: Map<string, string>,
  thread: ThreadExport,
): string | null {
  const u = user.trim();
  if (u === "") return thread.creatorUserID ?? null;
  if (/^user_[A-Za-z0-9]+$/.test(u)) return u;
  return people.get(u.toLowerCase()) ?? null;
}

/** Splits the `words` input into phrases: comma-separated, trimmed, none empty. */
export function phrases(words: string): string[] {
  return words.split(",").map((w) => w.trim()).filter((w) => w !== "");
}

/** One human message from the user with the phrases it contains. */
export interface ApprovalMatch {
  /** Index of the message in the export, from 0. */
  index: number;
  /** The author's Amp user ID. */
  author: string;
  /** The phrases it contains, as given. */
  words: string[];
  /** The message's text, unmasked: the caller masks it. */
  text: string;
}

/** Finds each human message from `userId` that contains any of `wanted`, case ignored. */
export function approvals(
  thread: ThreadExport,
  userId: string,
  wanted: string[],
): ApprovalMatch[] {
  const found: ApprovalMatch[] = [];
  thread.messages.forEach((m, index) => {
    if (!isHuman(m)) return;
    const who = author(m, thread);
    if (who !== userId) return;
    const text = messageText(m);
    const lower = text.toLowerCase();
    const words = wanted.filter((w) => lower.includes(w.toLowerCase()));
    if (words.length > 0) found.push({ index, author: who, words, text });
  });
  return found;
}
