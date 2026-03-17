# MoveCar - 挪车通知系统

基于 Cloudflare Workers 的智能挪车通知系统，扫码即可通知车主，保护双方隐私。

## 当前版本

仓库当前包含 3 个脚本版本：

- `movecar.js`
  蓝黑风格的单人版
- `movecar-pink.js`
  粉色风格的单人版
- `movecar-dual.js`
  双人切换版，支持 `him` / `her` 两套主题、Bark 和电话配置

如果你想做情侣双人切换，推荐直接使用 `movecar-dual.js`。

## 双人版说明

`movecar-dual.js` 支持：

- 一个固定扫码入口 `/`
- 两套独立主题
- 两套独立 Bark 推送地址
- 两套独立电话号码
- 通过管理接口切换当前激活 profile

切换接口示例：

- `/admin/switch?profile=him&key=YOUR_ADMIN_SWITCH_KEY`
- `/admin/switch?profile=her&key=YOUR_ADMIN_SWITCH_KEY`

双人版建议配置以下变量：

- `BARK_URL_HIM`
- `BARK_URL_HER`
- `PHONE_NUMBER_HIM`
- `PHONE_NUMBER_HER`
- `ADMIN_SWITCH_KEY`

兼容说明：

- `him` 会优先读取 `BARK_URL_HIM` / `PHONE_NUMBER_HIM`
- 若未配置，会回退到旧变量 `BARK_URL` / `PHONE_NUMBER`

## 界面预览

