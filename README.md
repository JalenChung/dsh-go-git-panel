# Git Panel —— dsh-go 原生 Git 图形化面板插件

一款专门为 dsh-go 开发的 git 图形化工具面板插件。
可以查看 diff、操作分支、拉取推送，同步远端等 git 操作。
界面文案跟随 App 语言设置，中英文双语。

## 入口

| 入口 | 位置 | 作用 |
|---|---|---|
| 状态条 | 输入框上方 | `分支 · ✱改动  ∧待推送  ∨待拉取  ！冲突`，点按打开首页 |
| 加号工具「Git 面板」 | 加号面板 | 打开首页 |
| 加号工具「Changes」 | 加号面板 | 打开 Changes 页 |
| 「Git 面板」 | 插件页签 / 全部功能 / 插件弹层 | 首页入口 |

## 四个页面

1. **首页**：当前分支（点按进分支操作）→ Changes 入口（`∧n  ∨m` 待推送 /
   待拉取）→ 提交图（默认 5 条，「加载更多」每次加 5 条，点提交行进差异页）。
   底部是提交身份（本仓库 / 全局，点「修改身份」编辑）。首次进入显示
   选仓库 / 克隆引导。
2. **分支操作**：切换 / 合并 / 变基 / 新建 / 删除分支；底部「仓库」块可改
   本地路径和远端地址（http(s) / ssh / git@ 三种写法），保存后自动抓取。
3. **Changes**：Staged Changes（多选 + 取消暂存所选 + 提交信息 + 提交）→
   统计行 + 刷新 / 推送 / 拉取 / 同步 → Changes（多选 + 暂存所选）。
   底部「更多操作」：储藏、标签、历史冲突处理（历史不相关时合并 / 覆盖三选一）。
4. **差异**：文件差异 / 提交差异 / 文件历史，按行着色；文件差异可暂存、
   取消暂存、丢弃、看历史。

## 实现要点

- **报错**：git stderr 原文显示在面板顶部红字；冲突时额外弹提示并在
  Changes 页显示警示条。
- **diff**：数据驱动的分段等宽文本（+ 绿 − 红 @@ 蓝）。
- **提交图**：`git log --graph` 解析泳道，`lib/png.js` 零依赖画 PNG
  （圆点 / 合并曲线 / HEAD 圆环），位图字画时间；每 5 行一块（图片高度
  上限 320dp），块间 8dp 缝是 App 限制，图下有说明。

已知边界（App 渲染限制）：两列布局每列需 ≥ 136dp × 字号倍率，放不下自动
堆叠；系统字号过大时图与文字会错位。

## 安装 / 卸载

```sh
dsh plugin --profile web add /sdcard/projects/dsh-go-git-panel   # 安装（链接，目录不要删）
dsh plugin --profile web remove dsh-go-git-panel                  # 卸载
# 改了 lib/ 后在 App「引擎」页重启引擎生效
```

## 自查

```sh
node ~/.dsh/skills/dsh-go-plugin/kit/bin/check.mjs . --load --lang zh --budget panel
```

## 后续可加

提交搜索 / blame / 交互式 rebase / 远程管理 / worktree 等。

## 目录结构

```
package.json      dshGo 清单（入口、面板声明）
cordis.patch.yml  宿主补丁
lib/index.js      注册面板 / 状态条 + 全部动作处理
lib/views.js      四个页面的视图树
lib/data.js       各面板数据构建（diff 着色、提交图分块）
lib/git.js        git 命令封装与采集
lib/graph.js      提交拓扑解析 + 泳道布局 + 分块渲染
lib/png.js        零依赖 PNG 编码器 + 光栅图元
lib/state.js      仓库绑定与界面状态
lib/i18n.js       中英文文案
```
