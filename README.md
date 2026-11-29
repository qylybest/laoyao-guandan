# 老姚掼蛋

面向家中长辈的单机掼蛋游戏，支持网页、Android 和 Windows。

## 本地运行

直接用浏览器打开 `index.html`。

## 构建

需要 Node.js、JDK 21 和 Android SDK。

```bash
npm install
npm run build:android
npm run build:win
```

构建前会把网页整理到 `dist-web/`，并混淆压缩游戏逻辑：

- Android APK：`android/app/build/outputs/apk/release/app-release.apk`
- Windows 安装版和免安装版：`release/windows/`

Windows 版本还会使用 Electron `asar` 封装资源。混淆和封装可以避免普通用户直接阅读源码，但客户端程序无法做到绝对不可逆。

## Android 发布签名

发布密钥及 `android/keystore.properties` 不进入 Git。首次构建前需自行生成 JKS，并创建：

```properties
storeFile=your-release-key.jks
storePassword=你的密码
keyAlias=你的别名
keyPassword=你的密码
```

同一应用后续升级必须使用相同密钥签名，请离线备份密钥。

## 许可

私有项目，未经授权不得分发源码。
