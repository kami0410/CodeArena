# 网页版（GitHub Pages）

GitHub Pages 只能放静态文件，而游戏本来要一个 Node 服务。网页版的做法是：**游戏代码一行不改，把整个 Node 服务原样搬进浏览器的 Worker 里跑**。

```
node pages/build.js            # 生成 dist-pages/
```

本地预览：把 `dist-pages/` 用任意静态服务器打开即可（例如 `npx http-server dist-pages`）。推到 GitHub 的 main 分支后，`.github/workflows/pages.yml` 会自动构建并发布（仓库 Settings → Pages → Source 选 GitHub Actions）。

## 怎么做到的

| 部分 | 文件 | 做法 |
|---|---|---|
| 服务 | `rt/server-worker.js` | 在 SharedWorker（不支持时退回普通 Worker）里加载 `server/index.js`，所有标签页共用一个"服务器"，城邦对局只跑一份 |
| Node 内置模块 | `rt/node/*.js`、`rt/globals.js` | `fs`（静态文件只读层 + IndexedDB 可写层）、`http`（假的 req/res）、`path`、`crypto`（含同步 SHA-1）、`events`、`os`、`url`、`process`、`Buffer` 的最小实现；构建时把 `node:xxx` 的 import 换成这些文件 |
| 页面 | `rt/client.js` | 拦下页面里发往 `/api/...`、`/city/api/...` 的 fetch、EventSource 和下载链接，转给服务 Worker |
| 比赛 | `overrides/server/match.js`、`overrides/server/sandbox.js`、`rt/match-worker.js` | 每场比赛一个 Web Worker；选手程序用 `new Function` 编译并遮住网络等全局对象；死循环由看门狗终止 |
| 地址 | `build.js` | 页面里以 `/` 开头的站内地址改成相对网站根，所以能挂在 `用户名.github.io/仓库名/` 下 |

## 和本地版的区别

- 存档（赛季、回放、城邦对局、战绩、API 设置）只在当前浏览器的 IndexedDB 里，换浏览器或清站点数据就没了。首次打开的提示框里有「清空本地存档」。
- 大模型功能（赛季进化、大模型城主、导入时自动改写）要自己填 API Key，只存本机浏览器。浏览器直连接口需要服务商允许跨域（CORS），不允许的请用本地版。
- 浏览器没法打断一次同步调用：选手单次调用超过硬切断线时事后记为超时，不像本地版那样当场切断；真死循环会让整场比赛被终止。
- 用外部程序通过 HTTP 提交选手（`scripts/submit.js`）只适用于本地版。
