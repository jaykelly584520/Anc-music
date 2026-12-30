# Anc

Windows 桌面音乐播放器，支持飞牛音乐、本地音乐、在线音源和自建音乐服务器。使用 Electron、React 和 TypeScript 构建。

## 2.14.26

- 普通歌词页取消底部重复的迷你播放控制条，适用于全部 8 种封面特效；保留页面内的播放、切歌、进度和音量控制。
- 缩小底部预留空白，收起普通歌词页后恢复首页播放条；再次展开或关闭样式设置后不再出现重复条。

[本版变更](docs/2.14.26-更新说明.txt) · [2.14.26 完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.26.zip)

## 2.14.25

- NAS 删除改用校验证书的 HTTPS WebDAV，连接或证书检查失败时停止，不再通过 HTTP 发送删除凭据。使用删除功能前，NAS 需要配置可信且与访问地址匹配的 HTTPS 证书。
- 修复打包工具链的已知依赖告警，并增加文件筛选、归档和原生构建工具下载流程的兼容测试。
- 发版流程增加完整回归测试；常规生产构建排除开发用自动登录、播放和截图入口。
- 拆分主进程的本地扫描与播放器配置模块，整合发行版明确采用 AGPL-3.0-only，保留上游许可、署名和对应源码。

[本版变更](docs/2.14.25-更新说明.txt) · [2.14.25 完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.25.zip) · [验证报告](docs/security-review.md)

## 2.14.24

- 修复特效歌词左上角返回按钮回到普通歌词页的问题，现在直接返回首页，再次展开保留上次歌词模式。
- 新增原文与译文互换，普通歌词、特效歌词和样式预览保持一致；无译文的行保留原文，长音时长不被截断。
- 特效全局设置支持单独隐藏装饰图标。关键词颜色开关在主题提供对应颜色时可用。
- 改善封面切换、加载失败重试和断网恢复。快速切歌时忽略旧封面请求，列表重新进入可见范围后可恢复加载。
- 重复点播当前队列中的歌曲保持进度或继续播放，避免重复取流；修复延迟补歌抢播及 Apple Music 暂停回执未到时重新点播仍停止的问题。

[本版变更](docs/2.14.24-更新说明.txt) · [2.14.24 完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.24.zip)

## 2.14.23

- 修复汽水音乐场景电台只显示相似占位图的问题。首页显示各个电台的专属图标，「歌单与电台」和详情页使用相同的渐变封面。
- 电台图标随目录一起读取。缺少图标或图片加载失败时，自动显示备用封面。

[本版变更](docs/2.14.23-更新说明.txt) · [2.14.23 完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.23.zip)

## 2.14.22

- Apple Music 首页增加个人歌单、官方推荐、热门歌曲与专辑。调整中国大陆区个人歌单的读取入口，改善登录状态判断，选择「登录并继续」后可重试原曲。
- 特效歌词和普通歌词点选即生效，按 Esc 返回首页，再次展开播放页时保留上次选择。优化着色器预热与预览渲染。
- 汽水音乐首页增加正在播放标记。音源列表优先显示汽水音乐和 Apple Music，个人曲库集中展示飞牛、Navidrome、Emby 和 Jellyfin。
- 移除独立的 Subsonic 和 Audio Station 入口，保留 Navidrome 所需的兼容协议。

[本版变更](docs/2.14.22-更新说明.txt) · [2.14.22 完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.22.zip)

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

- 「特效歌词」和「普通歌词」分栏显示。点击样式卡片即可切换并记住选择。按 Esc 返回首页，点击底栏封面可以继续使用上次选中的歌词模式和样式。
- 新增封面流光、环形频谱、流体彩墨和回声幻境。播放页和卡片显示当前歌曲的真实封面。没有封面时显示曲目信息。删除玻璃样式，旧设置迁移到封面流光。
- 「设置 → 歌词」支持弹性、平滑、即时三种换行和逐字浮光。间奏显示倒计时和光点。跳转时歌词直接定位。
- Apple Music 可在 Anc 主窗口登录和播放。从 Anc 选歌时可使用底部播放栏，手动打开官方播放器后可用顶部迷你条控制。

