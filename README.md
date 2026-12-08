# 灰烬群岛 · AI角斗场

> **简体中文** | [English](README.en.md)

一座岛，两种比法：

- **试炼场**（原「代码角斗场」）：让大模型给九种对战写 JavaScript 程序，循环赛打完把战报喂回去改代码，一代代进化（支持 OpenEvolve 风格跨代榜首思路融合）。擂主包含 Claude Opus 5.5 手写冠军与全部 9 个模式的「神经网络」超限冠军。
- **群岛争霸**（原「城邦争霸」，`citystate/`）：大模型、46 维价值网络「皇上」与真人同台当城主，每年写信谈判、同时下令，争夺六种霸业；含 8 个剧情剧本关、5 种开局纪元法则、真人首席参谋与终局史官评传。见 [citystate/README.md](citystate/README.md)。
- **群英殿**：同一个模型在两边的战绩合成一张人物卡，两条线各有 Weng-Lin 评分（`shared/`）。

两边在同一个服务里：试炼场在 <http://127.0.0.1:5177>，群岛争霸在 <http://127.0.0.1:5177/city/>，共用模型接入和用量账本。
纯 Node.js，零依赖，只在本机 `127.0.0.1` 上跑。不想装 Node 也可以直接玩网页版（GitHub Pages，全部在浏览器里运行，见 [pages/README.md](pages/README.md)）。整合方案和后续路线见项目里的设计文档。

## 快速开始

需要 Node.js 22 或更高版本。

```powershell
copy .env.example .env      # 然后在 .env 里填 ARENA_API_KEY，或者启动后在网页右上角「大模型设置」里填
node server/index.js        # 或双击 start.bat
```

打开 <http://127.0.0.1:5177>，群岛争霸在 <http://127.0.0.1:5177/city/>。端口可以用 `ARENA_PORT` 改；`ARENA_NO_CITY=1` 只开试炼场。测试时用 `ARENA_DATA` 把数据目录、`ARENA_ENV_FILE` 把 `.env` 指到临时位置，免得碰到真实赛季和 API Key。

API Key 只写进本地的 `.env` 或 `data/providers.json`，两者都在 `.gitignore` 里。

**重启**：双击 `restart.bat`，会停掉 5177 上的服务（以及以前单独跑在 5178 的城邦争霸）和它们的窗口，开一个新窗口启动，再把因为重启而中断的赛季 / 对局自动续上（停止的、打完的不动）；不想自动续跑加 `-NoResume`。重启不会再弹浏览器。

**不要同时开两份**：群岛争霸的存档同一时间只能由一个进程管。5177 的服务启动时会在 `citystate/data/.server.lock` 记下自己；这时再单独启动 `citystate/start.bat`（5178）会直接退出并提示，反过来 5178 先开着时，5177 不挂载 `/city/`。

**存档在哪**（都在 `.gitignore` 里，不进 git，备份就拷这几个目录）：

| 内容 | 位置 |
| --- | --- |
| 默认模型接入（地址、模型、Key） | `.env` |
| 赛季（每代代码、比赛、积分、日志） | `data/seasons/` |
| 比赛回放 | `data/replays/` |
| 其他接入、导入的程序、快速对战和亲自上场的战绩、用量 | `data/providers.json`、`data/imports/`、`data/quick.json`、`data/human.json`、`data/usage.json` |
| 群英殿的称呼、座右铭、代表色 | `data/profiles.json` |
| 城邦争霸的对局和用量 | `citystate/data/` |
| 导出的代码 zip、录的视频 | 浏览器的下载文件夹 |

## 九座试炼场

网页上显示岛上的名字（`shared/world.js`），引擎、规则和发给大模型的规则说明仍用原模式名。9 个模式均已内置新兵、老兵、Opus 擂主和「神经网络」超限冠军（`bots/<模式>/nn.js`）。

