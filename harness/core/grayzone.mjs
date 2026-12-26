// The gray zone of graded work (decisions of 24 Dec 2026): what kind of change a write is, so the guard can allow
// the choices under Organise and Manual work in graded paths without letting new AI content in. Pure functions,
// text in and a verdict out; the guard reads the files. It gives the whole file before and after the write (an
// Edit is first applied to the file on disk), so a change is always judged on the whole file.
//
// Each check is strict on purpose: when in doubt it says "no", and the guard denies (fail closed).
//   rename       only names change, consistently, to names that did not occur in the file yet (order.rename). The guard
//                also asks whether the code declares the name (declares): Math.Floor is no name of the student
//   format       only whitespace, or the order of the using lines (order.format)
//   remove       only whole lines go, each removed run balanced in { } ( ) [ ] (order.remove)
//   namespace    only the namespace and the using directives change (order.move)
//   reorder      only whole members of a class move (order.move)
//   testIds      only [Category], [Property] or [Trait] attributes with text (hand.test-ids)
//   csproj       only known properties in a PropertyGroup (order.project-settings)
//   layout       the words of a text stay the same, plus a table of contents of its own headings (order.text-layout)
//   spelling     a few small changes of words in a text (hand.spelling)
//                in both, code blocks, diagrams, numbers and words like "niet" stay as they are

// ---- Code ----
// Reserved words of C#, Java, JavaScript/TypeScript and Python, plus the contextual words of C# that change
// meaning (get, set, init, var ...). A name that is one of these never counts as a rename.
const KEYWORDS = new Set(`abstract as base bool break byte case catch char checked class const continue decimal default delegate do
double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long
namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof
stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while
get set init var async await yield partial record required dynamic nameof when with and or not global notnull unmanaged managed scoped
boolean extends final implements import instanceof native package super synchronized throws transient strictfp assert
function let export of delete undefined declare module keyof infer satisfies any unknown never number symbol bigint
def lambda None True False elif except pass raise nonlocal del from`.split(/\s+/).filter(Boolean));

// Tokens of a source text: { type: word|number|string|comment|punct, text, start }. Whitespace is skipped.
// Strings: "...", '...', `...`, C# @"...", $"...", $@"...", @$"..." and raw """...""". Comments: //, /* */ and a
// line starting with # (a C# directive or a Python comment).
export function codeTokens(src) {
  const s = String(src ?? "");
  const n = s.length;
  const out = [];
  let i = 0;
  const push = (type, j) => { out.push({ type, text: s.slice(i, j), start: i }); i = j; };
  while (i < n) {
    const c = s[i];
    if (/\s|\uFEFF/.test(c)) { i++; continue; }
    if (c === "/" && s[i + 1] === "/") { const j = s.indexOf("\n", i); push("comment", j === -1 ? n : j); out[out.length - 1].text = out[out.length - 1].text.trimEnd(); continue; }
    if (c === "/" && s[i + 1] === "*") { const j = s.indexOf("*/", i + 2); push("comment", j === -1 ? n : j + 2); continue; }
    if (c === "#" && /(^|\n)[ \t]*$/.test(s.slice(Math.max(0, i - 200), i))) { const j = s.indexOf("\n", i); push("comment", j === -1 ? n : j); out[out.length - 1].text = out[out.length - 1].text.trimEnd(); continue; }
    // C# raw string literal: three or more quotes, closed by the same number.
    if (s.startsWith('"""', i) || ((c === "$" || c === "@") && s.startsWith('"""', i + 1))) {
      const q0 = s.indexOf('"', i);
      let q = q0; while (s[q] === '"') q++;
      const quotes = s.slice(q0, q);
      const end = s.indexOf(quotes, q);
      push("string", end === -1 ? n : end + quotes.length);
      continue;
    }
    // Verbatim strings: "" is a quote inside.
    const verbatim = (c === "@" && s[i + 1] === '"') ? i + 1 : (c === "@" || c === "$") && (s[i + 1] === "$" || s[i + 1] === "@") && s[i + 2] === '"' ? i + 2 : -1;
    if (verbatim !== -1) {
      let j = verbatim + 1;
      while (j < n) { if (s[j] === '"') { if (s[j + 1] === '"') { j += 2; continue; } j++; break; } j++; }
      push("string", Math.min(j, n));
      continue;
    }
    const q = c === "$" && s[i + 1] === '"' ? i + 1 : (c === '"' || c === "'" || c === "`") ? i : -1;
    if (q !== -1) {
      const ch = s[q];
      let j = q + 1;
      while (j < n && s[j] !== ch) { if (s[j] === "\\") j++; else if (ch !== "`" && s[j] === "\n") break; j++; }
      push("string", Math.min(n, j + 1));
      continue;
    }
    const w = /^@?[A-Za-z_\u00C0-\uFFFF][A-Za-z0-9_\u00C0-\uFFFF]*/.exec(s.slice(i, i + 256));
    if (w) { push("word", i + w[0].length); continue; }
    const d = /^[0-9][0-9A-Za-z_.]*/.exec(s.slice(i, i + 64));
    if (d) { push("number", i + d[0].length); continue; }
    push("punct", i + 1);
  }
  return out;
}

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Replace whole words of the map in a text (a string or a comment that names a renamed member).
function applyMap(text, map) {
  if (!map.size) return text;
  const re = new RegExp(`(?<![A-Za-z0-9_@])(${[...map.keys()].map(escapeRe).join("|")})(?![A-Za-z0-9_])`, "g");
  return text.replace(re, (m) => map.get(m) ?? m);
}

