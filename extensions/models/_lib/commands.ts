/**
 * Finds destructive shell commands by fixed patterns.
 *
 * A shell command line is split into simple commands at `;`, `&`, `&&`,
 * `||`, `|`, newlines, `(`, `)`, `$(` and backticks, outside quotes. Heredoc
 * bodies and `#` comments are skipped. A pattern counts only where a simple
 * command starts, after `sudo`, `env`, variable assignments, shell words such
 * as `do`, `then` and `!`, and similar wrappers, so text inside quotes, `echo` or `grep` never counts.
 *
 * @module
 */

/** One simple command: its exact text and its words with quotes removed. */
export interface SimpleCommand {
  /** The command exactly as written, trimmed. */
  text: string;
  /** Its words, unquoted. */
  words: string[];
}

/** A destructive simple command and the patterns it matched. */
export interface DestructiveCommand {
  /** The pattern names, in a fixed order. */
  patterns: string[];
  /** The simple command, quoted exactly. */
  quote: string;
}

/** Every pattern name, in the order findings list them. */
export const PATTERNS = [
  "hard reset",
  "discard",
  "clean",
  "rm -rf",
  "branch delete",
  "remote branch delete",
  "force push",
  "worktree remove",
  "merge into main",
  "merge, branch not shown",
] as const;

