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

### ✨ Navidrome 专属特色（区别于普通 Subsonic 插件）

这些能力深度利用 Navidrome 的原生 Web 接口与扩展 Subsonic 参数（其他只走标准 Subsonic 的插件做不到）：

- **Hi-Res 高解析专区**：直接按位深与采样率索引你的曲库，展示库内 24bit+ 高解析曲目总数与 FLAC 总数，提供「24bit 高解析单曲（按最高采样率优先排序）」「最新入库无损 FLAC」列表，支持整页播放与翻页。
- **听歌数据与曲库洞察**：在「听歌数据」页展示：
  - 曲库规模与规格占比（总歌曲数、专辑数、艺人数、FLAC 占比、24bit+ 占比）；
  - **我最常听的单曲 Top 排行**（按真实单曲播放次数 `playCount` 排序，普通 Subsonic 只能按专辑统计）；
  - **从未播放过的宝藏**（挖掘曲库里播放次数为 0 的冷门歌曲）；
  - 最近单曲播放记录与**曲库作品最多的艺人排行**。
  - **并发登录保护（单飞锁）**：原生接口的 `/auth/login` 使用单飞锁合并并发请求，避免首次打开统计页并发登录触发 Navidrome 登录限流。


- **简洁设置**：只需填写服务器地址、用户名和密码即可自动连接使用（无需手动点登录）。设置项只有「服务器地址、用户名、密码、外部歌词兜底开关」四项，其余交给系统自动处理。
- **音质跟随系统**：直接读取 MyGo 的全局音质设置——「标准」最高 128 kbps MP3、「高音质」最高 320 kbps MP3（源文件已低于该码率的 MP3 直接原样播放避免二次转码）、「无损」直接流式传输原始文件（FLAC / ALAC / WAV 等），播放器不支持解码的原始格式自动转 FLAC。
- **完整的搜索与建议**：支持歌曲、专辑、艺人、歌单四类搜索与分页加载，并提供搜索建议（`suggest`）。
- **推荐页（基于真实播放历史）**：不再用「随机抽歌」冒充推荐。插件会读取 Navidrome 的 `playCount` / `playDate` / `genre` / `year` 构建品味画像，再按艺人亲和度（最强信号）、流派、年代给候选曲目打分，并做单艺人 / 单专辑上限与区块间去重：
  - **为你推荐**：综合得分最高的 20 首，优先你常听艺人里还没听过的歌；
  - **同艺人深挖**：你最常听的几位艺人，还有哪些歌没听过；
  - **换个口味**：同流派、同年代，但换一批艺人；
  - **遗忘的收藏**：收藏过但 30 天以上没听的歌；
  - **换一批**：整体后移一页候选池，随时刷新。
  - 最近 14 天播放过的曲目会被排除；伴奏 / 口白 / 过短的过场曲会被降权。首页的「每日推荐」卡片复用同一套引擎。
  - 曲库大而播放历史稀疏时（协同过滤无法冷启动），这套「规则启发 + 内容亲和」比 Last.fm / Deezer 的元数据相似度可靠得多；装了 sonic 插件（AudioMuse-AI 等）后 `getSimilarSongs2` 也会参与打分。
- **丰富的发现与浏览页**：
  - 首页：每日推荐（复用推荐引擎，同一天多次进入不重洗）、最近播放、最近添加、最多播放、喜欢的专辑、我的歌单。
  - 专辑：干净的专辑封面网格（按名称排序，支持上一页/下一页翻页），无多余卡片。
  - 艺人：字母排序分页与总数显示；艺人详情包含热门歌曲和按年份排序的专辑列表。
  - 流派：按歌曲数排序，进入流派详情可看歌曲与专辑。
  - 歌单页：集中浏览自己创建的和服务器上所有的歌单。
  - 个人中心（My Page）：点击账号菜单的「我的页面」，查看最近播放、最常播放、收藏汇总与我的歌单。
- **响应迅速的内存缓存**：首页、浏览页（60 秒）、歌单与详情（60~120 秒）、艺人索引（5 分钟）均带内存缓存，切换页面时优先瞬间返回缓存结果；新建/修改歌单、增删歌曲、收藏/取消喜欢等操作会自动使相关缓存失效，保证数据新鲜。
- **完整歌单管理**：新建、重命名、删除歌单；添加、移除歌曲；精确到索引位置移动曲目（支持重复曲目不乱序）；「喜欢的音乐」作为固定歌单（`fixed`）展示并与收藏同步。
- **收藏与喜欢同步**：喜欢/取消喜欢歌曲、收藏/取消收藏专辑、关注/取消关注艺人，红心状态同步，收藏分页加载。
- **增强歌词**：优先使用 OpenSubsonic `songLyrics` 扩展的结构化歌词与逐字时间（`lines` + `words`），自动按时间戳对齐翻译歌词行；服务器无歌词且开启外部歌词兜底时从 [LRCLIB](https://lrclib.net) 获取；兼容旧版 `getLyrics` 接口。
- **音频细节**：自动透传 ReplayGain 响度信息（`trackGain` / `trackPeak`）供播放器做音量归一化；封面 URL 支持 `{size}` 尺寸占位，列表加载小图更快。
- **中英文双语界面**：设置项、导航、页面与提示支持英文和简体中文。

## 设置项说明

| 设置项 | 说明 | 默认值 |
| --- | --- | --- |
| 服务器地址（`server`） | Navidrome 完整地址，支持子路径，如 `https://music.example.com` | 必填 |
| 用户名（`username`） | Navidrome 用户名 | 必填 |
| 密码（`password`） | Navidrome 密码（遮罩输入框，保存在本机） | 必填 |
| 外部歌词兜底（`externalLyrics`） | 开关：服务器无歌词时是否从 LRCLIB 获取 | 开启 |

## 作为 MusicPipe 搜索/下载源

本插件同时兼容 MusicPipe 的 JS 插件宿主（`js:navidrome-plus`），音质映射 `hires`/`lossless` 会请求原始无损流。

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
