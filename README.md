# Anc

Windows 桌面音乐播放器，支持飞牛音乐、本地音乐、在线音源和自建音乐服务器。使用 Electron、React 和 TypeScript 构建。

## 2.14.16

- 「喜欢的歌曲」按音源和账号分开。登录飞牛、汽水音乐、网易云音乐、QQ 音乐、酷狗（扫码登录）、Navidrome、Subsonic、Emby 或 Jellyfin 后，可从账号读取收藏，点红心同步添加或取消。访客和本地文件的喜欢只保存在本机。
- 群晖 Audio Station 需要先选择一张未共享的普通个人歌单。取消喜欢会移除对应的歌单项，保留音乐文件。
- Spotify 使用独立的官方播放器，可登录、搜索并管理喜欢的歌曲。Apple Music 可打开歌曲官网，手动点星标后回到 Anc 确认本机标记。两者的账号操作均在官方页面完成。
- 已移除 YT Music 和波点。升级时若原音源已移除，应用会回到飞牛并跳过旧队列。

## 播放与曲库

- 在「设置 → 音源与账号」选择平台即可查看账号、检查连接。点击「设为当前音源」后，先加载目标曲库。成功后切到新首页、停止播放并清空队列。失败时保留原播放。
- 「删除」会按歌曲来源说明影响范围。飞牛会删除 NAS 文件。本地音乐默认移除曲库记录，也可选移到系统回收站。在线歌曲只移除队列中的选中项。
- Apple Music 支持官方登录、资料库、地区榜单和播放入口。整曲由 Apple Music 官方页面根据账号和地区授权播放。Anc 内播放器提供公开试听，系统浏览器独立控制播放。
- 黑胶、玻璃、极光、棱镜、唱片墙共用当前歌曲封面和歌词。唱片墙按实际播放顺序选曲，预览面板支持拖动和悬停放大。

**[下载 Windows x64 安装包](https://github.com/jaykelly584520/Anc-music/releases/download/v2.14.16/anc-win-x64-2.14.16.exe)** · [查看本版变更](docs/2.14.16-更新说明.txt) · [最新发行版](https://github.com/jaykelly584520/Anc-music/releases/latest)

已有用户可在「设置 → 系统与更新」检查更新。客户端从公开发行版下载 `anc-stable.json`，验证签名，再校验安装包版本、大小和 SHA-256。

2.14.16 安装包的 SHA-256 为 `bb6dd59021080daacb89ffeee0ea75c1ee4856090d87be239270e289ee36ac07`。本版没有 Windows 发布者证书，安装时可能显示未知发布者。

## 本地开发

在 Windows x64 上使用 Node.js 24 和 npm。在项目根目录运行以下命令。首次安装依赖时需要下载 Electron 和 FFmpeg。

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

自动化测试通过模拟接口验证账号收藏读写、播放队列、音源切换、歌词、删除规则和更新流程。实际账号能否读写取决于平台授权、地区和接口可用性。开发和测试无需提交个人账号、音乐文件或本机配置。可选的上游对照测试需要另外提供对应版本的上游源码。

## 构建与检查

```powershell
npm run dist
node scripts/verify-package.cjs
```

安装包的输出目录由 `electron-builder.yml` 中的 `directories.output` 指定。校验脚本比对构建文件、应用归档、随附源码和安装包。向校验脚本传入安装目录，还可比对已安装的程序文件。

发布工作站单独保管更新清单签名密钥。日常开发、测试和打包只需要仓库中的公钥。更新清单签名与 Windows 发布者签名分别验证。

## 第三方组件

歌词可视化模块和汽水音乐适配使用的上游组件分别保留了来源、许可及署名。请参阅 [Folia 说明](vendor/folia-0.8.4/NOTICE.md) 和 [汽水音源说明](vendor/folium-qishui-1.0.2/NOTICE.md)。随安装包提供的源码和许可位于安装目录的 `resources/lyrics` 下。
