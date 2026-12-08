# 状态地图（dsh-status-map）

[![npm version](https://img.shields.io/npm/v/dsh-status-map)](https://www.npmjs.com/package/dsh-status-map)
[![npm downloads](https://img.shields.io/npm/dm/dsh-status-map)](https://www.npmjs.com/package/dsh-status-map)
[![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

一个 DeepSeek Harness Web 客户端插件。它在会话的 View 标签栏中新增「状态地图」，把一次问答画成一个流程节点，支持缩放、平移、分叉分支并列显示，以及独立的主题配色。

## 功能

- **自适应网格布局**：问答对按列排布（通常 3 列 × N 行），提问与实施在同一行左右并列；提问到下一个提问的连线沿列向下，跨列后继续下一段。布局会随会话长度调整列数，尽量填满画布。
- **分叉分支**：节点上的「从此处继续 / 从此回答后继续」会在当前位置 fork 会话；子会话的流程会作为并列泳道显示在父会话同一张图上，虚线连到分叉点。
- **画布操作**：滚轮缩放、拖拽平移、缩略图与缩放控件；节点可拖动，位置在流式更新时保留。
- **主题切换**：画布右上角的主题按钮提供「跟随系统 / 浅色 / 深色 / 自定义」。自定义可编辑强调色、背景、卡片、嵌套层、文字与次要文字；设置仅作用于本视图，不改变软件全局主题。
- 视图读取框架已组装的 Chat 快照，不自行重放原始事件，也不写入会话日志。

## 安装（一条命令）

推荐从 npm 安装，版本由 `package.json` 提供，官方插件市场会自动识别并提示更新：

```sh
dsh plugin --profile desktop add dsh-status-map
```

从 GitHub 源码安装也可以：

```sh
dsh plugin --profile desktop add github:lhgo-net/dsh-status-map
```

- 将 `desktop` 换成你的 profile 名（例如 Web 版可能是 `web`）。`--profile` 要写在 `add` 之前。
- 用 `dsh plugin --help` 查看帮助。
- 安装后刷新 Web GUI，打开任一会话，在 View 标签中选择「状态地图」。
- 升级到最新版：`dsh plugin --profile desktop update dsh-status-map@latest`
- 卸载：`dsh plugin --profile desktop remove dsh-status-map`

## 版本与自动更新

版本号只写在 `package.json` 的 `version` 字段，README、市场条目和构建产物里都不写死版本。发布到 npm 后，官方目录会通过 `repository` 字段把 npm 包关联到本仓库，自动读取 registry 上的最新版本；`dsh-market` 的更新检查也会据此提示可升级。日常改版本只需 `npm version patch|minor|major` 再 `npm publish`，不需要改市场条目。

## 从源码重新构建

仓库已包含构建好的 `client.js`，普通安装无需构建。只有修改 `src/client-entry.js` 后才需要：

```sh
pnpm install
pnpm exec node build.mjs
```

`build.mjs` 会把 React Flow 及其 CSS 打包进 `client.js`；React、React DOM、React JSX runtime 使用宿主提供的版本。重新构建后刷新页面即可生效。

## 本地预览流程

开发时把当前 profile 的插件改为**本地路径安装**（`dsh plugin --profile desktop add /绝对路径/dsh-status-map`），它会在 profile 的 `node_modules` 里建立指向工作区的软链。之后每次改动只需：

1. 修改 `src/client-entry.js`
2. `pnpm exec node build.mjs` 重新生成 `client.js`
3. `node --check client.js` 做语法检查
4. 在 DSH Web GUI 里硬刷新（Cmd/Ctrl+Shift+R）

无需重复安装。发布前再跑一次完整检查并确认功能，然后才 `npm version` / `npm publish`；正式发布后安装会变成 npm 包快照，预览需重新改回本地路径安装。

## 文件说明

| 文件 | 作用 |
|---|---|
| `package.json` | bundle 清单与 `dsh.client` 声明 |
| `cordis.patch.yml` | 插入 `dsh-status-map` 插件行 |
| `index.js` | Host 半（本插件无需 Host 逻辑） |
| `client.js` | 已打包好的浏览器插件入口 |
| `src/client-entry.js` | 可读源码 |
| `build.mjs` | 打包脚本 |
| `locale/` | 插件管理中显示的标题与描述 |
| `icon.svg` | 插件图标 |
| `pnpm-lock.yaml` | 构建依赖锁文件 |

`node_modules/` 已在 `.gitignore` 中，不会提交到仓库。
