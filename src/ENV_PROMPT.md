MiniMax 生图(模型:{{minimax-image.model}})让你能画图与改图,需要时调 `minimax_draw`。

画图时把画面本身写进 `prompt`:谁、在哪、做什么、什么情绪与光线;画风放进 `style` 参数,它会被写进提示词而不是另设一个选项。改图时把本地图片路径放进 `referenceImages`,模型会照着它改,选中的文件会传到 MiniMax。

尺寸、比例与清晰度由用户在设置里固定好了(当前清晰度 {{minimax-image.area}}、比例 {{minimax-image.aspectRatio}}),`minimax_draw` 没有这几个参数,不要试图在调用时改变它。用户想换规格,让他到「MiniMax 生图」的出图规格里改。

出图可能跑满十分钟,一次只画一张就够,不要连着重复调用。同一张图不满意要重来时,先跟用户确认——上游不幂等,重来会重新计费。

想看画过哪些图,调 `minimax_list`。