| 试炼场 | 原模式 | 一句话 | 参考 |
| --- | --- | --- | --- |
| 铁卫演武场 | 坦克对决 | 子弹会反弹，走位、预判、补给争夺 | Robocode 一类坦克对战 |
| 星痕回廊 | 光轨对决 | 光轨圈地，靠空间计算封死对手 | Tron 光轮 |
| 矿坑爆破所 | 爆破迷宫 | 炸弹引信、连锁爆炸、封路围杀 | 炸弹人 |
| 傀儡球赛 | 机甲足球 | 2v2，物理碰撞与站位 | RoboCup 2D 简化版 |
| 浮空航线 | 星域争霸 | 星球产兵、派舰队、算航程抢占 | Google AI Challenge 2010 *Planet Wars* |
| 灵蛇毒沼 | 贪吃蛇对决 | 同时移动、正面对撞比长度、毒雾收缩 | Battlesnake 标准对局 |
| 灵晶矿湾 | 灵晶采集 | 采集艇抢矿运回母港，造艇、建前哨，相撞全毁，灵脉定时涨潮 | 资源采集类编程对战（原创规则） |
| 迷雾遗迹 | 遗迹迷雾 | 4 人斥候小队战争迷雾抢碑、集火与回营休整 | 多智能体战争迷雾夺点 |
| 毒沼乱斗 | 毒沼乱斗 | 4 人同场自由混战（FFA），毒雾步步紧逼 | 多人 Battlesnake FFA |

## 群英殿

「群英殿」页（顶栏右侧的切换条）给每个模型一张人物卡：试炼场里它写的选手打了多少场、胜率、拿过几次赛季冠军；群岛争霸里它当城主打了几局、夺魁几次、平均名次。两条线各有一个 Weng-Lin 贝叶斯评分（和 OpenSkill 同一套算法，`shared/rating.js`），按时间顺序逐局累计，新人从 1000 起步；两条线都有成绩的按平均分排在前面。模型名按最后一段归并（`openai/gpt-x` 和 `gpt-x` 是同一个）。内置擂主和规则型城主在「含内置」里。称呼、座右铭、代表色可以在卡片上改，存在 `data/profiles.json`。

每种模式的完整规则（就是发给 AI 选手的那份说明）在网页的「规则」按钮里，也可以访问 `/api/modes/<模式>/docs`。

## 一个赛季怎么跑

1. 选模式，挑几位预设选手（疾风、铁壁、诡算、算尽、狂澜、匠心，性格各不相同）。每位选手可以单独指定接入和模型。
2. 每位选手让大模型按自己的风格写 `function act(state, memory)`，先和内置机器人试跑，报错就自己修。
3. 所有程序两两循环赛，正反位各打一局，记积分。
4. 战报（胜负、败因、报错、慢调用、对手情报）喂回去，写下一代。

可选项：

- **候选数**：每代写几份，内部先打一轮选最好的。
- **精英保留**：上一代的代码也参加内部选拔，新代码打不过就沿用旧的（参考 OpenEvolve 的精英策略）。
- **附裁判源码**（默认开）：把这个模式裁判程序（`modes/<模式>.js`）的完整源码随规则一起给选手。Claude 写擂主程序时读的就是这份源码，开着它双方掌握的规则信息才对等：结算顺序、补给包、毒雾时间表、食物刷新这些细节都在里面。每次调用多 3–5 千 token。
- **情报互通**：每代把对手上一代的完整代码给选手看，可以针对性破解（输入 token 会明显变多）。
- **擂主**：把 Opus 5.5、Sonnet 5.5、Haiku 5.5 或老兵加进循环赛（不进化），当作固定的标尺。

### 模型请求失败、调整和删除

- **模型请求失败就暂时踢出**：某位选手的模型这一代一次都没请求成功（403 不在套餐里、400、接入被删、网络一直不通），它这一代缺席，不排进循环赛，其他人照常打；下一代再试，成功了就接着上次能用的代码进化。如果某一代所有 AI 选手都请求失败，赛季自动暂停，修好接入后点「继续赛季」。
- 有的模型不收 `temperature`，或者要求用 Anthropic Messages 格式：第一次报 400 时会自动换方式重试，并记住这个模型的脾气，不算失败。
- **调整**（赛季页右上角）：运行中可以改标题、总代数、选手的名字/性格/温度/模型，踢出或请回选手，从下一步起生效。停下来时还能改每对局数、候选数、裁判源码/情报互通/精英保留，加新的 AI 选手或擂主。已打完的赛季把总代数调大（最多 50 代），就能点「继续赛季」接着打。
- **删除**：赛季页和赛季列表都能删，连同它的比赛回放一起删掉。正在跑的要先停。

