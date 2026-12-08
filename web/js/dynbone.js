/* Vật lý xương cho khung Xem 3D Studio (05/12/2026) — tách riêng để thử được bằng Node (D:\_ffz\o3dfix\g4\node_dyn.mjs).
   MSFF.dynbone.create(THREE, rig, dyn) -> { n: số chuỗi, step(dt) } | null.
   rig: { B: [{ n, p, t, q, s? }], W: [Matrix4 thế giới hiện tại], rest: [Matrix4 tư thế nghỉ], idx: Map(tên -> chỉ số), bones?: [Bone] }.
   dyn: payload outfitview._dyn_of / item_skin["dyn"] (bones, chains, cols). step(dt) gọi SAU khi đã đặt rig.W theo hoạt ảnh. */
(function () {
  "use strict";
  const MSFF = (window.MSFF = window.MSFF || {});
  function create(THREE, rig, dyn) {
    /* ---- Vật lý xương (05/12): chuỗi DynamicBone của game (tóc, tà áo, váy, đuôi, tai; thông số + viên nang thật của game,
       engine/data/dynbone.json.gz). Đúng thuật toán DynamicBone 1.2: Verlet có Damping + Inert, giữ dáng (Elasticity / Stiffness),
       va chạm viên nang (đẩy ra ngoài), giữ độ dài đốt, xoay xương cha theo hạt con (xương cha > 1 con thì không xoay), bước cố định
       theo UpdateRate (30 / giây, tối đa 3 bước / khung). Không gian: rig.W (khung Unity, đơn vị bind, Y lên). Chưa làm:
       RandomAcceleration (thêm của UMA, chưa rõ cách game dùng), giới hạn góc (game để rỗng). */
    const PV = THREE.Vector3;
    const DA = new PV(), DB = new PV(), DC = new PV(), DD = new PV(), DE = new PV(), DF = new PV(), DQ = new THREE.Quaternion(), DQ2 = new THREE.Quaternion();
    const DM = new THREE.Matrix4(), OM = new PV(), ZV = new PV();
    function dynInit(rig, dyn) {
      const B = rig.B, R = rig.rest, kids = B.map(() => []);
      B.forEach((b, i) => { if (b.p >= 0) kids[b.p].push(i); });
      rig.kids = kids;
      const colsAll = (dyn.cols || []).map((c) => {
        const i = rig.idx.get(c.b);
        return i === undefined ? null : { i, c: new PV(c.c[0], c.c[1], c.c[2]), r: +c.r || 0, h: +c.h || 0, d: c.d | 0 };
      });
      const chains = [];
      for (const c of dyn.chains || []) {
        const ri = rig.idx.get(c.r);
        if (ri === undefined || !Array.isArray(c.k) || c.k.length < 6) continue;
        const [damp, elas, stiff, inert, rad, endLen] = c.k.map((x) => +x || 0);
        const eo = new PV(+c.eo?.[0] || 0, +c.eo?.[1] || 0, +c.eo?.[2] || 0), hasEnd = endLen > 0 || eo.lengthSq() > 0;
        const ps = [];
        const walk = (bi, pi, depth) => {
          const b = B[bi], k = ps.length;
          ps.push({ b: bi, pi, L: new PV(b.t[0], b.t[1], b.t[2]), pos: new PV(), prev: new PV(),
            Lm: new THREE.Matrix4().compose(new PV(b.t[0], b.t[1], b.t[2]), new THREE.Quaternion(b.q[0], b.q[1], b.q[2], b.q[3]),
              new PV(b.s?.[0] ?? 1, b.s?.[1] ?? 1, b.s?.[2] ?? 1)) });
          if (depth > 64) return;
          if (kids[bi].length) { for (const x of kids[bi]) walk(x, k, depth + 1); return; }
          if (!hasEnd) return;
          let L;
          if (endLen > 0) {                       // InverseTransformPoint(vị trí x 2 - vị trí cha) x EndLength (ở tư thế nghỉ)
            const pp = DA.setFromMatrixPosition(R[b.p >= 0 ? b.p : bi]), p = DB.setFromMatrixPosition(R[bi]);
            L = p.clone().multiplyScalar(2).sub(pp).applyMatrix4(DM.copy(R[bi]).invert()).multiplyScalar(endLen);
          } else {                                // EndOffset theo hướng xương gốc chuỗi, đổi sang hướng xương lá
            R[ri].decompose(DA, DQ, DB); R[bi].decompose(DA, DQ2, DB);
            L = eo.clone().applyQuaternion(DQ).applyQuaternion(DQ2.invert());
          }
          ps.push({ b: -1, pi: k, L, pos: new PV(), prev: new PV() });
        };
        walk(ri, -1, 0);
        if (ps.length < 2) continue;
        const g = new PV(+c.g?.[0] || 0, +c.g?.[1] || 0, +c.g?.[2] || 0);
        R[ri].decompose(DA, DQ, DB);
        chains.push({ ps, damp, elas, stiff, inert, rad, g, gl: g.length(), lg: g.clone().applyQuaternion(DQ.clone().invert()),
          f: new PV(+c.f?.[0] || 0, +c.f?.[1] || 0, +c.f?.[2] || 0), rate: +c.u > 0 ? +c.u : 30, t: 0,
          cols: (c.c || []).map((i) => colsAll[i]).filter(Boolean), root: ri });
      }
      return chains.length ? { chains, rp: new PV().setFromMatrixPosition(rig.W[0]), reset: true } : null;
    }
    /** vị trí "transform" của hạt ở tư thế hoạt ảnh hiện tại (hạt cuối không có xương: EndOffset theo xương cha) */
    const partWorld = (C, p, out) => (p.b >= 0 ? out.setFromMatrixPosition(rig.W[p.b]) : out.copy(p.L).applyMatrix4(rig.W[C.ps[p.pi].b]));
    function restLen(C, p) {
      const p0 = C.ps[p.pi];
      if (p.b >= 0) return DA.setFromMatrixPosition(rig.W[p0.b]).distanceTo(DB.setFromMatrixPosition(rig.W[p.b]));
      return DA.copy(p.L).applyMatrix4(rig.W[p0.b]).distanceTo(DB.setFromMatrixPosition(rig.W[p0.b]));
    }
    function outSphere(p, pr, sc, sr) {
      const r = sr + pr, d = DE.subVectors(p, sc), l2 = d.lengthSq();
      if (l2 > 0 && l2 < r * r) p.copy(sc).addScaledVector(d, r / Math.sqrt(l2));
    }
    function outCapsule(p, pr, c0, c1, cr) {
      const r = cr + pr, r2 = r * r, dir = DF.subVectors(c1, c0), d = DE.subVectors(p, c0), t = d.dot(dir);
      if (t <= 0) { const l2 = d.lengthSq(); if (l2 > 0 && l2 < r2) p.copy(c0).addScaledVector(d, r / Math.sqrt(l2)); return; }
      const dl = dir.lengthSq();
      if (t >= dl) { d.subVectors(p, c1); const l2 = d.lengthSq(); if (l2 > 0 && l2 < r2) p.copy(c1).addScaledVector(d, r / Math.sqrt(l2)); return; }
      if (dl > 0) { d.addScaledVector(dir, -t / dl); const l2 = d.lengthSq(); if (l2 > 0 && l2 < r2) { const l = Math.sqrt(l2); p.addScaledVector(d, (r - l) / l); } }
    }
    function collide(c, pos, pr) {                 // DynamicBoneCollider (Outside): viên nang theo trục m_Direction của xương
      const W = rig.W[c.i], e = W.elements, sc = Math.hypot(e[0], e[1], e[2]) || 1;
      const r = c.r * sc, hh = c.h * 0.5 - c.r;
      if (hh <= 0) { outSphere(pos, pr, DC.copy(c.c).applyMatrix4(W), r); return; }
      const c0 = DC.copy(c.c), c1 = DD.copy(c.c), ax = c.d === 0 ? "x" : c.d === 1 ? "y" : "z";
      c0[ax] -= hh; c1[ax] += hh;
      outCapsule(pos, pr, c0.applyMatrix4(W), c1.applyMatrix4(W), r);
    }
    /** giữ dáng (Elasticity kéo về vị trí nghỉ so với hạt cha, Stiffness giới hạn độ lệch) */
    function keepShape(C, p, p0, rl, elas) {
      DM.copy(rig.W[p0.b]); const e = DM.elements; e[12] = p0.pos.x; e[13] = p0.pos.y; e[14] = p0.pos.z;
      const rp = DB.copy(p.L).applyMatrix4(DM), d = DC.subVectors(rp, p.pos);
      if (elas > 0) p.pos.addScaledVector(d, elas);
      if (C.stiff > 0) {
        d.subVectors(rp, p.pos);
        const len = d.length(), mx = rl * (1 - C.stiff) * 2;
        if (len > mx) p.pos.addScaledVector(d, (len - mx) / len);
      }
    }
    function keepLength(p, p0, rl) {
      const dd = DC.subVectors(p0.pos, p.pos), l = dd.length();
      if (l > 0) p.pos.addScaledVector(dd, (l - rl) / l);
    }
    function up1(C, om) {                          // Verlet + lực (Gravity trừ phần đã nằm sẵn trong dáng nghỉ, cộng Force)
      const F = DF.copy(C.g);
      if (C.gl > 0) {
        rig.W[C.root].decompose(DA, DQ, DB);
        const fdir = DD.copy(C.g).divideScalar(C.gl), rf = DE.copy(C.lg).applyQuaternion(DQ);
        F.addScaledVector(fdir, -Math.max(rf.dot(fdir), 0));
      }
      F.add(C.f);
      for (const p of C.ps) {
        if (p.pi >= 0) {
          const v = DA.subVectors(p.pos, p.prev);
          p.prev.copy(p.pos).addScaledVector(om, C.inert);
          p.pos.addScaledVector(v, 1 - C.damp).add(F).addScaledVector(om, C.inert);
        } else { p.prev.copy(p.pos); partWorld(C, p, p.pos); }
      }
    }
    function up2(C) {
      for (let i = 1; i < C.ps.length; i++) {
        const p = C.ps[i], p0 = C.ps[p.pi], rl = restLen(C, p);
        if (C.stiff > 0 || C.elas > 0) keepShape(C, p, p0, rl, C.elas);
        for (const c of C.cols) collide(c, p.pos, C.rad);
        keepLength(p, p0, rl);
      }
    }
    function skipUp(C, om) {                       // khung chưa tới bước: không tích phân, chỉ bám theo + giữ dáng / độ dài
      for (const p of C.ps) {
        if (p.pi >= 0) {
          p.prev.add(om); p.pos.add(om);
          const p0 = C.ps[p.pi], rl = restLen(C, p);
          if (C.stiff > 0) keepShape(C, p, p0, rl, 0);
          keepLength(p, p0, rl);
        } else { p.prev.copy(p.pos); partWorld(C, p, p.pos); }
      }
    }
    function applyParts(C) {                       // hạt -> xương: xoay xương cha hướng về hạt con, đặt vị trí xương con
      const W = rig.W;
      for (let i = 1; i < C.ps.length; i++) {
        const p = C.ps[i], p0 = C.ps[p.pi], W0 = W[p0.b];
        if (rig.kids[p0.b].length <= 1 && p.L.lengthSq() > 1e-14) {
          const v = DA.copy(p.L).transformDirection(W0), v2 = DB.subVectors(p.pos, p0.pos);
          if (v2.lengthSq() > 1e-14) {
            DQ.setFromUnitVectors(v, v2.normalize());
            const e = W0.elements, tx = e[12], ty = e[13], tz = e[14];
            e[12] = e[13] = e[14] = 0;
            W0.premultiply(DM.makeRotationFromQuaternion(DQ));
            e[12] = tx; e[13] = ty; e[14] = tz;
          }
        }
        if (p.b >= 0) {
          const w = W[p.b].multiplyMatrices(W0, p.Lm).elements;
          w[12] = p.pos.x; w[13] = p.pos.y; w[14] = p.pos.z;
        }
      }
      if (rig.bones) for (const p of C.ps) if (p.b >= 0) { rig.bones[p.b].matrix.copy(W[p.b]); rig.bones[p.b].matrixWorldNeedsUpdate = true; }
    }
    /** gọi SAU pose() mỗi khung */
    function dynStep(dt) {
      const D = ST;
      const e0 = rig.W[0].elements;
      OM.set(e0[12] - D.rp.x, e0[13] - D.rp.y, e0[14] - D.rp.z); D.rp.set(e0[12], e0[13], e0[14]);
      if (D.reset) {
        for (const C of D.chains) { for (const p of C.ps) { partWorld(C, p, p.pos); p.prev.copy(p.pos); } C.t = 0; }
        D.reset = false; OM.set(0, 0, 0);
      }
      for (const C of D.chains) {
        const step = 1 / C.rate;
        C.t += dt > 0 ? dt : 0;
        let loops = 0;
        while (C.t >= step) { C.t -= step; if (++loops >= 3) { C.t = 0; break; } }
        if (loops > 0) for (let i = 0; i < loops; i++) { up1(C, i === 0 ? OM : ZV); up2(C); }
        else skipUp(C, OM);
        applyParts(C);
      }
    }
    const ST = dynInit(rig, dyn);
    if (!ST) return null;
    return { n: ST.chains.length, step: dynStep };
  }
  MSFF.dynbone = { create, V: 1 };
})();
