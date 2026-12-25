// Lets node tests import app modules that use the "@/" alias, type-only imports and JSON files.
// Import this file first, then load the module with `await import("@/lib/...")`.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
    const base = fileURLToPath(new URL(specifier.slice(2), SRC));
    const file = [base, `${base}.ts`, `${base}.tsx`].find((path) => /\.\w+$/.test(path) && existsSync(path));
    if (!file) throw new Error(`Cannot find ${specifier}`);
    return { url: pathToFileURL(file).href, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(SRC.href) || url.endsWith(".test.ts")) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), "utf8");
    if (url.endsWith(".json")) return { format: "module", source: `export default ${source}`, shortCircuit: true };
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
