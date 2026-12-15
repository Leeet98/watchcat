# WatchCat 看门猫 🐱

> 让 Mochi 帮你看住想要的商品 —— 降价、补货，第一时间叫你。

WatchCat 是一个运行在 macOS 上的个人商品监控工具：
粘贴商品链接 → 自动识别名称、缩略图和全部规格（颜色 × 尺码）→ 选好要蹲的规格 → Mochi 在后台定时盯着 → 一旦**降价**或**补货**，给你发 **Mac 系统通知 + Meow 提示音 + 手机 Bark 推送**。

不需要安装 App：一个本地网页（`http://127.0.0.1:3000`）+ 后台常驻的 Node 服务即可。

## 📸 界面预览

![主界面](docs/images/dashboard.png)

![添加监控](docs/images/add-monitor.png)

![通知记录](docs/images/notifications.png)

![设置](docs/images/settings.png)

## ✨ 功能特性

- **两步添加监控**：先选提醒方式，再粘贴链接识别（自动带出商品名、缩略图、颜色/尺码全矩阵）
- **两种监控模式**
  - **降价提醒**：按颜色粒度（同色各尺码同价），价格每次创新低都会提醒；涨价静默
  - **有货提醒**：按颜色 × 尺码粒度，缺货 → 有货时提醒；默认只筛选「特价 + 无货」的规格来蹲
- **同商品多规格合并通知**：一次触发多个规格时合并为一条，不轰炸
- **三路提醒**：macOS 系统通知、Meow 提示音、Bark 手机推送（可选）
- **通知记录**：保留最近 50 条历史，含触发的每个 SKU 的颜色/尺码与价格变化
- **后台自动检查**：默认每 5 分钟（5/10/15/30/60 可选），随机抖动、逐个检查、异常自动退避；Mac 睡醒立即补查
- **开机自启**：登录后自动拉起后台服务（LaunchAgent，可在设置里开关）
- **界面**：中文、淡蓝灰卡片式、瀑布流布局；按品牌区分颜色（lululemon 红 / Arc'teryx 黑 / Patagonia 蓝）
- **猫咪三态**：Mochi 待命中 🐈 / 缺货睡觉 zzZ 😴 / 提醒时「喵!」😸（铃铛角落点击可确认提醒）

## 🛍 支持的站点

| 站点 | 区域 | 说明 |
|---|---|---|
| lululemon | 🇨🇦 加拿大区（shop.lululemon.com/en-ca） | 通用适配器（JSON-LD ProductGroup） |
| Arc'teryx 始祖鸟 | 🇨🇦 加拿大区（arcteryx.com/ca） | 通用适配器 |
| Patagonia | 🇨🇦 加拿大区（patagonia.ca）/ 🇺🇸 美区（patagonia.com） | 专属适配器（变体属性接口，颜色 × 尺码库存矩阵） |

> 站点识别按你粘贴的 URL 原样抓取，不会改跳区域；区域由你的网络出口决定（Clash 等代理按需开启即可）。

## 🧠 工作原理

```
浏览器网页 (127.0.0.1:3000)
        │
   Node 服务（Express + SQLite）
        │  ── 定时调度 / 状态机对比 / 通知
        ▼
Chrome 扩展「WatchCat 助手」（借用你真实浏览器的会话）
        │  在后台标签页加载商品页 → 提取 JSON-LD / 站点接口数据
        ▼
   商品页数据 → 与数据库基线对比 → 触发通知
```

- 抓取**优先走 Chrome 扩展**（用你浏览器的真实身份访问，不容易被网站风控拦截，且不弹窗）；扩展不在线时才用隐形 Chrome 兜底
- 价格一律以「分」为单位整数存储，避免浮点误差
- 数据全部存在本地 `data/watchcat.db`，不外传

## 🚀 快速开始（macOS）

**环境要求**：macOS + Node.js 24+ + Google Chrome（不需要下载 Playwright 浏览器）

1. 获取代码并安装依赖：

   ```bash
   git clone <你的仓库地址> watchcat
   cd watchcat
   npm install
   ```

