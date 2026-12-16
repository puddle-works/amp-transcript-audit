/**
 * Reads one Amp thread with `amp threads export`, read-only.
 *
 * The export is the thread's full history. It is parsed in memory and never
 * stored. Any failure (no such thread, no access, no `amp`, output that is
 * not a thread) comes back as a reason, never as a thrown error.
 *
 * @module
 */
import { mask } from "./mask.ts";

/** One content block of a message. */
export type ContentBlock = Record<string, unknown> & { type?: string };

/** One message of an `amp threads export` document. */
export interface ExportMessage {
  role: string;
  messageId?: number | string;
  createdAt?: string;
  content?: ContentBlock[];
  meta?: Record<string, unknown> | null;
}

/** The parts of an `amp threads export` document this app reads. */
export interface ThreadExport {
  id: string;
  title?: string;
  creatorUserID?: string;
  messages: ExportMessage[];
}

/** What reading a thread gave: the export, or why it couldn't be read. */
export type ExportOutcome =
  | { ok: true; thread: ThreadExport }
  | { ok: false; reason: string };

/** Runs a program and gives back its exit code and output. */
export type Runner = (
  program: string,
  args: string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

const THREAD_ID =
  /^(?:https:\/\/ampcode\.com\/threads\/)?(T-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/** The bare thread ID from a `T-…` ID or an ampcode.com thread URL, or null. */
export function threadId(input: string): string | null {
  const m = THREAD_ID.exec(input.trim());
  return m ? m[1] : null;
}

/** Runs a program with Deno.Command. */
export const denoRunner: Runner = async (program, args) => {
  // swamp-quality-ignore deno-command
  const cmd = new Deno.Command(program, {
    args,
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  });
  const out = await cmd.output();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
};

function firstLine(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l !== "") ??
    "";
  return mask(line.replace(/^Error:\s*/, "")).slice(0, 300);
}

/** Reads one thread's full export with `amp threads export ID`. */
export async function exportThread(
  id: string,
  runner: Runner = denoRunner,
): Promise<ExportOutcome> {
  let res;
  try {
    res = await runner("amp", ["threads", "export", id]);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      return { ok: false, reason: "the amp CLI was not found" };
    }
    return {
      ok: false,
      reason: firstLine(e instanceof Error ? e.message : String(e)),
    };
  }
  if (res.code !== 0) {
    const why = firstLine(res.stderr) || firstLine(res.stdout);
    return { ok: false, reason: why || `amp exited with code ${res.code}` };
  }
  let doc: unknown;
  try {
    doc = JSON.parse(res.stdout);
  } catch {
    return { ok: false, reason: "amp's output was not a thread export" };
  }
  if (
    typeof doc !== "object" || doc === null ||
    !Array.isArray((doc as ThreadExport).messages)
  ) {
    return { ok: false, reason: "amp's output was not a thread export" };
  }
  return { ok: true, thread: doc as ThreadExport };
}
