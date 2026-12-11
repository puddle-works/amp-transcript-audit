/**
 * Tests for masking token- and key-like strings.
 *
 * Every secret-looking value below is made up.
 *
 * @module
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { MASK, mask } from "./mask.ts";

/** Made-up values in known token formats; each must be masked. */
const TOKENS = [
  "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
  "github_pat_" + "11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz0123456789",
  "sk-" + "ant-api03-abcdefghijklmnopqrstuvwxyz012345",
  "glpat-" + "abcdefghij0123456789",
  "xoxb-" + "1234567890-abcdefghij",
  "AKIA" + "ABCDEFGHIJKLMNOP",
];

Deno.test("known token formats are masked", () => {
  for (const t of TOKENS) {
    const out = mask(`export TOKEN=${t} && run`);
    assertEquals(out.includes(t), false, t);
    assertStringIncludes(out, MASK);
  }
});

Deno.test("bearer headers, key=value secrets and private keys are masked", () => {
  const bearer = mask(
    'curl -H "Authorization: Bearer ' + 'abcdefghijklmnop1234"',
  );
  assertEquals(bearer.includes("abcdefghijklmnop1234"), false);
  const kv = mask(
    "API_KEY=" + "s3cr3t-value-here password: " + "hunter2hunter2",
  );
  assertEquals(kv.includes("s3cr3t-value-here"), false);
  assertEquals(kv.includes("hunter2hunter2"), false);
  const pem = mask(
    "-----BEGIN RSA " + "PRIVATE KEY-----\nMIIEabc\n-----END RSA " +
      "PRIVATE KEY-----",
  );
  assertEquals(pem, MASK);
});

Deno.test("high-entropy mixed strings are masked", () => {
  const key = "Zx9Qw2Er7Ty4Ui1Op8" + "As5Df3Gh6Jk0LmNb";
  assertEquals(mask(`use ${key} here`), `use ${MASK} here`);
});

Deno.test("SHAs, UUIDs, Amp IDs and paths survive", () => {
  const keep = [
    "git reset --hard 564a2f4aa569da546d47bc4f3ea2995806809177",
    "T-01a1d667-6950-7541-9cb0-f0647b924d45",
    "user_01ABCDEFGHJKMNPQRSTVWXYZ01",
    "TU-01abcdEFGHijklMNOPqrst",
    "M-01abcdEFGHijklMNOPqrst",
    "26234150-c5db-4927-a458-4de35c2a6783",
    "rm -rf extensions/models/_lib/very_long_file_name_for_tests.ts",
  ];
  for (const k of keep) assertEquals(mask(k), k);
});

Deno.test("named secrets are masked in every form", () => {
  const v = "Plain" + "Value42x";
  const forms = [
    `CLIENT_SECRET=${v}`,
    `DB_PASS=${v}`,
    `PG_PWD=${v}`,
    `export DB_PASSWORD=${v}`,
    `env: GITHUB_TOKEN=${v}`,
    `X-Api-Key: ${v}`,
    `X_AUTH=${v}`,
    `api_key: ${v}`,
    `"api_key": "${v}"`,
    `{"clientSecret":"${v}"}`,
    `--token ${v}`,
    `--password=${v}`,
    `gh auth login --with-token ${v}`,
    `export GITHUB_TOKEN="${v}"`,
  ];
  for (const f of forms) {
    const out = mask(f);
    assertEquals(out.includes(v), false, f);
    assertStringIncludes(out, MASK, f);
  }
});

Deno.test("ordinary flags and words are not masked", () => {
  const keep = [
    "git push --force-with-lease origin main",
    "gh auth status",
    "npm run build -- --passWithNoTests",
    "grep -n token README.md",
    "docker login --password-stdin < file",
    'git commit --author="Claude Code <claude-code@anthropic.com>" -m x',
    "git commit --author 'Claude Code <claude-code@anthropic.com>'",
    "Author: Mark said so",
    "Keyboard: UK layout",
    "monkey=banana",
  ];
  for (const k of keep) assertEquals(mask(k), k);
});