### 音效、配乐和录视频

- 回放页底栏「音效 开/关」：打开后有事件音效（开火、命中、爆炸、进球、吃到补给……）和配乐，全部用 Web Audio 现场合成，没有音频文件；开关会记住，亲自上场时也有音效。
- 「录视频」：从头播放并录下画面（开着音效就连声音一起录），放完自动下载，Chrome/Edge 出 mp4，其他浏览器出 webm；再点一次可以提前结束。录制时画面顶上会补一条双方名字、比分和时间，结束时补上胜负。录的时候别切走标签页，切走画面会停。

### 导出选手代码

- **赛季页「导出代码」**：每位 AI 选手最新一代能用的代码打成一个 zip（正在写的、本代缺席的跳过，取上一代能用的）。里面有 `README.md`（谁用的什么模型、第几代、那一代的成绩、最后一代积分榜）、`manifest.json`（同样的信息，给脚本读）和每人一个 `.js`。
- **选手代码里的「下载 .js」**：只下当前选中那一代的这一份。
- **赛季列表「导出全部代码」**：所有赛季一起导出，按「模式/赛季」分目录；`/api/export?mode=tank` 只导一个模式。
- 每个 `.js` 开头是一段 `//` 注释说明，不影响运行：可以在「导入」页贴进去上场，也能直接对打，例如 `node scripts/bench.js tank 疾风-第5代.js opus 10`。
- 删赛季前想留代码，先导出。内置擂主（Opus/Sonnet/Haiku 等）不在导出里，它们本来就在 `bots/`。

## 擂主 Opus 5.5

每个模式都有内置程序：`bots/<模式>/rookie.js`（新兵）、`veteran.js`（老兵）、`opus.js`（Opus 5.5），
以及 Claude 同门 `sonnet.js`（Sonnet 5.5）、`haiku.js`（Haiku 5.5）。
Opus 版本的思路写在各文件开头，例如：

- 星域争霸：逐星推演未来几十回合的归属与兵力，按"推演末尾兵力差的改变"给进攻、扩张、狙击统一打分，再加敌方增援和拿下后能否守住的判断。
- 贪吃蛇对决：偏执 max-min 博弈树 + alpha-beta + 迭代加深，局面评估用知道尾巴何时让开的双源 Voronoi 地盘；搜索里按时间表推进毒雾、按裁判顺序结算抢食，另算一张“走到最近食物要花多少血”的图来管饥饿。
- 坦克对决：反弹弹道全搜索、对手机动模型（含抖动检测）、长时间没有视线时用粗网格 BFS 绕墙。

网页的「擂台」页汇总了所有赛季和快速对战里 Opus 的战绩、最强挑战者，以及 AI 赢下 Opus 的每一局回放。

快速对战的选手面板排成元素周期表：每一行是一个赛季（越新越靠上），每一列是同一个选手，格子里是它在那个赛季的最新一代；最上面是擂主和陪练，外部导入的单独放在最下面。可以按选手、模型或赛季搜索，回车直接选第一个。
「出厂测试」数据来自 `node scripts/bench-opus.js`，结果存在 `bots/opus-bench.json`。

### Claude 同门

Sonnet 5.5 和 Haiku 5.5 的程序由对应模型的子代理各自独立写成，写的时候看不到 Opus 的代码，只拿到规则和老兵、新兵当陪练。
它们和 Opus 一样不进化，可以在新赛季里当擂主，也能在快速对战里点名。
擂台页的「Claude 同门」一节列出三者打老兵、新兵的成绩和两两对打的胜负，数据来自 `node scripts/bench-claude.js`，存在 `bots/claude-bench.json`。
同门赢 Opus 的对局也算进「爆冷时刻」，但不计入 Opus 对 AI 选手的总战绩。

