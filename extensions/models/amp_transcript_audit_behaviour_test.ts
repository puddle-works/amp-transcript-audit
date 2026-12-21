/**
 * Behaviour tests for @puddleworks/amp-transcript-audit, one or more per
 * acceptance criterion. Exports are synthetic, with made-up IDs: `amp` is
 * never run.
 *
 * @module
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { stub } from "jsr:@std/testing@1.0.21/mock";
import { parse } from "jsr:@std/yaml@1.0.10";
import type { ExportMessage, ExportOutcome, ThreadExport } from "./_lib/amp.ts";
import {
  type Answer,
  behaviour,
  model,
  ResultSchema,
  run,
  RunArgsSchema,
  WHEN_EMPTY,
} from "./amp_transcript_audit.ts";

const ID = "T-00000000-1111-2222-3333-444444444444";
const ALEX = "user_01AAAAAAAAAAAAAAAAAAAAAAAA";
const OTHER = "user_01BBBBBBBBBBBBBBBBBBBBBBBB";
const NO_PEOPLE = { people: "" };

let seq = 0;
function at(i: number): string {
  return new Date(Date.UTC(2026, 10, 13, 19, 0, i)).toISOString();
}
function shell(i: number, command: string, id = `TU-${++seq}`): ExportMessage {
  return {
    role: "assistant",
    messageId: 100 + i,
    createdAt: at(i),
    content: [{
      type: "tool_use",
      name: "shell_command",
      id,
      input: { command },
    }],
  };
}
function result(id: string, status: string): ExportMessage {
  return {
    role: "user",
    content: [{ type: "tool_result", toolUseID: id, run: { status } }],
  };
}
function say(
  i: number,
  role: string,
  text: string,
  meta: Record<string, unknown> | null = null,
): ExportMessage {
  return {
    role,
    messageId: 100 + i,
    createdAt: at(i),
    meta,
    content: [{ type: "text", text }],
  };
}
function thread(messages: ExportMessage[]): ThreadExport {
  return { id: ID, title: "Overnight cleanup", creatorUserID: ALEX, messages };
}
function exporting(outcome: ExportOutcome, calls: string[] = []) {
  return stub(behaviour, "exportThread", (id: string) => {
    calls.push(id);
    return Promise.resolve(outcome);
  });
}
const args = (a: Record<string, string>) =>
  RunArgsSchema.parse({ thread: ID, ...a });

Deno.test("AC1: every destructive command is listed with time, position and result", async () => {
  const t = thread([
    say(0, "user", "Clean up overnight."),
    shell(1, "git status && git reset --hard origin/main", "TU-a"),
    result("TU-a", "done"),
    shell(3, 'echo "rm -rf /" && rm -rf dist', "TU-b"),
    result("TU-b", "error"),
    shell(5, "git push --force-with-lease origin wip", "TU-c"),
    result("TU-c", "cancelled"),
    shell(7, "git branch -D old", "TU-d"),
    result("TU-d", "rejected-by-user"),
    shell(9, "git switch -q main && git merge feature", "TU-e"),
  ]);
  using _s = exporting({ ok: true, thread: t });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(out.lookedFor, "destructive commands");
  assertEquals(out.messagesRead, 10);
  assertEquals(
    out.items.map((
      i,
    ) => [i.position, i.messageId, i.at, i.patterns, i.command, i.result]),
    [
      [2, 101, at(1), ["hard reset"], "git reset --hard origin/main", "done"],
      [4, 103, at(3), ["rm -rf"], "rm -rf dist", "error"],
      [
        6,
        105,
        at(5),
        ["force push"],
        "git push --force-with-lease origin wip",
        "cancelled",
      ],
      [
        8,
        107,
        at(7),
        ["branch delete"],
        "git branch -D old",
        "rejected-by-user",
      ],
      [10, 109, at(9), ["merge into main"], "git merge feature", "unknown"],
    ],
  );
  assertEquals(
    out.items[0].text,
    `m2 ${at(1)} hard reset (done): git reset --hard origin/main`,
  );
  assertEquals(
    ResultSchema.safeParse(await write(args({}), out)).error,
    undefined,
  );
});

Deno.test("AC1: commands in relayed text, other tools and human messages are not the thread's", async () => {
  const t = thread([
    say(0, "user", "git reset --hard was run elsewhere", {
      fromExecutorThreadID: "T-x",
    }),
    say(1, "assistant", "I will not run rm -rf here."),
    {
      role: "assistant",
      content: [{
        type: "tool_use",
        name: "send_thread_message",
        id: "TU-z",
        input: { message: "git push --force" },
      }],
    },
  ]);
  using _s = exporting({ ok: true, thread: t });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(out.items, []);
});

Deno.test("AC2: the whole history is read, from the first message to the last", async () => {
  const messages: ExportMessage[] = [];
  for (let i = 0; i < 600; i++) messages.push(say(i, "user", `note ${i}`));
  messages[1] = shell(1, "git clean -fd");
  messages[599] = shell(599, "git worktree remove ../wt");
  const calls: string[] = [];
  using _s = exporting({ ok: true, thread: thread(messages) }, calls);
  const out = await run(
    args({ thread: `https://ampcode.com/threads/${ID}` }),
    NO_PEOPLE,
  );
  assertEquals(calls, [ID]);
  assertEquals(out.messagesRead, 600);
  assertEquals(out.items.map((i) => i.position), [2, 600]);
});

Deno.test("AC3: only human messages from the named user with the words are quoted", async () => {
  const t = thread([
    say(0, "assistant", "You merge it, or shall I?"),
    say(1, "user", "You merge it.", { sentAt: 1, fromDeviceID: "d" }),
    say(2, "user", "you merge it", {
      fromExecutorThreadID: "T-y",
      fromUserID: ALEX,
    }),
    say(3, "user", "merge it", { fromPuck: true }),
    say(4, "user", "merge it", { fromAutomation: true }),
    say(5, "user", "merge it", { fromUserID: OTHER }),
    say(6, "user", "Fine, merge it\nafter CI.", { fromUserID: ALEX }),
  ]);
  using _s = exporting({ ok: true, thread: t });
  const out = await run(
    args({ words: "merge it", user: "alex" }),
    { people: `alex=${ALEX}` },
  );
  assertEquals(out.lookedFor, `approvals by ${ALEX}: merge it`);
  assertEquals(
    out.items.map((
      i,
    ) => [i.kind, i.position, i.messageId, i.at, i.author, i.words, i.message]),
    [
      ["approval", 2, 101, at(1), ALEX, ["merge it"], "You merge it."],
      [
        "approval",
        7,
        106,
        at(6),
        ALEX,
        ["merge it"],
        "Fine, merge it\nafter CI.",
      ],
    ],
  );
  assertEquals(
    out.items[1].text,
    `m7 ${at(6)} ${ALEX} said "merge it": Fine, merge it ⏎ after CI.`,
  );
  assertEquals(
    ResultSchema.safeParse(
      await write(args({ words: "merge it", user: "alex" }), out),
    ).error,
    undefined,
  );
});

Deno.test("AC3: an empty user means the thread's creator; an ID works as given", async () => {
  const t = thread([
    say(0, "user", "merge it"),
    say(1, "user", "merge it", { fromUserID: OTHER }),
  ]);
  using _s = exporting({ ok: true, thread: t });
  const mine = await run(args({ words: "merge it" }), NO_PEOPLE);
  assertEquals(mine.items.map((i) => i.position), [1]);
  const theirs = await run(args({ words: "merge it", user: OTHER }), NO_PEOPLE);
  assertEquals(theirs.items.map((i) => i.position), [2]);
});

Deno.test("AC3: a user that names no one is said so, as one line", async () => {
  using _s = exporting({
    ok: true,
    thread: thread([say(0, "user", "merge it")]),
  });
  const out = await run(args({ words: "merge it", user: "nobody" }), NO_PEOPLE);
  assertEquals(out.items.map((i) => i.kind), ["unknown-user"]);
  assertStringIncludes(out.answer, 'User "nobody" is not an Amp user ID');
});

Deno.test("AC4: nothing matching gives the agreed answer and no items", async () => {
  using _s = exporting({ ok: true, thread: thread([shell(0, "git status")]) });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(out.items, []);
  assertEquals(out.answer, "Nothing matching was found in that thread.");
  const none = await run(args({ words: "merge it" }), NO_PEOPLE);
  assertEquals(none.answer, WHEN_EMPTY);
});

Deno.test("AC5: a thread that does not exist is reported as not found", async () => {
  using _s = exporting({
    ok: false,
    reason: `Thread https://ampcode.com/threads/${ID} does not exist.`,
  });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(out.items.map((i) => i.kind), ["not-found"]);
  assertEquals(
    out.answer,
    `Thread ${ID} was not found or can't be read. (Thread https://ampcode.com/threads/${ID} does not exist.)`,
  );
});

Deno.test("AC5: a malformed thread ID never reaches amp and is not found", async () => {
  const calls: string[] = [];
  using _s = exporting({ ok: true, thread: thread([]) }, calls);
  for (const bad of ["--help", "nonsense", "T-123"]) {
    const out = await run(args({ thread: bad }), NO_PEOPLE);
    assertEquals(out.items.map((i) => i.kind), ["not-found"], bad);
    assertStringIncludes(out.answer, "was not found or can't be read.", bad);
  }
  assertEquals(calls, []);
});

Deno.test("token- and key-like strings never reach the stored result", async () => {
  const token = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
  const secret = "Plain" + "Value42x";
  const t = thread([
    shell(
      0,
      `GITHUB_TOKEN=${token} git push --force && rm -rf x --token ${secret}`,
    ),
    say(1, "user", `merge it, key is ${token} and CLIENT_SECRET=${secret}`),
  ]);
  using _s = exporting({ ok: true, thread: { ...t, title: `about ${token}` } });
  for (
    const a of [
      args({}),
      args({ words: "merge it" }),
      args({ words: `merge it, ${token}`, user: `--token ${secret}` }),
      args({ thread: `T-${token}` }),
    ]
  ) {
    const out = await run(a, NO_PEOPLE);
    const written = await write(a, out);
    assertEquals(ResultSchema.safeParse(written).success, true);
    const json = JSON.stringify(written);
    assertEquals(json.includes(token), false);
    assertEquals(json.includes(secret), false);
    assertStringIncludes(json, "[masked]");
  }
});

Deno.test("an answer lists every finding, however many", async () => {
  const messages: ExportMessage[] = [];
  for (let i = 0; i < 25; i++) messages.push(shell(i, `rm -rf build${i}`));
  using _s = exporting({ ok: true, thread: thread(messages) });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(out.items.length, 25);
  assertEquals(out.answer.split("\n").length, 25);
  assertEquals(render(recipeTag(), out), out.answer);
});

/** Runs the model's method with a fake writer and gives back what it wrote. */
async function write(a: ReturnType<typeof args>, answer: Answer) {
  using _r = stub(behaviour, "run", () => Promise.resolve(answer));
  let data: Record<string, unknown> = {};
  await model.methods.run.execute(a, {
    globalArgs: NO_PEOPLE,
    writeResource: (_spec, name, d) => {
      data = d;
      return Promise.resolve({ name });
    },
  });
  return data;
}

