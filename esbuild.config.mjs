import * as esbuild from 'esbuild';
import { mkdir, copyFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const production = process.argv.includes('production');
const context = await esbuild.context({
  entryPoints: ['src/main.ts'],
  bundle: true,
  plugins: [{
    name: 'embedded-diff-worker',
    setup(build) {
      build.onResolve({ filter: /^bmd:diff-worker$/ }, () => ({ path: 'diff-worker', namespace: 'bmd-worker' }));
      build.onLoad({ filter: /^diff-worker$/, namespace: 'bmd-worker' }, async () => {
        const worker = await esbuild.build({ entryPoints: ['src/diff-worker.ts'], bundle: true, write: false,
          platform: 'browser', format: 'esm', target: 'es2022', metafile: true });
        return { contents: `export default ${JSON.stringify(worker.outputFiles[0].text)};`, loader: 'js',
          watchFiles: Object.keys(worker.metafile.inputs).map(path => resolve(path)) };
      });
    },
  }],
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  outfile: 'main.js',
  sourcemap: production ? false : 'inline',
  logLevel: 'info',
  banner: { js: `/*! Better MD Diff\n${await readFile('LICENSE', 'utf8')}\nBundled dependency: vscode-diff (VS Code advanced diff)\n${await readFile('node_modules/vscode-diff/LICENSE.txt', 'utf8')}\n${await readFile('licenses/vscode.txt', 'utf8')}\n*/` },
});

if (production) {
  await context.rebuild();
  await context.dispose();
  await mkdir('dist/better-md-diff', { recursive: true });
  for (const file of ['main.js', 'manifest.json', 'styles.css']) {
    await copyFile(file, `dist/better-md-diff/${file}`);
  }
} else {
  await context.watch();
}
