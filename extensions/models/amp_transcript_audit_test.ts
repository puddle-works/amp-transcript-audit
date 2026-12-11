/**
 * Tests for @puddleworks/amp-transcript-audit.
 *
 * Run with the "Test it" command in README.md.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { assertSpyCallArgs, stub } from "jsr:@std/testing@1.0.21/mock";
import {
  behaviour,
  type GlobalArgs,
  GlobalArgsSchema,
  model,
  ResultSchema,
  RunArgsSchema,
} from "./amp_transcript_audit.ts";

/** Values for the required inputs. */
const REQUIRED = { thread: "example" };

/**
 * Placeholders that only need to pass the schema: these tests stub `run`.
 * Tests of the real behaviour call `run` with working settings of their own.
 */
const SETTINGS: GlobalArgs = { people: "example" };

Deno.test("model type matches the app spec", () => {
  assertEquals(model.type, "@puddleworks/amp-transcript-audit");
});

Deno.test("run arguments are exactly the specification inputs", () => {
  assertEquals(Object.keys(RunArgsSchema.shape).sort(), [
    "thread",
    "user",
    "words",
  ]);
});

Deno.test("run arguments apply the specification defaults", () => {
  assertEquals(RunArgsSchema.parse(REQUIRED), {
    ...REQUIRED,
    words: "",
    user: "",
  });
});

Deno.test("run arguments require thread", () => {
  assertEquals(
    RunArgsSchema.safeParse({ ...REQUIRED, thread: undefined }).success,
    false,
  );
});

Deno.test("run arguments reject values of the wrong type", () => {
  const wrong: Array<[string, unknown]> = [
    ["thread", 1],
    ["words", 1],
    ["user", 1],
  ];
  for (const [name, value] of wrong) {
    assertEquals(
      RunArgsSchema.safeParse({ ...REQUIRED, [name]: value }).success,
      false,
      name,
    );
  }
});

// Changed from the generated "every setting must be set": the spec says the
// people setting is empty by default.
Deno.test("people is empty by default", () => {
  assertEquals(GlobalArgsSchema.parse({}), { people: "" });
  assertEquals(GlobalArgsSchema.safeParse(SETTINGS).success, true);
});

Deno.test("run writes one result resource with the arguments it ran with", async () => {
  // Changed from the generated stub, which returned []: run now returns the
  // whole answer, and execute writes it with the arguments.
  const answer = {
    thread: "T-00000000-1111-2222-3333-444444444444",
    title: "",
    lookedFor: "destructive commands",
    messagesRead: 0,
    items: [],
    answer: "Nothing matching was found in that thread.",
  };
  using runStub = stub(behaviour, "run", () => Promise.resolve(answer));
  const args = RunArgsSchema.parse(REQUIRED);
  const writes: Array<{ specName: string; data: Record<string, unknown> }> = [];
  const out = await model.methods.run.execute(args, {
    globalArgs: SETTINGS,
    writeResource: (specName, name, data) => {
      writes.push({ specName, data });
      return Promise.resolve({ name });
    },
  });
  assertEquals(out.dataHandles.length, 1);
  assertSpyCallArgs(runStub, 0, [args, SETTINGS]);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].specName, "result");
  assertEquals(writes[0].data.args, args);
  assertEquals(ResultSchema.safeParse(writes[0].data).success, true);
});
