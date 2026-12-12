# LuxurEat Italian Monitor

[打开意大利语流量看板](https://errpenk.github.io/luxureat-italian-monitor/)

直接读取 WordPress「SEO 合集」统计，登录后自动加载，每 5 分钟刷新。展示 PV、UV、独立 IP、热门页面前 5 和国家分布；原始 IP 留在 WordPress。

## 更新 WordPress 连接器

```sh
npm ci
composer install --no-dev --working-dir=wordpress-plugin/luxureat-monitor
npm run build:plugin
```

上传 `dist/luxureat-monitor.zip`。在 **WordPress → 工具 → Monitor SEO · Italiano** 启用汇总读取，也可设置测试 IP 排除名单。

IP 地区数据：[DB-IP Lite](https://db-ip.com)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
