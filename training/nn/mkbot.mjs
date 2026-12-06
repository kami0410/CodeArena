import fs from 'node:fs';
import { build } from './build.mjs';
const [mode, net, pj = '{}', out] = process.argv.slice(2);
const { DEFAULT } = await import(`./${mode}-params.mjs`);
fs.writeFileSync(out, build(mode, { ...DEFAULT, ...JSON.parse(pj) }, net && net !== '-' ? fs.readFileSync(net, 'utf8') : null));
