// For Node: load state modules without the PS5 host, but with a FileSystem that keeps what it is
// written, so a test can play the other process that saves a setting.
import { pathToFileURL } from 'node:url';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const react = pathToFileURL(resolvePath(here, '../../ps5-react/node_modules/react/index.js')).href;
const core = `data:text/javascript,${encodeURIComponent(`
  const files = new Map();
  export const FileSystem = {
    dataDir: "/data",
    exists: (path) => files.has(path),
    readFile: (path) => files.get(path) ?? "",
    writeFile: (path, data) => { files.set(path, String(data)); },
    mkdir: () => {},
    rename: (from, to) => { files.set(to, files.get(from) ?? ""); files.delete(from); },
    remove: (path) => { files.delete(path); },
    stat: () => null,
    readDir: () => []
  };
  export const Platform = { OS: "desktop", isHeadless: false };
  export const Http = {};
`)}`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@ps5-react/core') return { url: core, shortCircuit: true };
  if (specifier === 'react') return { url: react, shortCircuit: true };
  return nextResolve(specifier, context);
}
