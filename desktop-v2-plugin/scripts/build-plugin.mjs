// desktop-v2-plugin/scripts/build-plugin.mjs
//
// 一次只打一个插件，产出可直接安装的自包含 ESM bundle。
// 用法：npm --prefix desktop-v2-plugin run build:plugin -- games-tictactoe

import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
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
// manifest.json 是唯一版本源；img-library 是与本仓库同级的独立仓库，可用 OPENEDU_CATALOG 覆盖。
const catalogFile = process.env.OPENEDU_CATALOG
  ? resolve(process.env.OPENEDU_CATALOG)
  : resolve(root, '..', '..', 'img-library', 'openEDU', 'plugins', 'catalog.json');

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

// Vite 的 import.meta.glob 不属于标准 ESM，esbuild 会原样留在产物里，浏览器执行即报错。
// 改成对同目录 assets 的相对动态 import；平台 absolutizeBundleImports 会把它们
// 改写成 bundle URL 下的绝对地址，仍然保持按年级按需加载，不必把几 MB 数据塞进 bundle。
const globAssets = [];
const globCall = /import\.meta\.glob\(\s*(['"])([^'"]+)\1\s*\)/g;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const splitGlobAssets = {
  name: 'openedu-import-meta-glob',
  setup(b) {
    b.onResolve({ filter: /^\.\/assets\// }, (args) => ({ path: args.path, external: true }));
    b.onLoad({ filter: /\.tsx?$/ }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      if (!source.includes('import.meta.glob')) return null;
      const contents = source.replace(globCall, (_match, _quote, pattern) => {
        const relDir = dirname(pattern);
        const group = basename(relDir);
        const sourceDir = resolve(dirname(args.path), relDir);
        const matcher = new RegExp(`^${basename(pattern).split('*').map(escapeRe).join('.*')}$`);
        const files = [];
        for (const name of readdirSync(sourceDir)) {
          if (!matcher.test(name)) continue;
          files.push(name);
          globAssets.push({ from: join(sourceDir, name), to: join('assets', group, name) });
        }
        if (!files.length) throw new Error(`import.meta.glob 没有匹配到文件：${pattern}`);
        return [
          '({',
          ...files.sort().map(
            (name) =>
              `  ${JSON.stringify(`${relDir}/${name}`)}: () => import(${JSON.stringify(`./assets/${group}/${name}`)}),`,
          ),
          '})',
        ].join('\n');
      });
      return { contents, loader: args.path.endsWith('.tsx') ? 'tsx' : 'ts' };
    });
  },
};

const copyGlobAssets = async (targetDir) => {
  for (const asset of globAssets) {
    const dest = join(targetDir, asset.to);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(asset.from, dest);
  }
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
  plugins: [reactShim, inlineCss, splitGlobAssets],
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
if (text.includes('import.meta.glob')) {
  throw new Error('产物仍含 import.meta.glob，平台无法执行；请检查 splitGlobAssets 插件');
}
await copyGlobAssets(outDir);

const { size } = await stat(outfile);
console.log(`\n产物: ${outfile}`);
console.log(`大小: ${size} bytes`);
console.log(`catalog.json 的 bundle 值: ${catalogUrl}`);

if (!existsSync(catalogFile)) {
  console.log(`未找到 catalog.json（${catalogFile}），跳过同步；可用 OPENEDU_CATALOG 指定路径`);
} else {
  const catalog = JSON.parse(await readFile(catalogFile, 'utf8'));
  if (!Array.isArray(catalog.plugins)) throw new Error(`catalog.json 缺少 plugins 数组：${catalogFile}`);

  // 每次构建都顺带对齐全部条目的 version，manifest.json 是唯一版本源。
  const aligned = [];
  for (const dirent of await readdir(join(root, 'plugins'), { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const file = join(root, 'plugins', dirent.name, 'manifest.json');
    if (!existsSync(file)) continue;
    const { id: pluginId, version } = JSON.parse(await readFile(file, 'utf8'));
    const target = catalog.plugins.find((p) => p?.id === pluginId);
    if (target && target.version !== version) {
      target.version = version;
      aligned.push(`${pluginId} → ${version}`);
    }
  }

  const item = catalog.plugins.find((p) => p?.id === id);
  if (!item) throw new Error(`catalog.json 中缺少 ${id} 条目：${catalogFile}`);
  item.version = manifest.version;
  item.bundle = catalogUrl;
  await writeFile(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

  const publishDir = join(dirname(catalogFile), id, manifest.version);
  await mkdir(publishDir, { recursive: true });
  await copyFile(outfile, join(publishDir, 'index.js'));
  await copyGlobAssets(publishDir);

  console.log(`已同步 catalog.json: ${id} version=${manifest.version}, bundle=${catalogUrl}`);
  if (globAssets.length) console.log(`已同步按需资源 ${globAssets.length} 个到 ${join(publishDir, 'assets')}`);
  if (aligned.length) console.log(`已对齐其它 ${aligned.length} 个条目版本: ${aligned.join(', ')}`);
  console.log(`已同步产物: ${join(publishDir, 'index.js')}（img-library 的 commit/push 仍需手动）`);
}
