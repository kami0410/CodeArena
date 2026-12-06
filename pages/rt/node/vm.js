// 只给"检查语法"用：new vm.Script(code) 编译不通过就抛 SyntaxError。真正跑选手程序用 overrides/server/sandbox.js。
export class Script {
  constructor(code) { this.code = code; new Function(code); }
  runInContext() { throw new Error('浏览器版不支持 vm.runInContext'); }
}
export function createContext(o) { return o; }
export default { Script, createContext };