// Only names change: the same tokens, a word changes into another word, every old name always into the same new
// name and no two old names into one. Keywords never change. A new name may not occur in the file before the change
// (renaming onto an existing name would merge two things). Strings and comments stay, or change by the same map.
// Returns { map: [[old, new], ...] } or null. `text`: only comments changed, by a name in them ("// zie Rekening" in a file that
// does not use it); the guard then asks whether that name was renamed in the code.
export function renameOnly(before, after) {
  if (before === after) return null;
  const a = codeTokens(before), b = codeTokens(after);
  if (a.length !== b.length) return null;
  const map = new Map(), inv = new Map(), texts = [];
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.type !== y.type) return null;
    if (x.text === y.text) continue;
    if (x.type === "word") {
      if (KEYWORDS.has(x.text.replace(/^@/, "")) || KEYWORDS.has(y.text.replace(/^@/, ""))) return null;
      if (map.has(x.text) && map.get(x.text) !== y.text) return null;
      if (inv.has(y.text) && inv.get(y.text) !== x.text) return null;
      map.set(x.text, y.text); inv.set(y.text, x.text);
    } else if (x.type === "string" || x.type === "comment") texts.push([x.text, y.text]);
    else return null;
  }
  if (!map.size) {
    for (const [x, y] of texts) {
      if (!/^(\/\/|\/\*|#)/.test(x)) return null; // a text in the code is content
      const p = x.split(/([A-Za-z_]\w*)/), q = y.split(/([A-Za-z_]\w*)/);
      if (p.length !== q.length) return null;
      for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) { if (i % 2 === 0 || (map.has(p[i]) && map.get(p[i]) !== q[i])) return null; map.set(p[i], q[i]); }
    }
    return map.size ? { map: [...map.entries()], text: true } : null;
  }
  for (const [x, y] of texts) if (applyMap(x, map) !== y) return null;
  const old = new Set(a.filter((x) => x.type === "word").map((x) => x.text));
  for (const y of map.values()) if (old.has(y)) return null;
  return { map: [...map.entries()] };
}

