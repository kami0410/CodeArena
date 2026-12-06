// 新兵：冲向对手，炮口一直对准，能开火就开火。
function act(state, memory) {
  const me = state.me, e = state.enemy;
  if (!me.alive) return null;
  const dx = e.x - me.x, dy = e.y - me.y;
  const dist = Math.hypot(dx, dy);
  const toEnemy = Math.atan2(dy, dx);
  let d = toEnemy - me.angle;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const m = 24;
  const inWall = (x, y) => x < m || y < m || x > state.arena.w - m || y > state.arena.h - m ||
    state.walls.some((w) => x > w.x - m && x < w.x + w.w + m && y > w.y - m && y < w.y + w.h + m);
  memory.stuck = memory.stuck || 0;
  if (inWall(me.x + Math.cos(me.angle) * 40, me.y + Math.sin(me.angle) * 40)) memory.stuck = 14;
  let steer = Math.max(-1, Math.min(1, d * 2));
  let throttle = dist > 220 ? 1 : 0.2;
  if (memory.stuck > 0) { memory.stuck--; steer = 1; throttle = 0.6; }
  return { throttle, steer, aim: toEnemy, fire: true };
}
