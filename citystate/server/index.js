// 城邦争霸 单独运行：只监听 127.0.0.1:5178（CITYSTATE_PORT 可改）。
// 整合后的推荐用法是启动角斗场服务（node server/index.js），城邦争霸在 http://127.0.0.1:5177/city/ 。
// 两个进程不能同时管同一份对局存档：先拿数据目录里的进程锁，拿不到就退出。
import http from 'node:http';
import { acquireLock } from './lock.js';

const holder = acquireLock();
if (holder) {
  console.error(`城邦争霸的存档正被进程 ${holder.pid}（${holder.by}）使用，多半是角斗场服务已经在 http://127.0.0.1:5177/city/ 里带着它。`);
  console.error('请直接用那里，或者先关掉那个服务再单独启动。');
  process.exit(1);
}

const app = await import('./app.js');
const PORT = Number(process.env.CITYSTATE_PORT) || 5178;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  app.handle(req, res, url);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`城邦争霸已启动：http://127.0.0.1:${PORT}`);
  console.log(app.startupNote());
});