// Does this code declare the name: a type, a member, a variable, a parameter, a value of an enum or a part of a namespace?
// "Math.Floor(x)" and "Is.GreaterThan(3)" only use a name of a library, so changing one of those is no rename.
const TYPE_WORDS = new Set("bool byte char decimal double dynamic float int long nint nuint object sbyte short string uint ulong ushort var void let const function def fn fun val class struct interface record enum delegate event boolean number any".split(" "));
export function declares(src, name) {
  if (!String(src ?? "").includes(name)) return false;
  const tk = codeTokens(src).filter((x) => x.type !== "comment");
  let enumDepth = -1, depth = 0;
  for (let i = 0; i < tk.length; i++) {
    const x = tk[i], prev = tk[i - 1], next = tk[i + 1];
    if (x.text === "{") { depth++; if (enumDepth === -1 && tk.slice(Math.max(0, i - 6), i).some((y) => y.text === "enum")) enumDepth = depth; }
    if (x.text === "}") { if (depth === enumDepth) enumDepth = -1; depth--; }
    if (x.type !== "word" || x.text !== name) continue;
    if (depth === enumDepth && (prev?.text === "{" || prev?.text === "," || prev?.text === "]")) return true;
    if (tk.slice(Math.max(0, i - 12), i).some((y, k, a) => y.text === "namespace" && a.slice(k + 1).every((z) => z.type === "word" || z.text === "."))) return true;
    // A type in front of it ("Rekening van", "List<int> uren", "int[] uren", "Rekening? van") and what follows a new name.
    const typed = prev?.type === "word" ? TYPE_WORDS.has(prev.text) || !KEYWORDS.has(prev.text) : [">", "]", "?"].includes(prev?.text);
    if (typed && (!next || ["(", "{", "=", ";", ",", ")", "<", ":", "["].includes(next.text) || next.text === "in")) return true;
    // An untyped parameter of a lambda: "x => x.Naam", "(a, b) => ...".
    if (next?.text === "=" && tk[i + 2]?.text === ">") return true;
    // Python, JavaScript: a plain assignment at the start of a line.
    if (next?.text === "=" && tk[i + 2]?.text !== "=" && prev?.text !== ".") return /(^|\n)[ \t]*$/.test(src.slice(Math.max(0, x.start - 80), x.start));
  }
  return false;
}

