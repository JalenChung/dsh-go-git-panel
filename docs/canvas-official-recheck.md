# 原生画布：官方代码与文档重新核对

## 当前事实

- 本机仍是 App `2.2.0+12202012`。上游已发布 `2.3.0`（2026-12-23 本地时间可查），不能把 2.2.0 的结果称为最新版验收。
- 官方 [2.3.0 能力文档](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.3.0/docs/plugins/capabilities.md) 没有把 Canvas 列入支持清单；[协议设计文档 §14](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.3.0/docs/design/native-plugins-protocol.md#L762) 说明了画布清单与静态资源路由，但没有 ready/init 的网页教程。官方 examples/plugins 目录也没有画布示例。
- 因此，原生画布在源码中实现，但不能仅凭稳定文档宣称这是已完整文档化、真机验收过的能力。JS 接口依据正式发布源码，不来自凭空推测。

## 官方测试实际写法

[2.3.0 CanvasServer 测试](https://github.com/ccch1mneyyy/dsh-Go/blob/v2.3.0/app/test/ui/plugins/canvas/canvas_server_test.dart#L67-L125) 使用：

```html
<!doctype html><html><head><title>Demo</title></head><body><script src="app.js"></script></body></html>
```

`app.js` 只有 `window.dshCanvas.ready();`。没有 defer、高度参数或 onInit。App 注入引导代码必须先出现；测试明确要求 CSP 为 `sandbox allow-scripts`，不添加 `allow-same-origin`。

对应版本的 canvas_server.dart 与 canvas_host.dart 和 2.2.0 相同；canvas_view.dart 只调整背景设置。不能据此保证升级 App 就会修好画布。

## 本次纠正

之前自检页把脚本放在 head 并使用 defer，还调用 ready(height) 与 onInit，确实和官方最小测试不同。不能仅凭旧自检失败完全排除我们的做法问题。

现在将 `canvas-smoke/` 改为官方最小写法：body 末尾的普通 `app.js`，JS 只调用 `window.dshCanvas.ready();`。画布内显示静态说明文字，不依赖 JS 改文案。`commit-graph` 的脚本也移到 body 末尾，使用普通外链脚本，ready 无高度参数；保留真实 Git 数据与 init/patch/invoke 适配。

测试覆盖脚本顺序、ready 无参数、真实桥夹具和既有功能。另用实际已安装 CanvasRoute 在隔离上下文读取了新自检：清单正确列出 index.html 与 app.js，HTML 为 body 末尾普通外链，JS MIME 为 `text/javascript; charset=utf-8`，路径与资源提供层检查通过。该检查不修改运行中的宿主。

**手机执行结果尚待确认，不宣称 App 一定故障，也不宣称细节修复已成功。**

## 官方 WebView 通道校验

App 2.2.0 的 pubspec.lock 锁定 hosted 的 `webview_flutter_android 4.14.1`，SHA256 为 `4de8b3d1ff4ebe1bdb42e68a5e4f809194a3cb0117a8f495f590004f00da3964`。从 [官方 pub.dev 归档](https://pub.dev/api/archives/webview_flutter_android-4.14.1.tar.gz) 下载并校验相同哈希后，源码显示：

- `AndroidJavaScriptChannelParams` 使用传入的通道名和字符串消息创建原生通道。
- `JavaScriptChannel.postMessage(@NonNull String message)` 带 `@JavascriptInterface`，在主线程转发字符串。
- 与 App 的 `DshGoCanvas.postMessage(JSON.stringify(payload))` 名称、字符串类型匹配，没有发现这一层的错配。

公开 Android WebView 文档页面本次网络读取超时，未据此宣称已查阅其全文。另有公开实现报告在 `sandbox="allow-scripts"`、origin 为 null 的帧上实际调用了 JavascriptInterface，因此不能笼统断言这种沙箱必然不能调用原生接口；这不证明当前 App 的主帧实际可用。

## 真机验收：官方最小自检成功

用户于 2026-12-23 10:32 发来截图：标题「官方最小自检」，页面正常显示静态说明，没有停止响应或熔断。原生加载阶段在 ready 前会隐藏页面，因此这次正常显示支持 ready 已送达、App 基本画布链路可用。

这否定了“本机 App 原生画布普遍不可用”的归因。之前我们的页面写法与官方最小测试有差异，但本次同时改变了脚本位置/类型、ready 参数等细节，不能唯一指认某一个差异为根因。公开 issue #4228 只能作为类似症状的记录，不能证明我们的实现遇到了同一个底层问题，更不应据此要求重装 App。

提交图已改为 body 普通外链脚本和无参数 ready；首页恢复「打开画布实验版」按钮。下一步验证真实 Git 数据是否到达、图是否绘制及点击是否正常；不把最小自检成功等同于提交图验收完成。

## 找到并修复明确的入口错误

恢复原生提交图入口的回归测试发现：`nav.open` 对 `commit-graph` 返回了 `panel:commit-graph`，而该 ID 是画布，不是 panel。原因是之前按 `to.startsWith('canvas-')` 判断目标类型，只兼容了 `canvas-smoke`，漏掉了 `commit-graph`。宿主检查返回：`open.page names a panel this plugin does not declare: commit-graph`。

现已改为明确按画布 ID 集合映射：`commit-graph` 和 `canvas-smoke` 都返回 `canvas:<id>`，其他入口仍返回 `panel:<id>`。测试要求首页原生提交图打开效果严格等于 `{type:'open', page:'canvas:commit-graph'}`。

进一步检查原生提交图的 Grid 行，也发现与 HTML 小应用相同的列布局问题：只有文字 info 子项却声明图列和文字列两列，info 自动进入图列。现已显式设置 `grid-column: 2`，第一列保留给 Canvas，文字固定到第二列。此改动在静态 graph.js/style.css 中，重新载入画布即可；入口映射在 lib/index.js 中，需重载本机引擎。原生提交图真机显示仍待用户验证。

这个错误可以解释首页提交图按钮跳转不正确，但不能单独解释过去从插件独立画布入口出现的停止响应截图；旧页面写法差异也已按官方最小测试纠正。不能将全部症状无依据地归给一个原因。

## 当前加载状态与直接验收入口

2026-12-23 10:38:54 诊断中的引擎启动时间为 10:31:52.486，入口修复 d0802a2 的提交时间为 10:36:36。因此该诊断对应的进程早于入口修复，不能把首页按钮仍走旧行为当成新映射无效。

App 的 NativePluginPanels / NativeCanvasEntryCard 会按所选 NativeCanvas 的 id 直接打开画布，不经过插件宿主的 nav.open。因此可从 Git Panel 插件详情页的独立「提交图」画布列表直接验证，不必等待首页入口代码重载。静态画布资源会随新页面加载。该直接入口是否显示真实提交图仍待用户真机确认。

## 原生提交图真机仍失败，缩小初始化范围

用户于 10:54 发来独立原生「提交图」画布停止响应的截图，10:55 发来插件详情页截图，确认「提交图」和「官方最小自检」两张独立画布入口都存在。官方最小自检已能显示，因此现在将问题定位在 init、Git 数据或绘图环节，而不是 App 基础 ready 通道普遍不可用。

为避免一次加入过多逻辑，`canvas-smoke` 现在在成功的 body 普通脚本/无高度 ready 基线上仅增加 onInit，页面标题为「原生 init 自检」，没有 Git 数据或 Canvas。状态区分：JS 已执行但等待 init（ready 已调用、init 未到）、收到宿主 init（初始化通道正常）、onInit 注册失败（仍调用 ready 以显示具体错误）。真机结果待确认，不宣称提交图已修好。

## 另一个已修正的实现差异：视口高度

原生提交图的 graph-scroll 原来只有横向滚动和 `overflow-y: hidden`，没有最大高度。绘图函数使用 `scroll.clientHeight` 作为位图高度，因此可能为整张历史生成高 DPI Canvas；而正常显示的 HTML 小应用使用 max-height 280px。

现已将原生画布滚动区改为 `overflow: auto; max-height: 280px`，与 HTML 正常版一致。Canvas 位图只覆盖可见视口，纵向滚动时平移图形；回归测试要求 120 行、3.25 倍像素密度时位图高度仍为 910px，而不是整张历史。已确认此实现差异，但尚未证明它就是真机停止响应的根因。init 自检没有 Canvas 或 Git 依赖，不受此次改动影响。

## init 真机成功，下一步只检查数据

用户于 2026-12-23 11:11 发来「原生 init 自检」正常显示截图：「已收到宿主 init，初始化通道正常。」因此 ready 和 init 网页通道已可用。

保留 init 自检，将 commit-graph 的画布入口暂时改为 root `canvas-data`、标题「原生数据自检」，显示真实 Git 数据条数、仓库和分支，不使用 Canvas。原 `canvas/` 中的绘图代码保留，数据诊断结束后恢复入口。原 buildCanvasData 注册保持不变，仍由宿主读取真实 Git；新页面不执行仓库操作。页面分别显示：无 init、收到 init 但无 Git 数据、数据格式错误、真实数据条数及分支。不把数据自检称为提交图已修好。

该入口由清单与静态资源组成，真实 Git dataFn 已在当前引擎注册；本次页面和清单改变不修改宿主 JS，不要求重装 App。数据页是否真机收到数据仍待验收。

## 无 sessionId 的默认数据源核对

插件详情页的 NativeCanvasEntryCard 可不带 sessionId。只读调用当前 buildCanvasData({}, {locale:'zh-CN'}) 核对默认作用域：repoReady=true、repoName=dsh-go-git-panel、branch=experiment/commit-graph、shown=10、total=45、version=1、error 为空，JSON 大小约 2820 字节，低于 32 KiB 上限。该检查只读取本地 Git，没有 fetch、push 或更改仓库绑定。

因此默认仓库绑定、宿主 Git 读取和数据大小目前正常；这不等于 App 已成功将数据送达页面。若原生数据自检显示 init 已到但无 Git 数据，应重点查订阅/送达；若条数和分支正确，再查绘图。数据自检的真机结果仍待确认。

## 真实 Git 数据自检仍失败，隔离 live 通道

用户于 2026-12-23 11:21 发来「原生数据自检」停止响应截图。该页没有 Canvas，使用与已成功 init 自检相同的 body 普通脚本与无参数 ready；关键差异是启用了 live 数据订阅和 data 回调。默认宿主 Git 数据源此前已确认正常，因此需进一步隔离 live 通道本身。

现将入口标题改为「原生通道自检」，dataFn 只 emit `{version:1, transportTest:true, commits:[], repoName:'传输测试', branch:'test', error:''}`，不读取 Git、不创建轮询。页面明确注明测试载荷不是 Git 历史，没有 Canvas。真实 Git 订阅函数保留为 createGitCanvasDataHandler()，仍可独立测试，原绘图代码保留。

若小载荷正常，再查真实 Git 数据的读取/字段；若小载荷仍停止响应，重点查 App 的 live 数据订阅/送达路径，而不是 Git 绘图。真机结果待确认。

## 极小 live 载荷仍失败，改用 init.params 递送

用户于 2026-12-23 11:27 发来「原生通道自检」停止响应截图。该页面只有极小的测试对象，没有 Git 读取、轮询或 Canvas；其与正常 init 自检的关键差异是 live 数据订阅及 data 回调。因此当前真机证据表明失败集中在 live 数据订阅/送达路径，而不是 Git 内容大小或绘图。尚不能据此确定 App 内部具体源码根因。

官方协议 §14.2 与 2.3.0 NativeCanvasView 源码支持带参 open：效果 `{type:'open', page:'canvas:<id>', params:{...}}` 把最多8个标量参数送入 init.params，要求参数总大小不超过1KiB、单项字符串不超过512字符。这不要求 live 数据订阅。

新增 `canvas-param` 与独立画布 id `param-check`，没有 dataFn、Git 读取或 Canvas。首页「原生参数自检」动作返回带 `probe:'参数通道正常'` 的 open canvas 效果，页面显示 init.params 的实际内容。回归测试发现简写 `{open:'canvas:…', params:…}` 会丢掉顶层 params，现已使用完整对象 `{type:'open', page:'canvas:param-check', params:{probe:'参数通道正常'}}`；这也是明确的实现细节错误。为避开旧 commit-graph 的熔断表，使用新 id；原提交图绘图源码和 createGitCanvasDataHandler 保留，原 commit-graph 画布声明暂移除。成功的 canvas-smoke init 自检保留。新参数画布不声明 fallbackPanel，以免熔断时误退回普通面板而被误认为参数成功。

另用发布版 App 引导代码夹具直接投递 `init.params:{probe:'参数通道正常'}`，验证参数保存、onInit 回放与页面显示，ready 无高度且没有 data/live 订阅依赖；此项已通过离线测试。

参数必须从首页「原生参数自检」按钮进入；插件详情页直接打开同一画布没有参数，页面会明确提示。动作处理在宿主 JS 中，需用户在本轮后重启本机引擎一次才能生效；不重装 App。参数通道真机成功后再把真实 Git 快照通过 params 递送并在插件内绘制。

## 真实 Git 参数快照准备（未启用）

新增 `lib/param-graph.js` 与真实临时仓库测试：读取最多3条提交，保留短哈希、说明、父提交、泳道、HEAD、仓库/分支、范围、offset 和 hasMore。数据按 Unicode 码点分成 p0/p1 等标量字符串，单块最多300字节，整组最多8字段且总JSON不超过1KiB，符合 App open params 限制。构造完整 `{type:'open', page:'canvas:…', params}` 效果，不启用 live 订阅。

此辅助模块尚未替换画布入口或启动绘图；参数通道真机成功后再接入。合并双父、分支范围、offset、Unicode 和1KiB限制使用真实临时Git仓库测试。

新增 `canvas-param-graph/`，尚未声明为 App 入口：使用 body 普通脚本和无参数 ready，从 init.params 解码真实 Git 快照，绘制节点/合并曲线，固定第二列显示文字，位图限制280px视口，点击行显示提交信息。使用官方原生主题的 --dsh-* 色彩变量，不含 PNG、live 订阅或 Git 写入。真实 Git 合并夹具的离线测试覆盖参数绘图、曲线、有限位图、文字列分离和提交详情。它需要已验证的参数通道才能启用，真机尚未验收。

## 接入原生参数提交图入口

参数数据和绘图实现的官方引导、效果及真实 Git 合并测试通过后，现将第二个画布入口设为 `param-graph`（root `canvas-param-graph`，标题「参数提交图」），无 dataFn、无 live 订阅、无 fallbackPanel。原 canvas-smoke init 自检源码和成功记录保留，但不再占用两个画布声明中的一个。

Git 首页现在提供「原生参数自检」和「参数提交图」两个按钮；HTML 对话小应用入口保留源码与 /git-graph 命令，但不占首页按钮。参数提交图动作用真实仓库构造最多3条提交的 init.params，返回完整 open canvas 效果；页面显示真实提交、节点/连线与详情，不执行 Git 操作。

必须从首页「参数提交图」按钮进入才能带真实 Git 快照。从插件详情直接打开该画布没有参数，不能用于验收。该宿主动作在 lib/index.js 中，需用户重启本机引擎一次后生效。首批最多3条，不冒充完整历史；尚未在真机验收。

当前项目实际参数效果核对：读取 dsh-go-git-panel / experiment-commit-graph 的3条提交，共52条，参数JSON为610字节；实际已安装官方 normalize 效果返回 canvas:param-graph，params 完整保留，issues 为空且无违规。这个结果证明当前项目的数据与效果契约通过，不代替手机内绘制验收。

## 参数提交图真机仍失败

用户于 2026-12-23 11:57 发来标题「参数提交图」的原生画布停止响应截图。这确认新入口已打开，但同时包含 init.params 递送与 Canvas 绘图，尚不能据此判断参数通道失败。不能继续只猜绘图实现。

下一步从同一 Git 首页点「原生参数自检」：该页没有 Canvas，只显示 init.params.probe 的实际内容。若显示「收到参数：参数通道正常」，再定位真实 Git 快照/绘图；若仍失败或没有参数，则定位带参 open/init.params 路径。已有宿主动作均已加载，不需要为这次自检再次重装 App。

## 官方带参打开调用链核对

重新读取 v2.3.0 NativeTaps、openNativeCanvas、openNativeCanvasScreen 与 NativeCanvasView：OpenEffect 的 params 传给 openNativeCanvas，再传给 NativeCanvasPage/NativeCanvasView；ready 后 init 对象包含 `'params': widget.params`。源码中没有看到明显的参数丢弃或错映射。这个静态核对不替代真机执行，仍须通过无 Canvas 的「原生参数自检」判断参数是否真正送达网页。
打开首页「画布自检」，先观察是否在 5 秒后停止响应或熔断。若此页能正常停留，再打开提交图。若仍失败，保留相同最小复现，进一步核对 App/WebView 的真实消息通道，不继续靠改提交图算法排除问题。

## 原生参数递送真机成功

用户于 2026-12-23 12:23 发来「原生参数自检」正常显示截图：「收到参数：参数通道正常；原生参数递送正常，未启用 live 数据订阅。」因此 ready、init 和带参 open/init.params 网页通道均可用，不需要再查这些基础层。

## 真实 Git 参数与绘图隔离

此前参数提交图仍停止响应。现在新增 `canvas-param-data` 与独立 id `param-data-check`（标题「Git 参数自检」），从首页同一真实 Git 参数动作进入，但只解码 init.params 并显示提交条数、仓库和分支，不使用 Canvas。原 `canvas-param-graph/` 绘图源码保留，其画布入口暂时改为参数数据自检；原 `param-check` 普通参数探针保留。

该自检使用 body 普通脚本、无高度 ready、无 live、无 invoke，与原提交图相同的 p0/p1 快照解码方式。新的画布 ID 避免旧熔断；动作目标在宿主 JS 中更改，需重启内核后生效。必须从 Git 首页「Git 参数自检」按钮进入，才带真实 Git 参数。若条数/仓库/分支正常，问题缩小到绘图层；若无参数、解析错误或停止响应，则定位真实 Git 快照的递送/解码。

## 最小原生 2D 绘图自检

新增 `canvas-draw/` 与 id `draw-check`，标题「Canvas 绘制自检」，只画一个固定120×120的圆。无 Git 数据、无参数、无 live、无 onInit、无 ResizeObserver/MutationObserver 或滚动布局。App 注入引导后先调用无参数 ready，再同步获取2D上下文绘制圆；页面显示绘制成功或具体错误。此项用于把绘图 API 本身与 Git 参数解析分开。

已成功的普通参数探针源码和记录保留，但不再占用两个画布声明名额。当前首页提供「Canvas 绘制自检」和「Git 参数自检」两个独立动作；Git 参数自检仍从首页携带真实参数。绘制自检和 Git 参数自检的真机结果均待确认。

## 最小 Canvas 绘图真机正常

用户于 2026-12-23 13:43 发来「Canvas 绘制自检」截图，显示蓝色圆与「Canvas 已绘制，2D 绘图 API 正常」。因此原生画布2D绘图上下文与基本绘制已真机可用，且当前引擎已能加载新版自检入口。

同一回复中的参数截图时间为12:23，标题是「原生参数自检」，仍是普通 probe 参数探针，不是「Git 参数自检」。它不能证明真实 Git 参数已正确解析，也不能证明 Git 参数有误。下一步必须点同一首页的「Git 参数自检」，确认条数、仓库和分支。最小圆形绘制成功不等于提交图复杂绘制已经验收。

另用当前项目的真实 Git 快照经官方 App 引导夹具投递到 canvas-param-data 自检代码，实际 onInit 回放、JSON解码、提交条数及仓库/分支显示通过，ready无高度。该离线链未发现真实参数生成/解码错误，但仍不能代替用户在「Git 参数自检」页面的真机结果。

## Inspector 验证边界

使用本机 Inspector 技能发现 http://127.0.0.1:9230 的 DevTools 目标只有 `DeepSeek Harness Host`（dsh://host），没有原生画布 WebView，不能直接取得画布脚本异常或执行状态。最近捕获13/12保存到 Git 私有目录（不提交原始profile）：13的701.5ms采样窗口主要在plugin-manager readBundles/listing的约635.8ms inclusive时间；12的2515.6ms窗口大部分idle，native routes WS onMessage含spawn约291.5ms inclusive时间。它们是Host V8采样，不是浏览器绘制trace，也不对应此前11:57用户画布停止响应操作，不能用来指认画布故障根因。没有开启新录制、暂停或向页面注入代码。

## 最小真实 Git 提交图入口

在圆形2D绘图真机成功后，新增并启用 `canvas-param-graph-lite/`、id `param-graph-lite`，标题「最小提交图」。首页该动作用真实仓库构造最多2条提交的 init.params，直接显示短哈希、说明、节点和可见父提交连线；固定320×180、2倍位图，无滚动布局、ResizeObserver、MutationObserver、live订阅或Git写入。真实父提交不在本批时不伪造连线，最多支持5泳道，超限显示明确错误。

该入口替代已真机成功的圆形绘图自检声明；圆形自检源码与记录保留，Git参数自检入口仍保留。新id避开旧画布熔断表。动作在宿主JS中，需用户重启内核后从Git首页「最小提交图」按钮进入；插件详情直接打开没有真实Git参数。当前仅实现小批真实提交的最小展示，不宣称完整历史或点击差异已完成，真机结果待确认。

官方App引导夹具已直接回放当前真实Git的2条参数到最小提交图代码，验证参数保存、onInit回放、2个节点及文字绘制、仓库/分支显示，ready无高度；17项测试通过。此项是离线整链验证，不替代用户手机内显示结果。

## 首页最小提交图真机仍失败

用户明确说明13:59的「最小提交图」截图来自 Git 首页，标题和入口均正确，但仍显示停止响应。因此这次不能再归因于入口选择错误。用户再次提供的12:23参数截图仍是「原生参数自检」普通探针，不是「Git 参数自检」，不能证明真实Git参数解析失败或成功。下一步从同一首页点击标题为「Git 参数自检」的按钮，无需重启：若真实条数/仓库/分支正确，问题集中在提交图绘制组合；若解析失败、无参数或停止响应，则集中查真实Git参数递送/解码。

## Git 参数自检真机失败，隔离参数长度

用户于2026-12-23 14:10发来标题「Git 参数自检」的停止响应截图，确认真实Git参数路径真机失败；普通短参数探针已成功，但真实Git参数使用p0/p1/p2长字符串，因此长度/多字段结构值得单独检查。

新增 canvas-param-size / id param-size-check，标题「长参数自检」。首页动作只传 `{probe:'x'.repeat(300)}`，页面显示参数字符数，无Git、Canvas或live。原短探针成功、真实Git参数失败与本长参数结果可区分长度/结构问题。原Git参数自检源码保留，最小提交图入口保留。

同时发现宿主仍注册 draw-check，而清单实际声明 param-graph-lite，存在 undeclared 绑定不一致。现已改为只注册当前声明的 param-graph-lite 与 param-size-check；源码确认undeclared warning本身不触发degraded，因此不把它宣称为故障根因，但应清理。资源回归检查已加入不存在undeclared问题。另移除当前未声明画布的旧参数/绘图/Git数据动作与导航白名单项，避免缓存的旧入口发出无效画布效果；历史页面源码保留。新动作与注册改变需重启内核后验证长参数自检，不重装App。

## 长参数真机成功，继续隔离多字段

用户于2026-12-23 14:21发来「长参数自检」正常显示截图，收到300字符，无Git数据或Canvas。因此300字符普通参数递送可用，不能把真实Git失败归因于这一长度的单项参数。

新增 canvas-param-multi / id param-multi-check，标题「多字段参数自检」。首页动作传 `{p0:'alpha',p1:'beta',p2:'gamma'}` 三个普通短字段，页面显示实际收到的字段数和值，无Git、Canvas或live。长参数源码及成功记录保留，当前只注册最小提交图与多字段自检两个当前声明的画布。新动作需重启内核后从首页多字段参数自检进入；该结果可区分多字段递送与Git内容/解码问题。真机结果待确认。

另准备 `canvas-param-json/` 普通JSON文本参数自检，尚未声明为入口：接收 `{json:'{"v":1,"commits":[]}'}`，只检查带引号/冒号/花括号的字符串在init.params中能否送达和JSON.parse，无Git或Canvas。源码与成功/缺参/错误JSON测试已准备好，待多字段结果后再决定是否启用。

官方 OpenEffect 源码再次核对：params 为 Map<String,Object?>，解码遍历所有字段，要求键为String、值为String/num/bool；panel/canvas分支允许最多8字段、JSON总大小不超过1KiB，并返回完整Map.unmodifiable。因此源码层面没有 p0/p1/p2 被丢弃的明显路径。普通多字段自检的真机结果仍待确认。

另准备 `tiny-git-param.js` 与 `canvas-git-tiny/` 最小真实Git参数诊断，尚未声明入口：只含v=1、仓库名、分支和一个短提交哈希，通过单个p0字符串传递，不含说明、父提交、Canvas或live。使用真实临时Git仓库验证短哈希、Unicode提交说明不进入最小参数及200字节以内的预算。它用于普通JSON参数成功后继续区分Git内容字段问题，当前多字段和最小提交图入口保持不变。

## 多字段真机失败，改用单字段

用户于2026-12-23 14:37发来「多字段参数自检」停止响应截图。结合短参数和300字符单参数成功，当前真机对照支持多字段参数递送路径失败。官方源码虽允许8字段，仍不能把源码支持等同真机可用。

现改为单字段方案：普通「参数JSON自检」已启用，标题「参数JSON自检」，通过单个 json 字符串传 `{"v":1,"commits":[]}`，检查引号/冒号/花括号的递送和解析，无Git或Canvas。

新增 `canvas-single-param-graph/`、id `single-param-graph`，标题「单字段提交图」。首页动作用 createSingleParamGraphEffect 读取真实Git，最多2条提交，将JSON整体放入单个p0字符串（字符与字节均不超过512），原样保留短哈希、父提交、泳道和HEAD，过长说明取真实前缀；若单字段仍超限则减少批内条目，不伪造数据。页面复用已测试的最小Canvas绘制方式，通过官方引导回放单字段JSON再绘图，无live、观察器、滚动布局或Git写入。

首页提供「参数JSON自检」与「单字段提交图」两个按钮。原多字段最小提交图和Git参数自检源码保留但入口移除；新id避开旧熔断。需要用户重启内核后从首页带参按钮进入，插件详情直接打开没有参数。真机结果待确认：JSON自检用于区分单字段JSON转义/解析问题，单字段提交图用于验收原生Git展示。

当前项目真实单字段效果经实际官方normalize核对：仅p0一个字段，参数JSON共439字节，仓库dsh-go-git-panel，分支experiment/commit-graph，2条/共71条提交；返回canvas:single-param-graph，参数完整保留，issues为空且无违规。此项证明当前项目单字段效果契约通过，不替代真机执行。

当前引擎加载时序核对：2026-12-23 14:47:56诊断中的宿主进程17019启动于14:36:52，而单字段入口修复 d634bef 提交于14:46:00。因此该进程早于单字段动作修复，不能把此前旧进程中的按钮行为当作新方案失败。须用户本轮后在插件详情页重启内核以重载，再从Git首页分别测试参数JSON自检与单字段提交图；不重装App。

14:49:51再次诊断仍为同一进程17019，未发现修复后的重启。单字段JSON与真实提交图的新动作仍未被当前引擎加载，旧按钮或旧进程结果不能代表新方案。

## 单字段提交图真机熔断，改用 Base64 单参数

用户于2026-12-23 15:00说明两个按钮各点两次仍有问题，并提供「单字段提交图」多次异常、已暂时停用的熔断截图。普通JSON自检的独立文字/截图尚未收到，不据此断言普通JSON结果。

现改为 Base64 ASCII 单参数方案：`canvas-base64-json` / id `base64-json-check`（标题「Base64 JSON自检」）传普通JSON的Base64；`canvas-base64-graph` / id `base64-graph`（标题「Base64提交图」）传真实Git快照的Base64。参数只有p0或json一个ASCII字符串，不再含明文引号、花括号或提交说明。真实Git数据保留短哈希、说明前缀、短父哈希、泳道和HEAD，最多2条；页面用 atob + UTF-8 TextDecoder 解码后在原生Canvas绘制，无PNG、live或观察器。普通JSON页无Git和Canvas。

原明文JSON与单字段提交图源码保留，当前声明仅这两个Base64入口；新id避开旧熔断。真实Git的Unicode说明、Base64预算及官方App引导回放绘图均做离线测试。动作在宿主JS中，须用户重启内核后从Git首页Base64 JSON自检、Base64提交图按钮进入，不重装App。真机结果待确认。

当前引擎时序核对：宿主进程27238启动于2026-12-23 14:58:37，Base64修复4eff495提交于15:07:24，因此当前进程尚未加载Base64新动作。须用户本轮后在插件详情页重启内核以重载，再测试首页Base64 JSON自检与Base64提交图；旧进程行为不能代表Base64方案失败。

## Base64 JSON 也失败，回到成功的 probe 字段

用户于2026-12-23 15:18提供「Base64 JSON自检」停止响应截图，证明Base64 ASCII单参数普通JSON也真机失败。多字段、json/p0和Base64路线均未成功，不能继续只归因于明文JSON转义或Git绘图。

再次取得官方2.2.0与2.3.0的 native_taps.dart、native_effects.dart、native_model.dart 对比，无差异，未发现probe字段特殊处理；源码相同不代表当前App实际运行链正常。成功例子均为probe字段（短普通参数与300字符），因此保留该字段作真机对照，而非宣称已找到根因。

新增 canvas-probe-json / id probe-json-check（标题「探针字段JSON自检」），用probe字段传明文 `{"v":1,"commits":[]}` 并JSON.parse；新增 canvas-probe-graph / id probe-graph（标题「探针字段提交图」），用probe字段传真实Git快照JSON，最多2条且不超过512字符，原生Canvas直接绘制，不使用Base64解码器、live或观察器。原Base64源码保留但入口移除，新id避开熔断。须重启内核后从首页两个探针字段按钮进入，真机结果待确认。

当前引擎时序核对：宿主进程2786启动于2026-12-23 15:12:16，probe字段修复8416289提交于15:31:35，因此当前进程尚未加载probe字段新动作。15:18截图只能验证已加载的Base64 JSON失败，不能代表probe字段方案。须用户本轮后重启内核，再从Git首页测试探针字段JSON自检与探针字段提交图。

按dsh-go-support流程刷新appErrors/failure/evidence，failure为空；appErrors有4次Flutter ArgumentError且无调用栈，时间戳换算为15:05:35，与15:18 Base64 JSON失败相差约13分钟，不能直接关联。诊断没有给出Canvas错误堆栈，不能据此指认App参数或绘制根因，也没有额外证据支持导出完整诊断包。当前仍需要probe字段新入口的真机结果。

## probe 字段两项真机也失败，停止无依据换格式

用户于2026-12-23 15:35发来「探针字段JSON自检」与「探针字段提交图」两张停止响应截图，均失败。故已成功的probe字段名也不能解决JSON/真实Git参数递送，不能把字段名当作根因。

刷新appErrors至15:37:18，未出现15:35对应操作的新错误记录，也无Canvas调用栈。综合真机对照：官方最小ready/init、普通probe文本、300字符probe和最小Canvas 2D圆形正常；普通多字段、JSON文本、Base64、probe字段JSON与真实Git参数图均停止响应。实际安装的2.2.0与2.3.0参数源码相同，插件资源与官方引导/Git快照离线验证通过，但仍不能替代App实际运行链。

停止无依据地继续更换传参格式。当前原生真实Git提交图未验收、未成功，不能拿已正常的HTML小应用冒充完成。最小复现证据支持当前App原生参数/画布运行链存在未定位问题，但没有足够堆栈指认具体源码行。需要App维护者定位修复，或用户授权针对App侧做进一步诊断/修改；本目标不擅自重装App、推送或发布。

## 用户提出双引号与长度假设，做有依据的对照

用户进一步询问单引号/双引号以及JSON是否超长，这些是可检验假设，继续有依据的对照而非无依据换格式。实际计算：普通JSON `{"v":1,"commits":[]}` 为20字符/20字节；当前真实Git的probe值为376字符/376字节，整个params JSON为442字节。单字符串契约上限512，Canvas总参数上限1024，均未超长。300字符正常而20字符JSON已失败，单纯超长不能解释短JSON失败，但双引号转义及隐藏长度阈值仍值得分别验证。

新增 canvas-text-probe / id text-probe，标题「文本参数自检」，无Git、Canvas或live，显示收到的probe长度和内容。首页四个动作使用同一probe字段和同一新画布id，分别传 say "hello"（含双引号的普通文本）、20字符短JSON、400个x、500个x。结果可区分双引号、JSON结构与300至500之间长度阈值。原探针字段提交图源码及声明保留，首页暂改为这四项自检，待结果再恢复原生图入口。

同时发现宿主注册仍是旧param-graph-lite/param-json-check，而清单当前声明probe-graph/probe-json-check；现已改为真实的probe-graph/text-probe，并在生产宿主测试中增加undeclared回归断言。此不一致不单独证明此前故障根因，但必须清除。新动作需重启内核后从首页四个按钮依次测试，真机结果待确认。

当前引擎加载时序：宿主进程16243启动于2026-12-23 15:35:00，四项文本自检修复7479fdd提交于15:47:42，因此新动作尚未加载。须用户本轮后重启内核，再从Git首页分别点双引号自检、短JSON自检、400字符自检、500字符自检；旧入口结果不能用于本次对照。

官方App引导夹具已回放双引号普通文本、20字符JSON及400/500字符probe到文本自检代码，长度/内容/JSON解析与ready无高度均正常，26项测试通过。这说明源码引导对这些值没有明显处理错误，但不能替代App真机结果。

15:50:56诊断仍为同一进程16243，未出现四项文本自检修复后的重启。当前缺的是重启后四个按钮的真机结果，而非更多源码猜测。

## 四项真机全部成功，重新定位页面实现

用户明确反馈「都成功」，并于2026-12-23 15:58/15:59发来双引号普通文本、20字符JSON、400字符与500字符四张正常截图。双引号say "hello"正确显示，JSON字符串完整送达且JSON可解析，400/500字符均正常。

因此真机排除了双引号转义、20字符JSON、400/500长度和JSON.parse本身的问题，也不能继续把失败泛泛归因于App参数通道。此前将问题范围放到App运行链过宽，应纠正。旧探针字段JSON与提交图失败发生在画布声明/注册一致性修复之前；现在短JSON在text-probe中成功，说明参数通道可用，重点回到各页面资源、注册绑定和绘图实现。

恢复首页「探针字段提交图」动作canvas-probe-graph.open，用已成功的probe字段传真实Git快照，原生Canvas绘制不变；双引号、短JSON、400字符自检保留。该动作源码仍在且当前声明/注册均为probe-graph，新增回归检查确保无undeclared问题。首页入口源码改变须重启内核后从Git首页提交图按钮进入；这是注册修复后的首次真实Git图验证，结果待确认。

当前引擎时序：宿主进程29144启动于2026-12-23 15:58:33，恢复提交图入口f4a6a80提交于16:02:12，因此新按钮尚未加载。须用户本轮后重启内核，再从Git首页点探针字段提交图。

另准备 `canvas-draw-primitives/` 原语自检，尚未声明入口：使用提交图同样的640×360位图、320×180显示和2倍setTransform，绘制文字、直线与节点，不读Git、不接收参数。基础圆形绘图已成功，但setTransform/fillText/line组合尚未独立真机验证。若恢复的提交图仍失败，可启用该页定位共用绘制原语；当前恢复入口不受影响，提交图真机结果仍待确认。

16:05:47诊断仍为同一进程29144，未出现恢复提交图入口f4a6a80后的重启。恢复后的真实Git提交图仍缺真机结果，当前原语自检仅准备未启用。

## 恢复的提交图真机仍失败，分开真实数据与绘图原语

用户于2026-12-23 16:09发来「探针字段提交图」停止响应截图。probe只是参数键名，不是另一种JSON；成功短JSON为 `{probe:'{"v":1,"commits":[]}'}`，提交图为 `{probe:'<376字符真实Git JSON>'}`，区别在于20字符空提交数组与376字符真实Git数据以及Canvas绘制。

现启用两项隔离入口：
- 「Git文本自检」canvas-git-text.check，使用已真机成功的text-probe页面与probe字段，传真实Git JSON（最多2条、376字符左右），只显示长度、内容前缀及JSON能否解析，不绘图。
- 「Canvas原语自检」canvas-draw-primitives.check，使用draw-primitives页面，执行提交图同款2倍setTransform、fillText、直线与节点绘制，不读Git、不接收参数。

当前声明与宿主注册均为text-probe/draw-primitives，无undeclared；原提交图源码保留但暂不作为入口。若Git文本正常，真实数据递送/解析正常；若原语正常，基本绘图调用正常；失败分别指向Git数据或共用原语。首页动作改变须重启内核后依次测试两项，原生真实Git提交图仍未完成验收。

## 修复 init 回调内同步绘制的时序差异

进一步对照发现：旧提交图在onInit回调中同步完成JSON解码和Canvas绘制；成功的官方init自检在回调中只设置文字，成功的圆形原语则在ready之后绘制。这为“绘制阻塞init递送”提供了可验证的实现假设。

现将canvas-probe-graph/app.js改为onInit只保存latestParams并设置「准备绘制」状态，host.ready()返回后及init到达后通过setTimeout(draw,0)绘制。绘制算法不变，不使用live或观察器。测试确认init返回后尚未绘制，定时器执行后才产生真实节点/文字。

恢复首页「探针字段提交图」入口，当前声明/注册为text-probe与probe-graph，Git文本自检保留；原语自检源码保留但暂不占入口。此修改需要重启内核后从首页提交图按钮验收。时序假设仍需真机结果确认，不宣称根因已证实。

当前引擎时序：宿主进程7134启动于2026-12-23 16:09:21，延迟绘制修复987b476提交于16:21:19，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页点探针字段提交图，验证延迟绘制是否显示真实节点和连线。

## 真实 Git 数据正常，延迟绘制仍失败，启用原语自检

用户于2026-12-23 16:24发来「文本参数自检」正常截图：收到376字符真实Git参数，JSON可解析；同时间「探针字段提交图」多次异常、暂时停用。故真实Git JSON的递送和解析已真机正常，延迟绘制修复仍未解决提交图失败。不再归因于参数格式、引号、长度或JSON解析。

现启用canvas-draw-primitives / id draw-primitives（标题「Canvas原语自检」），执行提交图同款2倍setTransform、fillText、直线和节点绘制，不读Git、不接收参数。当前声明/注册为text-probe与draw-primitives，Git文本自检保留，提交图源码保留但暂不作为入口。若原语自检失败，定位共用绘制调用；若成功，继续查提交图自身数据映射、绘制逻辑或页面结构。新动作须重启内核后从首页测试，原生真实Git提交图仍未完成验收。

当前引擎加载时序：宿主进程17767启动于2026-12-23 16:23:35，原语自检启用c2f7533提交于16:27:10，因此原语自检新动作尚未加载，须用户本轮后重启内核后测试。另核对官方引导setTimeout：fire在Q（quiet/hidden）状态会延后执行，并非立即返回0；实际页面Q状态未知，不能据此宣称定时器为根因。原语结果将帮助区分共用绘制调用与提交图自身调度/逻辑。

## 原语自检失败，移除共用的 setTransform

用户于2026-12-23 16:30提供「Canvas原语自检」停止响应截图，说明问题在共用绘图配置/调用或页面实现，而非Git数据。最明显差异：成功的普通圆形未调用setTransform，而原语自检与提交图均调用2倍setTransform。

现从原语自检和提交图移除setTransform，画布改为原生320×180像素，不再使用640×360位图。分别提供「无缩放原语自检」和「无缩放提交图」，真实Git数据与绘制内容不变，仍无PNG/live。当前声明/注册为draw-primitives与probe-graph，两个首页动作对应无缩放原语和无缩放提交图，Git文本自检源码保留但暂不占入口。

若无缩放原语成功，setTransform是高度可疑的共用差异；若无缩放提交图成功，则原生Git展示获得真机验收。若无缩放原语仍失败，则继续定位fillText/直线等原语。新动作及源码修改须重启内核后从首页分别测试，不把setTransform宣称为已证实根因。

当前引擎时序：宿主进程22758启动于2026-12-23 16:30:14，无缩放修复c9b13e7提交于16:35:23，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页分别测试无缩放原语自检与无缩放提交图。

## 无缩放两项也失败，拆为单一变量原语

用户于2026-12-23 16:38/16:39发来「无缩放原语自检」与「无缩放提交图」停止响应截图。移除setTransform后仍失败，因此setTransform不是唯一原因，也不是已证实根因。

新增「Canvas尺寸自检」canvas-size-draw / id size-draw-check：320×180，只画一个圆，不含文字、直线、setTransform或Git参数。新增「Canvas文字自检」canvas-text-draw / id text-draw-check：120×120，只调用fillText，不含圆、直线、setTransform或Git参数。两项采用body普通脚本、ready后绘图，严格各自只改变一个因素。

另准备canvas-line-draw直线自检，120×120，只画直线，源码和测试保留但尚未声明入口。当前声明/注册为size-draw-check与text-draw-check，无缩放原语/提交图源码保留但暂不占入口。须重启内核后从首页分别测试尺寸与文字：尺寸失败指向320×180配置；文字失败指向fillText；两者正常则继续检查直线及其他组合。原生真实Git图仍未完成验收。

当前引擎时序：宿主进程28983启动于2026-12-23 16:38:34，尺寸/文字自检修复862b87a提交于16:42:48，因此新动作尚未加载。须用户本轮后重启内核，再从Git首页分别测试Canvas尺寸自检与Canvas文字自检。

## 尺寸与 fillText 真机正常，恢复提交图并改微任务调度

用户明确反馈尺寸与文字自检「都正常」，并提供2026-12-23 16:46的320×180圆形与120×120 fillText正常截图。因此320×180尺寸和fillText单独绘制均可用，问题缩小到直线、原语组合或提交图调度/自身实现。

现启用「Canvas直线自检」canvas-line-draw / id line-draw-check，120×120只画直线，不读Git、无文字/圆/setTransform。恢复「无缩放提交图」canvas-probe-graph / id probe-graph，真实Git数据与绘制内容不变，仍不调用setTransform。提交图的scheduleDraw改为优先window.queueMicrotask(draw)，不可用时才回退setTimeout，使init回调仍只保存参数，ready及init后的绘制不受官方quiet定时器影响。

当前声明/注册为line-draw-check与probe-graph，尺寸/文字自检源码保留但暂不占入口。须用户重启内核后从首页分别测试直线自检与无缩放提交图。若直线失败，下一步改用Canvas填充矩形画连线；若提交图成功，则原生Git展示获得真机验收；若直线成功而提交图失败，继续查组合、数据映射或提交图自身逻辑。

当前引擎时序：宿主进程899启动于2026-12-23 16:46:10，直线/微任务修复7d7508d提交于16:50:29，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页分别点Canvas直线自检与无缩放提交图。

## 直线正常但原语组合失败，改小尺寸与 HTML 文字

用户于2026-12-23 16:52发来直线自检正常截图，同时无缩放提交图仍失败。320×180圆、fillText、直线单独均正常，而原语组合页此前失败；因此问题在原语组合、尺寸与组合的组合，或提交图自身实现。

现将canvas-draw-primitives改为120×120「小尺寸组合自检」，同时绘制圆、直线和文字，使用已成功的120×120尺寸，不含Git或setTransform，用于区分320×180组合与120×120组合。

提交图canvas-probe-graph改为120×120 Canvas，只绘制真实Git节点和连线，提交短哈希与说明通过document.createElement/textContent写入labels，不再调用Canvas fillText。保留queueMicrotask调度与probe字段真实Git JSON，不生成PNG。当前声明/注册为draw-primitives与probe-graph，直线/尺寸/文字自检源码保留但暂不占入口。须重启内核后从首页分别测试小尺寸组合自检与无缩放提交图：组合成功则尺寸加组合是重点；提交图成功则获得原生Git展示验收；组合仍失败则继续拆两原语组合。

当前引擎时序：宿主进程9708启动于2026-12-23 16:52:18，小尺寸与HTML文字修复37c9bdc提交于16:57:15，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页分别点小尺寸组合自检与无缩放提交图。

## 小尺寸组合与提交图仍失败，拆为两原语组合

用户于2026-12-23 16:59发来「小尺寸组合自检」与「无缩放提交图」停止响应截图。120×120组合也失败，因此不只是320×180尺寸问题；提交图的HTML文字调整也未解决。

现新增「圆线组合自检」canvas-circle-line / id circle-line-check，120×120只组合圆和直线；新增「圆字组合自检」canvas-circle-text / id circle-text-check，120×120只组合圆和文字。两者ready后绘图，不含Git或setTransform。当前声明/注册为circle-line-check与circle-text-check，小尺寸组合/提交图源码保留但暂不占入口。

须重启内核后从首页分别测试：圆线失败则提交图节点/连线组合需改实现（如填充矩形连线）；圆字失败则fillText与其他绘图组合有问题；两者正常则继续查三原语组合、HTML labels或提交图自身逻辑。原生真实Git图仍未完成验收。

当前引擎时序：宿主进程14449启动于2026-12-23 16:58:56，两原语组合修复6bca4a7提交于17:03:38，因此新动作尚未加载。须用户本轮后重启内核，再从Git首页分别点圆线组合自检与圆字组合自检。

## 两原语组合正常，移除 DOM 节点操作后恢复提交图

用户于2026-12-23 17:05发来「圆线组合自检」与「圆字组合自检」正常截图。因此120×120圆+直线、圆+文字均可用，而提交图使用圆+直线，真实Git376字符JSON也已可解析。

最可疑差异为提交说明的DOM节点操作replaceChildren/createElement。现移除这些调用，改为收集真实提交的短哈希与说明，通过现有detail元素的textContent显示，并附仓库/分支。提交图仍为120×120 Canvas画节点与连线，保留queueMicrotask调度与probe字段真实Git数据，不使用fillText或setTransform。

恢复首页「无缩放提交图」入口，当前声明/注册为circle-line-check与probe-graph，圆线组合对照保留，圆字组合源码保留但暂不占入口。须重启内核后从首页点无缩放提交图；此修改移除未真机验证的DOM节点操作，结果待确认。

当前引擎时序：宿主进程21090启动于2026-12-23 17:05:14，textContent提交图修复6f43822提交于17:09:42，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页点无缩放提交图。

## textContent 版仍失败，移除 lineCap 与 CSS 颜色读取

用户于2026-12-23 17:15发来「无缩放提交图」停止响应截图。DOM节点操作不是唯一原因。对照真机成功的圆线组合自检，提交图还使用lineCap='round'与getComputedStyle读取CSS变量颜色，而成功页面使用固定颜色且不设置lineCap。

现移除提交图的lineCap与getComputedStyle，颜色固定为#3d6fd6、节点填充#f8fafe，其余真实Git数据、queueMicrotask、textContent说明和120×120节点连线不变。当前入口与注册不变，须重启内核后从首页无缩放提交图验收。若成功则原生Git展示获得真机确认；若仍失败，继续查微任务调度、Git数据映射或其他组合差异。

当前引擎时序：宿主进程26203启动于2026-12-23 17:14:36，固定颜色修复14f493b提交于17:17:20，因此新代码尚未加载。须用户本轮后重启内核，再从Git首页点无缩放提交图。

## 固定颜色仍失败，改为点击按钮绘制

用户于2026-12-23 17:20发来「无缩放提交图」停止响应截图，固定颜色与移除lineCap未解决。圆线组合、真实Git JSON、textContent说明均已分别验证正常，故改为手动触发绘制，绕开init递送与微任务调度。

提交图新增「绘制提交图」按钮。onInit只保存latestParams、启用按钮并提示点击，不绘图；按钮click事件才调用draw，使用120×120 Canvas圆线组合与textContent真实提交说明，不使用queueMicrotask/setTimeout、fillText、setTransform或DOM节点创建。真机测试确认init后无节点绘制，点击后才绘制真实Git。入口与注册不变，须重启内核后从Git首页打开无缩放提交图，再点击绘制提交图。先获得真机成功，再考虑自动绘制。

当前引擎时序：宿主进程30350启动于2026-12-23 17:20:17，点击绘制修复7b02abd提交于17:23:59，因此新代码尚未加载。须用户本轮后重启内核，从Git首页打开无缩放提交图，再点击绘制提交图。

## 点击绘制提交图仍失败，隔离按钮交互

用户明确从Git首页打开「无缩放提交图」并点击「绘制提交图」，17:46截图仍停止响应；同时间圆线组合自检正常。因此按钮点击本身尚未独立验证。

新增「点击绘制自检」canvas-click-draw / id click-draw-check：init只启用「绘制圆和直线」按钮，点击后仅画圆与直线，不含Git数据、setTransform或文字。当前声明/注册为click-draw-check与probe-graph，真实提交图源码保留。须重启内核后从Git首页打开点击绘制自检并点击按钮：成功则按钮交互正常，问题回到提交图数据映射/绘制逻辑；失败则定位App原生画布按钮交互路径。原生真实Git图仍未完成验收。

## 点击交互自检也失败，待浅色主题复验

用户于2026-12-23 23:08发来「点击绘制自检」与「无缩放提交图」两张停止响应截图。因此按钮交互链本身也已复现问题，不只是Git数据。两张截图为深色主题，而此前成功的圆线组合为浅色主题，主题差异尚需排除。

请用户在App设置中切到浅色主题，再打开「点击绘制自检」并点击「绘制圆和直线」，随后打开「无缩放提交图」测试。此轮不改代码、不重装App；若浅色仍失败，停止无依据地修改插件，整理现有最小复现反馈App维护者。原生真实Git提交图仍未完成。

## 浅色复验仍失败，停止无依据修改插件

在建议切换浅色主题后，用户于2026-12-23 23:25回复「还是不行」，按浅色复验仍失败处理。主题因素已排除，继续更换插件参数、绘图原语或页面结构已无依据。

现有最小复现足够支持当前App原生Canvas点击交互/绘制运行链存在未定位问题：官方ready/init、普通参数、圆线组合、圆字组合、真实Git376字符JSON及多种单原语/两原语组合已真机正常，但点击绘制圆线自检和真实Git提交图均停止响应。具体App源码根因与调用栈仍未知。停止修改插件，提供可直接粘贴的App反馈草稿；需要App维护者定位修复，或用户明确授权App侧诊断/修改。原生真实Git提交图未成功，不宣称完成。

当前引擎时序：宿主进程26027启动于2026-12-23 17:46:00，点击交互自检7440ff5提交于17:49:56，因此新动作尚未加载。须用户本轮后重启内核，从Git首页打开点击绘制自检，再点击绘制圆和直线。
