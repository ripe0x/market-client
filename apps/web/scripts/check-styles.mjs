// Fails when a style escapes the scale in app/tokens.css (STYLE_GUIDE §3, §4):
// - CSS: font-size, font shorthand sizes and letter-spacing must use tokens; padding, margin and
//   gap may use only spacing tokens, 0, or 1px/2px hairline nudges.
// - TSX: inline style objects may not set type, colour or spacing (dynamic widths and alignment are fine).
// - TSX: UI strings may not use retired words (lib/words.ts): bare "token", "right", "ticket",
//   "voucher", "residual", "execute". UI strings are JSX text and quoted strings that contain a space or start with a capital.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const files = ["app", "components"].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true }).map((f) => join(dir, f)),
);

const cssRules = [
  [/font-size:[^;]*\d(px|r?em)\b/, "font-size must be a --t-* token"],
  [/font:[^;]*\b\d+(\.\d+)?px/, "font shorthand size must be a --t-* token"],
  [/letter-spacing:[^;]*\d(px|r?em)\b/, "letter-spacing must be a --track-* token"],
  [/(?:padding|margin|gap)[a-z-]*:[^;]*\b([3-9]|\d{2,})px/, "spacing must be a --s-* token"],
];
const tsxRule = /style=\{\{[^}]*\b(fontSize|fontWeight|letterSpacing|lineHeight|color|padding\w*|margin\w*|gap)\s*:/;
const retired = /(?<!Actions )\btokens?\b|\brights?\b|\btickets?\b|\bvouchers?\b|\bresidual\b|\bexecut(e|es|ed|ing|or|ion)\b/i;
const uiStrings = (line) =>
  /^\s*(import|\/\/|\*|\/\*)/.test(line)
    ? []
    : [
        ...[...line.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]),
        ...[...line.matchAll(/"([^"]*)"|`([^`]*)`|'([^']*)'/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, "")).filter((t) => /\s/.test(t) || /^[A-Z][a-z]/.test(t)),
      ];
// The OG image renders through next/og, which takes inline styles only. The contract docs name
// contract functions and fields (execute, tokenURI), so the UI vocabulary does not apply there.
const tsxHits = (line, file) => [
  ...(!/(?:opengraph-image|api\/share\/.*route)\.tsx$/.test(file) && tsxRule.test(line) ? ["inline style sets type, colour or spacing; use a module class"] : []),
  ...(!file.startsWith("app/docs/") && uiStrings(line).some((t) => retired.test(t)) ? ["UI string uses a retired word; see lib/words.ts"] : []),
];

const errors = [];
for (const file of files) {
  if (file.endsWith("tokens.css")) continue;
  const isCss = file.endsWith(".css");
  if (!isCss && !file.endsWith(".tsx")) continue;
  readFileSync(join(root, file), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const hits = isCss ? cssRules.filter(([re]) => re.test(line)).map(([, msg]) => msg) : tsxHits(line, file);
      for (const msg of hits) errors.push(`${file}:${i + 1}: ${msg}\n    ${line.trim()}`);
    });
}
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} style value(s) off the scale or retired word(s). See app/tokens.css and lib/words.ts.`);
  process.exit(1);
}
console.log("styles: all values on the scale");
