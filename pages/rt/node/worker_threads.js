export const isMainThread = true;
export const parentPort = null;
export const workerData = null;
export class Worker { constructor() { throw new Error('浏览器版不用 worker_threads（见 overrides/server/match.js）'); } }
export default { isMainThread, parentPort, workerData, Worker };