2. 安装 Chrome 扩展：地址栏打开 `chrome://extensions` → 打开右上角「开发者模式」→ 点「加载已解压的扩展程序」→ 选择项目的 `extension` 文件夹
3. 启动：双击项目里的 `启动watchcat.command`（会自动拉起后台服务并打开 http://127.0.0.1:3000）
4. 可选：在页面 ⚙️ 设置里填入 Bark key 开启手机推送；勾选「开机自动启动」

> 详细图文说明见 [docs/用户指南.md](docs/用户指南.md)。

## 🐾 使用方式

1. 点「＋ 添加监控」→ 第 1 步选提醒方式（降价提醒 / 有货提醒）
2. 第 2 步粘贴商品链接 → 点「识别」→ 勾选要蹲的规格 → 保存
3. 之后 Mochi 自动盯着；触发时你会收到系统通知 + meow + 手机推送

小技巧：
- 「有货提醒」默认只显示**特价 + 无货**的规格；取消勾选「只看特价」可以看全部无货尺码
- 同一链接可以「降价」和「有货」各添加一次，独立监控
- 识别结果有 30 分钟缓存，库存变化快时点「强制刷新」
- 顶栏「🔔 通知记录」可看最近 50 条提醒历史

## 🛠 技术栈

- **后端**：Node.js · Express · better-sqlite3（SQLite WAL）
- **抓取**：Playwright（驱动本机 Chrome，无窗口真实浏览器方式绕过反爬）+ Chrome MV3 扩展
- **前端**：原生 HTML/CSS/JS（零构建）
- **通知**：osascript 系统通知 + afplay Meow 音效 + Bark 手机推送

## 📁 项目结构

```
watchcat/
├── 启动watchcat.command     # 双击启动（拉起服务 + 打开页面）
├── extension/               # Chrome 扩展「WatchCat 助手」
├── web/                     # 前端页面（HTML/CSS/JS、Mochi 图标 SVG）
├── src/
│   ├── server.js / api.js   # Express 入口与 REST API
│   ├── scheduler.js         # 定时检查调度（抖动/退避/唤醒即查）
│   ├── state-machine.js     # 补货/降价判定 + 同商品通知合并
│   ├── notifier.js          # 系统通知 + meow + Bark
│   ├── scraper/             # 抓取引擎（区域识别、站点适配器、反爬检测）
│   ├── db/db.js             # SQLite 初始化与迁移
│   └── shared/              # 常量、品牌识别
├── assets/sounds/meow.wav   # 合成猫叫声
├── test/                    # 单元测试 + mock 商品站
├── docs/                    # 需求/技术/设计/执行/用户指南
└── dev-log/                 # 每日开发日志
```

## 📚 文档

- [docs/用户指南.md](docs/用户指南.md) — 使用说明、FAQ、部署到新电脑
- [docs/01-需求.md](docs/01-需求.md) — 产品需求与范围
- [docs/02-技术方案.md](docs/02-技术方案.md) — 架构、数据模型、抓取方案
- [docs/03-设计规范.md](docs/03-设计规范.md) — 配色、界面、猫咪三态
- [docs/04-执行步骤.md](docs/04-执行步骤.md) — 里程碑与验证方式
- [dev-log/](dev-log/) — 开发日志

## 🔧 开发

```bash
npm run dev                     # 开发模式（文件变更自动重启）
npm test                        # 单元测试（node --test）
node test/mock-server.js 3111   # 本地假商品站（集成测试用）
node scripts/synth-meow.py      # 重新合成 meow 提示音（Python）
```

## 🗺 Roadmap（后续迭代）

- lululemon 打折区监控（特价区/女装全品类上新与二次降价）
- houseofcb / CK 等更多站点适配
- 亚马逊支持
- 活动提醒（促销文案关键词）
- 更多推送渠道

## 📌 已知限制

- **仅支持 macOS**（系统通知、提示音、开机自启、启动脚本为 macOS 专属）
- 目标网站改版或风控策略变化时，抓取可能偶尔失败：界面会显示「被拦截/拦截提示」，系统会自动退避重试；高频测试或访问可能触发网站风控，冷却后可恢复
- 站点数据以页面公开数据为准，个别站点（如 lululemon）的库存数据层与前端选购按钮可能短暂不一致

---

<img src="docs/images/mochi.png" width="300" alt="Mochi">

*Mochi is watching u～*
