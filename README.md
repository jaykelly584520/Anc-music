# Anc

Windows 桌面音乐播放器，支持飞牛音乐、本地音乐、在线音源和自建音乐服务器。使用 Electron、React 和 TypeScript 构建。

## 2.14.21

- 修复环形频谱下底部播放栏隐约可见却无法点击的问题。8 款普通播放页都能直接用底栏暂停、切歌、调音量和拖动进度。
- 打开播放队列后，底栏仍可操作。点击底栏小封面或歌名即可收起或展开播放页。
- 扩大播放进度、音量和歌词偏移滑杆的可点击区域，保留原有线条粗细。

## 2.14.20

- 打开播放页的「特效」，首先看到 22 款沉浸式歌词。上方的左右箭头可切换相邻特效，下方保留 8 款播放页样式。
- 面板每次打开都居中，卡片悬停时保持原尺寸。拖动顶部可临时移动面板，双击顶部回到中央。
- 底部控制条略微加大，常规窗口下宽 760 像素、高 60 像素。窄窗口会收紧间距，播放键始终居中。
- QQ 音乐网页登录后，如果暂时取不到昵称，Anc 在确认登录凭据和账号一致后显示 QQ 号。切换账号或退出后会丢弃旧的验证结果。

## 播放效果

- 新增封面流光、环形频谱、流体彩墨和回声幻境。播放页和卡片显示当前歌曲的真实封面。没有封面时显示曲目信息。删除玻璃样式，旧设置迁移到封面流光。
- 「设置 → 歌词」支持弹性、平滑、即时三种换行和逐字浮光。间奏显示倒计时和光点。跳转时歌词直接定位。
- Apple Music 可在 Anc 主窗口登录和播放。收起后，可用顶部迷你条暂停、继续或停止。

## 账号与收藏

- 「喜欢的歌曲」按音源和账号分开。登录飞牛、汽水音乐、网易云音乐、QQ 音乐、酷狗（扫码登录）、Navidrome、Subsonic、Emby 或 Jellyfin 后，可从账号读取收藏，点红心同步添加或取消。访客和本地文件的喜欢只保存在本机。
- 群晖 Audio Station 需要先选择一张未共享的普通个人歌单。取消喜欢会移除对应的歌单项，保留音乐文件。
- Spotify 使用独立的官方播放器，可登录、搜索并管理喜欢的歌曲。Apple Music 可在内置页面手动点星标，回到 Anc 确认本机标记。两者的账号操作均在官方页面完成。
- 已移除 YT Music 和波点。升级时若原音源已移除，应用会回到飞牛并跳过旧队列。

## 播放与曲库

- 在「设置 → 音源与账号」选择平台即可查看账号、检查连接。点击「设为当前音源」后，先加载目标曲库。成功后切到新首页、停止播放并清空队列。失败时保留原播放。
- 「删除」会按歌曲来源说明影响范围。飞牛会删除 NAS 文件。本地音乐默认移除曲库记录，也可选移到系统回收站。在线歌曲只移除队列中的选中项。
- Apple Music 默认为「Anc 内播放」。在「设置 → 音源与账号」打开 Apple Music 登录，选歌后在内置官方页面点播放。首次升级需要重新登录。Windows 版使用独立的 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 配置目录，登录和订阅均由苹果处理。可播放内容取决于订阅、地区和设备。也可选系统浏览器或仅试听。
- 唱片墙按实际播放顺序选曲。环形频谱从 Anc 音频分析器读取 72 个频段。Apple Music 官方页面独立播放订阅歌曲，Anc 无法为这些音频提供实时频谱和同步歌词。

**[下载 Windows x64 安装包](https://github.com/jaykelly584520/Anc-music/releases/download/v2.14.21/anc-win-x64-2.14.21.exe)** · [查看本版变更](docs/2.14.21-更新说明.txt) · [最新发行版](https://github.com/jaykelly584520/Anc-music/releases/latest)

已有用户可在「设置 → 系统与更新」检查更新。客户端从公开发行版下载 `anc-stable.json`，验证签名，再校验安装包版本、大小和 SHA-256。

可在 [2.14.21 发行页](https://github.com/jaykelly584520/Anc-music/releases/tag/v2.14.21) 核对安装包的 SHA-256。本版没有 Windows 发布者证书，安装时可能显示未知发布者。

## 本地开发

在 Windows x64 上使用 Node.js 24 和 npm。在项目根目录运行以下命令。首次安装依赖时需要下载 Electron 和 FFmpeg。Windows 首次运行或构建会下载固定版本的 WebView2 SDK，校验 SHA-256 后使用系统 .NET Framework 4.x 编译器生成内嵌播放器。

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

### 发布更新

推送版本 tag 后，Actions 只打包并上传构建产物，不创建或覆盖 GitHub Release。不要把这个未配对的构建产物设为 Latest。

1. 在签名工作站检出要发布的 tag，用现有流程构建并签名。以下以新 tag `v2.14.18` 为例，替换为实际版本和更新说明文件：

   ```powershell
   npm run dist
   npm run update:prepare -- docs/2.14.18-更新说明.txt
   node --experimental-strip-types scripts/verify-release-assets.mjs v2.14.18 release-assets/v2.14.18
   ```

2. 在 GitHub 创建或打开同一 tag 的**草稿** Release。上传刚刚验证过的 `anc-stable.json` 和 `anc-win-x64-2.14.18.exe`。不要替换任何已公开版本的文件。
3. 在已登录 GitHub CLI（`gh`）且能查看草稿的终端运行以下命令。它只读草稿中已上传的文件，不上传或发布。只有检查通过、且资产未再修改时，才由维护者审阅后手动发布并设为 Latest。如更换过资产，必须重新运行检查。

   ```powershell
   node --experimental-strip-types scripts/verify-release-assets.mjs v2.14.18 --draft
   ```

## 第三方组件

歌词可视化模块和汽水音乐适配使用的上游组件分别保留了来源、许可及署名。请参阅 [Folia 说明](vendor/folia-0.8.4/NOTICE.md) 和 [汽水音源说明](vendor/folium-qishui-1.0.2/NOTICE.md)。随安装包提供的源码和许可位于安装目录的 `resources/lyrics` 下。[WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4314.35) 的许可和声明随程序放在 `resources/apple-player` 下。
