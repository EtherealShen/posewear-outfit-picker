# PoseWear 动漫服装库 · 快捷注入（TauriTavern / SillyTavern 扩展）

在 TauriTavern / SillyTavern 中直接浏览 **1,760 套动漫服装（22 个分类）**，点击服装卡片一键将**中文描述 + 关键词**注入到输入框。

## 安装方法

1. 在 TauriTavern / SillyTavern 的 **扩展 → 安装扩展** 中直接填入本仓库地址：
   ```
   https://github.com/EtherealShen/posewear-outfit-picker
   ```
2. （可选，完全离线本地图片）将本地下载的 `anime-local` 目录链接或复制到扩展目录下的 `assets/`，并将 `anime_catalog.json` 放入 `data/`；未配置本地文件时插件也会自动回退加载在线预览图与目录。

## 功能特点
- **22 个原始分类**：春季、夏季、秋季、冬季、内衣、泳装、性感、派对礼服、制服与校园风、和服等一键切换。
- **快捷入口**：输入框左侧栏快捷图标（`#leftSendForm`）、扩展菜单（`#extensionsMenu`）与扩展设置面板三处入口。
- **4 种注入格式**：中文描述 + 关键词 / 仅中文描述 / 仅关键词 / 仅英文提示词。
- **本地优先 + 在线回退**：优先读取扩展内 `assets/` 本地图片，缺失时自动回退在线缩略图，仓库轻量化、安装即用。