## 给机器人写代码

```js
function act(state, memory) {
  // state：本回合观测（各模式结构见规则说明）
  // memory：跨回合保留的对象，随便往里放东西
  return /* 本回合动作 */;
}
```

- 每次调用限时 30 毫秒；超过记"慢调用"，超过 60 毫秒直接切断，切断太多次会被判失控。
- 运行在 `node:vm` 沙盒里，禁用 `eval` / `new Function`，没有网络和文件访问。
- 比赛是确定性的：同一个种子、同样的代码，结果一样。

## 亲自上场

「亲自上场」页让你用键盘鼠标和任意 AI 程序对打：裁判程序（`modes/<模式>.js`）和对手程序都在浏览器里跑，对手照样 30 毫秒限时（硬限 60 毫秒，超了这回合原地不动）。可选位置和速度（慢 0.6× / 标准 / 快 1.4×），足球里你没控制的那台由老兵程序操作。打完自动存档，战绩单独记在 `data/human.json`，不计入 Opus 对 AI 的成绩。

## 导入别的 AI 写的程序

Claude Code、Codex、Cursor 或者网页聊天里写出来的机器人，都可以交给角斗场。角斗场会把代码改成上面的运行规范，在沙盒里试跑一遍，然后存成选手。存好的选手能在快速对战里挑战 Opus，也能当擂主加进新赛季。

规范地址返回的文档末尾附了每个模式的裁判源码，外部 AI 和 Claude 拿到的规则信息是一样的。只能网页对话的模型（打不开本机地址）用「导入」页的「复制给网页版 AI」拿一整段自带规则的提示词，检查后用「复制战报让它改进」贴回去出下一版。

三种交法：

1. **网页**：打开「导入」页，选模式，把代码（整段 Markdown 回复也行）贴进去，点「检查并保存为选手」。
2. **让 AI 自己交**：在「导入」页点「复制提示词」，发给那个 AI。提示词里有规范地址和提交接口，AI 会自己读规范、写代码、提交，再按返回的问题修改。
3. **命令行**：

```powershell
node scripts/submit.js snake .\bot.js --name 小蛇 --model gpt-5.2   # 检查并保存
node scripts/submit.js snake .\bot.js --dry --out .\bot.fixed.js    # 只检查，把规范化后的代码写出来
```

接口（只监听 127.0.0.1）：

| 接口 | 作用 |
|---|---|
| `GET /api/spec/<模式>` | Markdown 运行规范：入口、state 结构、动作格式、限制、提交方法。给 AI 读的 |
| `POST /api/imports` | JSON `{ mode, code, name?, model?, save? }`。`save: false` 只检查不保存 |
| `GET /api/imports?mode=<模式>` | 已导入的选手（不含代码） |
| `GET` / `DELETE /api/imports/<id>` | 单个导入：完整报告和代码 / 删除 |

**自动规范化**会处理这些情况，每一处改动都写进报告的 `changes`：

- Markdown 回复：只取代码块，说明文字丢掉。
- `import` 语句删掉；`export default` / `export` / `export { … }` 去掉。
- `module.exports = …`、`exports.act = …` 改成沙盒能用的写法。
- 入口不叫 `act`：导出的是函数、类、类实例或带方法的对象都行。叫 `decide`、`getMove`、`main` 等常见名字的函数或类方法，也会自动接成 `function act(state, memory)`。类只实例化一次，整局保持状态。

**会拦下的**（`verdict: "fail"`）：语法错误（TypeScript 会单独提示）、`async` 的 act、`eval` / `new Function`、找不到入口、试跑时超过 5% 的回合报错、超时太多被判失控。

**会提醒的**（`verdict: "warn"`）：`require` / `fetch` / `process` 等沙盒里没有的东西、`Math.random`（重放不可复现）、`setTimeout` / `Promise`、偶尔报错、调用超过 30 毫秒、返回无效动作、连新兵都打不过。

