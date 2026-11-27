# WatchCat 看门猫 🐱

macOS 上的商品监控工具：粘贴商品 URL → 自动识别商品（名称/缩略图/规格）→ 降价或补货时 Mac 通知 + Meow 声音 + 手机 Bark 推送。

- 形态：本地 Web 页面 + 后台常驻 Node 服务（无需安装 App）
- 用户指南：[docs/用户指南.md](docs/用户指南.md)
- 标准文档：[docs/01-需求.md](docs/01-需求.md) · [docs/02-技术方案.md](docs/02-技术方案.md) · [docs/03-设计规范.md](docs/03-设计规范.md) · [docs/04-执行步骤.md](docs/04-执行步骤.md)
- 开发日志：[dev-log/](dev-log/)（每天一个文件）

## 技术栈

Node.js + Express + better-sqlite3 + Playwright（驱动本机 Chrome，`--no-startup-window` 无窗口真实浏览器方式，绕过 Akamai 反爬）。无前端构建。

## 开发

```bash
npm run dev          # 开发模式（文件变更自动重启）
npm test             # 单元测试（node --test）
node test/mock-server.js 3111   # 本地假商品站（集成测试用）
```

## 用户使用

双击 `启动watchcat.command`（拉起后台服务并打开 http://127.0.0.1:3000）。

## v1 范围

- 单品监控：降价提醒（颜色粒度）/ 有货提醒（颜色×尺码粒度），每次创新低/缺货→补货触发通知，同商品多规格合并一条
- 站点：lululemon 加拿大区（v1 重点）；houseofcb/CK/亚马逊/打折区爬取 → 后续迭代
- 检查默认 5 分钟（可调）、开机自启（LaunchAgent）、Bark 手机推送
