const n = (self.navigator && navigator.hardwareConcurrency) || 4;
export const cpus = () => Array.from({ length: n }, () => ({ model: 'browser' }));
export const tmpdir = () => '/tmp';
export const homedir = () => '/home';
export const EOL = '\n';
export default { cpus, tmpdir, homedir, EOL };