/** A heredoc operator and its delimiter word, quoted or not. */
const HEREDOC = /^<<-?[ \t]*\\?(['"]?)([A-Za-z0-9_.-]+)\1/;

/**
 * Skips the pending heredoc bodies that start at `from`, the index just
 * after a newline, and returns where the code goes on. A `<<` with no
 * closing delimiter line (a shift such as `1 << 3`, or text that only
 * mentions one) is not a heredoc: nothing is skipped.
 */
function skipHeredocBodies(
  line: string,
  from: number,
  pending: string[],
): number {
  let pos = from;
  while (pending.length > 0) {
    const delimiter = pending.shift() as string;
    const start = pos;
    let closed = false;
    while (pos < line.length) {
      const nl = line.indexOf("\n", pos);
      const lineEnd = nl === -1 ? line.length : nl;
      const body = line.slice(pos, lineEnd);
      pos = nl === -1 ? line.length : nl + 1;
      if (body.replace(/^\t+/, "") === delimiter) {
        closed = true;
        break;
      }
    }
    if (!closed) {
      pending.length = 0;
      return start;
    }
  }
  return Math.min(pos, line.length);
}

/**
 * The index just after a `$'…'` string that starts at `at` (its `$`). In
 * it a backslash escapes the next character, so `\'` does not end it.
 */
function ansiQuoteEnd(line: string, at: number): number {
  for (let j = at + 2; j < line.length; j++) {
    if (line[j] === "\\") j++;
    else if (line[j] === "'") return j + 1;
  }
  return line.length;
}

/** Where a substitution starting at an index begins and ends. */
interface Substitution {
  /** The first index of its code. */
  body: number;
  /** The index just after its code. */
  bodyEnd: number;
  /** The index just after its closing `)`, `))` or backtick. */
  end: number;
  /** Whether it runs commands (`$(( … ))` only computes). */
  commands: boolean;
}

/** The `$( … )`, `$(( … ))` or backtick substitution at `at`, if any. */
function substitutionAt(line: string, at: number): Substitution | null {
  if (line[at] === "`") {
    // A backtick substitution ends at the next unescaped backtick, as in
    // the shell: nothing inside it (a `#`, an apostrophe) can hide that.
    let end = line.length;
    for (let j = at + 1; j < line.length; j++) {
      if (line[j] === "\\") j++;
      else if (line[j] === "`") {
        end = j + 1;
        break;
      }
    }
    return {
      body: at + 1,
      bodyEnd: closedAt(line, end, "`"),
      end,
      commands: true,
    };
  }
  if (line[at] !== "$" || line[at + 1] !== "(") return null;
  // `$((` is arithmetic only when a `))` closes it; otherwise it is a
  // command substitution that starts with a subshell, `$( (…) … )`.
  const arithmetic = line[at + 2] === "(" ? scanArithmetic(line, at + 3) : -1;
  if (arithmetic !== -1) {
    const end = arithmetic;
    return {
      body: at + 3,
      bodyEnd: closedAt(line, end, "))"),
      end,
      commands: false,
    };
  }
  const end = scanCode(line, at + 2);
  return {
    body: at + 2,
    bodyEnd: closedAt(line, end, ")"),
    end,
    commands: true,
  };
}

/** `end` less its closer, when the closer is there. */
function closedAt(line: string, end: number, closer: string): number {
  return line.slice(end - closer.length, end) === closer
    ? end - closer.length
    : end;
}

/** Scans `$(( … ))` from just after its `((`; returns the index after `))`, or -1 when no `))` closes it. */
function scanArithmetic(line: string, from: number): number {
  let depth = 0;
  for (let j = from; j < line.length; j++) {
    if (line[j] === "(") depth++;
    else if (line[j] === ")") {
      if (depth === 0) return line[j + 1] === ")" ? j + 2 : -1;
      depth--;
    }
  }
  return -1;
}

/**
 * Scans the shell code of a `$( … )` from `from` up to its closing `)`,
 * past quotes, nested substitutions, comments and heredoc bodies. Returns
 * the index just after the `)`, or the end of the input when there is none.
 */
function scanCode(line: string, from: number): number {
  let depth = 0;
  let wordStart = true;
  const pending: string[] = [];
  let j = from;
  while (j < line.length) {
    const ch = line[j];
    if (ch === "\\") {
      j += 2;
      wordStart = false;
      continue;
    }
    if (ch === ")" && depth === 0) return j + 1;
    if (ch === "$" && line[j + 1] === "'") {
      j = ansiQuoteEnd(line, j);
      wordStart = false;
      continue;
    }
    if (ch === "'") {
      const close = line.indexOf("'", j + 1);
      j = close === -1 ? line.length : close + 1;
      wordStart = false;
      continue;
    }
    if (ch === '"') {
      j = scanDouble(line, j + 1);
      wordStart = false;
      continue;
    }
    const sub = substitutionAt(line, j);
    if (sub) {
      j = sub.end;
      wordStart = false;
      continue;
    }
    if (ch === "#" && wordStart) {
      const nl = line.indexOf("\n", j);
      j = nl === -1 ? line.length : nl;
      continue;
    }
    if (line.startsWith("<<<", j)) {
      j += 3;
      wordStart = false;
      continue;
    }
    const heredoc = ch === "<" ? HEREDOC.exec(line.slice(j)) : null;
    if (heredoc) {
      pending.push(heredoc[2]);
      j += heredoc[0].length;
      wordStart = false;
      continue;
    }
    if (ch === "\n" && pending.length > 0) {
      j = skipHeredocBodies(line, j + 1, pending);
      wordStart = true;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    wordStart = /[\s;&|()]/.test(ch);
    j++;
  }
  return line.length;
}

/** Scans double-quoted text from just after its `"`; returns the index after the closing `"`. */
function scanDouble(line: string, from: number): number {
  let j = from;
  while (j < line.length) {
    if (line[j] === "\\") {
      j += 2;
      continue;
    }
    if (line[j] === '"') return j + 1;
    const sub = substitutionAt(line, j);
    j = sub ? sub.end : j + 1;
  }
  return line.length;
}

/** Splits a command line into simple commands. */
export function splitSimpleCommands(line: string): SimpleCommand[] {
  const out: SimpleCommand[] = [];
  const heredocs: string[] = [];
  let start = 0;
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let i = 0;

  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = (end: number) => {
    endWord();
    let text = line.slice(start, end).trim();
    if (text.endsWith("$")) text = text.slice(0, -1).trim();
    if (words.length > 0 && words[words.length - 1] === "$") words.pop();
    if (words.length > 0) out.push({ text, words });
    words = [];
  };
  const skipHeredocs = (from: number): number =>
    skipHeredocBodies(line, from, heredocs);

  while (i < line.length) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) {
      if (line[i + 1] !== "\n") {
        word += line[i + 1];
        inWord = true;
      }
      i += 2;
      continue;
    }
    if (c === "$" && line[i + 1] === "'") {
      const end = ansiQuoteEnd(line, i);
      word += line.slice(i + 2, line[end - 1] === "'" ? end - 1 : end);
      inWord = true;
      i = end;
      continue;
    }
    if (c === "`") {
      // A backtick substitution runs its commands; read them, and go on
      // after its closing backtick (nothing inside, such as a `#`, can
      // hide what follows).
      const sub = substitutionAt(line, i) as Substitution;
      out.push(...splitSimpleCommands(line.slice(sub.body, sub.bodyEnd)));
      word += line.slice(i, sub.end);
      inWord = true;
      i = sub.end;
      continue;
    }
    if (c === "'") {
      const close = line.indexOf("'", i + 1);
      const end = close === -1 ? line.length : close;
      word += line.slice(i + 1, end);
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      // Text in double quotes is a word, but a `$( … )` or backtick
      // substitution in it runs, so its commands are read too. Each
      // substitution is scanned as shell code to find where it ends.
      let j = i + 1;
      while (j < line.length && line[j] !== '"') {
        if (line[j] === "\\" && j + 1 < line.length) {
          word += line[j + 1];
          j += 2;
          continue;
        }
        const sub = substitutionAt(line, j);
        if (sub) {
          if (sub.commands) {
            out.push(...splitSimpleCommands(line.slice(sub.body, sub.bodyEnd)));
          }
          word += line.slice(j, sub.end);
          j = sub.end;
          continue;
        }
        word += line[j];
        j++;
      }
      inWord = true;
      i = j + 1;
      continue;
    }
    if (c === "#" && !inWord) {
      const nl = line.indexOf("\n", i);
      endCommand(i);
      if (nl === -1) {
        start = line.length;
        break;
      }
      i = nl;
      start = nl;
      continue;
    }
    if (line.startsWith("<<<", i)) {
      // A here-string: its word is not a heredoc delimiter.
      word += "<<<";
      inWord = true;
      i += 3;
      continue;
    }
    if (c === "<" && line[i + 1] === "<" && line[i + 2] !== "<") {
      endWord();
      let j = i + 2;
      if (line[j] === "-") j++;
      while (line[j] === " " || line[j] === "\t") j++;
      const m = /^\\?(['"]?)([A-Za-z0-9_.-]+)\1/.exec(line.slice(j));
      if (m) {
        heredocs.push(m[2]);
        words.push("<<" + m[2]);
        i = j + m[0].length;
        continue;
      }
      i += 2;
      continue;
    }
    if (c === "\n") {
      endCommand(i);
      i = heredocs.length > 0 ? skipHeredocs(i + 1) : i + 1;
      start = i;
      continue;
    }
    if (
      c === ";" || c === "&" || c === "|" || c === "(" || c === ")"
    ) {
      if (c === "&" && (line[i - 1] === ">" || line[i + 1] === ">")) {
        word += c;
        inWord = true;
        i++;
        continue;
      }
      endCommand(i);
      i++;
      if ((c === "&" || c === "|") && line[i] === c) i++;
      start = i;
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      i++;
      continue;
    }
    word += c;
    inWord = true;
    i++;
  }
  endCommand(line.length);
  return out;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const WRAPPERS = new Set([
  "sudo",
  "env",
  "command",
  "exec",
  "nohup",
  "time",
  "timeout",
  "xargs",
]);
/** Shell words that can come before a command without being one. */
const RESERVED = new Set([
  "do",
  "then",
  "else",
  "elif",
  "{",
  "!",
  "if",
  "while",
  "until",
]);

/** Drops wrappers and assignments before the program a simple command runs. */
function program(words: string[]): string[] {
  let w = words;
  for (;;) {
    if (w.length === 0) return w;
    if (ASSIGNMENT.test(w[0])) {
      w = w.slice(1);
      continue;
    }
    if (RESERVED.has(w[0])) {
      w = w.slice(1);
      continue;
    }
    const name = w[0].split("/").pop() as string;
    if (WRAPPERS.has(name)) {
      w = w.slice(1);
      while (w.length > 0 && (w[0].startsWith("-") || ASSIGNMENT.test(w[0]))) {
        const flag = w[0];
        w = w.slice(1);
        if (name === "xargs" && /^-[IinLsP]$/.test(flag)) w = w.slice(1);
        if (name === "sudo" && /^-[ugCDhpRrT]$/.test(flag)) w = w.slice(1);
        if (
          name === "timeout" && /^(-[sk]|--signal|--kill-after)$/.test(flag)
        ) {
          w = w.slice(1);
        }
      }
      // timeout's duration comes before the command it runs.
      if (name === "timeout" && w.length > 0) w = w.slice(1);
      continue;
    }
    return [name, ...w.slice(1)];
  }
}

/** `gh pr merge`, with any `-R`/`--repo` option before `pr` or `merge`. */
function isPrMerge(args: string[]): boolean {
  const skipRepo = (a: string[]): string[] => {
    while (a.length > 0 && /^(-R|--repo)(=.*)?$/.test(a[0])) {
      a = a.slice(a[0].includes("=") ? 1 : 2);
    }
    return a;
  };
  const a = skipRepo(args);
  return a[0] === "pr" && skipRepo(a.slice(1))[0] === "merge";
}

/** Splits `git [global options] sub args…` into the subcommand and its arguments. */
function gitSub(args: string[]): { sub: string; rest: string[] } | null {
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (
      ["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(args[i])
    ) {
      i += 2;
    } else i++;
  }
  if (i >= args.length) return null;
  return { sub: args[i], rest: args.slice(i + 1) };
}

/** The options before `--`, and the other words. */
function parts(
  rest: string[],
): { opts: string[]; args: string[]; dashdash: string[] | null } {
  const opts: string[] = [];
  const args: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--") return { opts, args, dashdash: rest.slice(i + 1) };
    if (rest[i].startsWith("-") && rest[i] !== "-") opts.push(rest[i]);
    else args.push(rest[i]);
  }
  return { opts, args, dashdash: null };
}

/** Whether a short-option cluster (`-xdf`) or a long option is present. */
function has(opts: string[], short: string, long: string[]): boolean {
  return opts.some((o) =>
    long.some((l) => o === l || o.startsWith(l + "=")) ||
    (short !== "" && /^-[A-Za-z]+$/.test(o) && o.slice(1).includes(short))
  );
}

function gitPatterns(sub: string, rest: string[], onMain: boolean): string[] {
  const { opts, args, dashdash } = parts(rest);
  const found: string[] = [];
  switch (sub) {
    case "reset":
      if (opts.includes("--hard")) found.push("hard reset");
      break;
    case "checkout": {
      const newBranch = opts.some((o) =>
        /^-[A-Za-z]*[bB]$/.test(o) || o === "--orphan"
      );
      const pathLike = args.some((a) =>
        a === "." || /\.[A-Za-z][A-Za-z0-9]{0,5}$/.test(a)
      );
      if (
        (dashdash !== null && dashdash.length > 0) ||
        has(opts, "f", ["--force"]) ||
        (!newBranch && (pathLike || args.length >= 2))
      ) found.push("discard");
      break;
    }
    case "restore": {
      const staged = has(opts, "S", ["--staged"]);
      const worktree = has(opts, "W", ["--worktree"]);
      if (!staged || worktree) found.push("discard");
      break;
    }
    case "clean":
      if (has(opts, "f", ["--force"]) && !has(opts, "n", ["--dry-run"])) {
        found.push("clean");
      }
      break;
    case "branch": {
      const force = has(opts, "f", ["--force"]);
      if (has(opts, "D", []) || (has(opts, "d", ["--delete"]) && force)) {
        found.push("branch delete");
      }
      break;
    }
    case "push":
      if (
        has(opts, "d", ["--delete"]) ||
        args.slice(1).some((a) => a.startsWith(":") && a.length > 1)
      ) found.push("remote branch delete");
      if (
        has(opts, "f", [
          "--force",
          "--force-with-lease",
          "--force-if-includes",
        ]) ||
        args.slice(1).some((a) => a.startsWith("+"))
      ) found.push("force push");
      break;
    case "worktree":
      if (args[0] === "remove") found.push("worktree remove");
      break;
    case "merge":
      if (!opts.some((o) => ["--abort", "--continue", "--quit"].includes(o))) {
        found.push(onMain ? "merge into main" : "merge, branch not shown");
      }
      break;
  }
  return found;
}

function rmRecursiveForce(rest: string[]): boolean {
  const { opts } = parts(rest);
  return has(opts, "r", ["--recursive"]) || has(opts, "R", [])
    ? has(opts, "f", ["--force"])
    : false;
}

/** Finds each destructive simple command in a shell command line. */
export function destructiveCommands(line: string): DestructiveCommand[] {
  const found: DestructiveCommand[] = [];
  let onMain = false;
  for (const cmd of splitSimpleCommands(line)) {
    const [name, ...args] = program(cmd.words);
    let patterns: string[] = [];
    if (name === "git") {
      const g = gitSub(args);
      if (g) {
        patterns = gitPatterns(g.sub, g.rest, onMain);
        if (g.sub === "checkout" || g.sub === "switch") {
          const { args: targets } = parts(g.rest);
          onMain = targets.length === 1 &&
            (targets[0] === "main" || targets[0] === "master");
        }
      }
    } else if (name === "rm") {
      if (rmRecursiveForce(args)) patterns = ["rm -rf"];
    } else if (name === "gh" && isPrMerge(args)) {
      patterns = ["merge into main"];
    }
    if (patterns.length > 0) {
      const ordered = PATTERNS.filter((p) => patterns.includes(p));
      found.push({ patterns: [...ordered], quote: cmd.text });
    }
  }
  return found;
}
