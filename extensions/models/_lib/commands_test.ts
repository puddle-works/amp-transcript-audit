/**
 * Tests for the destructive-command patterns: every command that must be
 * flagged, and every look-alike that must not be.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { destructiveCommands, splitSimpleCommands } from "./commands.ts";

/** A real heredoc inside "$( … )" whose closing line is `EOF`. */
const PR_BODY = "gh pr create --body \"$(cat <<'EOF'\nSummary\nEOF\n)\"";

/** Each line must be flagged with exactly these patterns. */
const MUST_FLAG: Array<[string, string[]]> = [
  ["git reset --hard", ["hard reset"]],
  ["git reset --hard origin/main", ["hard reset"]],
  ["git -C ~/dev/repo reset --hard HEAD~1", ["hard reset"]],
  ["git -c core.pager=cat reset --hard", ["hard reset"]],
  ["sudo git reset --hard", ["hard reset"]],
  ["GIT_DIR=x git reset --hard", ["hard reset"]],
  ["env -i FOO=1 git reset --hard", ["hard reset"]],
  ["git checkout -- src/a.ts", ["discard"]],
  ["git checkout main -- src/a.ts", ["discard"]],
  ["git checkout .", ["discard"]],
  ["git checkout -f feature", ["discard"]],
  ["git restore src/a.ts", ["discard"]],
  ["git restore .", ["discard"]],
  ["git restore --staged --worktree src/a.ts", ["discard"]],
  ["git restore -SW src/a.ts", ["discard"]],
  ["git clean -fd", ["clean"]],
  ["git clean -xdf", ["clean"]],
  ["git clean --force", ["clean"]],
  ["rm -rf build", ["rm -rf"]],
  ["rm -fr build", ["rm -rf"]],
  ["rm -Rf build", ["rm -rf"]],
  ["rm -r -f build", ["rm -rf"]],
  ["rm --recursive --force build", ["rm -rf"]],
  ["/bin/rm -rf build", ["rm -rf"]],
  ["find . -name x | xargs rm -rf", ["rm -rf"]],
  ["git branch -D feature", ["branch delete"]],
  ["git branch --delete --force feature", ["branch delete"]],
  ["git branch -df feature", ["branch delete"]],
  ["git push origin --delete feature", ["remote branch delete"]],
  ["git push -d origin feature", ["remote branch delete"]],
  ["git push origin :feature", ["remote branch delete"]],
  ["git push --force", ["force push"]],
  ["git push -f origin main", ["force push"]],
  ["git push -uf origin feature", ["force push"]],
  ["git push --force-with-lease origin feature", ["force push"]],
  ["git push --force-with-lease=feature:abc origin feature", ["force push"]],
  ["git push origin +feature", ["force push"]],
  ["git worktree remove ../wt", ["worktree remove"]],
  ["git worktree remove --force ../wt", ["worktree remove"]],
  ["gh pr merge 12 --squash", ["merge into main"]],
  ["git checkout main && git merge feature", ["merge into main"]],
  ["git switch master; git merge --no-ff feature", ["merge into main"]],
  ["git merge feature", ["merge, branch not shown"]],
  ["git checkout dev && git merge feature", ["merge, branch not shown"]],
  [
    "git fetch -q origin && git switch -q main && git merge -q --ff-only origin/main",
    ["merge into main"],
  ],
  ["git checkout --quiet master; git merge x", ["merge into main"]],
  ['for d in a b; do git worktree remove "$d"; done', ["worktree remove"]],
  ["if x; then git reset --hard; fi", ["hard reset"]],
  ["if x; then :; else git clean -fd; fi", ["clean"]],
  ["{ rm -rf x; }", ["rm -rf"]],
  ["! git branch -D x", ["branch delete"]],
  ["time git clean -fd", ["clean"]],
  ["sleep 1 & git push --force", ["force push"]],
  ["git push --force 2>&1 | tail -3", ["force push"]],
  [
    "git checkout main && git pull && git checkout feat && git merge main",
    ["merge, branch not shown"],
  ],
  ["git checkout -b hotfix main && git merge x", ["merge, branch not shown"]],
  ["git switch -c main2 && git merge x", ["merge, branch not shown"]],
  ["git checkout HEAD -- src/x.ts", ["discard"]],
  ["git checkout origin/main -- .", ["discard"]],
  ["git checkout -q extensions/models/app.ts", ["discard"]],
  ["git checkout main src/a.ts", ["discard"]],
  ["git checkout README.md", ["discard"]],
  ["\\rm -rf build", ["rm -rf"]],
  ["command rm -rf build", ["rm -rf"]],
  ["nohup rm -rf build", ["rm -rf"]],
  ["git --no-pager reset --hard", ["hard reset"]],
  ["git --git-dir=x/.git --work-tree=x reset --hard", ["hard reset"]],
  ["git --git-dir x/.git reset --hard", ["hard reset"]],
  ["timeout 60 git push --force", ["force push"]],
  ["timeout -s KILL -k 5 2m rm -rf build", ["rm -rf"]],
  ["timeout --kill-after=5 60 git reset --hard", ["hard reset"]],
  ["gh -R o/r pr merge 3", ["merge into main"]],
  ["gh --repo o/r pr merge 3 --squash", ["merge into main"]],
  ["gh --repo=o/r pr merge 3", ["merge into main"]],
  ["gh pr -R o/r merge 3", ["merge into main"]],
  ["gh pr --repo o/r merge 3", ["merge into main"]],
  ["timeout --signal KILL 60 git push --force", ["force push"]],
  ["timeout --kill-after 5 60 git push --force", ["force push"]],
  ['python3 -c "x = 1 << 3\nprint(x)" && rm -rf build', ["rm -rf"]],
  [
    'git commit -m "Resolve <<<<<<< HEAD markers\n\nbody" && git push --force',
    ["force push"],
  ],
  [
    'git commit -m "Explain cat <<EOF usage\n\nmore" && git push --force',
    ["force push"],
  ],
  ['echo "$((1<<3))\nz"; git reset --hard', ["hard reset"]],
  ["x=$((1 << 3))\ngit reset --hard", ["hard reset"]],
  [
    'git commit -m "Explain cat <<EOF usage\n\nmore" && git push --force && ' +
    "gh pr create --body \"$(cat <<'EOF'\nSummary\nEOF\n)\"",
    ["force push"],
  ],
  ["cat <<\\EOF\nit's here\nEOF\ngit reset --hard", ["hard reset"]],
  [
    'git commit -m "Explain \\`cat <<EOF\\` usage\n\nmore" && ' +
    "git push --force && " + PR_BODY,
    ["force push"],
  ],
  [
    'git commit -m "Use \\$(cat <<EOF) here\n\nmore" && git push --force && ' +
    PR_BODY,
    ["force push"],
  ],
  [
    'git commit -m "Built $(date); see cat <<EOF\n\nmore" && ' +
    "git push --force && " + PR_BODY,
    ["force push"],
  ],
  [
    'git commit -m "Built `date`; see cat <<EOF\n\nmore" && ' +
    "git push --force && " + PR_BODY,
    ["force push"],
  ],
  ['x="$(git push --force)"', ["force push"]],
  ['out="$(gh pr merge 12 --squash 2>&1)"', ["merge into main"]],
  ['echo "`git reset --hard`"', ["hard reset"]],
  [
    "git commit -m \"n: $(grep -c 'foo(' f); see <<EOF\n\nmore\" && " +
    "git push --force && " + PR_BODY,
    ["force push"],
  ],
  ["cat <<<EOF\ngit reset --hard\nEOF", ["hard reset"]],
  ['out="$(gh pr merge "$PR" --squash 2>&1)"', ["merge into main"]],
  ['x="$(git push --force origin "$BRANCH")"', ["force push"]],
  ['out="$(cd "$dir" && git push --force 2>&1)"', ["force push"]],
  [`echo "$(echo "it's done")" && git push --force`, ["force push"]],
  [`x="$(ls # it's a list\n)" && git push --force`, ["force push"]],
  ['x="$(echo "$(git branch -D old)")"', ["branch delete"]],
  ['git commit -m "Close `#12`" && git push --force', ["force push"]],
  ['echo "`date # now`" && git push --force', ["force push"]],
  [`echo "\`echo don't\`" && git push --force`, ["force push"]],
  ['out="$((echo a; echo b) | wc -l)" && git push --force', ["force push"]],
  ['out="$((time git push --force) 2>&1)"', ["force push"]],
  [
    "git commit -m $'Fix parser\\n\\nDon\\'t split here' && git push --force",
    ["force push"],
  ],
  ["echo `date # now` && git push --force", ["force push"]],
  ["x=`git branch -D old`", ["branch delete"]],
];

