# 属性测试：修过的漏洞不再回来

每条测试对应一次修过的漏洞，写成"对任意随机输入都该成立"的性质：随机生成几十到上百组局面去撞，撞到就自动缩小成最小反例并打印复现命令。零依赖（`lib.js` 自带生成器和缩小）。

```
npm run test:props               全部（约 10 秒）；npm test 末尾会跑其中快的那组
npm run test:props -- --runs=10  每条多撞 10 倍
npm run test:props:regress       把修复前的代码检出到临时目录，确认每条测试都能抓到当年的漏洞
node tests/props/run.js --list   列表
```

| 性质 | 修复提交 | 当年的漏洞 |
|---|---|---|
| cs-endless-stalemate / cs-stalemate-check / cs-quiet-counter | 1d63bb1 | 无尽模式没人能成霸业时一直拖到第 200 年 |
| cs-migrants-avoid-famine | 1d63bb1 | 流民往闹饥荒的城跑 |
| emp-no-gate-when-arcane-off | 1d63bb1 | 关掉星界飞升后皇上仍建星门 |
| cs-view-estimate | be5a5f6 | 外部席位存档缺花费预估，网页白屏 |
| emp-ears-six-seats / emp-ears-ledger-roundtrip | 11f0780 | 6 人局 E/F 城的来信被丢 |
| emp-orders-valid | b18add1 | 停战令期间皇上念敌对法术被驳回 |
| emp-ears-promise-six | 本次新发现 | "日后必支持 E/F" 听不出是许诺投票 |
| emp-betray-has-reason | 2026-12-06 规则改动 | 用户允许皇上背约；改为检查背约必有所图（拦飞升破法，或没开星门、民心不低、无停战令时偷袭） |
| cs-save-roundtrip | 防回归 | 存档 v2 追加写入与旧格式转换 |
| arena-bots-no-timeout | 防回归（21fcec6、783f79e） | 内置机器人偶发单步超时（只在慢机器上出现） |

新修一个漏洞时：在 `p-*.js` 里加一条，`fixedIn` 写修复提交，跑一次 `regress` 确认它在修复前会失败。
