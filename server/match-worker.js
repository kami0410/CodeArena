import { parentPort, workerData } from 'node:worker_threads';
import { simulate } from './simulate.js';

try {
  const out = simulate(workerData);
  parentPort.postMessage({ ok: true, ...out });
} catch (e) {
  parentPort.postMessage({ ok: false, error: String(e && e.stack || e) });
}