| 请求者页面 | 车主页面 |
|:---:|:---:|
| [🔗 在线预览](https://htmlpreview.github.io/?https://github.com/lesnolie/movecar/blob/main/preview-requester.html) | [🔗 在线预览](https://htmlpreview.github.io/?https://github.com/lesnolie/movecar/blob/main/preview-owner.html) |

## 为什么需要它？

- 🚗 **被堵车却找不到车主** - 干着急没办法
- 📱 **传统挪车码暴露电话** - 隐私泄露、骚扰电话不断
- 😈 **恶意扫码骚扰** - 有人故意反复扫码打扰
- 🤔 **路人好奇扫码** - 并不需要挪车却触发通知

## 这个系统如何解决？

- ✅ **不暴露电话号码** - 通过推送通知联系，保护隐私
- ✅ **双向位置共享** - 车主可确认请求者确实在车旁
- ✅ **无位置延迟 30 秒** - 降低恶意骚扰的动力
- ✅ **提醒节奏控制** - 1 分钟显示暂未回应，3 分钟后才允许再次提醒
- ✅ **再次提醒冷却** - 再次提醒之间有 60 秒冷却，避免连续狂点
- ✅ **电话按钮延后显示** - 5 分钟未确认才展示电话联系入口
- ✅ **免费部署** - Cloudflare Workers 免费额度完全够用
- ✅ **无需服务器** - Serverless 架构，零运维成本

## 为什么使用 Bark 推送？

- 🔔 支持「紧急 / 重要 / 警告」通知级别
- 🎵 可自定义通知音效
- 🌙 **即使开启勿扰模式也能收到提醒**
- 📱 安卓用户：原理相通，将 Bark 替换为安卓推送服务即可（如 Pushplus、Server酱）

## 使用流程

### 请求者（需要挪车的人）

1. 扫描车上的二维码，进入通知页面
2. 填写留言（可选），如「挡住出口了」
3. 允许获取位置（不允许则延迟 30 秒发送）
4. 点击「通知车主」
5. 1 分钟未确认会显示「暂未回应」
6. 3 分钟未确认后可再次提醒车主
7. 5 分钟未确认后会高亮提示电话联系，并展示电话按钮
8. 等待车主确认，可查看车主位置

### 车主

1. 收到 Bark 推送通知
2. 点击通知进入确认页面
3. 查看请求者位置（判断是否真的在车旁）
4. 点击确认，分享自己位置给对方

## 流程图

```text
请求者                              车主
  │                                  │
  ├─ 扫码进入页面                     │
  ├─ 填写留言、获取位置                │
  ├─ 点击发送                         │
  │   ├─ 有位置 → 立即推送 ──────────→ 收到通知
  │   └─ 无位置 → 30秒后推送 ────────→ 收到通知
  │                                  │
  ├─ 1分钟未确认 → 暂未回应            ├─ 查看请求者位置
  ├─ 3分钟未确认 → 可再次提醒          │
  ├─ 再次提醒后 → 60秒冷却             │
  ├─ 5分钟未确认 → 建议电话联系        │
  │                                  ├─ 点击确认，分享位置
  │                                  │
  ├─ 收到确认，查看车主位置 ←──────────┤
  │                                  │
  ▼                                  ▼
```

## 跟进提醒机制

请求者页面现在内置一套更克制的跟进策略：

- 首次通知发出后，页面先进入等待状态
- 1 分钟未确认：显示「暂未回应」
- 3 分钟未确认：解锁「再次通知车主」
- 每次再次提醒后：进入 60 秒冷却倒计时
- 5 分钟未确认：高亮提示「建议直接电话联系」，并显示电话按钮

这样可以减少误触、降低骚扰感，也更符合真实挪车场景下的沟通节奏。

## 部署教程

### 第一步：注册 Cloudflare 账号

1. 打开 https://dash.cloudflare.com/sign-up
2. 输入邮箱和密码，完成注册

### 第二步：创建 Worker

1. 登录后点击左侧菜单「Workers & Pages」
2. 点击「Create」→「Create Worker」
3. 名称填 `movecar`（或你喜欢的名字）
4. 点击「Deploy」
5. 点击「Edit code」，删除默认代码
6. 复制目标脚本内容粘贴进去
7. 点击右上角「Deploy」保存

### 第三步：创建 KV 存储

1. 左侧菜单点击「KV」
2. 点击「Create a namespace」
3. 名称填 `MOVE_CAR_STATUS`，点击「Add」
4. 回到你的 Worker →「Settings」→「Bindings」
5. 点击「Add」→「KV Namespace」
6. Variable name 填 `MOVE_CAR_STATUS`
7. 选择刚创建的 namespace，点击「Deploy」

### 第四步：配置环境变量

单人版至少需要：

- `BARK_URL`
- `PHONE_NUMBER`

双人版建议配置：

- `BARK_URL_HIM`
- `BARK_URL_HER`
- `PHONE_NUMBER_HIM`
- `PHONE_NUMBER_HER`
- `ADMIN_SWITCH_KEY`

### 第五步：绑定域名（可选）

1. Worker →「Settings」→「Domains & Routes」
2. 点击「Add」→「Custom Domain」
3. 输入你的域名，按提示完成 DNS 配置

## iPhone 快捷指令切换思路

双人版推荐用一个快捷指令，菜单中提供两个选项：

- `挪车找 Jeremy`
- `挪车找 Esther`

每个菜单项分别请求对应切换地址，然后显示通知即可。

## 制作挪车码

### 生成二维码

1. 复制你的 Worker 地址
2. 使用任意二维码生成工具
3. 将链接转换为二维码并下载

### 美化挪车牌

可以将二维码与装饰图案、提示文字组合排版后打印、过塑，贴在车上。

## 安全设置（推荐）

为防止境外恶意攻击，建议只允许中国地区访问。

### 方法一：使用 WAF 规则（推荐）

1. 进入 Cloudflare Dashboard → 你的域名
2. 左侧菜单点击「Security」→「WAF」
3. 点击「Create rule」
4. 设置：`Country does not equal China` → `Block`
5. 点击「Deploy」

### 方法二：在 Worker 代码中过滤

在 `handleRequest` 函数开头添加：

```javascript
async function handleRequest(request) {
  const country = request.cf?.country;
  if (country && country !== 'CN') {
    return new Response('Access Denied', { status: 403 });
  }

  // 下面保持原有逻辑
}
```

## License

MIT
