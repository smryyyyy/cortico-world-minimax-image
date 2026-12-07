## 0.1.0

首个版本。

- 接 MiniMax-H3-Image 的两个端点:`POST /v1/images/generations`(文生图)与 `POST /v1/images/edits`(图生图,1–16 张参考图)。
- 两个工具:`minimax_draw`(画图/改图,成图落盘并以图片贴回对话)与 `minimax_list`(看作品库)。
- 画风是本扩展自有的参数(H3 没有 `style` 字段),翻译成画风描述写进提示词,不上送上游。
- WebUI 面板:填接口地址、选模型、填密钥、清除密钥、测试连接。密钥值写进部署 `.env`(仅本人可读),配置里只出现环境变量名。
- 「测试连接」只打 `GET /v1/models` 验鉴权,**不生成图片、不计费**;同时检查 HTTP 状态码与 `base_resp.status_code`(上游会把失败包在 HTTP 200 里)。
- 成图落在部署数据目录的 `minimax-image/` 下,索引在 `minimax-image-gallery.json`。
- 不自动重试:上游请求非幂等,超时或断线后服务端仍会完成生成并计费。

### 0.1.0 的修正

- 变:清晰度与画面比例改到设置里固定(面板「出图规格」),`minimax_draw` 不再接受 `size` / `area` / `aspectRatio` 参数,调用时传了也一律忽略。
- 修:保存或清除密钥后,面板状态不刷新,一直显示「未配置」。原因是 `setKey` / `clearKey` 的返回值是 `{ ok: true }` 而不是状态,被直接拿去渲染;现在动作之后一律重读状态。