const USING_LINE = /^\s*(?:global\s+)?using\s+(?:static\s+)?[A-Za-z_][\w.]*\s*;\s*$/;
const NAMESPACE_LINE = /^\s*namespace\s+[A-Za-z_][\w.]*\s*(?:;|\{)?\s*$/;
const lines = (s) => String(s ?? "").replace(/\r\n?/g, "\n").split("\n");
const sameTokens = (a, b) => a.length === b.length && a.every((x, i) => x.type === b[i].type && x.text === b[i].text);

// The tokens of a file without its using directives ("using X.Y;", "using static X;", "global using X;"; not an alias,
// a using statement or a using declaration) and, with namespaces: false, also without its namespace declarations
// (file-scoped, or a block with its own { and matching }). Returns { rest, usings, namespaces }.
function directives(src, { namespaces = true } = {}) {
  const tk = codeTokens(src);
  const drop = new Set(), usings = [], spaces = [];
  const nameEnd = (k) => { while (k < tk.length && (tk[k].type === "word" || tk[k].text === ".")) k++; return k; };
  for (let i = 0; i < tk.length; i++) {
    if (tk[i].type !== "word") continue;
    if (tk[i].text === "using") {
      let k = i + 1;
      if (tk[k]?.text === "static") k++;
      const end = nameEnd(k);
      if (end > k && tk[end]?.text === ";" && tk[k].text !== "var") {
        const from = tk[i - 1]?.text === "global" ? i - 1 : i;
        for (let d = from; d <= end; d++) drop.add(d);
        usings.push(tk.slice(from, end + 1).map((x) => x.text).join(" "));
        i = end;
      }
    } else if (tk[i].text === "namespace" && !namespaces) {
      const end = nameEnd(i + 1);
      if (end === i + 1) continue;
      spaces.push(tk.slice(i + 1, end).map((x) => x.text).join(""));
      if (tk[end]?.text === ";") { for (let d = i; d <= end; d++) drop.add(d); i = end; continue; }
      if (tk[end]?.text !== "{") continue;
      let depth = 0, close = -1;
      for (let k = end; k < tk.length; k++) {
        if (tk[k].type !== "punct") continue;
        if (tk[k].text === "{") depth++;
        else if (tk[k].text === "}" && --depth === 0) { close = k; break; }
      }
      if (close === -1) continue;
      for (let d = i; d <= end; d++) drop.add(d);
      drop.add(close);
      i = end;
    }
  }
  return { rest: tk.filter((_, k) => !drop.has(k)), usings: usings.sort(), namespaces: spaces };
}

// Only whitespace changes, or the order of the using lines (what dotnet format does).
export function formatOnly(before, after) {
  if (before === after) return false;
  const x = directives(before), y = directives(after);
  return x.usings.join("\n") === y.usings.join("\n") && sameTokens(x.rest, y.rest);
}

// { } ( ) [ ] balanced in a piece of code, outside strings and comments.
function balanced(text) {
  let curly = 0, round = 0, square = 0;
  for (const tk of codeTokens(text)) {
    if (tk.type !== "punct") continue;
    if (tk.text === "{") curly++; else if (tk.text === "}") curly--;
    else if (tk.text === "(") round++; else if (tk.text === ")") round--;
    else if (tk.text === "[") square++; else if (tk.text === "]") square--;
  }
  return curly === 0 && round === 0 && square === 0;
}

// The lines of `after` as a subsequence of `before` (trailing whitespace ignored), matched from the start or from
// the end: the indexes of `before` that were removed, or null when `after` is not a subsequence.
function removedIndexes(A, B, fromEnd) {
  const a = A.map((l) => l.trimEnd()), b = B.map((l) => l.trimEnd());
  const kept = new Set();
  if (!fromEnd) {
    let j = 0;
    for (let i = 0; i < a.length && j < b.length; i++) if (a[i] === b[j]) { kept.add(i); j++; }
    if (j < b.length) return null;
  } else {
    let j = b.length - 1;
    for (let i = a.length - 1; i >= 0 && j >= 0; i--) if (a[i] === b[j]) { kept.add(i); j--; }
    if (j >= 0) return null;
  }
  return a.map((_, i) => i).filter((i) => !kept.has(i));
}

// Only whole lines are removed, and each run of removed lines is balanced (a whole member, a statement, comment
// lines): never half an if. At least one line with something on it goes.
export function removalOnly(before, after) {
  if (before === after) return false;
  const A = lines(before), B = lines(after);
  if (B.length >= A.length) return false;
  for (const fromEnd of [false, true]) {
    const gone = removedIndexes(A, B, fromEnd);
    if (!gone || !gone.some((i) => A[i].trim())) continue;
    const runs = [];
    for (const i of gone) { const last = runs[runs.length - 1]; if (last && last[last.length - 1] === i - 1) last.push(i); else runs.push([i]); }
    if (runs.every((r) => balanced(r.map((i) => A[i]).join("\n")))) return true;
  }
  return false;
}

// Only the namespace and the using directives change (after moving a file), also from a block namespace to a
// file-scoped one: without them, the tokens of the file are the same.
export function namespaceOnly(before, after) {
  if (before === after) return false;
  const x = directives(before, { namespaces: false }), y = directives(after, { namespaces: false });
  // The rest is the same, and the difference is in the directives (a name, or a block namespace that became file-scoped).
  return sameTokens(x.rest, y.rest) && !sameTokens(codeTokens(before), codeTokens(after));
}

// The parts of a file that can move as a whole, and the rest (the skeleton). Two levels: "member" (a part starts on a
// line directly inside the body of a class, struct, interface, record or enum) and "top" (a part starts on a line at
// file level or directly inside a namespace: a whole class). A part ends when the depth is back there on a line that
// ends with ; or }. Attributes, comments and blank lines before a part belong to it.
function structure(src, level = "member") {
  const L = lines(src);
  const offsets = [];
  let pos = 0;
  for (const l of L) { offsets.push(pos); pos += l.length + 1; }
  const lineOf = (off) => { let lo = 0, hi = offsets.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (offsets[mid] <= off) lo = mid; else hi = mid - 1; } return lo; };
  const toks = codeTokens(L.join("\n"));
  const braces = L.map(() => []);
  let since = []; // the tokens since the last ; { or }
  for (const tk of toks) {
    if (tk.type === "punct" && (tk.text === "{" || tk.text === "}")) {
      const isType = tk.text === "{" && since.some((x) => x.type === "word" && /^(class|struct|interface|record|enum)$/.test(x.text));
      const isNs = tk.text === "{" && since.some((x) => x.type === "word" && x.text === "namespace");
      braces[lineOf(tk.start)].push({ open: tk.text === "{", isType, isNs });
      since = [];
    } else if (tk.type === "punct" && tk.text === ";") since = [];
    else since.push(tk);
  }
  const stack = [];
  const skeleton = [], chunks = [];
  let current = null, startDepth = -1;
  for (let i = 0; i < L.length; i++) {
    const top = stack[stack.length - 1];
    const container = level === "member" ? Boolean(top?.isType) : (!top || top.isNs);
    const opensNs = braces[i].some((b) => b.open && b.isNs) || NAMESPACE_LINE.test(L[i]) || USING_LINE.test(L[i]) || /^\s*\{\s*$/.test(L[i]) && level === "top" && !top;
    if (!current && container && L[i].trim() && !/^\s*\}/.test(L[i]) && !(level === "top" && opensNs)) { current = []; startDepth = stack.length; }
    for (const b of braces[i]) { if (b.open) stack.push(b); else stack.pop(); }
    if (current) {
      current.push(L[i].trim());
      const t = L[i].trim();
      const attachable = /^\[.*\]$/.test(t) || /^(\/\/|\/\*|\*)/.test(t);
      if (stack.length < startDepth) { skeleton.push(...current.filter(Boolean)); current = null; }
      else if (stack.length === startDepth && /[;}]$/.test(t) && !attachable) { chunks.push(current.filter(Boolean).join("\n")); current = null; }
    } else if (L[i].trim()) skeleton.push(L[i].trim());
  }
  if (current) skeleton.push(...current.filter(Boolean));
  return { skeleton, chunks };
}

