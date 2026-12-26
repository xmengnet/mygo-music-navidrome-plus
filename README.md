# Navidrome Plus · MyGo Music 插件

一个功能全面的 [Navidrome](https://www.navidrome.org/) / OpenSubsonic 插件，为 [MyGo Music](https://github.com/egoist/mygo-music) 打造。

A feature-rich [Navidrome](https://www.navidrome.org/) / OpenSubsonic plugin for [MyGo Music](https://github.com/egoist/mygo-music), with full browsing, playlists, radios, word-timed lyrics and flexible audio quality control.

## 安装

需要 MyGo Music **0.1.20 或更新版本**。

在 MyGo Music 中打开 **插件（Plugins）→ + → 从 GitHub 安装**，填入：

```text
xmengnet/mygo-music-navidrome-plus
```

或直接点击安装链接：[一键安装 Navidrome Plus](mygo-music://install-plugin?repo=xmengnet/mygo-music-navidrome-plus)。

也可以下载本仓库最新 Release 中的 `navidrome-plus.zip` 在本地从 zip 安装，或把整个仓库目录放进 MyGo 的 `plugins/` 文件夹。

> 本插件的插件 ID 为 `navidrome-plus`，不会与社区原有的 `navidrome` 插件互相覆盖，两者可以同时安装。

## 功能特性

- **开箱即用**：在设置中填好服务器地址、用户名和密码后即可自动连接（也支持点击「登录」手动验证），显示账号头像与个人中心页面；支持主动登出。
- **多种认证方式**：支持加盐令牌（Token/MD5，默认）、传统密码直传、以及 OpenSubsonic API Key 认证（Navidrome 0.52+）。
- **完整的搜索与建议**：支持歌曲、专辑、艺人、歌单四类搜索与分页加载，并提供搜索建议（`suggest`）。
- **丰富的发现与浏览页**：
  - 首页：每日推荐、最近播放、最近添加、最多播放、随机发现、喜欢的专辑、我的歌单与分类快捷入口。
  - 专辑库：支持按最近添加、最近播放、最多播放、名称、随机、收藏排序，支持分页浏览。
  - 艺人库：字母排序分页、总数显示，艺人详情包含热门歌曲、按年份排序的专辑列表与收藏状态。
  - 流派（Genres）：按歌曲数排序，点击进入流派专辑与歌曲页，支持一键播放流派电台。
  - 年代（Decades）：从 1960s 到 2020s 的年代专辑浏览。
  - 个人中心（My Page）：点击账号头像菜单中的「我的页面」，查看最近播放、最常播放、收藏汇总与我的歌单。
- **完整歌单管理**：新建、重命名、删除歌单；添加、移除歌曲；精确到索引位置移动曲目（支持重复曲目不乱序）；「喜欢的音乐」作为固定歌单（`fixed`）展示并与收藏同步。
- **收藏与喜欢同步**：喜欢/取消喜欢歌曲、收藏/取消收藏专辑、关注/取消关注艺人，查询单首喜欢状态（红心状态同步），收藏分页加载。
- **电台与漫游**：
  - 内置「每日推荐」「曲库漫游电台（避免近期重复）」「收藏歌曲电台（收藏混相似推荐）」。
  - 完整支持服务器上配置的互联网网络电台（Internet Radio），可直接点播播放。
- **增强歌词支持**：
  - 优先读取 OpenSubsonic `songLyrics` 扩展（`getLyricsBySongId`）的结构化歌词与逐字时间标签，支持逐字歌词 `lines` + `words`。
  - 自动对齐多语言翻译歌词行（按时间戳匹配，返回独立 `translation` 字段）。
  - 支持配置「歌词翻译分隔符」，把写在同一行的原文与译文拆分显示。
  - 服务器无歌词时可选从 [LRCLIB](https://lrclib.net) 获取同步歌词（可在设置中关闭）。
  - 兼容旧版 `getLyrics` LRC 接口。
- **音质与音频流**：
  - 完美适配 MyGo 的三档音质（标准 / 高音质 / 无损），同时兼容 MusicPipe 的 `higher` / `exhigh` / `hires` 调用。
  - 标准与高音质支持选择 MP3、AAC、Opus 转码格式与码率上限；当源文件本身已是低码率 MP3 时自动直传避免二次有损转码。
  - 无损模式支持「原文件直传（Raw）」（支持 FLAC、WAV、ALAC/M4A 等，MP3 等有损格式也不会伪装成无损）或「统一转换为 FLAC」（更适合作为 MusicPipe 下载入库源）；不支持解码的原始容器（如 APE、WMA）会自动回退为服务端 FLAC 转码。
  - 自动透传 **ReplayGain** 响度增益（`trackGain` / `trackPeak`）给播放器做音量归一化。
- **反向代理鉴权支持**：可配置额外的 `Cookie` 或 `Authorization` 请求头，随封面与音频请求一起发送（`requestHeaders`），适配带登录保护的反代网关。
- **中英文双语界面**：全部设置项、导航项、页面标题、按钮文案与提示均支持英文和简体中文（`locales/zh-CN.json`）。

## 设置项说明

| 设置项 | 说明 | 默认值 |
| --- | --- | --- |
| 服务器地址（`server`） | Navidrome 完整地址，支持子路径，如 `https://music.example.com` 或 `https://example.com/navidrome` | 必填 |
| 用户名（`username`） | Navidrome 用户名 | 必填 |
| 密码（`password`） | Navidrome 密码（密码输入框，保存在本机设置文件中） | 必填（除非用 API Key） |
| 认证方式（`authMode`） | 自动 / 令牌（加盐 MD5）/ 传统密码 / OpenSubsonic API Key | 自动 |
| API Key（`apiKey`） | 可选的 OpenSubsonic API Key，填写后自动模式优先使用 | 空 |
| 转码格式（`transcodeFormat`） | 标准/高音质使用的转码格式：MP3 / AAC / Opus | MP3 |
| 无损播放方式（`losslessFormat`） | 原文件直传（Raw）/ 统一转换为 FLAC | Raw |
| 高音质码率上限（`highBitrate`） | 高音质转码最大码率：320 / 256 / 192 kbps | 320 |
| 标准音质码率上限（`standardBitrate`） | 标准音质转码最大码率：128 / 96 / 64 kbps | 128 |
| 外部歌词兜底（`externalLyrics`） | 服务器无歌词时是否查询 LRCLIB | 启用 LRCLIB |
| 歌词翻译分隔符（`lyricsSeparator`） | 同行双语歌词的分隔符，留空不拆分 | 空 |
| 媒体 Cookie / Authorization | 反向代理额外鉴权头（留空则不发送） | 空 |

## 作为 MusicPipe 搜索/下载源

本插件遵循 MyGo Music 插件接口规范，同时兼容 MusicPipe 的 JS 插件宿主（`js:navidrome-plus`）。
若希望 MusicPipe 通过本插件拉取无损文件入库，请在 MusicPipe 插件设置中把「无损播放方式」选为 **统一转换为 FLAC**，这样即使原文件是 ALAC `.m4a` 也会以 `type: "flac"` 提供，满足 MusicPipe 的无损校验。

## 开发

无需任何运行时依赖；源码位于 `src/`，构建时通过 esbuild 打包为根目录单文件 `index.js`（因为 MyGo 的 moejs 运行时只编译单个入口文件）。

```bash
npm install
npm run build     # 生成根目录 index.js
npm test          # 运行基于 node:test 的模拟 Subsonic 测试套件
```

修改代码后请提交 `src/`、`test/` 等源码变更，并通过 Release 发布打包产物（见 `.github/workflows/release.yml`）。

## 发布说明

推送形如 `v1.0.0` 的 tag 会触发 GitHub Actions：自动运行测试、构建 `index.js`，并创建 GitHub Release 上传通用安装包 `navidrome-plus.zip`（zip 根目录直接包含 `plugin.json` 与 `index.js`）。

## 许可证

[AGPL-3.0](LICENSE)
