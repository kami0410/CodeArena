// AlphaStar 风格对抗陪练库（Exploiters & Archetypes）：
// 防止神经网络只打 Opus 发生过拟合；每个模式提供 2–3 种极端风格陪练（猛攻/龟缩/抢资源/冲脸/切割），
// 可直接被 train-nn.js（--opps=opus,spar:bomb-rusher）和 train-brawl-nn.js 调用。
export const SPARRING = {
  // —— 毒沼乱斗（brawl）三风格陪练 ——
  'brawl-hunter': `function act(s){
    const me=s.me; if(!me||!me.alive) return 'up';
    const W=s.width,H=s.height,g=s.grid,D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
    const foes=(s.enemies||[]).filter(e=>e&&e.alive);
    const prey=foes.filter(e=>e.length<me.length).sort((a,b)=>(Math.abs(a.head[0]-me.head[0])+Math.abs(a.head[1]-me.head[1]))-(Math.abs(b.head[0]-me.head[0])+Math.abs(b.head[1]-me.head[1])))[0];
    const target=prey?prey.head:(s.food[0]||[W>>1,H>>1]);
    let best=me.dir,bs=-1e9;
    for(const [d,dx,dy] of D){
      const x=me.head[0]+dx,y=me.head[1]+dy;
      if(x<0||y<0||x>=W||y>=H) continue;
      const cell=g[y][x]; if(cell===1||cell===2) continue;
      let sc=-Math.abs(x-target[0])-Math.abs(y-target[1]);
      if(cell===3) sc+=4;
      if(x<s.hazard||y<s.hazard||x>=W-s.hazard||y>=H-s.hazard) sc-=12;
      for(const f of foes){ const fd=Math.abs(x-f.head[0])+Math.abs(y-f.head[1]); if(fd===1) sc+=me.length>f.length?14:-25; }
      if(sc>bs){ bs=sc; best=d; }
    }
    return best;
  }`,
  'brawl-turtle': `function act(s){
    const me=s.me; if(!me||!me.alive) return 'up';
    const W=s.width,H=s.height,g=s.grid,D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
    const foes=(s.enemies||[]).filter(e=>e&&e.alive);
    const flood=(sx,sy)=>{ const seen=new Uint8Array(W*H),q=[sx,sy]; seen[sy*W+sx]=1; let n=0;
      for(let i=0;i<q.length&&n<48;i+=2){ const x=q[i],y=q[i+1]; n++;
        for(const [,dx,dy] of D){ const nx=x+dx,ny=y+dy; if(nx>=0&&ny>=0&&nx<W&&ny<H&&!seen[ny*W+nx]&&g[ny][nx]!==1&&g[ny][nx]!==2){ seen[ny*W+nx]=1; q.push(nx,ny); } }
      } return n;
    };
    let best=me.dir,bs=-1e9;
    for(const [d,dx,dy] of D){
      const x=me.head[0]+dx,y=me.head[1]+dy;
      if(x<0||y<0||x>=W||y>=H) continue;
      const cell=g[y][x]; if(cell===1||cell===2) continue;
      let sc=flood(x,y)*3;
      if(me.health<45&&s.food.length){ let md=99; for(const f of s.food) md=Math.min(md,Math.abs(x-f[0])+Math.abs(y-f[1])); sc-=md*4; }
      if(x<s.hazard||y<s.hazard||x>=W-s.hazard||y>=H-s.hazard) sc-=30;
      for(const f of foes){ const fd=Math.abs(x-f.head[0])+Math.abs(y-f.head[1]); if(fd<=1) sc-=40; else if(fd===2) sc-=8; }
      if(sc>bs){ bs=sc; best=d; }
    }
    return best;
  }`,
  'brawl-glutton': `function act(s){
    const me=s.me; if(!me||!me.alive) return 'up';
    const W=s.width,H=s.height,g=s.grid,D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
    const foes=(s.enemies||[]).filter(e=>e&&e.alive);
    let best=me.dir,bs=-1e9;
    for(const [d,dx,dy] of D){
      const x=me.head[0]+dx,y=me.head[1]+dy;
      if(x<0||y<0||x>=W||y>=H) continue;
      const cell=g[y][x]; if(cell===1||cell===2) continue;
      let md=99; for(const f of s.food) md=Math.min(md,Math.abs(x-f[0])+Math.abs(y-f[1]));
      let sc=-md*3+(cell===3?15:0);
      if(x<s.hazard||y<s.hazard||x>=W-s.hazard||y>=H-s.hazard) sc-=16;
      for(const f of foes) if(Math.abs(x-f.head[0])+Math.abs(y-f.head[1])===1&&f.length>=me.length) sc-=28;
      if(sc>bs){ bs=sc; best=d; }
    }
    return best;
  }`,

  // —— 爆破迷宫（bomb）两风格陪练 ——
  'bomb-rusher': `function act(s){
    const me=s.me,en=s.enemy,g=s.grid,H=g.length,W=g[0].length;
    const danger=new Set();
    for(const b of s.bombs||[]){ danger.add(b.x+','+b.y);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) for(let k=1;k<=b.range;k++){
        const nx=b.x+dx*k,ny=b.y+dy*k; if(nx<0||ny<0||nx>=W||ny>=H||g[ny][nx]===1) break;
        danger.add(nx+','+ny); if(g[ny][nx]===2) break;
      }
    }
    const D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0],['stay',0,0]];
    let best='stay',bs=-1e9;
    for(const [m,dx,dy] of D){
      const x=me.x+dx,y=me.y+dy;
      if(x<0||y<0||x>=W||y>=H) continue;
      if((dx||dy)&&(g[y][x]===1||g[y][x]===2)) continue;
      if((dx||dy)&&(s.bombs||[]).some(b=>b.x===x&&b.y===y)) continue;
      let sc=-Math.abs(x-en.x)-Math.abs(y-en.y);
      if(danger.has(x+','+y)) sc-=80;
      if(sc>bs){ bs=sc; best=m; }
    }
    const nearEn=Math.abs(me.x-en.x)+Math.abs(me.y-en.y)<=3;
    const nearBox=[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>g[me.y+dy]?.[me.x+dx]===2);
    const hasEscape=D.slice(0,4).some(([,dx,dy])=>{ const nx=me.x+dx,ny=me.y+dy; return g[ny]?.[nx]===0&&!danger.has(nx+','+ny); });
    return { move: best, bomb: !!(hasEscape&&(nearEn||nearBox)&&!danger.has(me.x+','+me.y)) };
  }`,
  'bomb-turtle': `function act(s){
    const me=s.me,g=s.grid,H=g.length,W=g[0].length,cx=W>>1,cy=H>>1;
    const danger=new Set();
    for(const b of s.bombs||[]){ danger.add(b.x+','+b.y);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) for(let k=1;k<=b.range;k++){
        const nx=b.x+dx*k,ny=b.y+dy*k; if(nx<0||ny<0||nx>=W||ny>=H||g[ny][nx]===1) break;
        danger.add(nx+','+ny); if(g[ny][nx]===2) break;
      }
    }
    const D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0],['stay',0,0]];
    let best='stay',bs=-1e9;
    for(const [m,dx,dy] of D){
      const x=me.x+dx,y=me.y+dy;
      if(x<0||y<0||x>=W||y>=H) continue;
      if((dx||dy)&&(g[y][x]===1||g[y][x]===2)) continue;
      if((dx||dy)&&(s.bombs||[]).some(b=>b.x===x&&b.y===y)) continue;
      let sc=-Math.abs(x-cx)-Math.abs(y-cy);
      if(danger.has(x+','+y)) sc-=100;
      for(const p of s.powerups||[]) if(p.x===x&&p.y===y) sc+=15;
      if(sc>bs){ bs=sc; best=m; }
    }
    return { move: best, bomb: false };
  }`,

  // —— 光轨对决（cycles）两风格陪练 ——
  'cycles-rammer': `function act(s){
    const me=s.me,en=s.enemy,g=s.grid,H=g.length,W=g[0].length;
    const D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
    let best=me.dir,bs=-1e9;
    for(const [d,dx,dy] of D){
      const x=me.x+dx,y=me.y+dy;
      if(x<0||y<0||x>=W||y>=H||g[y][x]!==0) continue;
      const sc=-Math.abs(x-en.x)-Math.abs(y-en.y);
      if(sc>bs){ bs=sc; best=d; }
    }
    return best;
  }`,
  'cycles-cutter': `function act(s){
    const me=s.me,g=s.grid,H=g.length,W=g[0].length,cx=W>>1,cy=H>>1;
    const D=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
    let best=me.dir,bs=-1e9;
    for(const [d,dx,dy] of D){
      const x=me.x+dx,y=me.y+dy;
      if(x<0||y<0||x>=W||y>=H||g[y][x]!==0) continue;
      let open=0; for(const [,ox,oy] of D) if(g[y+oy]?.[x+ox]===0) open++;
      const sc=open*6-Math.abs(x-cx)*0.5-Math.abs(y-cy)*0.5;
      if(sc>bs){ bs=sc; best=d; }
    }
    return best;
  }`,
};
