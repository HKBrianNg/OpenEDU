import * as ReactRuntime from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { progressApi } from './platformApis';
import type { ProgressApi } from '../../desktop-v2-plugin/shared/pluginTypes';

// 插件 bundle 以 Blob URL 载入，无法解析裸模块 'react'。
// 把平台自己的 React 暴露出去，插件构建时用 shim 复用它，避免两份 React 导致 Invalid hook call。
(globalThis as typeof globalThis & { __OPENEDU_REACT__?: typeof ReactRuntime }).__OPENEDU_REACT__ =
  ReactRuntime;

// 插件 shared/english/progress.ts 不经过 ctx，直接复用平台这份进度 API。
(globalThis as typeof globalThis & { __OPENEDU_PROGRESS_API__?: ProgressApi }).__OPENEDU_PROGRESS_API__ =
  progressApi;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