// Only whole parts move: the skeleton stays the same and the parts are the same, in another order. Members inside a
// class, or whole classes in a file.
export function reorderOnly(before, after) {
  if (before === after) return false;
  return ["member", "top"].some((level) => {
    const x = structure(before, level), y = structure(after, level);
    if (x.chunks.length < 2 || x.chunks.length !== y.chunks.length) return false;
    if (x.skeleton.length !== y.skeleton.length || x.skeleton.some((l, i) => l !== y.skeleton[i])) return false;
    const a = [...x.chunks].sort(), b = [...y.chunks].sort();
    return a.every((c, i) => c === b[i]) && x.chunks.some((c, i) => c !== y.chunks[i]);
  });
}

// The code of a new file without its namespace and using lines and without the closing braces of a block namespace:
// the part that must already exist, literally, in another file of the graded work (a split or a move).
export function movedBody(after) {
  const L = lines(after);
  let blockNs = L.filter((l) => /^\s*namespace\b[^;]*$/.test(l) && NAMESPACE_LINE.test(l)).length;
  const body = L.filter((l) => l.trim() && !USING_LINE.test(l) && !NAMESPACE_LINE.test(l)).map((l) => l.trim());
  // A block namespace: its { (on its own line after the namespace line) and its } at the end are not moved code.
  if (blockNs && body[0] === "{") { body.shift(); }
  while (blockNs-- > 0 && body[body.length - 1] === "}") body.pop();
  return body;
}

// Is `body` (trimmed lines) a contiguous run of the lines of `text`?
export function containsRun(text, body) {
  if (!body.length) return false;
  const L = lines(text).map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i + body.length <= L.length; i++) {
    if (L[i] !== body[0]) continue;
    let k = 1;
    while (k < body.length && L[i + k] === body[k]) k++;
    if (k === body.length) return true;
  }
  return false;
}

