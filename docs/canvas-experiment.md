# 离线画布提交图实验（experiment/commit-graph）

## 范围

首页「提交图」上新增「打开画布实验版」。新页面使用原生 HTML/CSS、DOM 文本与 Canvas 绘图，不生成 PNG、Base64 图片或位图字体。原图片提交图与所有 Git 操作保留，作为旧客户端降级路径。

画布版使用独立的分页和范围状态：默认最近 10 条，「加载更多」每次增加 10 条，最多 120 条；支持全部引用与当前分支。点击提交通过已有的差异页打开该提交的全部文件差异。画布只显示注入的真实 Git 数据，不含示例仓库或凭据。

## 当前实现

- `canvas/`：静态网页与 Canvas 曲线、节点绘制。
- `canvas/host.js`：正式 `window.dshCanvas` 适配；注册 `onInit` / `onPatch` / `onTheme`，同步调用 `ready()`，按钮走 `invoke()`。不伪造 nonce、seq 或自建网络通道。此脚本先于绘图脚本执行，提前 init/patch 保留到绘图可用时。
- `canvas-smoke/`：独立的「画布自检」入口，只等待 App 注入接口、发送 ready 并显示收到 init；没有 Git 数据读取、绘图代码、仓库操作或自有心跳计时器。画布不可用仍回退原面板。
- `lib/canvas-data.js`：读取真实 Git 提交，输出不含 PNG 的 JSON。
- `lib/index.js`：`ctx.dshGo.canvas('commit-graph', { data, actions })` 注册；后台仓库刷新时也推送画布数据。
- 清单声明 `capabilities: ["canvas", "hooks"]` 和 `canvases`。画布不可用时回退到 `home`。
- 原面板入口在 `nav.open` 打开画布，不支持画布时由宿主降级到原面板。

## 实测与限制

使用 6 个测试覆盖真实临时 Git 仓库（分支、合并双父节点、分页、范围切换、大小上限、提交打开）、本机桥协议、Canvas/DOM 契约以及 App 正式画布引导代码。后者验证 ready、init/state.patch、中英文、原生 invoke 与 RPC 错误；清单检查无错误，仅有已有暗色强调色对比度自动校正提示。

### “插件画布已停止响应”的原因与修复

真机截图确认了此错误。上游 `v2.2.0-run.2` 的 `CanvasTiming.readyTimeout` 是 **5 秒**；`CanvasHost` 等不到 `CanvasReady` 就释放页面。此版 App 的注入引导代码只处理心跳，**不会自动发送 ready**。旧原型没有调用 `window.dshCanvas.ready()`，因此不能完成加载。

已按正式接口修复；插件不负责生成 nonce/seq，也不手动处理 pong，这些由 App 注入的私有闭包完成。`init` 和 `state.patch` 均使用其 `data` 字段；动作参数通过 `invoke(actionId, payload)`，返回结果由 `invoke.result` 驱动。页面加载前，App 已先插入引导脚本；脚本执行后注册同步回调并发送 ready，避免依赖可能被后台暂停的计时器。

真机首次验收仍出现停止响应。随后把 `host.js` 放到 `graph.js` 前面，并让 ready 在绘图脚本执行前发送；提前到达的 init/patch 会保留到 DOMContentLoaded 后交给绘图脚本。这消除了“绘图初始化异常阻止 ready”的依赖，但这只是已核对到的失败路径，并非真机堆栈确认的全部根因。正式 App 夹具测试覆盖了先于绘图的 ready 和提前 init 数据交付。

**真机验收仍待确认**：测试使用对应发布版的 App 引导夹具，不是完整 Android WebView。已安装的本地源码链接直接指向本实验分支；旧错误页可点「重新载入」，不必再安装或更改系统桥。不能将夹具测试通过等同于手机可用。

### 协议依据

- [发布版 CanvasHost](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.2.0-run.2/app/lib/ui/plugins/canvas/canvas_host.dart)：ready 超时与心跳。
- [发布版 CanvasServer](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.2.0-run.2/app/lib/ui/plugins/canvas/canvas_server.dart)：注入 `window.dshCanvas` 与 `_deliver`。
- [发布版 CanvasView](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.2.0-run.2/app/lib/ui/plugins/canvas/canvas_view.dart)：ready 后 init、实时数据与 invoke 结果。

测试夹具从上述发布版引导代码提取，仅用于测试，生产 nonce 仍完全由 App 管理。App 单次上行帧上限 16 KiB、动作 payload 上限 4 KiB；Ping/Pong 由注入引导代码自动回复，不依赖插件计时器。

实际桥接源码限制：单次画布 `emit` 数据必须小于 32 KiB；画布动作没有面板默认 patch 目标，不能用裸 `patch` / `refresh` 当成自刷新；打开差异使用 `open: 'panel:diff'`。本实现不修改系统原生桥。

## 测试

```sh
node --test tests/*.mjs
node /root/.dsh/skills/dsh-go-plugin/kit/bin/check.mjs "$PWD" --load --app 2.2.0 --lang zh
```

## 手机验收清单

1. 插件清单加载无错误，画布静态资源可达。
2. 画布能收到真实提交数据，合并曲线与节点、说明正确对齐。
3. 点击更多、范围、刷新确实收到动作并更新图。
4. 点击提交进入差异页，哈希正确；不改变其他会话仓库状态。
5. 深/浅色、系统放大、长说明及 120 条历史可读。
6. 无画布桥时可返回原面板，原提交图仍工作。
7. 先点首页「提交图」标题旁的「画布自检」按钮（也可在插件入口中打开）：若显示「画布桥已就绪，收到宿主 init」且等待 10 秒不停止，说明基础链路可用，再重点查提交图；若自检同样失败，说明需要排查 App 画布链路而非 Git 数据。

开发分支不自动推送、改版本、打标签或发布；合入与发布需另行确认。