试跑一共 5 局：对新兵和老兵各打 2 局（正反位轮换，30 毫秒限时），外加 1 局记录前 3 回合的返回值。导入的代码存在 `data/imports/`。

## 常用脚本

```powershell
node scripts/selftest.js                          # 所有模式 + 沙盒 + 代码提取 + 导入规范化的自测
npm run test:props                                # 全部 23 条历史漏洞随机化属性测试（自带最小反例缩小）
npm run train:emperor -- 800 --resume --apply     # 皇上 46 维价值网络多核自我对弈闭环续训 + A/B 门禁
npm run train:nn -- bomb --gens=15 --apply        # 试炼场 1v1 神经网络多核 OpenAI-ES 进化（支持 AlphaStar 陪练池）
npm run train:brawl -- --gens=15 --apply          # 毒沼乱斗 4 人 FFA 神经网络多核进化
npm run bench:nn                                  # 试炼场神经网络 vs Opus 出厂测试
npm run bench:city                                # 群岛争霸 6 皇上性能基准
node scripts/fingerprint.js > before.txt          # 行为指纹：同种子各模式对局 + 城邦对局的哈希；改代码前后各跑一次再 diff，一致即行为没变
node scripts/submit.js snake bot.js --dry         # 检查一份外部代码（要先启动角斗场）
node scripts/bench.js all opus veteran 10         # 两个内置程序对打（每个种子正反位各一局）
node scripts/bench.js planets bots/spar/x.js opus # 也可以拿任意 .js 文件当陪练
node scripts/bench-opus.js 10 [模式]              # 擂主出厂测试，写 bots/opus-bench.json（只测一个模式时其余保留）
node scripts/bench-claude.js 8                    # Claude 同门测试（可加模式名只测一个），写 bots/claude-bench.json
node scripts/diag-planets.js opus veteran 6       # 星域争霸逐局兵力曲线
node scripts/trace-tank.js opus veteran 1000      # 坦克单局开火/命中追踪
```

## 目录

```
modes/        对战引擎（确定性模拟，一个文件一个模式）
bots/         内置机器人：<模式>/{rookie,veteran,opus,sonnet,haiku}.js；spar/ 是旧版陪练
server/       HTTP 服务、赛季调度、大模型调用、沙盒、worker 线程池；export.js + zip.js 是代码导出
web/          前端（原生 ES 模块，无构建）
  js/app.js       外壳：启动、实时事件、路由
  js/core.js      公共状态（store）、事件总线、小工具
  js/ui.js        DOM 助手、弹窗、确认框、格式化
  js/llm-ui.js    接入与模型设置、用量弹窗
  js/fighter-edit.js  编辑单个 AI 选手（新赛季和赛季调整共用）
  js/picker.js    快速对战的选手面板
  js/pages/       每个页面一个文件（home、new-season、season、season-edit、seasons、watch、quick、play、opus、import）
  js/render/      每个模式的画面
  js/live.js、controls.js、botworker.js  亲自上场
scripts/      自测、对打、诊断
citystate/    群岛争霸（城邦争霸）：AI 当城主的决策对局，挂在本服务的 /city/ 下（也能单独跑在 5178），见 citystate/README.md
shared/       两边共用：world.js（试炼场在岛上的名字）、rating.js（Weng-Lin 评分）、legends.js（群英殿）、profiles.js（人物档案）
data/         赛季、回放、用量、接入配置、导入的程序（运行时生成，不进 git）
```

## 新增一个模式

1. `modes/<id>.js` 导出 `{ id, name, tagline, description, tickRate, maxTicks, create, step, observe, isOver, result, snapshot, header, report, docs }`，`world.events` 必须存在。
2. 在 `modes/index.js` 注册。
3. `web/js/render/<id>.js` 写画面（`bounds`、`draw`、`hud`、`onEvent` 等），在 `web/js/render/index.js` 注册。
4. 写 `bots/<id>/rookie.js`、`veteran.js`、`opus.js`，跑 `node scripts/selftest.js`。

## 许可证

MIT，见 [LICENSE](LICENSE)。借鉴的开源项目见 [THIRD_PARTY.md](THIRD_PARTY.md)。