// Where the attributes at the start of a line end: "[Test, Category("a]")] public void X()". 0 without any.
function attributeEnd(l) {
  let end = 0, i = 0, depth = 0, quote = false;
  for (; i < l.length; i++) {
    const c = l[i];
    if (quote) { if (c === "\\") i++; else if (c === '"') quote = false; continue; }
    if (c === '"') { if (!depth) break; quote = true; } else if (c === "[") depth++;
    else if (c === "]") { if (--depth === 0) end = i + 1; if (depth < 0) break; } else if (!depth && !/\s/.test(c)) break;
  }
  return end;
}
// Only test case IDs as attributes with text: [Category("TC-01")], [Property("Id", "TC-01")] or [Trait("TestCase", "TC-01")],
// also inside an existing attribute list ([Test, Category("TC-01")]).
// The text is an ID: one word with a number in it. A sentence there would be content.
const ID_ATTR = /,?\s*\b(?:Category|Property|Trait)\s*\(\s*(?:"[\w -]{1,30}"\s*,\s*)?"(?=[^"\n]*\d)[\w.#/-]{1,24}"\s*\)\s*,?/g;
export function testIdsOnly(before, after) {
  if (before === after) return false;
  // Only in the attributes a line starts with: "string[] namen" and "builder.Property("Naam")" are code.
  const attributes = (l) => l.replace(ID_ATTR, (m) => (/^,.*,$/.test(m.trim()) ? ", " : "")).replace(/\[\s*,?\s*\]/g, "").replace(/\[\s*,?\s*/g, "[").replace(/\s*,?\s*\]/g, "]");
  const norm = (s) => lines(s).map((l) => { const k = attributeEnd(l); return (attributes(l.slice(0, k)) + l.slice(k)).trim(); }).filter(Boolean);
  const x = norm(before), y = norm(after);
  return x.length === y.length && x.every((l, i) => l === y[i]);
}

// ---- Project settings ----
const CSPROJ_PROPERTY = /^\s*<(TargetFrameworks?|Nullable|ImplicitUsings|LangVersion|OutputType|RootNamespace|AssemblyName|IsPackable|IsTestProject|IsPublishable|GenerateDocumentationFile|TreatWarningsAsErrors|WarningsAsErrors|NoWarn|WarningLevel|InvariantGlobalization|UserSecretsId|EnableNETAnalyzers|AnalysisLevel|AnalysisMode|EnforceCodeStyleInBuild|SatelliteResourceLanguages|StartupObject|Version|Authors|Company|Product|Description)>[^<>]{0,200}<\/\1>\s*$/;
const PROPERTY_GROUP = /^\s*<\/?PropertyGroup(\s+Condition="[^"<>]{0,200}")?\s*>\s*$/;
// The lines that differ, as multisets: [removed, added].
function lineDiff(before, after) {
  const count = (s) => { const m = new Map(); for (const l of lines(s)) { const k = l.trim(); if (k) m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const a = count(before), b = count(after);
  const minus = (x, y) => [...x].flatMap(([k, n]) => Array(Math.max(0, n - (y.get(k) ?? 0))).fill(k));
  return [minus(a, b), minus(b, a)];
}
// A .csproj where only known properties (and their PropertyGroup) change; no references, no targets, no items.
export function csprojOnly(before, after) {
  if (before === after) return false;
  const [gone, added] = lineDiff(before, after);
  return [...gone, ...added].every((l) => CSPROJ_PROPERTY.test(l) || PROPERTY_GROUP.test(l));
}

// ---- Text (the report, notes) ----
const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
const words = (s) => String(s ?? "").match(WORD) ?? [];
const HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const TOC_HEAD = /^\s{0,3}#{1,6}\s+(inhoudsopgave|inhoud|table of contents|contents)\s*$/i;
const TOC_LINE = /^\s*(?:[-*+]|\d+\.)\s+\[([^\]]+)\]\(#[^)\s]*\)\s*$/;

// What is no layout and no spelling. Code blocks and diagrams, where a sign is content ("*--" is another relation than "-->"):
// the lines in them stay, and a new block only holds lines that were in the text already. The same for `code` in a sentence. And
// a sign that belongs to a number ("< 200 ms", "-5", "40%").
const blocksOf = (s) => {
  const out = [];
  let open = null;
  for (const l of lines(s)) {
    const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(l);
    if (!open && m) { open = { mark: m[1], kind: m[2].trim().split(/\s+/)[0].toLowerCase(), body: [] }; out.push(open); }
    else if (open && m && m[1][0] === open.mark[0] && m[1].length >= open.mark.length && !m[2].trim()) open = null;
    else open?.body.push(l.trimEnd());
  }
  return out.map((b) => ({ kind: b.kind, text: b.body.join("\n") }));
};
const outside = (s) => lines(s).join("\n").replace(/^\s{0,3}(`{3,}|~{3,})[\s\S]*?(?:^\s{0,3}\1[`~]*\s*$|(?![\s\S]))/gm, " ");
const spansOf = (s) => (outside(s).match(/(?<!`)`[^`\n]+`(?!`)/g) ?? []).map((x) => x.slice(1, -1).trim());
const signsOf = (s) => lines(s).join("\n").replace(/^\s{0,3}(?:`{3,}|~{3,}).*$/gm, "").replace(/^\s{0,3}>\s?/gm, "").match(/(?:[<>]=?|[\u2264\u2265\u00B1=\u2248~])\s*\d|(?<![\p{L}\p{N}])[-\u2212]\d|\d\s*[%\u2030\u20AC$]|[\u20AC$]\s*\d/gu)?.map((x) => x.replace(/\s+/g, "")).join(" ") ?? "";
function sameContent(before, after) {
  const flat = (s) => lines(s).map((l) => l.trimEnd()).join("\n"), was = flat(before), now = flat(after), x = blocksOf(before), y = blocksOf(after);
  if (x.some((b) => !y.some((c) => c.text === b.text && (c.kind === b.kind || !b.kind))) || y.some((c) => !was.includes(c.text) || (c.kind === "mermaid" && !x.some((b) => b.text === c.text)))) return false;
  if (spansOf(before).some((c) => !now.includes(c)) || spansOf(after).some((c) => !was.includes(c))) return false;
  return signsOf(before) === signsOf(after);
}

// The words stay the same (in the same order): only markup, whitespace and punctuation change. A table of contents
// may be added: a heading for it, and lines that link to headings the text already has.
export function layoutOnly(before, after) {
  if (before === after || !sameContent(before, after)) return false;
  const heads = new Set(lines(before).map((l) => HEADING.exec(l)?.[1]).filter(Boolean).map((h) => words(h).join(" ").toLowerCase()));
  const hadToc = lines(before).some((l) => TOC_HEAD.test(l));
  const rest = lines(after).filter((l) => {
    if (!hadToc && TOC_HEAD.test(l)) return false;
    const m = TOC_LINE.exec(l);
    return !(m && heads.has(words(m[1]).join(" ").toLowerCase()) && !lines(before).some((x) => x.trim() === l.trim()));
  }).join("\n");
  // The line of a code block with the name of its language is markup.
  const bare = (s) => lines(s).filter((l) => !/^\s{0,3}(`{3,}|~{3,})\s*[\w+#.-]{0,20}\s*$/.test(l)).join("\n");
  const x = words(bare(before)), y = words(bare(rest));
  return x.length === y.length && x.every((w, i) => w === y[i]);
}

// Levenshtein distance, for short strings only (a few words).
function distance(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// Spelling and grammar: the words of the text, with a few small changes. Each change replaces at most 3 words by at
// most 3 words, within a few letters (at most 3, or 40% of the longest side); at most one change per 8 words, and
// never more than a quarter of the words. Punctuation and whitespace are free. A number and a word that turns a sentence
// around ("niet", "geen", "not") are no spelling: those stay, in the same order.
const HARD = /^(niet|geen|nooit|nimmer|zonder|wel|altijd|not|no|never|without|always|cannot)$|n['\u2019]t$|\d/i;
export function spellingOnly(before, after) {
  if (before === after || !sameContent(before, after)) return false;
  const hard = (s) => words(s).filter((w) => HARD.test(w)).join(" ").toLowerCase();
  if (hard(before) !== hard(after)) return false;
  const x = words(before), y = words(after);
  if (!x.length) return false;
  let i = 0, j = 0, hunks = 0, changed = 0;
  const same = (p, q, k) => { for (let d = 0; d < k; d++) if (x[p + d] !== y[q + d]) return false; return true; };
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; continue; }
    // Find the nearest point where both run on together again (2 equal words, or the end of both).
    let best = null;
    for (let total = 0; total <= 6 && !best; total++) {
      for (let k = 0; k <= Math.min(3, total); k++) {
        const l = total - k;
        if (l > 3) continue;
        const atEnd = i + k === x.length && j + l === y.length;
        const tail = Math.min(2, x.length - (i + k), y.length - (j + l));
        if (atEnd || (tail > 0 && same(i + k, j + l, tail) && (tail === 2 || i + k + tail === x.length || j + l + tail === y.length))) { best = [k, l]; break; }
      }
    }
    if (!best) return false;
    const [k, l] = best;
    const a = x.slice(i, i + k).join(" "), b = y.slice(j, j + l).join(" ");
    if (distance(a, b) > Math.max(3, Math.ceil(0.4 * Math.max(a.length, b.length)))) return false;
    hunks++; changed += Math.max(k, l);
    i += k; j += l;
  }
  return hunks > 0 && hunks <= Math.max(1, Math.ceil(x.length / 8)) && changed <= Math.max(3, Math.ceil(x.length / 4));
}

// ---- Which checks apply to which file ----
export const TEXT_EXT = /\.(md|markdown|txt|adoc|asciidoc|rst|tex)$/i;
export const IDE_FILE = /(^|[\\/])(\.vscode|\.idea)[\\/]|(^|[\\/])launchSettings\.json$/i;
export const CSPROJ = /\.(csproj|fsproj|vbproj)$/i;

// The kinds of change a write is, in the order the guard tries them: [{ rule, kind, detail? }]. `code` says whether the
// file is code (the guard's CODE_EXT). Only kinds whose check passes are returned.
export function classify({ file, before, after, code = false }) {
  const f = String(file ?? "");
  const out = [];
  if (typeof before !== "string" || typeof after !== "string" || before === after) return out;
  if (CSPROJ.test(f)) { if (csprojOnly(before, after)) out.push({ rule: "graded.order.project-settings", kind: "csproj" }); return out; }
  if (TEXT_EXT.test(f)) {
    if (layoutOnly(before, after)) out.push({ rule: "graded.order.text-layout", kind: "layout" });
    if (spellingOnly(before, after)) out.push({ rule: "graded.hand.spelling", kind: "spelling" });
    return out;
  }
  if (!code) return out;
  if (formatOnly(before, after)) out.push({ rule: "graded.order.format", kind: "format" });
  const r = renameOnly(before, after);
  if (r) {
    out.push({ rule: "graded.order.rename", kind: "rename", detail: r.map, ...(r.text ? { text: true } : {}) });
    // A test name that only gets a test case ID (TC01_..., ..._TC_01) is also linking IDs.
    if (!r.text && r.map.every(([o, n]) => n.includes(o) && /^[_-]?[A-Za-z]{1,5}[-_]?\d{1,4}[_-]?$/.test(n.replace(o, "")))) out.push({ rule: "graded.hand.test-ids", kind: "rename", detail: r.map });
  }
  if (testIdsOnly(before, after)) out.push({ rule: "graded.hand.test-ids", kind: "test-ids" });
  if (removalOnly(before, after)) out.push({ rule: "graded.order.remove", kind: "remove" });
  if (namespaceOnly(before, after)) out.push({ rule: "graded.order.move", kind: "namespace" });
  if (reorderOnly(before, after)) out.push({ rule: "graded.order.move", kind: "reorder" });
  return out;
}
