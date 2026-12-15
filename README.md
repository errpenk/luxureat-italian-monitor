# LuxurEat Italian Monitor

[打开意大利语流量看板](https://errpenk.github.io/luxureat-italian-monitor/)

直接读取 WordPress「SEO 合集」统计，登录后自动加载，每 5 分钟刷新。第一排展示北京时间今日、昨日、本周和本月的 PV。月卡下方的深红色 cina 百分比与国家表 Quota visite 完全一致，分子为中国（CHN）访问次数，分母为全部保留记录中各地的访问次数（含未知地区）。统计使用 status=1，与本月 PV 的时间范围不同。运行 PHP 测试需要 PDO SQLite。

同一标签页刷新时先显示五分钟内、北京时间当天的数字摘要及其更新时间，同时重新请求 WordPress。地理图表接近可视区域时才加载 Plotly。

## 更新 WordPress 连接器

```sh
npm ci
composer install --no-dev --working-dir=wordpress-plugin/luxureat-monitor
npm run build:plugin
```

上传 `dist/luxureat-monitor.zip`。在 **WordPress → 工具 → Monitor SEO · Italiano** 启用汇总读取，也可勾选排除当前连接并保存。排除名单覆盖所有时段、图表、页面排行和国家分布，保留原始记录。共享同一出口的设备会一起被排除，公网地址变化后需要重新添加。

“Escludi questo browser” 单独标记当前浏览器。只要本站的测试 Cookie 仍然有效，SEO 合集就会跳过此浏览器的新浏览记录，包括退出登录和更换网络后。Cookie 有效期一年，测试时自动续期。清除 Cookie 或更换浏览器后需重新标记。可点击 “Includi di nuovo questo browser” 撤销，已有 IP 过滤仍会生效。

IP 地区数据：[DB-IP Lite](https://db-ip.com)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
