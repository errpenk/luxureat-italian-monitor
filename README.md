# LuxurEat Italian Monitor

[打开意大利语流量看板](https://errpenk.github.io/luxureat-italian-monitor/)

直接读取 WordPress「SEO 合集」统计，登录后自动加载，每 5 分钟刷新。展示 PV、UV、独立 IP、热门页面前 5 和国家分布；原始 IP 留在 WordPress。

今日、昨日和本周卡片的小字分别显示该时段内中国占比最高的指标，并注明口径。每次更新以未取整比例比较访问次数（status=1）、独立访客、浏览量和独立地址，跳过分母为零的指标。国家按网络地址估算，无法判断国籍。

月卡的 Cina 行按北京时间自然月分别计算中国（DB-IP 代码 CHN）PV、UV 和独立 IP 占各自全站总数的比例。UV 按访客标识跨 IP 去重，分母包含无法定位的流量。下方国家表仍按全部保留记录统计。运行 PHP 测试需要 PDO SQLite。

同一标签页刷新时先显示五分钟内、北京时间当天的数字摘要及其更新时间，同时重新请求 WordPress。地理图表接近可视区域时才加载 Plotly。

## 更新 WordPress 连接器

```sh
npm ci
composer install --no-dev --working-dir=wordpress-plugin/luxureat-monitor
npm run build:plugin
```

上传 `dist/luxureat-monitor.zip`。在 **WordPress → 工具 → Monitor SEO · Italiano** 启用汇总读取，也可勾选排除当前连接并保存。排除名单覆盖所有时段、图表、页面排行和国家分布，保留原始记录。共享同一出口的设备会一起被排除，公网地址变化后需要重新添加。

IP 地区数据：[DB-IP Lite](https://db-ip.com)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
