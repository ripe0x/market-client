// Fails when a style escapes the scale in app/tokens.css (STYLE_GUIDE §3, §4):
// - CSS: font-size, font shorthand sizes and letter-spacing must use tokens; padding, margin and
//   gap may use only spacing tokens, 0, or 1px/2px hairline nudges.
// - TSX: inline style objects may not set type, colour or spacing (dynamic widths and alignment are fine).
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

const errors = [];
for (const file of files) {
  if (file.endsWith("tokens.css")) continue;
  const isCss = file.endsWith(".css");
  if (!isCss && !file.endsWith(".tsx")) continue;
  readFileSync(join(root, file), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const hits = isCss ? cssRules.filter(([re]) => re.test(line)).map(([, msg]) => msg) : tsxRule.test(line) ? ["inline style sets type, colour or spacing; use a module class"] : [];
      for (const msg of hits) errors.push(`${file}:${i + 1}: ${msg}\n    ${line.trim()}`);
    });
}
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} style value(s) off the scale. See app/tokens.css.`);
  process.exit(1);
}
console.log("styles: all values on the scale");
