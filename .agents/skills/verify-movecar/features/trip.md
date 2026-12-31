# 留言、推送与车主确认

请求者扫码后留言，车主从通知进入确认页。双方分享位置后都能看到对方的地图入口。

## Sub-features

- `trip-note` 从快捷短语改为自定义留言，保留特殊字符。
- `trip-owner` 到达正确车主，确认页可查看请求者位置。
- `trip-reply` 请求者收到回执，能查看车主位置，跟进按钮消失。

## How to get to it (user POV)

扫描双人版挪车码进入 `/`。车主点击刚收到的 Bark 通知。请求者保留原页面，等它自动更新。

## Driving it with Playwright

Preconditions:

允许双方定位。使用两组不同的测试坐标。运行 `.agents/skills/verify-movecar/scripts/verify.cjs trip dual` 覆盖两位车主。

扫码页和车主确认页都应显示银灰色理想 i6。在 390 × 844 视口检查车图能成功解码且可见。

- **留言** 打开“共享我的位置”开关，等 `#locStatus` 显示已获取位置。点“挡住通道”检查 `#msgInput`，再填入包含 `A&B /` 的留言。核对 `before-send` 截图。
- **发送** 点击 `#notifyBtn`。核对等待画面、唯一一条 Bark 的目标、留言及确认 URL。位置接口返回请求者坐标。刷新等待页后编号与起算时间应保持不变。
- **确认** 从捕获的 URL 进入车主页。一个页面响应就应提供高德与 Apple 地图入口。检查坐标后打开共享开关，等定位完成，点击 `#confirmBtn`，核对确认响应和 `#doneMsg`。
- **看回执** 原页出现 `#ownerFeedback`，隐藏 `#actionCard`。核对 `confirmed` 截图、两条车主地图链接和状态接口的 `ownerLocation`。重开原确认链接，应只看到已确认状态。

## Gotchas

车主页的完成文案不能单独证明请求成功。正常等待时约每三秒轮询一次。终态不允许残留等待、重发或拨号文案。`him` 先模拟 KV 漏读再模拟断线，`her` 模拟推送成功后浏览器丢失响应。两者最终都应只发一条推送。测试坐标在中国境外，高德链接为经度在前，Apple 链接为纬度在前。
