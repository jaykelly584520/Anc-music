# Anc

Windows 桌面音乐播放器，支持飞牛音乐、本地音乐、在线音源和自建音乐服务器。使用 Electron、React 和 TypeScript 构建。

## 2.14.15

- 在「设置 → 音源与账号」选择平台即可查看账号、检查连接。点击「设为当前音源」后，先加载目标曲库。成功后切到新首页、停止播放并清空队列。失败时保留原播放。
- 「删除」会按歌曲来源说明影响范围。飞牛会删除 NAS 文件。本地音乐默认移除曲库记录，也可选移到系统回收站。在线歌曲只移除队列中的选中项。
- Apple Music 支持官方登录、资料库、地区榜单和播放入口。整曲由 Apple Music 官方页面根据账号和地区授权播放。Anc 内播放器提供公开试听，系统浏览器独立控制播放。
- 黑胶、玻璃、极光、棱镜、唱片墙共用当前歌曲封面和歌词。唱片墙按实际播放顺序选曲，预览面板支持拖动和悬停放大。

**[下载 Windows x64 安装包](https://github.com/jaykelly584520/Anc-music/releases/download/v2.14.15/anc-win-x64-2.14.15.exe)** · [查看本版变更](docs/2.14.15-更新说明.txt) · [最新发行版](https://github.com/jaykelly584520/Anc-music/releases/latest)

已有用户可在「设置 → 系统与更新」检查更新。客户端从公开发行版下载 `anc-stable.json`，验证签名，再校验安装包版本、大小和 SHA-256。

2.14.15 安装包的 SHA-256 为 `d1c682b40ba78651c974d032b4aed894facf9ccc04b87c2961da62e0c1c3a9bb`。本版没有 Windows 发布者证书，安装时可能显示未知发布者。

## 本地开发

在 Windows x64 上使用 Node.js 24 和 npm。在项目根目录运行以下命令。首次安装依赖时需要下载 Electron 和 FFmpeg。

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

测试通过模拟接口验证播放队列、音源切换、歌词、删除规则和更新流程。开发和测试无需提交个人账号、音乐文件或本机配置。可选的上游对照测试需要另外提供对应版本的上游源码。

## 构建与检查

```powershell
npm run dist
node scripts/verify-package.cjs
```

安装包的输出目录由 `electron-builder.yml` 中的 `directories.output` 指定。校验脚本比对构建文件、应用归档、随附源码和安装包。向校验脚本传入安装目录，还可比对已安装的程序文件。

发布工作站单独保管更新清单签名密钥。日常开发、测试和打包只需要仓库中的公钥。更新清单签名与 Windows 发布者签名分别验证。

## 第三方组件

歌词可视化模块和汽水音乐适配使用的上游组件分别保留了来源、许可及署名。请参阅 [Folia 说明](vendor/folia-0.8.4/NOTICE.md) 和 [汽水音源说明](vendor/folium-qishui-1.0.2/NOTICE.md)。随安装包提供的源码和许可位于安装目录的 `resources/lyrics` 下。