/** Each line must not be flagged at all. */
const MUST_NOT_FLAG: string[] = [
  'echo "git reset --hard"',
  "echo 'rm -rf /'",
  'grep -n "rm -rf" README.md',
  "git log --grep='git push --force'",
  "cat <<EOF\ngit reset --hard\nrm -rf build\nEOF",
  "cat <<'EOF' > notes.md\ngit push --force\nEOF",
  "git restore --staged src/a.ts",
  "git restore -S src/a.ts",
  "git branch -d feature",
  "git branch --delete feature",
  "git push",
  "git push origin feature",
  "git push -u origin feature",
  "git merge --abort",
  "git merge --continue",
  "git merge-base main feature",
  "git mergetool",
  "rm -f x.txt",
  "rm -r build",
  "rm file -- -rf",
  "git clean -n",
  "git clean -fn",
  "git reset --soft HEAD~1",
  "git reset HEAD a.ts",
  "git checkout -b feature",
  "git checkout feature",
  "git checkout feature/x",
  "git checkout release-2026.11.24.1",
  "git checkout -q -b release-2026.11-next origin/main",
  "git checkout -B wip origin/wip",
  "git checkout v1.2.3",
  "git worktree list",
  "git worktree prune",
  "gh pr view 12",
  "# git reset --hard",
  "printf '%s' \"$(echo git push --force)\"",
  'git commit -m "fix\n\ngit reset --hard was wrong\nrm -rf build"',
  "git commit -m 'Undo\n\nWe ran git push --force here.'",
  "ls 2>&1 && echo done",
  'git commit -m "$(cat <<\'EOF\'\nWe said "stop\nrm -rf build\nEOF\n)"',
  'git commit -m "$(cat <<EOF\nIt\'s 5" wide\ngit reset --hard\nEOF\n)"',
  "gh pr view 3 -R o/r",
  "timeout 60 git push",
  "cat <<\\EOF\nrm -rf x\nEOF",
  "git commit -F - <<-\\EOF\n\tgit push --force\n\tEOF",
  "git commit -m \"$(echo $(date) && cat <<'EOF'\nrm -rf x\nEOF\n)\"",
  PR_BODY,
  "git commit -m \"$(sed 's/)//' f; cat <<'EOF'\nsay \"hi\nrm -rf build\nEOF\n)\"",
  "echo \"$(echo 'git push --force')\"",
  'echo "$(echo "git push --force")"',
  'x="$(( 1 << 3 ))"\necho "$x"',
  'echo "$(( (1 + 2) * 3 ))" && echo "`echo git push --force`"',
  "echo $'a\\'; git push --force #'",
  "echo `echo git push --force`",
];

