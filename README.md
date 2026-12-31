# MoveCar 挪车通知

扫码者在网页里留言，车主通过 Bark 收到请求并点开确认。双方都能选择是否共享本次位置。页面不要求扫码者提供手机号。

## 部署双人版

用 [movecar-dual.js](movecar-dual.js) 部署一个 Cloudflare Worker，两位车主共用一个二维码。扫码页和车主确认页都显示银灰色理想 i6，蓝、粉两种主题用来区分当前车主。

| 车主 | Bark 地址 | 可选电话 |
|---|---|---|
| `him` 蓝色 | `BARK_URL_HIM` | `PHONE_NUMBER_HIM` |
| `her` 粉色 | `BARK_URL_HER` | `PHONE_NUMBER_HER` |

已有部署只需核对绑定和键名，再替换 `movecar-dual.js`。无需把变量写进源码或本地文件。仓库中原有的 `movecar.js` 和 `movecar-pink.js` 是独立单人版，仍使用旧流程。下文针对双人版。

1. 在 Cloudflare 的 **Workers & Pages** 创建或打开 Worker。确认使用支持 KV 批量读取的兼容日期，本地验证使用 `2026-03-17`。
2. 在 **Settings → Bindings** 连接 KV 命名空间。绑定的变量名必须为 `MOVE_CAR_STATUS`。已有命名空间可以继续用，保留其中的设置与 `active_profile`。
3. 按上表配置字符串。每一项都先读取 Worker 的同名变量或 Secret，未设置时再读取所绑定 KV 的同名文本值。空字符串会停用该项。建议把 Bark 地址和管理密钥放在 Worker Secrets，手机号码用文本保存，保留前导 `+`。
4. Bark 地址填写含设备密钥的推送基础地址，例如 `https://api.day.app/YOUR_DEVICE_KEY`。不要追加消息正文。设备的提醒方式由 Bark 和系统通知权限决定。
5. 在 **Edit code** 粘贴完整脚本并部署。将 Worker 或自定义域名的 HTTPS 根地址 `/` 制成二维码。请勿将含设备密钥、管理密钥或车主确认令牌的地址印在车上。

升级后，旧版已发出的无编号确认链接无法关联到新请求。建议等正在处理的请求完成后再切换。已有二维码指向同一个根地址时可继续使用。

### 双人切换

双人版还需要 `ADMIN_SWITCH_KEY`，读取规则与上表相同。KV 文本键 `active_profile` 存放 `him` 或 `her`，缺省为 `him`。按完整键名分别查找，例如先查 Worker 的 `BARK_URL_HIM`，再查 KV 的 `BARK_URL_HIM`。两处都缺少专用键时，只有 `him` 会回退到通用的 `BARK_URL` 或 `PHONE_NUMBER`。缺少 `her` 的 Bark 地址时，发送会失败。

在 iPhone 快捷指令中设置两个菜单项，分别用“获取 URL 内容”向对应路径发送 GET 请求。请用 URL 编码后的密钥替换占位符。管理地址含密钥，避免分享或记录完整 URL。

```text
/admin/switch?profile=him&key=YOUR_ADMIN_SWITCH_KEY
/admin/switch?profile=her&key=YOUR_ADMIN_SWITCH_KEY
```

切换成功会返回 `success` 和 `activeProfile`。每次请求首页都从 KV 选择主题和接收人。浏览器可以保存公共页面，复用前要向 Worker 核对版本和车主。车主页和状态接口禁止缓存。已打开的页面、已发出的通知和回执绑定到原车主。不同边缘节点同步设置可能存在延迟。

## 从扫码到回执

**扫码者** 可选快捷留言或输入最多 140 个字符。位置开关默认关闭。开启后才会申请定位权限，提交时只分享一次。未共享位置时，点击通知后请保持页面打开，等 30 秒再发送。Bark 返回成功才显示“通知已发出”。这代表推送服务已受理，车主确认后页面才显示回执。

| 从首次推送成功起算 | 仍在等待时的操作 |
|---|---|
| 1 分钟 | 提示车主暂未回应 |
| 3 分钟 | 可再次通知。每次成功提醒后冷却 60 秒 |
| 5 分钟 | 配置了号码时，状态接口才会返回号码并显示拨号入口 |
| 10 分钟 | 请求失效，仍需挪车可重新发送 |

**车主** 从 Bark 通知打开确认页。对方共享了位置时可选高德或 Apple 地图。自己也可以不共享位置，直接点“我已知晓，正在前往”。确认后，请求者的倒计时和跟进操作结束。再打开原通知会看到已确认。

每次通知独立保存请求和回执。等待期间，当前标签页只在会话存储中保留请求编号与预计到期时间，刷新同一车主页面可继续查询。页面在后台时暂停轮询。不要转发确认链接，它含有车主操作令牌。需要严格隐藏车主电话时可不设置号码。

Worker 按请求编号限制重复发送和提醒频率。限制针对同一条请求，无法阻止使用新编号的大量请求。需要时可在 Cloudflare 对 `POST /api/notify` 设置访问频率限制。[Workers KV 具有最终一致性](https://developers.cloudflare.com/kv/concepts/how-kv-works/)，跨节点并发或推送成功后存储失败仍有重复推送的可能。当前读取缓存设为 30 秒，跨节点可见时间没有硬性保证。

## 查看演示

下载并打开[扫码者页面](preview-requester.html)和[车主页面](preview-owner.html)。两个演示各自模拟定位、推送和确认，无需真实密钥，也不会向车主发送消息。扫码者演示中打开位置开关可跳过 30 秒等待。演示的回执和车主页面互相独立。

## 开发与验证

编辑 [src](src) 下的 Worker、页面、样式和交互脚本。构建器只生成根目录的 `movecar-dual.js` 和两份演示，页面内联 CSS、脚本和 SVG，无外部字体或运行时框架。直接使用部署文件不需要 Node.js。

在开发机使用 Node.js 24 和 Chromium。

```bash
npm ci
npm run build
npm test
npm run verify
```

已有浏览器时可设置 `CHROMIUM_PATH`。没有 Chromium 时，先执行 `npx playwright install chromium`。`npm test` 检查生成物并运行服务端测试。`npm run verify` 在本地 Miniflare 和移动视口 Chromium 中运行两位车主的 7 条流程，包含真实的 30 秒和 5 分钟等待。所有号码、坐标、密钥、KV 与 Bark 都使用隔离测试数据。详见[验证技能](.agents/skills/verify-movecar/SKILL.md)。

可用以下命令把当前双人版和优化前的版本交错比较。每次使用新浏览器上下文，禁用缓存。原始结果写到指定目录的 `measurements.json`。

```bash
mkdir -p tmp/baseline
git show c4807fd:movecar-dual.js > tmp/baseline/movecar-dual.js
MODES=mobile ROUTES=home,owner ROUNDS=11 npm run benchmark -- tmp/bench tmp/baseline/movecar-dual.js movecar-dual.js
```

基准支持 `MODES=mobile,slow,local` 和 `TRACE=1`。汇总给出中位数、样本数与错误计数，每一条原始结果都含请求清单。计时基于本机 Worker 和统一 gzip 代理，不能代替真实地区的 Cloudflare 网络或 Bark 收件测试。性能轨迹可能包含本地模拟链接，分享前请检查。

## License

[MIT](LICENSE)
