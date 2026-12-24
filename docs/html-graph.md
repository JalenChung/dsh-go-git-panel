# HTML/Canvas 提交图小应用实验

## 为什么换容器

当前 App 2.2.0 的原生插件画布最小自检也失败，上游已有同版本同现象的公开故障（https://github.com/ccch1mneyyy/dsh-Go/issues/4228）。因此不能只修改 Git 插件让原生画布恢复。用户选择改用 **dsh-app 对话小应用**：同样使用隔离 WebView，但不是 `contributes.canvases` 的原生插件画布链路。

## 怎么用

1. 在 Git 首页点「HTML 提交图」，或在对话输入 `/git-graph`。
2. 插件把生成指令放进输入框，不自动发送；发送后 AI 执行下面的命令并回复 dsh-app。
3. 在小应用里点提交查看哈希、作者、日期和父提交；切换全部引用／当前分支、加载更多。全屏查看更清楚。

也可直接对 AI 说「生成当前仓库的 HTML 提交图」，AI 运行：

```sh
node scripts/export-commit-graph.mjs --repo /sdcard/projects/dsh-go-git-panel --reply
```

`--reply` 输出完整的 `dsh-app` 围栏。不带 `--reply` 输出单文件 HTML；可用 `--output /sdcard/Download/DSH-Go/git-graph.html` 保存。`--limit` 默认 30，范围 1–120；`--scope branch` 可默认显示当前分支历史。

## 数据与绘图

- `lib/html-graph.js` 使用真实 `git log --graph` 读取两个范围，保留提交、父提交、引用、作者、日期和泳道，将 JSON 安全内嵌到 HTML。
- `lib/templates/html-graph.html` 使用原生 Canvas 画节点、泳道和合并曲线，文字和按钮使用 DOM，不含 PNG、图片编码、外部库或网络请求。
- 分支范围是当前 HEAD 的历史，包含已合并进来的分支，不冒充只含第一父节点的线性历史。
- 只是生成时的静态快照。小应用无工具、无文件读取、无回传通道，不能执行提交、推送或实时读取仓库；需要新快照时重新生成。
- HTML 必须不超过 128 KB，超过时降低 `--limit`。没有伪造历史来填充图。

## 验收边界

真实 Git 合并、安全 JSON、体积保护、Canvas 节点/曲线、范围切换、加载更多和详情已做离线测试。**dsh-app 在手机里能运行此图仍需用户在对话中实际验收**，不能把协议测试或生成的 HTML 等同于真机可用。原图片提交图仍保留。

用户真机截图确认 HTML 能运行，并发现图和文字重叠：原实现的提交按钮是 Grid 第一个子项，落进了图区第一列。现已显式设置 `grid-column: 2`，图列保留为空白占位，文字占用第二列；图板宽度改为 `max(100%, …)` 跟随可用屏幕宽度。布局回归测试覆盖生成器与实际交付的验收 HTML，修复后的真机显示待复测。

开发分支不自动改版本、推送、打标签或发布。
