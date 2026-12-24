# dsh-go-git-panel

聚焦首页提交图的 dsh-go 原生插件。

- 显示真实 Git 提交图：节点、连续泳道、分叉与合并曲线。
- 图片中显示日期和提交人，不显示短哈希。
- 右侧提交信息分为两行，箭头位于信息右边，点按加载完整差异。
- 首页只保留底部“加载更多”按钮。
- 删除分支、Changes、SSH、Token、身份、状态条、命令和插件画布等无关功能。

“加载更多”会在动作内立即推送新数据，不需要再点击刷新。

安装：`dsh plugin --profile web add /sdcard/projects/dsh-go-git-panel`
