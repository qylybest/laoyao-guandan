# 老姚掼蛋

姚苏洋为老爸老姚研发的单机掼蛋游戏。面向家中长辈设计，无须注册、无须联网，打开就能与三位电脑牌友打完整场掼蛋。

支持 **Android、Windows 和浏览器**，同一套规则与界面跨平台维护。

> 当前版本：**1.1.0**　｜　[下载最新版安装包](https://github.com/qylybest/laoyao-guandan/releases/latest)　｜　[查看完整更新日志](CHANGELOG.md)

## 为什么做这个游戏

家中长辈是掼蛋爱好者，但市面上的许多游戏软件带有各种收费项目，还要求注册并记住账号密码，这些操作对不熟悉智能设备的老人并不友好。繁多的活动入口、弹窗和附加功能，也容易遮挡真正需要的游戏内容，增加使用负担。

因此，我为老爸自制了这个**纯单机版掼蛋游戏**：无需账号、无需登录、无需联网，没有广告和内购，打开即可开始。界面只保留打牌所需的核心功能，并针对长辈优化文字、按钮、牌面和操作流程。

## 软件截图

### 游戏大厅

水晶徽章、经典模式入口、规则和设置集中在一屏，按钮尺寸和文字均针对长辈优化。

![老姚掼蛋游戏大厅](docs/screenshots/lobby.png)

### 单机牌桌

固定四人座位：我、小李、老王（对家）、老张。牌桌包含级牌、记牌器、出牌记录、一键理牌和托管。

![老姚掼蛋单机牌桌](docs/screenshots/table.png)

### 清晰的出牌信息

桌面出牌采用“点数在上、花色在下”的角标布局；即使多张牌横向叠放，每张花色仍然清晰可辨。

![老姚掼蛋出牌牌面](docs/screenshots/cards.png)

### 背景音乐独立开关

全局背景音乐从首次点击开始循环播放，与语音和音效分别控制；关闭后立即静音，并自动保存用户选择。

![老姚掼蛋背景音乐设置](docs/screenshots/settings-music.png)

## 核心功能

### 完整的掼蛋流程

- 两副扑克牌、四人两队，支持顺子、钢板、木板、同花顺和多张炸弹。
- 红桃级牌作为万能牌（逢人配），牌面带有明确的“配 / 级”标记。
- 支持进贡、双下进贡、还贡和双大王抗贡。
- 完整的头游、二游、三游、末游结算与双方升级流程。
- 符合掼蛋规则的接风、报牌和过牌逻辑。

### 单机电脑牌友

- 三位电脑玩家独立决策，不需要服务器或网络。
- 会配合对家、控制出牌权、判断炸弹收益并处理残局。
- 单次思考有时间上限，避免长时间卡顿。
- 出牌节奏、思考提示和聊天气泡让牌局更接近真人对局。

### 面向长辈的界面

- 横屏沉浸式牌桌，大按钮、高对比度配色和清晰牌面。
- 欢快的五声音阶全局背景音乐，可在设置中独立开关。
- 真人感中文语音提示、报牌提醒和敲桌过牌音效。
- 一键理牌：智能、点数、花色、张数和自定义分组。
- 实时记牌器、出牌记录、提示、托管和继续比赛。
- Android 自动隐藏状态栏和导航栏，充分利用小屏幕空间。

### 完全离线

- 游戏数据保存在设备本地，不上传个人信息。
- 无账号、无广告、无内购、无第三方游戏服务器。
- 退出后保留级数、胜负和历史统计。

## 平台与安装

| 平台 | 支持范围 | 发布形式 |
| --- | --- | --- |
| Android | Android 7.0（API 24）及以上 | 已签名 APK |
| Windows | Windows 10 / 11 x64 | 安装版 EXE、免安装版 EXE |
| 浏览器 | 现代 Chromium、Edge、Safari | 直接打开 `index.html` |

安装包统一发布在 [GitHub Releases](https://github.com/qylybest/laoyao-guandan/releases)。

Windows 版本暂未购买商业代码签名证书，首次启动时可能出现 SmartScreen 提示。

## 本地运行

网页版本不需要安装依赖，直接用浏览器打开：

```text
index.html
```

游戏由原生 HTML、CSS 和 JavaScript 编写，不依赖后端服务。

## 构建安装包

### 环境要求

- Node.js 22 或更高版本
- JDK 21
- Android SDK（构建 Android 时需要）

### 安装依赖

```bash
npm install
```

### Android

```bash
npm run build:android
```

输出：

```text
android/app/build/outputs/apk/release/app-release.apk
```

### Windows

```bash
npm run build:win
```

输出：

```text
release/windows/老姚掼蛋-<版本>-x64-安装版.exe
release/windows/老姚掼蛋-<版本>-x64-免安装版.exe
```

## 源码与打包结构

```text
├── index.html              # 页面结构
├── css/                    # 大厅、牌桌、牌面和响应式样式
├── js/
│   ├── cards.js            # 牌型与大小判断
│   ├── game.js             # 牌局状态与规则流程
│   ├── ai.js               # 电脑玩家决策
│   ├── sorter.js           # 手牌排序与分组
│   ├── ui.js               # 界面渲染与音效
│   └── app.js              # 应用主流程
├── android/                # Capacitor Android 工程
├── electron/               # Electron Windows 入口
└── scripts/build-web.mjs   # 发布资源整理与兼容型混淆
```

构建时会把网页资源复制到 `dist-web/`，对游戏逻辑进行兼容型压缩和局部变量改名。Windows 版本额外使用 Electron `asar` 封装。

这些措施用于避免普通用户直接阅读源码，但客户端程序无法做到密码学意义上的不可逆；敏感凭据不应写入客户端。

## Android 发布签名

发布密钥和 `android/keystore.properties` 不进入 Git。首次构建前需要生成 JKS，并创建：

```properties
storeFile=your-release-key.jks
storePassword=你的密码
keyAlias=你的别名
keyPassword=你的密码
```

同一应用后续升级必须使用相同密钥签名，请离线备份密钥和配置。

## 版本记录

| 版本 | 日期 | 主要内容 |
| --- | --- | --- |
| 1.1.0 | 2026-11-29 | 新增欢快的全局背景音乐及独立开关 |
| 1.0.2 | 2026-11-29 | 优化桌面出牌的点数、花色和叠牌间距 |
| 1.0.1 | 2026-11-29 | 修复 Android WebView 按钮失效和横屏区块遮挡 |
| 1.0.0 | 2026-11-29 | 首个 Android / Windows 正式版本 |

详细内容见 [CHANGELOG.md](CHANGELOG.md)。

## 作者与许可

**姚苏洋** · 为老爸老姚研发

本项目以 [GNU General Public License v3.0](LICENSE) 开源。你可以自由使用、研究和修改源码；发布修改版或衍生作品时，须依照 GPL-3.0 继续公开相应源码并保留许可证声明。
