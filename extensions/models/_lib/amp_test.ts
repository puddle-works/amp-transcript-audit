/**
 * Tests for reading a thread with `amp threads export`, using a fake runner.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { exportThread, type Runner, threadId } from "./amp.ts";

const ID = "T-00000000-1111-2222-3333-444444444444";

function fake(
  code: number,
  stdout: string,
  stderr = "",
  calls: string[][] = [],
): Runner {
  return (program, args) => {
    calls.push([program, ...args]);
    return Promise.resolve({ code, stdout, stderr });
  };
}

Deno.test("threadId takes a bare ID or an ampcode.com URL", () => {
  assertEquals(threadId(ID), ID);
  assertEquals(threadId(`https://ampcode.com/threads/${ID}`), ID);
  assertEquals(threadId(` ${ID} `), ID);
  for (
    const t of [
      "T-01a1d667-6950-7541-9cb0-f0647b924d45",
      "T-01a1c0da-0981-76c2-bdcc-79e98820dd90",
      "T-01A1C0DA-0981-76C2-BDCC-79E98820DD90",
    ]
  ) {
    assertEquals(threadId(t), t);
    assertEquals(threadId(`https://ampcode.com/threads/${t}`), t);
  }
  assertEquals(threadId("nonsense"), null);
  assertEquals(threadId("--help"), null);
  assertEquals(threadId(`https://example.com/threads/${ID}`), null);
});

Deno.test("the export is read once, whole, with amp threads export", async () => {
  const calls: string[][] = [];
  const doc = { id: ID, messages: [{ role: "user" }] };
  const out = await exportThread(ID, fake(0, JSON.stringify(doc), "", calls));
  assertEquals(calls, [["amp", "threads", "export", ID]]);
  assertEquals(out, { ok: true, thread: doc });
});

Deno.test("a thread that does not exist gives amp's reason, not an error", async () => {
  const out = await exportThread(
    ID,
    fake(1, "", `Thread https://ampcode.com/threads/${ID} does not exist.\n`),
  );
  assertEquals(out, {
    ok: false,
    reason: `Thread https://ampcode.com/threads/${ID} does not exist.`,
  });
});

Deno.test("an amp error line loses its Error: prefix", async () => {
  const out = await exportThread(
    ID,
    fake(1, "", "Error: You do not have permission\n\nmore"),
  );
  assertEquals(out, { ok: false, reason: "You do not have permission" });
});

Deno.test("a missing amp CLI is a reason", async () => {
  const out = await exportThread(ID, () => {
    throw new Deno.errors.NotFound("spawn amp ENOENT");
  });
  assertEquals(out, { ok: false, reason: "the amp CLI was not found" });
});

Deno.test("output that is not a thread export is a reason", async () => {
  for (const stdout of ["not json", "{}", "[]"]) {
    const out = await exportThread(ID, fake(0, stdout));
    assertEquals(out, {
      ok: false,
      reason: "amp's output was not a thread export",
    }, stdout);
  }
});
