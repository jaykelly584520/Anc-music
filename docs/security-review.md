# 安全审查修复（2.14.25）

本轮基于 `39bedf9` 完成安全修复，纳入 2.14.25。以下记录修复阶段的本地验证；最终安装包、签名清单和发布状态以 [GitHub 发行页](https://github.com/jaykelly584520/Anc-music/releases/tag/v2.14.25) 为准。

## 已修改

- 整合发行版改为 `AGPL-3.0-only`。新增根 `LICENSE`、`NOTICE.md`，同步 package/lock 元数据、源码说明和打包清单；保留 Folia、汽水模块及其内部 MIT、字体等原始许可与署名。
- NAS WebDAV 删除仅使用 HTTPS 5006，并启用证书校验。连接失败、证书错误和重定向不会触发 HTTP 降级。低层额外拒绝共享根路径和跳转路径，修复凭据缓存键冲突，并处理过大/中断响应。原 IPC 的元数据、音频路径及确认流程保留。
- 按要求先执行 `npm audit fix`，没有使用 `--force`。移除未使用的 `budoux` 依赖链；Apple 歌单测试改为显式依赖 `happy-dom`，保留所有原断言和离线测试数据；将 semver 7 系列约束到已修复的 7.8.6，并通过 npm dedupe 更新嵌套副本。继续完成 tar、minimatch 及 node-gyp 的配套升级，完整依赖审计已从 13 项降到 0。
- Release 工作流在类型检查之后、打包之前运行 `npm test`。
- 开发自动登录/播放/截图移入 `src/main/dev/e2e.ts`，常规生产构建不包含该模块；本地扫描移入 `src/main/localLibrary.ts`。播放器配置类型和归一化移入 `src/renderer/src/playerSettings.ts`，保留 store 原有导出接口。配置逻辑与提取前逐段对比一致。
- 打包自检增加整合许可、署名和开发入口检查；支持 `--unpacked <dir>` 检查本地打包目录，以及 `--output <dir>` 检查隔离输出中的完整安装包。正常发行自检仍要求安装包及 blockmap，原安装目录参数保持兼容。

## 打包依赖兼容处理

保留 electron-builder 26.18.1，通过限定调用方和旧版本范围的 overrides 升级依赖，没有采用 npm 提出的旧版打包器回退方案。

| 调用方 | 修复后的依赖 |
| --- | --- |
| app-builder-lib | tar 8.2.3、minimatch 11.0.31（仅覆盖原 10 系列） |
| @electron/universal | minimatch 11.0.31（仅覆盖原 9 系列） |
| @electron/rebuild | node-gyp 13.2.0，配套使用 tar 8 |
| semver 7 调用方 | semver 7.8.6 |

tar 8 改变了解压流接口，原 node-gyp 12 的下载管道不能直接使用它，因此同时升级到已适配新接口的 node-gyp 13。包的 `engines.node` 同步为 `^22.22.2 || ^24.15.0 || >=26.0.0`。相关上游变更见 [tar 8 发布说明](https://github.com/isaacs/node-tar/releases/tag/v8.0.0) 和 [node-gyp 13 发布说明](https://github.com/nodejs/node-gyp/releases/tag/v13.0.0)。

minimatch 覆盖规则只匹配原 9/10 系列；glob、dir-compare 等仍依赖旧可调用接口的 3/5 系列保持原样。新增 6 项工具链兼容测试，验证实际打包文件筛选、特殊字符匹配、旧目录比较接口、中文路径归档往返，以及真实 node-gyp 的本地归档和回环 HTTP 下载安装流程。下载夹具包含末尾数据，验证完整下载的校验和处理。

## 验证

验证环境：Windows x64、Node.js 22.23.5；修复阶段验证日期为 2026-12-30。下列隔离安装包在递增版本号前构建，仅作为本地验证记录。

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test` | 343 通过，0 失败，0 跳过；包含 9 项 NAS 删除测试和 6 项工具链兼容测试 |
| `npm run build` | 通过；保留原有 analyser 动态/静态导入构建提示 |
| `npm ci --dry-run --ignore-scripts --no-audit` | 锁文件一致性干跑通过；不等同于全新安装实测 |
| Windows x64 NSIS 打包（`--publish never`） | 通过，输出位于 `.tmp/security-review/toolchain-package` |
| `verify-package.cjs --output .tmp/security-review/toolchain-package` | 通过；211 个构建文件和 16 个许可/说明文件一致，安装包及 blockmap 检查通过 |
| 生产主进程开发钩子检查 | 未包含自动登录、播放、截图入口 |
| Git 差异空白检查 | 按项目现有 CRLF/LF 行尾规则通过 |

初次 NSIS 构建在安装器资源下载时遇到 TLS 连接中断，随后使用项目已有的同版本构建缓存完成打包，未关闭 TLS 校验。此次安装包仅供本地验证，未生成在线更新签名清单、未安装或启动应用、未上传。

验证安装包：`.tmp/security-review/toolchain-package/Anc-2.14.24-安装包.exe`，162,247,347 字节；SHA-256 为 `68985770abe5dbaf05174ed49d7dda65eb3ef425ec2739e9bfe420ed53173cd6`。本地仍沿用工作副本版本号，不能覆盖此前已公开的同版本文件。

## 依赖审计结果

审计按受影响依赖包条目计数，不等于独立 CVE 数量。

| 范围 | 修复前 | 本轮最终结果 |
| --- | --- | --- |
| 完整依赖树 | 13：严重 1、高 5、中 7 | 0；初轮修复剩余的 7 项已处理 |
| `npm audit --omit=dev` | 用户此前报告为 0 | 本轮实测 0 |

`npm audit --json` 和 `npm audit --omit=dev --json` 均以退出码 0 完成。结果表示审计服务在本次检查中未报告依赖告警，不代表整个应用没有任何安全问题。

依据：[semver 修复版本](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)、[minimatch 修复版本](https://github.com/advisories/GHSA-c859-jr93-m5j4)、[tar 修复版本示例](https://github.com/advisories/GHSA-q375-c72j-q2hj)。详细审计与验证日志在 `.tmp/security-review/`，最终审计为 `audit-final.json`、`audit-production.json`，安装包自检为 `installer-verify.log`。

## 使用和发布条件

NAS 删除需要应用信任、未过期且与访问地址匹配的 HTTPS 证书；HTTP-only 或证书无效的 WebDAV 会明确拒绝删除。该修改只针对 WebDAV 删除，不代表所有 NAS 登录/媒体连接均已改为 HTTPS。

未实测真实 NAS 文件删除、在线账号播放与个人歌单、安装/旧版升级，以及 macOS/Linux 打包。node-gyp 测试使用合成头文件和库文件，验证下载、解压与校验流程，未执行真实 C++ 编译。

公开发行前仍须按项目 AGENTS/README 核实远端版本、提供与新安装包一致的完整对应源码，生成并校验签名清单与安装包，才能发布新的 Latest。本轮不修改此前已公开版本。
