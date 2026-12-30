# Anc 整合发行版许可与署名

Copyright © 2026 有朝｜設計事務所。

本仓库当前整合发行版采用 GNU Affero General Public License version 3 only（SPDX: AGPL-3.0-only）。完整许可条款见 LICENSE。此声明适用于当前源码及以后基于它制作的发行版，不修改此前已发布版本的文件。第三方组件的原始版权、许可和署名继续有效。

## 上游组件

- Folia 歌词舞台：vendor/folia-0.8.4/NOTICE.md、LICENSE 及 licenses/，保留上游作者、AGPL、字体等各自声明。
- Folium 汽水音源：vendor/folium-qishui-1.0.2/NOTICE.md、LICENSE；其 qishui-music-api 部分继续保留 LICENSE-api.txt 的 MIT 声明。
- 其他依赖按各自许可证使用；本声明不将这些组件的原始许可改写为 AGPL。

## 对应源码与分发

项目地址：https://github.com/jaykelly584520/Anc-music

每次发布应提供与实际安装包相符的完整对应源码，包括本项目和上游组件的修改、构建脚本、依赖清单及所需资源。安装包中的 resources/lyrics/SOURCE.txt 指向该版本的源码和发行页；构建方法见 README.md。发布前须确认这些地址可以获取到与安装包一致的源码。

分发、修改和网络交互服务的义务以 LICENSE 第 4、5、6、13 节为准。账号凭据、签名私钥、私人曲库和用户配置不随源码公开。本程序按许可证约定提供，不作担保。
