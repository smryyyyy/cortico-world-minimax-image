# AGENTS.md

这个包是 **cortico World 扩展** `cortico-world-minimax-image`(World id `minimax-image`)。发布前照下面这份清单过一遍。

框架契约:world `cortico.api` 必须是 `6`。扩展市场只读 `describe.json`,不执行扩展代码。
写法见 [docs/worlds.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/worlds.md) 与 [docs/extensions.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/extensions.md)。

## 目录

| 文件 | 内容 |
|---|---|
| `src/definition.ts` | `WorldDefinition`:id、label、默认配置段、`create()`、`describe`(全部工具与事件) |
| `src/config.ts` | 配置段类型、默认值、WebUI 配置组 |
| `src/world.ts` | `World` 实现:工具、`webUi()` 声明、密钥面板、作品库落盘 |
| `src/minimax.ts` | H3 客户端:请求体构造、校验、错误映射、600 秒超时、不自动重试 |
| `src/style-presets.ts` | 画风预设与提示词合成 |
| `src/gallery.ts` | 作品库目录与索引 |
| `src/ENV_PROMPT.md` | 环境提示词模板;`{{minimax-image.model}}` 由 `envPromptVars()` 报值 |
| `src/webui/client.ts` | 浏览器面板(esbuild 打成 `dist/webui.js`) |
| `tools/describe.mts` | 生成并核对 `describe.json`;判据直接读框架源码 |

## 改名清单

换包名或换 id 时,这些都要一起改:

- 包名(`package.json` 的 `name`)、`cortico.kind` 保持 `world`
- `src/definition.ts` 的 `id: 'minimax-image'` 与 `src/world.ts` 的 `readonly id`
- 配置键 `worlds.minimax-image.*`(config.ts、world.ts、webui/client.ts 三处)
- 配置组 id/owner `world:minimax-image`
- 工具前缀 `minimax_`(工具名在一个 bot 内全局唯一)
- promptDoc key `worlds.minimax-image.envPrompt`
- 作品库目录与索引名前缀 `minimax-image`(`src/gallery.ts`)
- 环境提示词变量名 `minimax-image.model`

## 发布清单

- [ ] `pnpm test` 全绿(全程假 fetch,不联网不花钱)
- [ ] `pnpm typecheck` 与 `pnpm typecheck:web` 都过
- [ ] `pnpm build` 产出 `dist/webui.js`
- [ ] `pnpm describe` 生成 `describe.json`;改动过工具、事件或环境提示词后必须重跑
- [ ] `pnpm describe:check` 通过(`describe.json` 与代码一致)
- [ ] `CHANGELOG.md` 有 `## <版本>` 段
- [ ] `cortico.tags` 里的标签都取自 [TAGS.md](https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/TAGS.md)
- [ ] `package.json` 的 `repository`/`homepage`/`bugs` 指向真实仓库(不是占位)
- [ ] `files` 白名单包含 `src`、`dist`、`describe.json`、`icon.svg`、README/CHANGELOG/LICENSE
- [ ] `npm pack --dry-run` 里没有多余文件、没有密钥

## 硬约束(改代码时别踩)

- **不自动重试**。上游请求非幂等,超时/断线后服务端仍会完成并计费,重试会重复计费。
- **超时下限 600 秒**(`MIN_TIMEOUT_MS`),配置里的秒数低于它会被抬上来。
- **`.env` 里不能有空值行**。框架的 `writeEnvLine` 拒绝空值,所以"清除密钥"不能走 `ctx.storeSecret`,改为直接改写部署 `.env` 删掉那一行,并 `delete process.env[name]`。
- **密钥只经官方机制**:配置里只存环境变量名,值经 `storeSecret`/面板写进部署 `.env`。
- **不读、不上传主人的隐私数据**。图生图会把选中的本地文件传给 MiniMax,这是功能必须的,README 里写明了。
