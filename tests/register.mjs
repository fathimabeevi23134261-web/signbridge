// Lets `node --test` run the app's TypeScript modules directly (Node strips
// types natively). Resolves the "@/..." alias and extensionless imports.
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const EXTS = [".ts", ".tsx", "/index.ts"];

function withExtension(path) {
  if (existsSync(path) && statSync(path).isFile()) return path;
  for (const ext of EXTS) if (existsSync(path + ext)) return path + ext;
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) {
      const found = withExtension(SRC + specifier.slice(2));
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const found = withExtension(fileURLToPath(new URL(specifier, context.parentURL)));
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
