# LuxurEat Italian Monitor

[打开意大利语流量看板](https://errpenk.github.io/luxureat-italian-monitor/)

直接读取 WordPress「SEO 合集」统计，登录后自动加载，每 60 秒检查一次更新。第一排为北京时间今日、昨日、本周、本月和累计 PV。累计卡标出最早可核实的记录日期。WordPress 在月初保存已结束时段的累计 PV、访问次数、中国访问次数及起止日期，避免原始记录到期后重复计数或丢失累计值。月初由首次报表读取或每日 WP-Cron 触发。需要保持 WP-Cron 可用且明细保留期长于一个自然月。

每次打开或重新加载看板时，地理分析默认显示累计数据（Totale）。点击 Questo mese 可切换到北京时间自然月，表格、柱状图及地图同步切换。自动更新数据时保留当前选择。累计模式从最早可核实的记录开始。WordPress 归档按地区保存的匿名汇总，不保存 IP。原始明细过期后，累计模式的独立 IP 无法跨月去重，显示为「—」。顶部仅累计卡片显示 cina，本周和本月的占比暂时隐藏。三项占比分别按本周（北京时间周一零点起）、本月和累计 Quota visite 计算，即 IP 定位为 CHN 的访问次数除以相应时段全部访问次数（status=1，含未知地区）。香港、澳门按各自地区单列。测试浏览器和被排除的 IP 沿用原有过滤。修改 IP 排除名单时，若完整的原始记录仍可用，会重算累计值。已过期的匿名归档无法再按新增 IP 追溯过滤。运行 PHP 测试需要 PDO SQLite。

同一标签页重新加载时先显示北京时间当天最后一次成功获取的报表，再向 WordPress 请求更新。WordPress 会缓存报表 60 秒，页面显示“Dati in cache”时可核对报表时间。请求期间请等待 SUBMIT 恢复可用。单次请求限时 20 秒，临时失败后依次等待 3、10、30 秒重试，仍未成功则恢复每分钟检查。权限错误按每分钟检查。地理图表接近可视区域时才加载 Plotly。

## 多库地区核验

1.7.0 起，WordPress 在本地比对 DB-IP Lite 和 [User Country](https://github.com/sapics/ip-location-db)。仅在分歧时使用 IPtoASN Country 的网络归属作为第三项参考。两个来源一致时采用一致结果，三者都不同时沿用 DB-IP。DB-IP 无记录时采用 User Country，两者都没有时归为未知。所有地区采用同一规则。网络出口归属不等同于国籍或实际位置。

插件内置三库。WP-Cron 每天检查 User Country 与 IPtoASN 更新，校验 SHA-256 和数据库格式后替换，失败时保留已有库。DB-IP 按月更新。库版本改变后，如果旧时间段能用原始明细复算出相同的 PV、访问次数和首条时间，就重算该时段的地区分布。缺少原始记录时保留已有归档。原始访客表只读。

## 每日访客表的 IP 来源

1.6.0 起，连接器在 SEO 合集写入每日访客表前，用本次统计请求的服务器地址 REMOTE_ADDR 替换页面传来的 IP。登录和匿名访问均适用。新生成的缓存页不再嵌入访客 IP，旧缓存传入的 IP 也不会用于记录。测试浏览器先行跳过。历史记录不回写，地理统计仍从 SEO 合集的访问明细汇总。

若部署在反向代理后，需由服务器从受信代理还原客户端地址。连接器不直接采信客户端发送的转发头，无法获得有效公网地址时保留未知归属。更改连接器后刷新页面缓存。

## 更新 WordPress 连接器

```sh
npm ci
composer install --no-dev --working-dir=wordpress-plugin/luxureat-monitor
npm run build:plugin
```

上传 `dist/luxureat-monitor.zip`。在 **WordPress → 工具 → Monitor SEO · Italiano** 启用汇总读取，也可勾选排除当前连接并保存。排除名单覆盖所有时段、图表、页面排行和国家分布，保留原始记录。共享同一出口的设备会一起被排除，公网地址变化后需要重新添加。

“Escludi questo browser” 单独标记当前浏览器。只要本站的测试 Cookie 仍然有效，SEO 合集就会跳过此浏览器的新浏览记录，包括退出登录和更换网络后。Cookie 有效期一年，测试时自动续期。清除 Cookie 或更换浏览器后需重新标记。可点击 “Includi di nuovo questo browser” 撤销，已有 IP 过滤仍会生效。

IP 地区数据：[DB-IP Lite](https://db-ip.com)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
