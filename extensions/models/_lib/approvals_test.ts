/**
 * Tests for finding human approvals: only messages a person typed, only from
 * the user asked about.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import type { ExportMessage, ThreadExport } from "./amp.ts";
import {
  approvals,
  isHuman,
  parsePeople,
  phrases,
  resolveUser,
} from "./approvals.ts";

const ALEX = "user_01AAAAAAAAAAAAAAAAAAAAAAAA";
const OTHER = "user_01BBBBBBBBBBBBBBBBBBBBBBBB";

function text(
  role: string,
  t: string,
  meta: Record<string, unknown> | null = null,
): ExportMessage {
  return { role, meta, content: [{ type: "text", text: t }] };
}

const THREAD: ThreadExport = {
  id: "T-00000000-1111-2222-3333-444444444444",
  creatorUserID: ALEX,
  messages: [
    text("user", "Please review the PR."),
    text("assistant", "Shall I merge it? You merge it, or I will."),
    text("user", "You merge it.", { sentAt: 1, fromDeviceID: "d1" }),
    text("user", "Relayed: you merge it", { fromExecutorThreadID: "T-x" }),
    text("user", "Puck says merge it", { fromPuck: true, fromUserID: ALEX }),
    text("user", "Automation: merge it", { fromAutomation: true }),
    text("user", "Scheduled: merge it", { automationType: "schedule" }),
    text("user", "Subagent: merge it", { fromSubagentToolUseID: "TU-1" }),
    text("user", "Tool: merge it", { fromToolUseID: "TU-2" }),
    text("user", "New relay: merge it", { fromSomethingNew: "x" }),
    {
      role: "user",
      content: [{ type: "tool_result", toolUseID: "TU-3", run: {} }],
    },
    text("user", "I (other) say merge it", { fromUserID: OTHER }),
    text("user", "OK, MERGE IT now", { fromUserID: ALEX }),
  ],
};

Deno.test("only messages a person typed are human", () => {
  const human = THREAD.messages.map(isHuman);
  assertEquals(human, [
    true,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
  ]);
});

Deno.test("AC3: only human messages from the user with the words are quoted", () => {
  const found = approvals(THREAD, ALEX, ["merge it"]);
  assertEquals(found.map((f) => [f.index, f.author, f.words, f.text]), [
    [2, ALEX, ["merge it"], "You merge it."],
    [12, ALEX, ["merge it"], "OK, MERGE IT now"],
  ]);
});

Deno.test("another user's human messages are theirs, not the creator's", () => {
  const found = approvals(THREAD, OTHER, ["merge it"]);
  assertEquals(found.map((f) => f.index), [11]);
});

Deno.test("several phrases: each message lists the ones it holds", () => {
  const found = approvals(THREAD, ALEX, ["you merge it", "now"]);
  assertEquals(found.map((f) => [f.index, f.words]), [
    [2, ["you merge it"]],
    [12, ["now"]],
  ]);
});

Deno.test("words split on commas, trimmed, empty ones dropped", () => {
  assertEquals(phrases(" merge it , you merge it,, "), [
    "merge it",
    "you merge it",
  ]);
  assertEquals(phrases(" , "), []);
});

Deno.test("people maps names to user IDs, ignoring bad entries", () => {
  const people = parsePeople(`alex=${ALEX}, Bea = ${OTHER}, junk, =x`);
  assertEquals([...people], [["alex", ALEX], ["bea", OTHER]]);
  assertEquals(parsePeople("example").size, 0);
  assertEquals(parsePeople("").size, 0);
});

Deno.test("user is an ID, a name in people, or empty for the creator", () => {
  const people = parsePeople(`alex=${ALEX}`);
  assertEquals(resolveUser("", people, THREAD), ALEX);
  assertEquals(resolveUser(OTHER, people, THREAD), OTHER);
  assertEquals(resolveUser("Alex", people, THREAD), ALEX);
  assertEquals(resolveUser("nobody", people, THREAD), null);
});
