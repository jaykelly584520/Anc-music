# 汽水音乐音源

Anc 使用 Folium 官方发布的汽水存档模组 1.0.2。模组由 Folia 贡献者维护至 2026 年 12 月，沿用 GNU Affero General Public License v3，见 LICENSE。依赖 qishui-music-api 0.2.2 的版权归 sayqz 所有，按 MIT 许可使用，见 LICENSE-api.txt。

- [模组说明](https://folium-compound.cielaniska.top/readmes/qishui-1.0.2.md)及[官方发布包](https://folium-compound.cielaniska.top/downloads/qishui-1.0.2.zip)
- 本目录 qishui 为官方包原件，发布压缩包 SHA-256 为 0b7d68a8338669a92055c44ee3b1e2fb8b21d884670e5ef560a2924a80f8845d。由 Folia v0.8.4 的模组校验器验证，签名标识为 folium-ci-2026-1。
- sources-0.8.2.zip 随附[上游对应的可读源码](https://github.com/chthollyphile/folia-major/tree/v0.8.2/sources/qishui)、构建脚本和依赖源码。1.0.2 的最后一次变更由上游直接发布于 qishui/index.cjs，细节见 qishui/README.md。本项目保留这份完整的发布源码。
- Anc 的适配代码与上述模组分开放置。主进程只向这个固定版本提供网络请求、账号隔离、播流登记和有限的只读接口。登录由用户主动扫码，访客使用无需授权。Anc 不读取其他应用的登录状态，不处理受保护的完整曲目，不会向汽水写入收藏、歌单或播放记录。
- 在 Anc 安装目录的 resources/lyrics/SOURCE.txt 中可获取对应版本的完整源码，包括 vendor/folium-qishui-1.0.2 中的模组和上游源码。原有许可及署名均保留。