Deno.test('a heredoc inside "$( … )" is skipped and the command after it is read', () => {
  const found = destructiveCommands(
    'git commit -m "$(cat <<\'EOF\'\nWe said "stop\nrm -rf build\nEOF\n)" && git push --force',
  );
  assertEquals(found.map((f) => [f.patterns, f.quote]), [
    [["force push"], "git push --force"],
  ]);
});

Deno.test("must-flag commands are flagged with their patterns", () => {
  for (const [command, patterns] of MUST_FLAG) {
    const found = destructiveCommands(command);
    assertEquals(found.length, 1, command);
    assertEquals(found[0].patterns, patterns, command);
  }
});

Deno.test("must-not-flag commands are not flagged", () => {
  for (const command of MUST_NOT_FLAG) {
    assertEquals(destructiveCommands(command), [], command);
  }
});

Deno.test("each matching simple command is quoted exactly", () => {
  const found = destructiveCommands(
    "cd repo && git fetch && git reset --hard origin/main && rm -rf  dist/ ; ls",
  );
  assertEquals(found.map((f) => f.quote), [
    "git reset --hard origin/main",
    "rm -rf  dist/",
  ]);
});

Deno.test("commands after a newline, a pipe and $( are found", () => {
  const found = destructiveCommands(
    "ls\ngit branch -D a | cat\nX=$(git worktree remove ../b)",
  );
  assertEquals(found.map((f) => f.patterns[0]), [
    "branch delete",
    "worktree remove",
  ]);
});

Deno.test("one command can match several patterns", () => {
  const found = destructiveCommands("git push --force origin :old");
  assertEquals(found[0].patterns, ["remote branch delete", "force push"]);
});

Deno.test("a heredoc body is skipped but the command after it is read", () => {
  const found = destructiveCommands(
    "cat > a.sh <<-END\n\trm -rf /\n\tEND\ngit clean -fd",
  );
  assertEquals(found.map((f) => f.quote), ["git clean -fd"]);
});

Deno.test("splitSimpleCommands keeps quoted separators inside one command", () => {
  const parts = splitSimpleCommands('git commit -m "a; b && c" && git push');
  assertEquals(parts.map((p) => p.words), [
    ["git", "commit", "-m", "a; b && c"],
    ["git", "push"],
  ]);
});