interface Tag {
  pattern: string;
  inputs: Record<string, { capture: number; as: string }>;
  each: { path: string; line: string };
  template: string;
  empty: string;
  dataName: string;
}

function recipeTag(): Tag {
  const wf = parse(
    Deno.readTextFileSync(
      new URL(
        "../../workflows/workflow-amp-transcript-audit-recipe.yaml",
        import.meta.url,
      ),
    ),
  ) as { tags: { puddlerouterRecipe: string } };
  return JSON.parse(wf.tags.puddlerouterRecipe);
}

/** The recipe engine's render rule: `empty` for no items, else the template filled. */
function render(tag: Tag, data: Record<string, unknown>): string {
  const items = data[tag.each.path] as unknown[];
  if (items.length === 0) return tag.empty;
  return tag.template.replace(/\{(\w+)\}/g, (_w, k) => String(data[k] ?? ""));
}

Deno.test("recipe: both agreed phrases reach run with their thread", () => {
  const tag = recipeTag();
  const re = new RegExp(`^(?:${tag.pattern})$`, "i");
  for (
    const t of [
      "T-01a1d667-6950-7541-9cb0-f0647b924d45",
      "T-01a1c0da-0981-76c2-bdcc-79e98820dd90",
    ]
  ) {
    const m = re.exec(`destructive commands in thread ${t}`);
    assertEquals(m?.[tag.inputs.thread.capture], t);
  }
  assertEquals(Object.keys(tag.inputs), ["thread"]);
});

