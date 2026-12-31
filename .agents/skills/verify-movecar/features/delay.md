# 拒绝定位后通知

双方都可拒绝分享位置。请求者使用默认留言，延迟发送后仍能收到车主回执。

## Sub-features

- `delay-send` 不分享位置时等待 30 秒再推送。
- `delay-confirm` 双方均无可查看的位置，确认仍能到达。

## How to get to it (user POV)

扫码打开 `/`，点“继续”并拒绝定位。留空留言后发送。车主从通知进入确认页，确认时也拒绝定位。

## Driving it with Playwright

Preconditions:

使用空 KV，两个上下文都拒绝定位。运行 `.agents/skills/verify-movecar/scripts/verify.cjs delay all`。

- **发送** 等 `#locStatus` 提示延迟，点击 `#notifyBtn`。核对 `push delay in ms` 至少为 30000，只有一条推送，正文包含“车旁有人等待”和未提供位置信息的提示。
- **查看** 从 Bark 回调进入。位置接口应返回 404 与 `No location`，`#mapArea` 保持隐藏。
- **反馈** 点击 `#confirmBtn`。核对请求者收到确认，`#ownerMapLinks` 隐藏，读回的 `ownerLocation` 为 `null`。

## Gotchas

等待状态在推送前就能读到。以实际拦截到的 Bark 请求计时。已有位置可能仍在 KV 中，因此本流程只证明首次请求的无定位行为。单人版的空位置响应使用纯文本类型，正文仍可解析为 JSON。