## 账号与收藏

- 「喜欢的歌曲」按音源和账号分开。登录飞牛、汽水音乐、网易云音乐、QQ 音乐、酷狗（扫码登录）、Navidrome、Emby 或 Jellyfin 后，可从账号读取收藏，点红心同步添加或取消。访客和本地文件的喜欢只保存在本机。
- Spotify 使用独立的官方播放器，可登录、搜索并管理喜欢的歌曲。Apple Music 可在内置页面手动点星标，回到 Anc 确认本机标记。两者的账号操作均在官方页面完成。
- 已移除 YT Music 和波点。升级时若原音源已移除，应用会回到飞牛并跳过旧队列。

## 播放与曲库

- 「个人曲库」包括飞牛、Navidrome、Emby 和 Jellyfin。「在线音乐」优先显示汽水音乐和 Apple Music。Navidrome 继续使用 Subsonic 协议。旧版若选中了已移除的独立音源，重启后会回到飞牛，原有账号配置保留在本机。
- 在「设置 → 音源与账号」选择平台即可查看账号、检查连接。点击「设为当前音源」后，先加载目标曲库。成功后切到新首页、停止播放并清空队列。失败时保留原播放。
- 「删除」会按歌曲来源说明影响范围。飞牛会删除 NAS 文件。本地音乐默认移除曲库记录，也可选移到系统回收站。在线歌曲只移除队列中的选中项。
- 汽水音乐首页按窗口大小调整推荐歌曲数量。「随便听听」会在播放过程中继续补充推荐。
- Apple Music 首页按所选地区展示榜首单曲、热门歌曲、我的歌单、官方推荐歌单和热门专辑。个人歌单来自内置页面已登录账户可见的资料库，歌单较长或部分曲目缺少编号时，可进入官方页面查看。点击地区可切换榜单，右上角可打开「我的资料库」或刷新。歌曲榜和专辑榜独立加载。中国大陆搜索缺少结果时会标明补充的台湾目录内容，播放地区保持不变。
- Apple Music 默认为「Anc 内播放」。在「设置 → 音源与账号」打开 Apple Music 登录，在 Anc 中选歌会请求内置官方播放器播放对应歌曲，获得播放状态后更新底栏。若需要登录或手动确认，会提示下一步操作。仅在选择「仅试听」时使用试听模式。Windows 版使用独立的 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 配置目录，登录和订阅均由苹果处理。可播放内容取决于订阅、地区和设备。也可选系统浏览器或仅试听。
- 唱片墙按实际播放顺序选曲。环形频谱从 Anc 音频分析器读取 72 个频段。Apple Music 官方页面独立播放订阅歌曲，Anc 无法为这些音频提供实时频谱和同步歌词。