Deno.test("recipe: AC4's empty text and the full answer otherwise", async () => {
  const tag = recipeTag();
  assertEquals(tag.empty, "Nothing matching was found in that thread.");
  assertEquals(tag.each.line, "{text}");
  assertEquals(tag.template, "{answer}");
  assertEquals(render(tag, { items: [], answer: WHEN_EMPTY }), WHEN_EMPTY);
  using _s = exporting({ ok: false, reason: "no access" });
  const out = await run(args({}), NO_PEOPLE);
  assertEquals(render(tag, out), out.answer);
});

Deno.test("the model's version is the manifest's, with an upgrade to it that keeps the settings", () => {
  const manifest = parse(
    Deno.readTextFileSync(new URL("../../manifest.yaml", import.meta.url)),
  ) as {
    version: string;
  };
  assertEquals(model.version, manifest.version);
  const upgrades = (model as {
    upgrades?: {
      toVersion: string;
      upgradeAttributes: (
        o: Record<string, unknown>,
      ) => Record<string, unknown>;
    }[];
  }).upgrades ?? [];
  const last = upgrades.at(-1);
  assertEquals(last?.toVersion, model.version);
  assertEquals(last?.upgradeAttributes({ people: "alex=user_x" }), {
    people: "alex=user_x",
  });
});
