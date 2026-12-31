# 拒绝定位后通知

双方都可拒绝分享位置。请求者使用默认留言，延迟发送后仍能收到车主回执。

## Sub-features

- `delay-send` 不分享位置时等待 30 秒再推送。
- `delay-confirm` 双方均无可查看的位置，确认仍能到达。

## How to get to it (user POV)

扫码打开 `/`，打开“共享我的位置”开关并拒绝定位。留空留言后发送。车主从通知进入确认页，尝试开启共享，拒绝定位后点击确认。

## Driving it with Playwright

Preconditions:

两个上下文都拒绝定位。运行 `.agents/skills/verify-movecar/scripts/verify.cjs delay dual`。

- **发送** 等 `#locStatus` 提示延迟，点击 `#notifyBtn`。核对 `push delay in ms` 至少为 30000，只有一条推送，正文包含“车旁有人等待”和未提供位置信息的提示。
- **查看** 从 Bark 回调进入。位置接口应返回 404 与 `No location`，`#mapArea` 保持隐藏。
- **反馈** 点击 `#confirmBtn`。核对请求者收到确认，`#ownerMapLinks` 隐藏，读回的 `ownerLocation` 为 `null`。

## Gotchas

延迟期间应看见发送倒计时，不能出现跟进行为。用首次点击到拦截 Bark 的实际时间验证延迟。只有 Bark 返回成功后，状态里的 `notifiedAt` 才能开始计时。