**[下载 2.14.26 Windows x64 安装包](https://github.com/jaykelly584520/Anc-music/releases/download/v2.14.26/anc-win-x64-2.14.26.exe)** · [下载本版完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.26.zip) · [查看本版变更](docs/2.14.26-更新说明.txt) · [最新发行版](https://github.com/jaykelly584520/Anc-music/releases/latest)

已有用户可在「设置 → 系统与更新」检查更新。客户端从公开发行版下载 `anc-stable.json`，验证签名，再校验安装包版本、大小和 SHA-256。

可在 [2.14.26 发行页](https://github.com/jaykelly584520/Anc-music/releases/tag/v2.14.26) 核对安装包的 SHA-256。本版没有 Windows 发布者证书，安装时可能显示未知发布者。

## 本地开发

在 Windows x64 上使用 Node.js 22（至少 22.22.2）、24（至少 24.15.0）或 26 及以上版本，以及 npm。在项目根目录运行以下命令。首次安装依赖时需要下载 Electron 和 FFmpeg。Windows 首次运行或构建会下载固定版本的 WebView2 SDK，校验 SHA-256 后使用系统 .NET Framework 4.x 编译器生成内嵌播放器。

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

自动化测试通过模拟接口验证账号收藏读写、播放队列、音源切换、歌词、删除规则和更新流程。实际账号能否读写取决于平台授权、地区和接口可用性。开发和测试无需提交个人账号、音乐文件或本机配置。可选的上游对照测试需要另外提供对应版本的上游源码。

开发用自动登录、播放和截图入口集中在 `src/main/dev/e2e.ts`，仅在 `npm run dev` 或显式设置 `ANC_DEV_TOOLS=1` 的开发构建中启用。常规生产构建移除这些入口，已打包应用也不会运行它们；发版构建不要设置该变量。

NAS 文件删除只连接 HTTPS WebDAV（5006）并校验证书。连接、证书或权限检查失败时会停止，不会降级到 HTTP。NAS 必须配置应用信任且与访问地址匹配的证书。

## 构建与检查

```powershell
npm run dist
node scripts/verify-package.cjs
```

安装包的输出目录由 `electron-builder.yml` 中的 `directories.output` 指定。校验脚本比对构建文件、应用归档、随附源码和安装包。向校验脚本传入安装目录，还可比对已安装的程序文件。

验证隔离输出时，使用 `node scripts/verify-package.cjs --output <输出目录>`；只验证解包目录时使用 `--unpacked <win-unpacked目录>`。当前打包依赖的版本覆盖、兼容性验证和审计结果见 [安全修复报告](docs/security-review.md)。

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
   在发行说明的安装包链接旁列出该 tag 的[完整源码（ZIP）](https://github.com/jaykelly584520/Anc-music/archive/refs/tags/v2.14.18.zip)，将链接中的版本替换为本次 tag。GitHub 自动生成源码归档，无需另传附件。发布前用未登录的浏览器或命令行确认链接可用，源码版本、构建脚本、`src` 和 `vendor` 与打包用的 tag 对应。保留历史 tag 和源码下载链接。
3. 在已登录 GitHub CLI（`gh`）且能查看草稿的终端运行以下命令。它只读草稿中已上传的文件，不上传或发布。只有检查通过、且资产未再修改时，才由维护者审阅后手动发布并设为 Latest。如更换过资产，必须重新运行检查。

   ```powershell
   node --experimental-strip-types scripts/verify-release-assets.mjs v2.14.18 --draft
   ```

## 许可与第三方组件

Anc 当前整合发行版采用 **GNU Affero General Public License v3.0 only（AGPL-3.0-only）**，完整条款见 [LICENSE](LICENSE)，发行说明见 [NOTICE.md](NOTICE.md)。项目包含 AGPL-3.0 的 Folia 歌词舞台和汽水音源模块，不能将包含这些模块的发行版标为纯 MIT。各第三方组件仍保留其原始版权、许可和署名。

你可以依照 AGPL-3.0 使用、修改和分发本发行版，包括商业使用。分发时需保留相应声明，并按许可提供该版本完整对应源码及构建所需文件。若修改后的受许可程序通过网络向用户提供交互服务，也需遵守第 13 节的源码提供要求。账号、密码、签名私钥和用户的私人音乐数据不属于随版本公开的项目源码。

每个版本的完整源码均可在对应的 [GitHub 发行页](https://github.com/jaykelly584520/Anc-music/releases) 选择 **Source code (zip)** 免费下载，无需登录。源码包含 Anc、歌词舞台和汽水音源的适配代码、上游模组、构建脚本及依赖清单。在线更新无需下载源码。

从 2.14.22 起可在「设置 → 系统与更新 → 关于 Anc」打开项目主页、查看开源许可或反馈问题。安装目录的 `resources/lyrics/SOURCE.txt` 记录了对应发行版的源码地址。2.14.21 安装包仍保留原有源码压缩包。

歌词可视化模块和汽水音乐适配使用的上游组件分别保留了来源、许可及署名。请参阅 [Folia 说明](vendor/folia-0.8.4/NOTICE.md) 和 [汽水音源说明](vendor/folium-qishui-1.0.2/NOTICE.md)。许可和署名位于安装目录的 `resources/lyrics` 下，其中 `DISTRIBUTION-LICENSE` 和 `DISTRIBUTION-NOTICE.md` 说明整合发行版的许可；原有上游声明保持独立。[WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4314.35) 的许可和声明随程序放在 `resources/apple-player` 下。
