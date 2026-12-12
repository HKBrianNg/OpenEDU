// desktop-v2-plugin/scripts/build-plugin.mjs
//
// 一次只打一个插件，产出可直接安装的自包含 ESM bundle。
// 用法：npm --prefix desktop-v2-plugin run build:plugin -- games-tictactoe

import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2] ?? 'games-tictactoe';
if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error(`Invalid plugin id: ${id}`);

const pluginDir = resolve(root, 'plugins', id);
const manifest = JSON.parse(await readFile(join(pluginDir, 'manifest.json'), 'utf8'));
if (manifest.id !== id) {
  throw new Error(`manifest.id (${manifest.id}) 与目录名 (${id}) 不一致`);
}

const entry = resolve(pluginDir, manifest.entry ?? 'src/index.tsx');
const outDir = resolve(root, 'dist', 'plugins', id, manifest.version);
const outfile = join(outDir, 'index.js');
const catalogUrl = `https://cdn.jsdelivr.net/gh/HKBrianNg/img-library@main/openEDU/plugins/${id}/${manifest.version}/index.js`;

// 平台在 desktop-v2/src/main.tsx 把 React 挂到 globalThis.__OPENEDU_REACT__。
// bundle 的 React 用法全部从它取，避免打包出第二份 React 导致 Invalid hook call。
const reactExports = Object.keys(require('react')).filter(
  (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && name !== 'default',
);

const reactShim = {
  name: 'openedu-react-shim',
  setup(b) {
    b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'openedu-react' }));
    b.onLoad({ filter: /.*/, namespace: 'openedu-react' }, () => ({
      contents: [
        'const React = globalThis.__OPENEDU_REACT__;',
        "if (!React) throw new Error('OpenEDU React runtime is not available');",
        ...reactExports.map((name) => `export const ${name} = React.${name};`),
        'export default React;',
      ].join('\n'),
      loader: 'js',
    }));
  },
};

const inlineCss = {
  name: 'openedu-inline-css',
  setup(b) {
    // 平台只下载 bundle 指向的 index.js，不会加载 esbuild 另出的 index.css。
    // 把 CSS 变成 JS 模块，运行时注入 <style>，样式才能跟着单个 bundle 生效。
    b.onLoad({ filter: /\.css$/ }, async (args) => {
      const css = await readFile(args.path, 'utf8');
      return {
        contents: [
          'const style = document.createElement("style");',
          `style.textContent = ${JSON.stringify(css)};`,
          `style.dataset.openeduPlugin = ${JSON.stringify(id)};`,
          'document.head.appendChild(style);',
          'export default {};',
        ].join('\n'),
        loader: 'js',
      };
    });
  },
};

await mkdir(outDir, { recursive: true });
const sideCss = outfile.replace(/\.js$/, '.css');
await rm(sideCss, { force: true });
await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2020',
  jsx: 'transform',
  jsxFactory: '__OPENEDU_REACT__.createElement',
  jsxFragment: '__OPENEDU_REACT__.Fragment',
  // 工程 tsconfig 是 jsx: react-jsx，会盖掉上面的 jsx 设置并塞进一份 react/jsx-runtime。
  tsconfigRaw: {
    compilerOptions: {
      jsx: 'react',
      jsxFactory: '__OPENEDU_REACT__.createElement',
      jsxFragmentFactory: '__OPENEDU_REACT__.Fragment',
    },
  },
  plugins: [reactShim, inlineCss],
  logLevel: 'info',
});

const text = await readFile(outfile, 'utf8');
const leftoverImports = text.match(/^\s*import\s+[^;]*?\s+from\s+["'][^./][^"']*["']/gm);
if (leftoverImports) {
  throw new Error(`产物仍含裸模块依赖，平台 Blob URL 无法解析：\n${leftoverImports.join('\n')}`);
}
if (existsSync(sideCss)) {
  throw new Error(`CSS 被单独输出到 ${sideCss}，平台不会加载；请检查 inlineCss 插件`);
}

const { size } = await stat(outfile);
console.log(`\n产物: ${outfile}`);
console.log(`大小: ${size} bytes`);
console.log(`catalog.json 的 bundle 值: ${catalogUrl}`);
console.log(`对应上传位置: img-library/openEDU/plugins/${id}/${manifest.version}/index.js（手动上传）`);
