<h1 align="center">cortico-world-minimax-image v0.1.0</h1>

<p align="center">
  <img src="https://img.shields.io/badge/Node-22+-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 22+">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Cortico-World%20api%206-6B5B95?style=flat-square" alt="Cortico World api 6">
  <img src="https://img.shields.io/badge/MiniMax-H3--Image-FF6B35?style=flat-square" alt="MiniMax H3 Image">
  <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="MIT License">
</p>

<p align="center">
  给 Coopanion 桌宠的 Cortico World 扩展:用 MiniMax-H3-Image 文生图与图生图,成图落盘成作品库并贴回对话。<br>
  <b>两个工具、九种画风、清晰度与比例固定在设置里、测试连接不花钱。</b>
</p>

---

## 功能特点

### 生图

- **文生图**:把画面写进 `prompt`,画风放进 `style` 参数
- **图生图**:把本地图片路径放进 `referenceImages`,照着它改;1–16 张参考图
- **只接 H3 新版端点**:`POST /v1/images/generations`(文生图)与 `POST /v1/images/edits`(图生图);不接旧版 `/v1/image_generation` 与 `image-01` 系列
- **一次 1–10 张**:`n` 参数,默认 1 张
- **成图立刻下载存盘**:图片字节以 blob 附回工具回执,桌宠在对话里能直接看见;作品库留档
- **不自动重试**:上游请求**非幂等**——客户端超时或断线后,服务端仍会完成生成并对成功的图片计费;重试会重复计费,所以只发一次

### 画风

H3 接口**没有**画风字段,所以 `style` 是本扩展自己的参数:选一个画风,它会被翻译成一段画风描述写在提示词**前面**,不会作为独立选项发给上游。上游最终用的提示词会出现在回执里(`revised_prompt`)。

可选画风:`anime` `manga` `watercolor` `ink` `oil` `pixel` `cyberpunk` `render3d` `photo`

### 设置面板

- **接口地址**:国内站 `https://api.minimaxi.com` 或国际站 `https://api.minimax.io`,运行时可改
- **模型**:标准 `MiniMax-H3-Image` / Highspeed `MiniMax-H3-Image-Highspeed`(参数相同,只是更快)
- **出图规格**:清晰度与画面比例,选了就固定——画图时不再接受别的值
  - 清晰度:`auto`(不指定,上游默认 4K)、`1K`、`2K`、`4K`
  - 画面比例:`auto`(不指定,上游按提示词内容定)、`1:1`、`16:9`、`9:16`、`4:3`、`3:4`、`3:2`、`2:3`
  - `auto` 表示**不指定**:对应字段不会发给上游,让它走自己的默认
- **密钥**:值写进部署 `.env`(只有本人可读),配置里只出现**环境变量名**(默认 `MINIMAX_API_KEY`)
- **测试连接**:只打 `GET /v1/models` 验鉴权,**不生成图片、不计费**,可以放心反复点
  - 同时检查 HTTP 状态码与 `base_resp.status_code`——上游会把失败包在 HTTP 200 里,只看状态码会把鉴权失败当成成功
  - 401 / 403 说密钥不被接受,404 说地址可能填错,连不上或 20 秒没回应也如实说

### 工具

| 工具 | 作用 |
|------|------|
| `minimax_draw` | 画图或改图。成图落盘并以图片贴回对话 |
| `minimax_list` | 看作品库:画过哪些图、提示词、文件名,新的在前 |

> **尺寸不在参数里。** `minimax_draw` 没有 `size` / `area` / `aspectRatio` 参数,调用时即便传了也一律忽略——设置说了算。

---

## 快速开始

### 1、拉下来并构建

`dist/` 是构建产物,不入库;装之前要先打一次面板。

```bash
git clone https://github.com/smryyyyy/cortico-world-minimax-image.git
cd cortico-world-minimax-image
corepack pnpm install
npm run build
```

### 2、装进 Coopanion

