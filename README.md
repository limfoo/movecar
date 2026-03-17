# MoveCar Workers

一个部署在 Cloudflare Workers 上的挪车通知页面。

当前仓库包含 3 个版本：

- `movecar.js`
  蓝黑风格的单人版
- `movecar-pink.js`
  粉色风格的单人版
- `movecar-dual.js`
  双人切换版，支持在 `him` / `her` 两套配置之间切换

## 双人版能力

`movecar-dual.js` 支持：

- 一个固定扫码入口 `/`
- `him` / `her` 两套独立主题
- `him` / `her` 各自独立的 Bark 推送地址
- `him` / `her` 各自独立的电话号码
- 通过管理接口切换当前激活 profile

切换接口示例：

- `/admin/switch?profile=him&key=YOUR_ADMIN_SWITCH_KEY`
- `/admin/switch?profile=her&key=YOUR_ADMIN_SWITCH_KEY`

## 需要配置的变量

双人版建议配置以下变量：

- `BARK_URL_HIM`
- `BARK_URL_HER`
- `PHONE_NUMBER_HIM`
- `PHONE_NUMBER_HER`
- `ADMIN_SWITCH_KEY`

兼容说明：

- `movecar-dual.js` 中，`him` 版本会优先读取 `BARK_URL_HIM` / `PHONE_NUMBER_HIM`
- 如果 `PHONE_NUMBER_HIM` 或 `BARK_URL_HIM` 未配置，会回退到旧变量 `PHONE_NUMBER` / `BARK_URL`

## 推荐使用方式

- 个人单独使用：部署 `movecar.js` 或 `movecar-pink.js`
- 情侣双人使用：部署 `movecar-dual.js`

## iPhone 快捷指令切换思路

推荐用一个快捷指令，菜单中提供两个选项：

- `挪车找 Jeremy`
- `挪车找 Esther`

每个菜单项分别请求对应切换地址，然后显示通知即可。

## 说明

当前项目是单文件 Workers 风格，页面、样式和交互逻辑都内嵌在脚本中，方便直接修改和部署。
