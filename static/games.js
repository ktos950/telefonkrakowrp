"use strict";
/* Gry TelefonKrakowRP: Gołąb Hop, Wściekłe Gołębie, Snake, Saper i 2048. Grafika rysowana w kodzie. */
(() => {
  const {api, esc, S} = window.KRK;

  function mount(body, game) {
    body.remove();
    const wrap = document.createElement("div");
    wrap.className = "game";
    wrap.innerHTML = `<canvas></canvas>`;
    document.getElementById("app").appendChild(wrap);
    const cv = wrap.querySelector("canvas"), ctx = cv.getContext("2d");
    const fit = () => { const r = wrap.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(wrap);
    let raf = 0, alive = true;
    S.cleanup = () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); };
    const size = () => ({w: cv.width / Math.min(2, devicePixelRatio || 1), h: cv.height / Math.min(2, devicePixelRatio || 1)});
    const loop = fn => { let last = performance.now(); const f = t => { if (!alive) return; const dt = Math.min(.033, (t - last) / 1000); last = t; fn(dt); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); };
    return {wrap, cv, ctx, size, loop};
  }

  async function gameOver(wrap, game, score, title, again) {
    const box = document.createElement("div");
    box.className = "go";
    box.innerHTML = `<h3>${esc(title)}</h3><div style="font-size:46px;font-weight:800">${score}</div><div class="hint" id="goBest">Zapisuję wynik…</div><div class="lb" id="goLb"></div><button class="btn" style="max-width:240px">Zagraj jeszcze raz</button>`;
    wrap.appendChild(box);
    box.querySelector("button").onclick = () => { box.remove(); again(); };
    try {
      const d = await api("/api/score", {body: {game, score}});
      box.querySelector("#goBest").textContent = `Twój rekord: ${d.best}`;
      box.querySelector("#goLb").innerHTML = `<div class="lbl" style="text-align:center">🏆 Ranking Kraków RP</div>` +
        d.top.map((t, i) => `<div class="${t.me ? "me" : ""}"><span>${["🥇", "🥈", "🥉"][i] || i + 1 + "."} ${esc(t.nick)}</span><b>${t.best}</b></div>`).join("");
    } catch { box.querySelector("#goBest").textContent = ""; }
  }

  function pigeon(ctx, x, y, r, ang = 0, flap = 0, angry = false) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = "#8a93a6"; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#5b8f7a"; ctx.beginPath(); ctx.ellipse(r * .35, -r * .15, r * .55, r * .5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#d9dee8"; ctx.beginPath(); ctx.ellipse(-r * .25, r * .2 + flap * r * .35, r * .7, r * .38, -.4 + flap * .5, 0, 7); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(r * .55, -r * .35, r * .3, 0, 7); ctx.fill();
    ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(r * .62, -r * .35, r * .14, 0, 7); ctx.fill();
    if (angry) { ctx.strokeStyle = "#111"; ctx.lineWidth = r * .12; ctx.beginPath(); ctx.moveTo(r * .3, -r * .75); ctx.lineTo(r * .85, -r * .55); ctx.stroke(); }
    ctx.fillStyle = "#f4a23a"; ctx.beginPath(); ctx.moveTo(r * .95, -r * .2); ctx.lineTo(r * 1.45, -r * .05); ctx.lineTo(r * .95, r * .1); ctx.fill();
    ctx.restore();
  }

  function skyline(ctx, w, h, off) {
    ctx.fillStyle = "#101a33";
    const base = h * .78;
    const xs = [0, 60, 90, 130, 180, 230, 260, 300, 360, 400];
    for (let k = -1; k < 3; k++) {
      const ox = ((-off * .3) % 420) + k * 420;
      ctx.beginPath(); ctx.moveTo(ox, h);
      ctx.lineTo(ox, base - 30); ctx.lineTo(ox + 40, base - 40); ctx.lineTo(ox + 60, base - 90); ctx.lineTo(ox + 66, base - 120); ctx.lineTo(ox + 72, base - 90);
      ctx.lineTo(ox + 90, base - 70); ctx.lineTo(ox + 110, base - 140); ctx.lineTo(ox + 116, base - 170); ctx.lineTo(ox + 122, base - 140); ctx.lineTo(ox + 130, base - 60);
      ctx.lineTo(ox + 200, base - 55); ctx.lineTo(ox + 220, base - 100); ctx.lineTo(ox + 250, base - 100); ctx.lineTo(ox + 270, base - 50); ctx.lineTo(ox + 340, base - 45);
      ctx.lineTo(ox + 360, base - 80); ctx.lineTo(ox + 380, base - 45); ctx.lineTo(ox + 420, base - 30); ctx.lineTo(ox + 420, h); ctx.fill();
    }
    ctx.fillStyle = "#ffd76a22";
    for (const x of xs) ctx.fillRect(((x * 7 - off * .3) % 420 + 420) % 420, base - 20 - (x % 30), 3, 4);
  }

  /* ---------- Gołąb Hop ---------- */
  function golab(body) {
    const {wrap, cv, ctx, size, loop} = mount(body, "golab");
    let st;
    const reset = () => { const {h} = size(); st = {y: h * .45, v: 0, t: 0, x: 0, pipes: [], score: 0, run: false, dead: false, flap: 0}; };
    reset();
    const jump = () => {
      if (st.dead) return;
      st.run = true; st.v = -330 * (0.85 + .15 * window.sensitivity()); st.flap = 1;
      window.KRK.tone([520 + Math.random() * 80], .05, "triangle");
    };
    cv.onpointerdown = e => { e.preventDefault(); jump(); };
    const key = e => { if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); jump(); } };
    document.addEventListener("keydown", key);
    const prev = S.cleanup; S.cleanup = () => { prev(); document.removeEventListener("keydown", key); };
    loop(dt => {
      const {w, h} = size(), gap = Math.max(130, 175 - st.score * 2), speed = 150 + Math.min(120, st.score * 4);
      if (st.run && !st.dead) {
        st.v += 950 * dt; st.y += st.v * dt; st.x += speed * dt; st.flap = Math.max(0, st.flap - dt * 4);
        if (!st.pipes.length || st.pipes[st.pipes.length - 1].x < st.x + w - 220) st.pipes.push({x: st.x + w + 40, gy: 90 + Math.random() * (h * .78 - 90 - gap - 40), done: false});
        st.pipes = st.pipes.filter(p => p.x - st.x > -100);
        const bx = w * .3, r = 15;
        for (const p of st.pipes) {
          const px = p.x - st.x;
          if (!p.done && px + 30 < bx) { p.done = true; st.score++; window.KRK.tone([880], .05); }
          if (bx + r > px - 30 && bx - r < px + 30 && (st.y - r < p.gy || st.y + r > p.gy + gap)) st.dead = true;
        }
        if (st.y > h * .78 - r || st.y < -50) st.dead = true;
        if (st.dead) { window.KRK.tone([300, 200], .15, "sawtooth"); setTimeout(() => gameOver(wrap, "golab", st.score, "Gołąb spadł!", reset), 500); }
      } else if (!st.run) st.y = h * .45 + Math.sin(performance.now() / 300) * 8;
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#0a1230"); g.addColorStop(.6, "#3b2a6b"); g.addColorStop(1, "#e0785a");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#fff8"; for (let i = 0; i < 40; i++) ctx.fillRect((i * 97 - st.x * .05) % w + (i * 97 - st.x * .05 < 0 ? w : 0), (i * 53) % (h * .5), 1.5, 1.5);
      skyline(ctx, w, h, st.x);
      for (const p of st.pipes) {
        const px = p.x - st.x;
        for (const [y0, y1, top] of [[0, p.gy, true], [p.gy + gap, h * .78, false]]) {
          ctx.fillStyle = "#9b3b2b"; ctx.fillRect(px - 30, y0, 60, y1 - y0);
          ctx.fillStyle = "#7a2a1e";
          for (let y = y0; y < y1; y += 14) for (let x = ((y / 14) % 2) * 10; x < 60; x += 20) ctx.fillRect(px - 30 + x, y, 2, 12);
          ctx.fillStyle = "#2e6b4f"; const cy = top ? p.gy - 22 : p.gy + gap;
          ctx.fillRect(px - 36, cy, 72, 22);
          ctx.fillStyle = "#e9c46a"; ctx.beginPath();
          if (top) { ctx.moveTo(px - 8, cy + 22); ctx.lineTo(px, cy + 40); ctx.lineTo(px + 8, cy + 22); } else { ctx.moveTo(px - 8, cy); ctx.lineTo(px, cy - 18); ctx.lineTo(px + 8, cy); }
          ctx.fill();
        }
      }
      ctx.fillStyle = "#1f3a2a"; ctx.fillRect(0, h * .78, w, h);
      ctx.fillStyle = "#2a4d38"; for (let x = -(st.x % 30); x < w; x += 30) ctx.fillRect(x, h * .78, 15, 6);
      pigeon(ctx, w * .3, st.y, 15, Math.max(-.5, Math.min(1.2, st.v / 600)), st.flap);
      ctx.fillStyle = "#fff"; ctx.font = "800 44px Segoe UI, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(st.score, w / 2, 70);
      if (!st.run) { ctx.font = "600 16px Segoe UI, sans-serif"; ctx.fillText("Kliknij / spacja, żeby lecieć", w / 2, h * .62); ctx.fillText("Omijaj ceglane wieże Krakowa", w / 2, h * .62 + 24); }
    });
  }

  /* ---------- Wściekłe Gołębie ---------- */
  function golebie(body) {
    const {wrap, cv, ctx, size, loop} = mount(body, "golebie");
    let st;
    const level = n => {
      const {w, h} = size(), ground = h * .82;
      const count = Math.min(10, 4 + n), start = w * (.55 + Math.min(.12, n * .02));
      const planks = [];
      for (let i = 0; i < count; i++) {
        const ph = 70 + ((i * 37 + n * 13) % 40);
        planks.push({x: start + i * Math.min(24, (w * .4) / count), w: 14, h: ph, ang: 0, av: 0, down: false, scored: false});
      }
      st = {n, birds: 3, score: st ? st.score : 0, planks, bird: null, aim: null, ground, sling: {x: w * .18, y: ground - 70}, msg: `Poziom ${n}`, msgT: 1.6, wait: 0};
    };
    level(1);
    const R = 13;
    const toLocal = e => { const r = cv.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
    cv.onpointerdown = e => {
      if (st.bird || st.birds <= 0) return;
      const p = toLocal(e);
      if (Math.hypot(p.x - st.sling.x, p.y - st.sling.y) < 70) { st.aim = p; cv.setPointerCapture(e.pointerId); }
    };
    cv.onpointermove = e => { if (st.aim) st.aim = toLocal(e); };
    cv.onpointerup = () => {
      if (!st.aim) return;
      let dx = st.sling.x - st.aim.x, dy = st.sling.y - st.aim.y;
      const d = Math.hypot(dx, dy), max = 90;
      if (d > max) { dx *= max / d; dy *= max / d; }
      st.aim = null;
      if (d < 12) return;
      const k = 5.6 * window.sensitivity();
      st.bird = {x: st.sling.x, y: st.sling.y, vx: dx * k, vy: dy * k, rest: 0};
      st.birds--;
      window.KRK.tone([300, 600], .08, "triangle");
    };
    const finishShot = () => {
      st.bird = null;
      const left = st.planks.filter(p => !p.down).length;
      if (!left) {
        st.score += 500 + st.birds * 300; window.KRK.tone([660, 880, 1100], .1);
        st.msg = "Płot rozwalony! +" + (500 + st.birds * 300); st.msgT = 1.4;
        setTimeout(() => level(st.n + 1), 1300);
      } else if (st.birds <= 0) {
        setTimeout(() => { const sc = st.score; gameOver(wrap, "golebie", sc, "Koniec gołębi!", () => { st = null; level(1); }); }, 700);
      }
    };
    loop(dt => {
      const {w, h} = size(), gnd = st.ground;
      if (st.bird) {
        const b = st.bird;
        b.vy += 520 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.y > gnd - R) { b.y = gnd - R; b.vy *= -.35; b.vx *= .8; }
        for (const p of st.planks) {
          if (p.down) continue;
          if (b.x + R > p.x && b.x - R < p.x + p.w && b.y + R > gnd - p.h) {
            p.down = true; p.av = (Math.sign(b.vx) || 1) * (2 + Math.abs(b.vx) / 200);
            b.vx *= .55; window.KRK.tone([180 + Math.random() * 60], .08, "square");
          }
        }
        if (Math.abs(b.vx) < 15 && Math.abs(b.vy) < 30 && b.y >= gnd - R - 1) b.rest += dt;
        if (b.x > w + 60 || b.x < -60 || b.rest > .6) finishShot();
      }
      for (const p of st.planks) {
        if (!p.down) continue;
        p.ang = Math.min(Math.PI / 2, p.ang + Math.abs(p.av) * dt);
        if (!p.scored) { p.scored = true; st.score += 100; }
        if (p.ang > .7) for (const q of st.planks) {
          if (q.down || q === p) continue;
          const reach = p.x + Math.sign(p.av) * p.h * Math.sin(p.ang);
          if ((p.av > 0 && q.x > p.x && q.x < reach) || (p.av < 0 && q.x < p.x && q.x + q.w > reach)) { q.down = true; q.av = p.av * .9; }
        }
      }
      st.msgT -= dt;
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#69b7ff"); g.addColorStop(1, "#d8f0ff");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffffffcc"; for (const [cx, cy, s] of [[60, 70, 1], [230, 50, 1.3], [330, 110, .8]]) { ctx.beginPath(); ctx.arc(cx, cy, 18 * s, 0, 7); ctx.arc(cx + 22 * s, cy - 8 * s, 22 * s, 0, 7); ctx.arc(cx + 46 * s, cy, 17 * s, 0, 7); ctx.fill(); }
      ctx.fillStyle = "#8ab0d0"; ctx.beginPath(); ctx.moveTo(w * .62, gnd); ctx.lineTo(w * .7, gnd - 120); ctx.lineTo(w * .74, gnd - 150); ctx.lineTo(w * .78, gnd - 120); ctx.lineTo(w * .9, gnd - 90); ctx.lineTo(w, gnd - 95); ctx.lineTo(w, gnd); ctx.fill();
      ctx.fillStyle = "#5aa845"; ctx.fillRect(0, gnd, w, h - gnd);
      ctx.fillStyle = "#4a8f38"; ctx.fillRect(0, gnd, w, 8);
      for (const p of st.planks) {
        ctx.save(); ctx.translate(p.av >= 0 ? p.x + p.w : p.x, gnd); ctx.rotate(p.ang * (p.av >= 0 ? 1 : -1));
        const ox = p.av >= 0 ? -p.w : 0;
        ctx.fillStyle = p.down ? "#9a6b3e" : "#b98250"; ctx.fillRect(ox, -p.h, p.w, p.h);
        ctx.fillStyle = "#7a5230"; ctx.fillRect(ox + 4, -p.h + 10, 2, p.h - 20); ctx.fillRect(ox + p.w - 5, -p.h + 18, 2, p.h - 30);
        ctx.fillStyle = "#b98250"; ctx.beginPath(); ctx.moveTo(ox, -p.h); ctx.lineTo(ox + p.w / 2, -p.h - 9); ctx.lineTo(ox + p.w, -p.h); ctx.fill();
        ctx.restore();
      }
      const s = st.sling;
      ctx.strokeStyle = "#6b3f1d"; ctx.lineWidth = 8; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(s.x, gnd); ctx.lineTo(s.x, s.y + 20); ctx.lineTo(s.x - 16, s.y - 6); ctx.moveTo(s.x, s.y + 20); ctx.lineTo(s.x + 16, s.y - 6); ctx.stroke();
      let bx = s.x, by = s.y;
      if (st.aim) {
        let dx = st.aim.x - s.x, dy = st.aim.y - s.y; const d = Math.hypot(dx, dy); if (d > 90) { dx *= 90 / d; dy *= 90 / d; }
        bx = s.x + dx; by = s.y + dy;
        const k = 5.6 * window.sensitivity(); let px = bx, py = by, vx = -dx * k, vy = -dy * k;
        ctx.fillStyle = "#ffffffaa";
        for (let i = 0; i < 26; i++) { vy += 520 * .045; px += vx * .045; py += vy * .045; if (i % 2 === 0) { ctx.beginPath(); ctx.arc(px, py, 3, 0, 7); ctx.fill(); } }
      }
      if (!st.bird && st.birds > 0) {
        ctx.strokeStyle = "#3a1f0c"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(s.x - 16, s.y - 6); ctx.lineTo(bx, by); ctx.lineTo(s.x + 16, s.y - 6); ctx.stroke();
        pigeon(ctx, bx, by, R, 0, 0, true);
      }
      if (st.bird) pigeon(ctx, st.bird.x, st.bird.y, R, Math.atan2(st.bird.vy, st.bird.vx), 0, true);
      for (let i = 0; i < st.birds - (st.bird || st.birds <= 0 ? 0 : 1); i++) pigeon(ctx, s.x - 30 - i * 22, gnd - R * .8, R * .7, 0, 0, true);
      ctx.fillStyle = "#0b2340"; ctx.font = "800 24px Segoe UI, sans-serif"; ctx.textAlign = "left";
      ctx.fillText(`🏆 ${st.score}`, 14, 34); ctx.textAlign = "right"; ctx.fillText(`Poziom ${st.n}`, w - 14, 34);
      if (st.msgT > 0) { ctx.textAlign = "center"; ctx.font = "800 28px Segoe UI, sans-serif"; ctx.fillStyle = "#fff"; ctx.strokeStyle = "#0b2340"; ctx.lineWidth = 5; ctx.strokeText(st.msg, w / 2, h * .3); ctx.fillText(st.msg, w / 2, h * .3); }
      if (st.n === 1 && st.birds === 3 && !st.bird) { ctx.textAlign = "center"; ctx.font = "600 14px Segoe UI, sans-serif"; ctx.fillStyle = "#0b2340"; ctx.fillText("Złap gołębia w procy, odciągnij i puść – rozwal cały płot!", w / 2, h * .4); }
    });
  }

  /* ---------- wspólne: klawiatura i przesuwanie palcem ---------- */
  function controls(el, onDir) {
    const keys = {ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r", w: "u", s: "d", a: "l", d: "r", W: "u", S: "d", A: "l", D: "r"};
    const kd = e => { if (keys[e.key] && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); onDir(keys[e.key]); } };
    let sx = 0, sy = 0;
    const ts = e => { const t = e.touches ? e.touches[0] : e; sx = t.clientX; sy = t.clientY; };
    const te = e => {
      const t = e.changedTouches ? e.changedTouches[0] : e, dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      onDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : (dy > 0 ? "d" : "u"));
    };
    window.addEventListener("keydown", kd);
    el.addEventListener("touchstart", ts, {passive: true}); el.addEventListener("touchend", te);
    el.addEventListener("pointerdown", e => { if (e.pointerType === "mouse") ts(e); });
    el.addEventListener("pointerup", e => { if (e.pointerType === "mouse") te(e); });
    return () => window.removeEventListener("keydown", kd);
  }
  function domGame(body, cls) {
    body.remove();
    const wrap = document.createElement("div");
    wrap.className = "game dg " + cls;
    document.getElementById("app").appendChild(wrap);
    return wrap;
  }

  /* ---------- Snake ---------- */
  function snake(body) {
    const g = mount(body, "snake"), {wrap, ctx, size} = g;
    const N = 17;
    let st;
    const start = () => {
      st = {body: [[8, 9], [7, 9], [6, 9]], dir: "r", next: [], food: null, score: 0, t: 0, speed: .14, over: false, started: false};
      place();
    };
    const place = () => { do st.food = [Math.random() * N | 0, Math.random() * N | 0]; while (st.body.some(([x, y]) => x === st.food[0] && y === st.food[1])); };
    const opp = {u: "d", d: "u", l: "r", r: "l"};
    const off = controls(wrap, d => {
      if (st.over) return;
      st.started = true;
      const last = st.next.length ? st.next[st.next.length - 1] : st.dir;
      if (d !== last && d !== opp[last] && st.next.length < 3) st.next.push(d);
    });
    const prev = S.cleanup; S.cleanup = () => { prev(); off(); };
    const pad = document.createElement("div"); pad.className = "dpad";
    pad.innerHTML = `<button data-d="u">▲</button><button data-d="l">◀</button><button data-d="d">▼</button><button data-d="r">▶</button>`;
    wrap.appendChild(pad);
    pad.querySelectorAll("button").forEach(b => b.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); window.dispatchEvent(new KeyboardEvent("keydown", {key: {u: "ArrowUp", d: "ArrowDown", l: "ArrowLeft", r: "ArrowRight"}[b.dataset.d]})); });
    start();
    g.loop(dt => {
      const {w, h} = size();
      const cell = Math.floor(Math.min(w - 20, h - 190) / N), ox = (w - cell * N) / 2, oy = 54;
      if (st.started && !st.over && (st.t += dt) >= st.speed) {
        st.t = 0;
        if (st.next.length) st.dir = st.next.shift();
        const [hx, hy] = st.body[0], v = {u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0]}[st.dir];
        const nh = [hx + v[0], hy + v[1]];
        const eat = nh[0] === st.food[0] && nh[1] === st.food[1];
        const tail = eat ? st.body : st.body.slice(0, -1);
        if (nh[0] < 0 || nh[1] < 0 || nh[0] >= N || nh[1] >= N || tail.some(([x, y]) => x === nh[0] && y === nh[1])) {
          st.over = true; gameOver(wrap, "snake", st.score, "Koniec gry!", start);
        } else {
          st.body.unshift(nh);
          if (eat) { st.score += 10; st.speed = Math.max(.06, st.speed - .004); place(); window.KRK.tone([880, 1320], .05); } else st.body.pop();
        }
      }
      ctx.fillStyle = "#0e1a12"; ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { ctx.fillStyle = (x + y) % 2 ? "#1d3a24" : "#22442a"; ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell); }
      ctx.font = `${cell * .9}px serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🥨", ox + (st.food[0] + .5) * cell, oy + (st.food[1] + .55) * cell);
      st.body.forEach(([x, y], i) => {
        ctx.fillStyle = i ? `hsl(${130 - Math.min(i, 30)},65%,${48 - Math.min(i, 20) * .6}%)` : "#7cf08f";
        const r = cell * .28, X = ox + x * cell + 1, Y = oy + y * cell + 1, s2 = cell - 2;
        ctx.beginPath(); ctx.roundRect(X, Y, s2, s2, r); ctx.fill();
        if (!i) { ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(X + s2 * .35, Y + s2 * .38, s2 * .1, 0, 7); ctx.arc(X + s2 * .65, Y + s2 * .38, s2 * .1, 0, 7); ctx.fill(); }
      });
      ctx.fillStyle = "#fff"; ctx.font = "800 22px Segoe UI, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      ctx.fillText(`🥨 ${st.score}`, ox, 38);
      if (!st.started) { ctx.textAlign = "center"; ctx.font = "600 15px Segoe UI, sans-serif"; ctx.fillText("Strzałki, WASD, przesunięcie palcem lub przyciski", w / 2, oy + cell * N / 2); }
    });
  }

  /* ---------- Saper ---------- */
  function saper(body) {
    const wrap = domGame(body, "saper");
    const W = 9, H = 11, MINES = 15;
    let st, timer;
    const prev = S.cleanup; S.cleanup = () => { prev && prev(); clearInterval(timer); };
    const start = () => {
      clearInterval(timer);
      st = {cells: Array.from({length: W * H}, () => ({mine: false, open: false, flag: false, n: 0})), first: true, flagMode: false, over: false, t0: 0, sec: 0, opened: 0};
      wrap.innerHTML = `<div class="sp-top"><span id="spMines">💣 ${MINES}</span><button class="sp-mode" id="spMode">⛏️ Odkrywanie</button><span id="spTime">⏱ 0</span></div>
        <div class="sp-grid" style="grid-template-columns:repeat(${W},1fr)">${st.cells.map((_, i) => `<button data-i="${i}"></button>`).join("")}</div>
        <p class="hint" style="text-align:center">Kliknij, aby odkryć pole. Prawy przycisk albo przytrzymanie stawia flagę 🚩.</p>`;
      wrap.querySelector("#spMode").onclick = () => { st.flagMode = !st.flagMode; wrap.querySelector("#spMode").textContent = st.flagMode ? "🚩 Flagi" : "⛏️ Odkrywanie"; };
      wrap.querySelectorAll(".sp-grid button").forEach(b => {
        const i = +b.dataset.i; let hold = null, held = false;
        b.onpointerdown = () => { held = false; hold = setTimeout(() => { held = true; flag(i); if (navigator.vibrate) navigator.vibrate(30); }, 420); };
        b.onpointerup = b.onpointerleave = () => clearTimeout(hold);
        b.onclick = () => { if (held) return; st.flagMode ? flag(i) : reveal(i); };
        b.oncontextmenu = e => { e.preventDefault(); flag(i); };
      });
    };
    const nb = i => { const x = i % W, y = i / W | 0, r = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if ((dx || dy) && X >= 0 && Y >= 0 && X < W && Y < H) r.push(Y * W + X); } return r; };
    const plant = safe => {
      const ban = new Set([safe, ...nb(safe)]); let n = 0;
      while (n < MINES) { const i = Math.random() * W * H | 0; if (!ban.has(i) && !st.cells[i].mine) { st.cells[i].mine = true; n++; } }
      st.cells.forEach((c, i) => c.n = nb(i).filter(j => st.cells[j].mine).length);
      st.t0 = Date.now(); timer = setInterval(() => { st.sec = (Date.now() - st.t0) / 1000 | 0; const el = wrap.querySelector("#spTime"); if (el) el.textContent = "⏱ " + st.sec; }, 500);
    };
    const flag = i => { const c = st.cells[i]; if (st.over || c.open) return; c.flag = !c.flag; draw(); };
    const reveal = i => {
      if (st.over || st.cells[i].flag) return;
      if (st.first) { st.first = false; plant(i); }
      const c = st.cells[i];
      if (c.open) { // klik w liczbę z kompletem flag odkrywa sąsiadów
        if (c.n && nb(i).filter(j => st.cells[j].flag).length === c.n) nb(i).forEach(j => { if (!st.cells[j].open && !st.cells[j].flag) reveal(j); });
        return;
      }
      if (c.mine) { c.open = true; c.boom = true; end(false); return; }
      const stack = [i];
      while (stack.length) {
        const k = stack.pop(), q = st.cells[k];
        if (q.open || q.flag) continue;
        q.open = true; st.opened++;
        if (!q.n) stack.push(...nb(k));
      }
      if (st.opened === W * H - MINES) end(true); else draw();
    };
    const end = win => {
      st.over = true; clearInterval(timer);
      st.cells.forEach(c => { if (c.mine) c.open = true; });
      draw();
      const score = win ? Math.max(100, 1000 - st.sec * 4) : st.opened;
      window.KRK.tone(win ? [660, 880, 1320] : [300, 160], .12, win ? "sine" : "sawtooth");
      setTimeout(() => gameOver(wrap, "saper", score, win ? "Rozbrojone! 🎉" : "Bum! 💥", start), 700);
    };
    const COL = ["", "#5ac8fa", "#34c759", "#ff453a", "#bf5af2", "#ff9f0a", "#64d2ff", "#fff", "#8e8e93"];
    const draw = () => {
      wrap.querySelectorAll(".sp-grid button").forEach(b => {
        const c = st.cells[+b.dataset.i];
        b.className = c.open ? (c.boom ? "op boom" : "op") : "";
        b.textContent = c.open ? (c.mine ? "💣" : c.n || "") : c.flag ? "🚩" : "";
        b.style.color = COL[c.n] || "";
      });
      const el = wrap.querySelector("#spMines"); if (el) el.textContent = "💣 " + (MINES - st.cells.filter(c => c.flag).length);
    };
    start();
  }

  /* ---------- 2048 ---------- */
  function g2048(body) {
    const wrap = domGame(body, "g2048");
    let st;
    const start = () => {
      st = {b: Array(16).fill(0), score: 0, over: false, won: false};
      add(); add();
      wrap.innerHTML = `<div class="g4-top"><div><b>2048</b><span>Połącz kafelki aż do 2048!</span></div><div class="g4-sc"><span>WYNIK</span><b id="g4s">0</b></div></div>
        <div class="g4-grid" id="g4"></div><p class="hint" style="text-align:center">Strzałki, WASD albo przesuwanie palcem / myszką</p>`;
      draw();
    };
    const add = () => { const e = st.b.map((v, i) => v ? -1 : i).filter(i => i >= 0); if (e.length) st.b[e[Math.random() * e.length | 0]] = Math.random() < .9 ? 2 : 4; };
    const line = d => [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => d === "l" ? r * 4 + c : d === "r" ? r * 4 + 3 - c : d === "u" ? c * 4 + r : (3 - c) * 4 + r));
    const move = d => {
      if (st.over) return;
      let moved = false;
      for (const idx of line(d)) {
        const vals = idx.map(i => st.b[i]).filter(Boolean), out = [];
        for (let i = 0; i < vals.length; i++) {
          if (vals[i] === vals[i + 1]) { out.push(vals[i] * 2); st.score += vals[i] * 2; if (vals[i] * 2 === 2048 && !st.won) { st.won = true; window.KRK.toast("2048!", "Brawo! Grasz dalej o rekord.", "🏆", "#f5b301"); } i++; }
          else out.push(vals[i]);
        }
        idx.forEach((pos, k) => { const v = out[k] || 0; if (st.b[pos] !== v) moved = true; st.b[pos] = v; });
      }
      if (!moved) return;
      add(); draw();
      const can = st.b.some(v => !v) || st.b.some((v, i) => (i % 4 < 3 && v === st.b[i + 1]) || (i < 12 && v === st.b[i + 4]));
      if (!can) { st.over = true; setTimeout(() => gameOver(wrap, "2048", st.score, "Brak ruchów!", start), 500); }
    };
    const draw = () => {
      wrap.querySelector("#g4").innerHTML = st.b.map(v => `<div class="t${v > 2048 ? "x" : v}">${v || ""}</div>`).join("");
      wrap.querySelector("#g4s").textContent = st.score;
    };
    const off = controls(wrap, move);
    S.cleanup = off;
    start();
  }

  window.KRKGames = {golab, golebie, snake, saper, g2048};
})();