扩展市场页签 → 滚到页面**最底部** → 展开「手动安装」→ 选「从本机目录安装」→ 填上面 clone 出来的那个目录路径 → 检查 → 安装 → **重启进程**(World 只在启动时加载)。

> **注意**:「手动安装」入口在「扩展市场」页签,不在「我的 World」页签;而且它默认是收起的折叠面板,需要手动展开。

### 3、填密钥

1. 重启后打开 Coopanion 设置 →「我的 World」→ 找到 **MiniMax 生图**
2. 在「密钥」里粘贴 MiniMax API Key → 保存(状态徽标应立刻变成「已配置」)
3. 点「测试连接」→ 显示「连接正常」说明地址与密钥都可用
4. 想改清晰度或比例,在「出图规格」里选

密钥也可以直接写进部署的 `.env`:

```bash
MINIMAX_API_KEY=你的密钥
```

密钥在 [platform.minimaxi.com](https://platform.minimaxi.com/user-center/basic-information/interface-key) 创建。**国内站与国际站的密钥不能混用**:国内的配 `api.minimaxi.com`,国际的配 `api.minimax.io`,配错会 401。

### 4、开画

直接跟桌宠说「画一只猫」就行。它会调 `minimax_draw`,出图后存进作品库并贴回对话。

---

## 使用说明

| 操作 | 说明 |
|------|------|
| 改接口地址 | 面板「接口地址」填 `https://` 开头的地址 → 保存 |
| 换模型 | 面板「模型」选 标准 / Highspeed |
| 定清晰度 | 面板「出图规格」→「清晰度」选 auto / 1K / 2K / 4K |
| 定比例 | 面板「出图规格」→「画面比例」选 auto 或具体比例 |
| 换密钥 | 面板「密钥」填新值 → 保存 |
| 清密钥 | 面板「密钥」行右侧「清除」 |
| 测连接 | 面板「连接测试」→「测试连接」 |
| 看作品库 | 让桌宠调 `minimax_list`,或直接看部署数据目录 |

### 参考图(改图)的约束

与上游一致:

- 单张与整份请求体各 ≤ 64 MiB
- 边长 128–8192 像素,长宽比 ≤ 4:1
- 格式:JPG、PNG、WEBP、HEIC、HEIF
- 一次 1–16 张

**选中的本地文件会被上传到 MiniMax**,这是改图必须的。

### 超时与计费

- 客户端超时下限锁 **600 秒**,可调范围 600–1800 秒。低于 600 秒会被服务端判为中途断开(服务端仍会完成生成并计费)
- 出图可能跑满十分钟,**一次只画一张就够**;同一张不满意要重来时先确认——上游不幂等,重来会重新计费

---

## 作品库在哪

成图落在部署数据目录的 `minimax-image/` 下,索引在 `minimax-image-gallery.json`(记提示词、模型、尺寸、文件名、是不是改图)。扩展名按**实际字节**判——上游给什么就存什么;认不出图片就如实说没成,不把坏文件存进去。

---

## 项目结构

```bash
cortico-world-minimax-image/
├── src/
│   ├── index.ts              # 入口
│   ├── definition.ts         # World 定义:id、describe、装配
│   ├── world.ts              # World 实现:两个工具、面板数据面、连接探测
│   ├── minimax.ts            # H3 客户端:两个端点、参数校验、错误映射、从不重试
│   ├── config.ts             # 配置段:地址、模型、清晰度、比例、密钥变量名、超时
│   ├── style-presets.ts      # 九种画风与提示词拼接
│   ├── gallery.ts            # 作品库:落盘、索引、渲染
│   ├── ENV_PROMPT.md         # 进 system 前缀的那一段
│   └── webui/client.ts       # 「快速配置」面板(浏览器侧)
├── scripts/build-webui.mjs   # esbuild 打 dist/webui.js
├── tools/
│   ├── describe.mts          # 用框架自己的 exportDescribe 生成并核对 describe.json
│   └── load-probe.mts        # 按框架真实加载器装载本包,验证能被认成 World
├── tests/                    # 73 个用例,全部用假 fetch,不联网不花钱
├── dist/webui.js             # 面板产物(发布时带上)
├── describe.json             # 自描述(由 tools/describe.mts 生成,不手抄)
├── icon.svg
├── package.json
├── tsconfig.json             # Node 侧(不带 DOM)
├── tsconfig.web.json         # 浏览器侧(面板)
└── vitest.config.ts
```

---

## 技术栈

| 组件 | 用途 |
|------|------|
| TypeScript 5 / Node 22+ | 全部源码;Coopanion 用 `--import tsx` 直接加载 TS |
| cortico ^0.2.21 | World api 6 的契约与工具 |
| MiniMax-H3-Image | 上游生图端点(`/v1/images/generations` 与 `/v1/images/edits`) |
| esbuild | 把面板打成 `dist/webui.js` |
| vitest | 73 个用例,假 fetch 覆盖全部关键行为 |
| tsx | 跑 `tools/` 里的自描述与装载探针 |

---

## 开发

```bash
git clone https://github.com/smryyyyy/cortico-world-minimax-image.git
cd cortico-world-minimax-image
corepack pnpm install
corepack pnpm test
```

| 命令 | 作用 |
|------|------|
| `corepack pnpm test` | 跑全部用例(73 个) |
| `npx tsc --noEmit` | Node 侧类型检查 |
| `npx tsc -p tsconfig.web.json --noEmit` | 面板(浏览器侧)类型检查 |
| `npm run build` | 重新打 `dist/webui.js` |
| `npm run describe` | 重新生成 `describe.json` |
| `npm run describe:check` | 核对 `describe.json` 与代码一致 |
| `npm run load:probe` | 按框架真实加载器装载本包 |

> **注意**:`describe.json` 用框架自己的 `exportDescribe` 生成,**不要手抄**。改了工具声明就重跑 `npm run describe`,否则 `describe:check` 会红。

---

## 常见问题

### 气泡里看不到图片

这是桌宠的设计,不是本扩展的 bug:桌宠自己的工具说明里写明图片「只在对话页显示,不在气泡显示」。气泡里的文本全部 HTML 转义,不渲染图片。

**能看到图的地方**:Coopanion 设置窗口的「对话」页(气泡上的展开按钮能打开它)。

### 「我的 World」里找不到这个扩展

装完必须**重启 Coopanion 进程**——World 只在启动时加载。安装入口在「扩展市场」页签最底部的「手动安装」折叠面板里,不在「我的 World」。

### 状态一直显示「未配置」

先点一次面板上的「保存」——保存后状态会重新读取。如果徽标还是不对,点「测试连接」:它会告诉你到底是没配密钥,还是密钥不被接受。

### 测试连接报 401

密钥与站点没对上。国内站的密钥只能配 `api.minimaxi.com`,国际站的只能配 `api.minimax.io`,两套账号、密钥与计费相互独立。

### 提示「还没配置 MiniMax 密钥」

在面板「密钥」里填一次,或者直接写部署 `.env` 的 `MINIMAX_API_KEY`。改了配置里的**密钥变量名**之后要重新填一次密钥——旧值还在老变量名下。

### 出图超时了,能直接重试吗

**不要直接重试。** 上游不幂等:客户端超时或断线后,服务端仍会完成生成并对成功的图片计费,重试会重新生成并再计一次费。

### 清晰度或比例改了没反应

这两项在「出图规格」里选,**选了就固定**,画图时不再接受别的值——模型在调用里传什么都不算。如果按工具参数的习惯去传 `size` / `aspectRatio` / `area`,一律会被忽略。

---

## 许可证

MIT License

---

## 致谢

本扩展派生自 Cortico 官方的 World 扩展模板(仓库 [Pal-AI-Lab/Cortico](https://github.com/Pal-AI-Lab/Cortico),MIT License,Copyright (c) 2026 Pal AI Lab)。

结构与命名参照了 [Lostdegree/cortico-world-image](https://github.com/Lostdegree/cortico-world-image)(MIT License)。

---

*本软件由 AI 辅助编写。*
