import { build } from 'esbuild';
import { readFile, writeFile, mkdir, rename, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const entry = 'public/app.js';
const output = join(root, 'dist');
const temp = await mkdtemp(join(root, '.client-'));
try {
  const { metafile } = await build({
    absWorkingDir: root, entryPoints: [entry], outdir: temp,
    entryNames: '[hash]', chunkNames: '[hash]', bundle: true, splitting: true,
    format: 'esm', target: 'es2022', minify: true, sourcemap: false,
    charset: 'utf8', metafile: true, legalComments: 'inline',
    external: ['/vendor/markdown-it.mjs', '/vendor/markdown-it.mjs?retry=1'],
    plugins: [{
      name: 'browser-imports',
      setup(api) {
        api.onResolve({ filter: /^\.\/vendor\/katex-/ }, ({ path }) =>
          ({ path: path.slice(1), external: true }));
        api.onResolve({ filter: /\.js\?retry=1$/ }, ({ path, resolveDir }) =>
          ({ path: resolve(resolveDir, path.split('?')[0]), suffix: '?retry=1' }));
      }
    }]
  });
  const main = Object.entries(metafile.outputs).find(([, info]) => info.entryPoint === entry);
  if (!main) throw new Error('Missing client entry');
  const script = relative(temp, resolve(root, main[0]));
  const html = await readFile(join(root, 'public/index.html'), 'utf8');
  if (!html.includes('src="/app.js"')) throw new Error('Missing script tag');
  await writeFile(join(temp, 'index.html'), html.replace('src="/app.js"', 'src="/build/' + script + '"'));
  await mkdir(output, { recursive: true });
  for (const name of Object.keys(metafile.outputs)) {
    const file = resolve(root, name);
    await rename(file, join(output, relative(temp, file)));
  }
  await rename(join(temp, 'index.html'), join(output, 'index.html'));
} finally {
  await rm(temp, { recursive: true, force: true });
}
