// 浏览器里的最小 Buffer：服务器代码只用到 from/alloc/concat/isBuffer/toString 和少量读写整数
const te = new TextEncoder(), td = new TextDecoder();
export class Buffer extends Uint8Array {
  static from(x, enc) {
    if (typeof x === 'string') {
      if (enc === 'hex') { const b = new Buffer(x.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(x.substr(i * 2, 2), 16); return b; }
      if (enc === 'base64') { const s = atob(x); const b = new Buffer(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
      const u = te.encode(x); const b = new Buffer(u.length); b.set(u); return b;
    }
    if (x instanceof ArrayBuffer) return new Buffer(x);
    const b = new Buffer(x.length); b.set(x); return b;
  }
  static alloc(n) { return new Buffer(n); }
  static isBuffer(x) { return x instanceof Buffer; }
  static byteLength(s) { return typeof s === 'string' ? te.encode(s).length : s.length; }
  static concat(list) {
    const n = list.reduce((s, x) => s + x.length, 0);
    const b = new Buffer(n); let o = 0;
    for (const x of list) { b.set(x, o); o += x.length; }
    return b;
  }
  toString(enc = 'utf8', start = 0, end = this.length) {
    const v = this.subarray(start, end);
    if (enc === 'hex') return Array.from(v, (x) => x.toString(16).padStart(2, '0')).join('');
    if (enc === 'base64') { let s = ''; for (const x of v) s += String.fromCharCode(x); return btoa(s); }
    return td.decode(v);
  }
  #dv() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
  writeUInt32LE(v, o = 0) { this.#dv().setUint32(o, v >>> 0, true); return o + 4; }
  writeUInt16LE(v, o = 0) { this.#dv().setUint16(o, v & 0xffff, true); return o + 2; }
  writeInt32LE(v, o = 0) { this.#dv().setInt32(o, v | 0, true); return o + 4; }
  readUInt32LE(o = 0) { return this.#dv().getUint32(o, true); }
  readUInt16LE(o = 0) { return this.#dv().getUint16(o, true); }
  copy(target, ts = 0, ss = 0, se = this.length) { target.set(this.subarray(ss, se), ts); return se - ss; }
}
