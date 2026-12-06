export class EventEmitter {
  constructor() { this._ev = new Map(); }
  on(e, f) { if (!this._ev.has(e)) this._ev.set(e, []); this._ev.get(e).push(f); return this; }
  addListener(e, f) { return this.on(e, f); }
  once(e, f) { const w = (...a) => { this.off(e, w); f(...a); }; w.orig = f; return this.on(e, w); }
  off(e, f) { const l = this._ev.get(e); if (l) this._ev.set(e, l.filter((x) => x !== f && x.orig !== f)); return this; }
  removeListener(e, f) { return this.off(e, f); }
  removeAllListeners(e) { if (e === undefined) this._ev.clear(); else this._ev.delete(e); return this; }
  emit(e, ...a) {
    const l = this._ev.get(e);
    if (!l || !l.length) { if (e === 'error') throw a[0]; return false; }
    for (const f of [...l]) f.apply(this, a);
    return true;
  }
  listenerCount(e) { return (this._ev.get(e) || []).length; }
  setMaxListeners() { return this; }
}
export default EventEmitter;
