# AI Context — 本项目架构约定

## i18n 规范
- 目录：src/i18n/modules/模块名/
- 每个模块：index.ts 聚合子文件
- 子文件 export：zh / zhTW / en（具名，不用 default）
- key 命名：模块.子域.功能.title|desc（全扁平，点分隔）
- 顶层：src/i18n/index.ts 合并所有模块到 messages
- 新增模块 checklist：建目录 → 写子文件 → index.ts 聚合 → 顶层 import+展开

## 路由规范
- kebab-case：/english/english-word、/dashboard/learning-results
- 页面文件：desktop/src/pages/模块/功能/index.tsx
- 组件 export：export function（不用 default）
- 删 onExit prop，统一用路由导航
- 保留 .xxx-scroll 外层容器 + CSS 文件

## 菜单配置
- desktop/src/config/primaryMenu.ts
- featureId: kebab-case，route 与路由一致
- children 为空 = 叶子节点，有 children = 父导航

## 进度系统
- useProgress hook 路径：../EnglishWord/hooks/useProgress
- 默认保留进度系统，除非明确要求砍掉
- 状态：pending / learning / mastered

## 移动端
- desktop 端不需要 useIsMobile，全部走桌面布局

## 导入层级
- 统一 3 层：../../../utils/、../../../store/、../../../hooks/
- locale 判断用 'zh-CN'（不用 'zh'）

## 新增功能标准流程
1. 建页面组件（export function, .scroll 容器, CSS）
2. 注册路由
3. 加菜单入口（primaryMenu.ts）
4. 加 i18n（modules/模块名/功能.ts + index.ts 聚合 + 顶层展开）
5. Web / Desktop 都有的功能：先改 desktop，静态检查 / 测试通过后再同步 web；两端都确认可用后，更新下方「修改历史」。

## 上线顺序
1. 先上 img-library（内容数据 / Release JSON）
2. 确认内容没问题后上 desktop
3. desktop 也没问题后才上 web

## 修改历史
- 2026-12-05
  - 首页卡片打开系统介绍页 `/about`，功能列表拆到 `/about/features`。
  - 功能列表按模块折叠，支持「全部展开 / 全部收起」；体育的 YouTube / WeChat 两个子卡片分别列出。
  - 书籍模块再加一层：在「幼稚园图书」下分别列出「幼稚园中文课程1」「幼稚园歌曲」。
  - 新增 Web / Desktop 同步流程：先 desktop，验证通过再 web，完成后更新本节。
  - 系统介绍页改为 3 个 Tab：系统介绍 / 功能列表 / 软件更新历史；功能列表默认收起，`/about/features` 直达时自动打开功能列表 Tab。
  - 软件更新历史改为可折叠条目，当前版本从 `VITE_DATA_VERSION` 读取并显示。
  - `VITE_DATA_VERSION` 改为 1.0.0；更新历史内容移入 `img-library/openEDU/Release/release.json`（Web / Desktop 共用），只保留「系统初始版」。
  - 软件更新历史支持从 `release.json` 的 `downloads[]` 读取下载地址；Web / Desktop 显示安装包下载按钮。当前 `url` 指向 OneDrive 分享链接；后续更换下载源只需改 `downloads[0].url`。
  - `electron-builder` 要求完整三段式版本号，桌面端 Release 使用 `1.0.0`，GitHub tag 建议使用 `v1.0.0`。
  - 桌面端下载按钮改用 `app:open-external` 通过系统浏览器打开，避免 `target="_blank"` 触发 `about:blank#blocked` 或弹出窗口拦截。
  - 中文儿歌 / 英文儿歌 / 中文流行歌 / 英文流行歌共用的 `SongsPage` 增加「更新」按钮，点击后带 `refresh` 参数重新拉取当前课程 `data.json` 以绕过浏览器缓存；Web / Desktop 同步。
  - Desktop 歌曲管理增加歌词文本编辑器：可读取 / 写回 `<courseId>/lyric/*.lrc`，并提供「整理为 :zh 格式」把已有中文行按上一行英文的时间戳转成 `:zh`，再给缺翻译的英文行补空 `:zh`；不自动翻译。保存歌词、编辑歌曲保存、新增歌曲、替换歌词、在线导入五条写入路径都会自动执行该整理。`:zh` 规则抽到 `src/pages/music/shared/lrcZh.ts` 共用。Web 无本地写能力，仍走 CDN 数据流程。
- 2026-12-06
  - 网络导入歌曲时，如果歌曲海页面没有 LRC，自动用 LRCLIB 公开 API 查找同步歌词；只取 `syncedLyrics`，不自动翻译，写盘前仍统一整理为 `:zh`。预览界面显示歌词来源（歌曲海 / LRCLIB / 未找到同步歌词），导入阶段再做一次兜底查找。
  - 修复 `songs:detail` 返回对象里 `duration` 字段重复的问题。