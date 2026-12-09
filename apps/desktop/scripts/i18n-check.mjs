// Confere se todo texto da interface marcado com t("…") tem tradução em inglês e espanhol.
// Roda no `npm run lint`. Texto novo: escreva em português com t() e acrescente a tradução
// em src/i18n/en.ts e src/i18n/es.ts (mesmas {variáveis}).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const src = new URL("../src/", import.meta.url).pathname;
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

/** Lê o objeto exportado de en.ts/es.ts. */
function dict(file) {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const out = new Map();
  const visit = (n) => {
    if (ts.isPropertyAssignment(n) && ts.isStringLiteral(n.name) && ts.isStringLiteral(n.initializer)) out.set(n.name.text, n.initializer.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const used = new Map();
for (const file of walk(src).filter((f) => /\.tsx?$/.test(f) && !f.includes("/i18n/"))) {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "t") {
      const a = n.arguments[0];
      if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) {
        if (!used.has(a.text)) used.set(a.text, `${file.slice(src.length)}:${sf.getLineAndCharacterOfPosition(a.getStart(sf)).line + 1}`);
      } else if (a) {
        console.error(`src/${file.slice(src.length)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: t() precisa de texto fixo (use variáveis: t("Olá {nome}", { nome }))`);
        process.exitCode = 1;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}

const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const hasWords = (s) => /\p{L}{2,}/u.test(s.replace(/\{\w+\}/g, ""));
for (const lang of ["en", "es"]) {
  const d = dict(join(src, "i18n", `${lang}.ts`));
  for (const [key, where] of used) {
    if (!hasWords(key)) continue;
    const tr = d.get(key);
    if (tr === undefined) {
      console.error(`src/${where}: sem tradução (${lang}): ${JSON.stringify(key)}`);
      process.exitCode = 1;
    } else if (vars(tr) !== vars(key)) {
      console.error(`src/i18n/${lang}.ts: variáveis diferentes em ${JSON.stringify(key)}`);
      process.exitCode = 1;
    }
  }
}
if (!process.exitCode) console.log(`i18n: ${used.size} textos com tradução em en e es.`);
