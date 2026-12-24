# SOS Class

本地优先的课程复习工具。按课程管理考纲、教材、课件、真题和回放字幕，支持跨资料检索、带出处的问答、章节导图与间隔复习。

[下载最新版](https://github.com/kyo-517/sos-class/releases/latest) · [配置与运维](tools/configuration.md) · [回放同步、CLI 与 MCP](tools/README.md)

> 个人开发的开源项目，与学校、教师及教学平台无隶属关系。代码采用 [MIT 许可证](LICENSE)。仓库不含个人课程资料。请仅处理和分享已获授权的内容，考试要求以课程正式通知为准。

## 安装

从 Releases 下载对应平台的 ZIP 并完整解压。下载版内置 Node.js，基础功能无需账号或 API 密钥。

| 平台 | 文件名后缀 | 启动文件 |
| --- | --- | --- |
| macOS · Apple 芯片 | darwin-arm64.zip | Start.command |
| macOS · Intel | darwin-x64.zip | Start.command |
| Windows · x64 | win-x64.zip | Start.cmd |
| Linux · x64，glibc | linux-x64.zip | ./Start.sh |

启动后访问 [本机工作台](http://127.0.0.1:4317)。保持终端开启，按 Ctrl+C 停止服务。下载包未经签名或公证，请核对发布页的 `SHA256SUMS.txt`。

## 使用

1. **导入课程**　新建课程，添加资料并标记考纲、教材或往年题。已有分享包可从首页「导入同学分享」创建课程。
2. **检索与问答**　点击标题选择章节。按 ⌘K / Ctrl+K 搜索，按 ⌘J / Ctrl+J 打开助手。点击回答中的编号查看原页或对应字幕。
3. **复习与分享**　按考纲生成复习清单，使用闪卡巩固错题。「分享与导入」可导出加密包，原件默认不选。请分开发送文件与解锁码。

## 数据与模型

- 课程文件和学习记录保存在本机。升级前备份课程目录及 `~/.sos-class`，停止旧版本后将新版解压至独立目录。
- 默认使用本地检索。在「空间设置」接入模型后，问题、相关原文、笔记和必要的对话上下文可能发送至所选服务。模型调用可能产生费用。
- 向量检索、语音转写及 macOS OCR 需在源码版另行安装。识别结果和模型引用可能有误，请核对原文。

## 源码运行

需要 Node.js 24 和 npm。

```sh
npm ci
npm run build
npm start
```

运行 `npm test` 执行测试。前端开发时保持后端运行，在另一终端执行 `npm run dev`。
