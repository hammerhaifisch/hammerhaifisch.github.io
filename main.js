(() => {
  'use strict';

  // Exact B-2 Spirit geometry (from hammerhaifisch/paper_studio src/physics.js)
  const B2_HALF_SPAN = 0.12573;
  const B2_LENGTH = 0.10566;
  const B2_CG_X = 0.05389;
  const B2_TIP_FLEX = 0.0032;

  const B2_QUADS = (() => {
    const quads = [];
    for (const side of [1, -1]) {
      quads.push(
        { role: 'nose_fold', side, le_in: [0, 0, 0], te_in: [0.03119, 0, 0.0065], le_out: [0.00735, side * 0.01132, 0], te_out: [0.03593, side * 0.02263, 0], layers: 4.0, span0: 0, span1: 0.18 },
        { role: 'nose_fold', side, le_in: [0.03119, 0, 0.0065], te_in: [0.08316, 0, 0], le_out: [0.03593, side * 0.02263, 0], te_out: [0.06846, side * 0.02263, 0], layers: 2.88, span0: 0, span1: 0.18 },
        { role: 'wing', side, le_in: [0, 0, 0], te_in: [0.08663, 0, 0], le_out: [0.01470, side * 0.02263, 0], te_out: [0.07057, side * 0.02263, 0], layers: 3.10, span0: 0, span1: 0.18 },
        { role: 'wing', side, le_in: [0.01470, side * 0.02263, 0], te_in: [0.07057, side * 0.02263, 0], le_out: [0.02939, side * 0.04526, 0], te_out: [0.08523, side * 0.04526, 0], layers: 2.48, span0: 0.18, span1: 0.36 },
        { role: 'wing', side, le_in: [0.02939, side * 0.04526, 0], te_in: [0.08523, side * 0.04526, 0], le_out: [0.04409, side * 0.06789, 0], te_out: [0.07015, side * 0.06789, 0], layers: 1.70, span0: 0.36, span1: 0.54 },
        { role: 'wing', side, le_in: [0.04409, side * 0.06789, 0], te_in: [0.07015, side * 0.06789, 0], le_out: [0.08165, side * 0.12573, 0], te_out: [0.10584, side * 0.12573, 0], layers: 1.0, span0: 0.54, span1: 1.0 }
      );
    }
    return quads;
  })();

  const B2_STATIONS = [
    [0.00, 0.00000, 0.08663],
    [0.18, 0.01470, 0.07057],
    [0.36, 0.02939, 0.08523],
    [0.54, 0.04409, 0.07015],
    [1.00, 0.08165, 0.10584],
  ];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const sc3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm3 = (a) => Math.hypot(a[0], a[1], a[2]);
  const cross3 = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit3 = (a) => {
    const n = norm3(a);
    return n > 1e-12 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 1, 0];
  };

  function sampleB2Section(absSf) {
    const sf = clamp(absSf, 0, 1);
    for (let i = 0; i < B2_STATIONS.length - 1; i++) {
      const a = B2_STATIONS[i];
      const b = B2_STATIONS[i + 1];
      if (sf >= a[0] && sf <= b[0]) {
        const t = (sf - a[0]) / Math.max(1e-6, b[0] - a[0]);
        const xLe = a[1] + t * (b[1] - a[1]);
        const xTe = a[2] + t * (b[2] - a[2]);
        return { xLe, xTe, chord: Math.max(0.02, xTe - xLe), camber: 0.005 * (1 - 0.35 * sf) };
      }
    }
    const last = B2_STATIONS[B2_STATIONS.length - 1];
    return { xLe: last[1], xTe: last[2], chord: last[2] - last[1], camber: 0.0032 };
  }

  function pitchBodyToWindGL(pt, alphaRad) {
    const c = Math.cos(alphaRad);
    const s = Math.sin(alphaRad);
    return [pt[0] * c - pt[1] * s, pt[0] * s + pt[1] * c, pt[2]];
  }

  function toGL(gx, gy, gz, sf) {
    return [-(gx - B2_CG_X), gz + B2_TIP_FLEX * sf * sf, gy];
  }

  function m4Perspective(fovYRad, aspect, near, far) {
    const f = 1 / Math.tan(fovYRad * 0.5);
    const nf = 1 / (near - far);
    return [
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ];
  }

  function m4LookAt(eye, target, up) {
    const z = unit3(sub3(eye, target));
    const x = unit3(cross3(up, z));
    const y = cross3(z, x);
    return [
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1,
    ];
  }

  function m4Mul(a, b) {
    const out = new Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function lerpColor(a, b, t) {
    const k = clamp(t, 0, 1);
    return [
      a[0] + (b[0] - a[0]) * k,
      a[1] + (b[1] - a[1]) * k,
      a[2] + (b[2] - a[2]) * k,
    ];
  }

  function rgbaStr(rgb, a) {
    return `rgba(${Math.round(clamp(rgb[0], 0, 255))},${Math.round(clamp(rgb[1], 0, 255))},${Math.round(clamp(rgb[2], 0, 255))},${a.toFixed(3)})`;
  }

  const CHAMBER_LINES = (() => {
    const wx0 = -0.115, wx1 = 0.125, wy0 = -0.205, wy1 = 0.205, wz0 = -0.068, wz1 = 0.072;
    const c = [
      [wx0, wz0, wy0], [wx1, wz0, wy0], [wx1, wz0, wy1], [wx0, wz0, wy1],
      [wx0, wz1, wy0], [wx1, wz1, wy0], [wx1, wz1, wy1], [wx0, wz1, wy1],
    ];
    const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const segs = [];
    for (const [a, b] of edges) segs.push({ a: c[a], b: c[b], floor: false });
    for (let i = -2; i <= 2; i++) {
      const zf = (i / 2) * wy1;
      segs.push({ a: [wx0, wz0, zf], b: [wx1, wz0, zf], floor: true });
    }
    for (let j = 0; j <= 5; j++) {
      const xf = wx0 + (j / 5) * (wx1 - wx0);
      segs.push({ a: [xf, wz0, wy0], b: [xf, wz0, wy1], floor: true });
    }
    return segs;
  })();

  function evalB2QuadPoint(q, u, v, sideMul) {
    const le = [
      q.le_in[0] * (1 - v) + q.le_out[0] * v,
      q.le_in[1] * (1 - v) + q.le_out[1] * v,
      q.le_in[2] * (1 - v) + q.le_out[2] * v,
    ];
    const te = [
      q.te_in[0] * (1 - v) + q.te_out[0] * v,
      q.te_in[1] * (1 - v) + q.te_out[1] * v,
      q.te_in[2] * (1 - v) + q.te_out[2] * v,
    ];
    const chord = Math.max(0.01, norm3(sub3(te, le)));
    const gx = le[0] + u * (te[0] - le[0]);
    const gy = le[1] + u * (te[1] - le[1]);
    const gz = le[2] + u * (te[2] - le[2]);
    const sf = clamp(Math.abs(gy) / B2_HALF_SPAN, 0, 1);

    const camber = 0.005 * (1 - 0.35 * sf);
    let dzCenter = 4.0 * camber * chord * u * (1 - u);
    if (q.role === 'nose_fold') {
      const sec = sampleB2Section(sf);
      const uW = clamp((gx - sec.xLe) / Math.max(0.01, sec.chord), 0, 1);
      dzCenter += 4.0 * sec.camber * sec.chord * uW * (1 - uW) + 0.00055;
    }
    const thick = (q.role === 'nose_fold' ? 0.00105 : 0.00085) * (0.45 + 0.55 * Math.sin(clamp(u, 0.05, 0.95) * Math.PI));
    return toGL(gx, gy, gz + dzCenter + sideMul * thick, sf);
  }

  const B2_MESH = (() => {
    const faces = [];
    const creases = [];
    for (const q of B2_QUADS) {
      const nc = q.role === 'wing' ? 4 : 3;
      const ns = q.role === 'wing' ? 2 : 1;
      for (let ic = 0; ic < nc; ic++) {
        const u0 = ic / nc, u1 = (ic + 1) / nc, uMid = 0.5 * (u0 + u1);
        for (let is = 0; is < ns; is++) {
          const v0 = is / ns, v1 = (is + 1) / ns, vMid = 0.5 * (v0 + v1);
          const sf = q.span0 + (q.span1 - q.span0) * vMid;
          const layerShade = Math.max(0.82, 1.0 - 0.022 * Math.min(q.layers, 8));
          const chordWeight = q.role === 'wing' ? (0.76 + 0.24 * Math.sin(Math.pow(clamp(uMid, 0.02, 0.98), 0.7) * Math.PI)) : 0.55;
          const roleScale = q.role === 'nose_fold' ? 0.88 : 1.0;
          const load = clamp((1 - 0.54 * sf) * chordWeight * 0.72 * roleScale, 0, 1);

          const t00 = evalB2QuadPoint(q, u0, v0, 1);
          const t10 = evalB2QuadPoint(q, u1, v0, 1);
          const t11 = evalB2QuadPoint(q, u1, v1, 1);
          const t01 = evalB2QuadPoint(q, u0, v1, 1);
          const nTop = unit3(cross3(sub3(t10, t00), sub3(t11, t00)));
          const topN = nTop[1] < 0 ? sc3(nTop, -1) : nTop;

          faces.push({ pts: [t00, t10, t11, t01], n: topN, load, layerShade, role: q.role });

          const b00 = evalB2QuadPoint(q, u0, v0, -1);
          const b10 = evalB2QuadPoint(q, u1, v0, -1);
          const b11 = evalB2QuadPoint(q, u1, v1, -1);
          const b01 = evalB2QuadPoint(q, u0, v1, -1);
          faces.push({ pts: [b00, b01, b11, b10], n: sc3(topN, -1), load, layerShade: layerShade * 0.86, role: q.role });

          if (ic === 0) faces.push({ pts: [t00, t01, b01, b00], n: unit3(cross3(sub3(t01, t00), sub3(b01, t00))), load, layerShade: layerShade * 0.80, role: q.role });
          if (ic === nc - 1) faces.push({ pts: [t10, b10, b11, t11], n: unit3(cross3(sub3(b10, t10), sub3(b11, t10))), load, layerShade: layerShade * 0.78, role: q.role });
        }
      }

      for (let ic = 0; ic < nc; ic++) {
        const u0 = ic / nc, u1 = (ic + 1) / nc;
        creases.push([evalB2QuadPoint(q, u0, 0, 1.15), evalB2QuadPoint(q, u1, 0, 1.15)]);
        creases.push([evalB2QuadPoint(q, u0, 1, 1.15), evalB2QuadPoint(q, u1, 1, 1.15)]);
      }
      creases.push([evalB2QuadPoint(q, 0, 0, 1.15), evalB2QuadPoint(q, 0, 1, 1.15)]);
      creases.push([evalB2QuadPoint(q, 1, 0, 1.15), evalB2QuadPoint(q, 1, 1, 1.15)]);
    }
    return { faces, creases };
  })();

  const STREAM_Y_FRACS = [-1.02, -0.78, -0.48, -0.20, 0.0, 0.20, 0.48, 0.78, 1.02];

  function buildStreamlines(alphaRad) {
    const cl = 0.476;
    const inducedSlope = 0.055;
    const xStartW = 0.55;
    const xEndW = -0.55;
    const softPos = (t) => 0.5 * (t + Math.sqrt(t * t + 0.025));
    const out = [];

    for (let ci = 0; ci < STREAM_Y_FRACS.length; ci++) {
      const yf = STREAM_Y_FRACS[ci];
      const absY = Math.min(1, Math.abs(yf));
      const gy = yf * B2_HALF_SPAN;
      const isTip = Math.abs(yf) > 0.92;
      const nSegs = isTip ? 96 : 72;
      const sec = sampleB2Section(absY);
      const zLevels = isTip ? [0.002] : [-0.013, 0.014];

      const leW = pitchBodyToWindGL(toGL(sec.xLe, gy, 0, absY), alphaRad);
      const teW = pitchBodyToWindGL(toGL(sec.xTe, gy, 0.001, absY), alphaRad);
      const chordW = Math.max(0.018, leW[0] - teW[0]);
      const tipAnchorW = isTip
        ? pitchBodyToWindGL(toGL(sec.xLe + 0.24 * sec.chord, gy, 0.0015, 1.0), alphaRad)
        : null;

      for (const zBase of zLevels) {
        const pts = [];
        const vNorms = [];
        const tRamp0 = (leW[0] - xStartW) / chordW;
        const rawSWing0 = softPos(tRamp0) - softPos(tRamp0 - 1.0);
        const wake0 = softPos(tRamp0 - 1.0);
        const upwash0 = 0.0055 * cl * Math.exp(-Math.pow((tRamp0 + 0.08) / 0.28, 2));
        const yInit = leW[1] + zBase;

        for (let s = 0; s <= nSegs; s++) {
          const u = s / nSegs;
          const xw = xStartW + u * (xEndW - xStartW);
          let yw;
          let zw = gy;
          let vNorm = 1.0;

          if (!isTip) {
            const inletT = clamp(u / 0.14, 0, 1);
            const inletFade = inletT * inletT * (3 - 2 * inletT);
            const tRamp = (leW[0] - xw) / chordW;
            const sWing = clamp((softPos(tRamp) - softPos(tRamp - 1.0)) - rawSWing0, -0.05, 1.15);
            const overWing = Math.exp(-Math.pow((tRamp - 0.48) / 0.50, 2));
            const upwash = 0.0055 * cl * Math.exp(-Math.pow((tRamp + 0.08) / 0.28, 2)) - upwash0;
            const bow = (zBase > 0 ? 0.0085 : -0.0055) * overWing;
            const wakeDist = Math.max(0, softPos(tRamp - 1.0) - wake0) * chordW;

            yw = yInit + inletFade * (sWing * (teW[1] - leW[1]) + upwash + bow - wakeDist * inducedSlope);

            if (zBase > 0 && absY < 0.25 && tRamp > 0 && tRamp < 0.95) {
              yw += 0.009 * (1 - absY / 0.25) * Math.sin(tRamp * Math.PI);
            }
            vNorm += (zBase > 0 ? 0.28 : -0.14) * overWing;
          } else {
            yw = tipAnchorW[1];
            if (xw < tipAnchorW[0]) {
              const aft = tipAnchorW[0] - xw;
              const aftFrac = aft / B2_LENGTH;
              yw -= aft * 0.035;
              const swirlSign = Math.sign(yf);
              const swirl = aftFrac * 10.5 * swirlSign;
              const ramp = Math.min(1, aftFrac * 1.45);
              const rad = 0.0135 * ramp * ramp * (3 - 2 * ramp) * (1 + Math.min(0.65, aft * 0.75));
              zw += Math.cos(swirl) * rad;
              yw += Math.sin(swirl) * rad;
              vNorm += 0.22;
            }
          }

          pts.push([xw, yw, zw]);
          vNorms.push(vNorm);
        }
        out.push({ ci, zBase, isTip, pts, vNorms });
      }
    }
    return out;
  }

  // Night-storm palette
  const SWISS = {
    bg: '#060a14',
    crease: [22, 26, 36],
    creaseAlpha: 0.70,
    flowSlow: [130, 158, 200],
    flowFast: [255, 92, 58],
    dartColor: [255, 96, 62],
    flowAlphaUpper: 0.56,
    flowAlphaLower: 0.28,
    flowAlphaTip: 0.62,
    theta: 0.60,
    phi: 0.94,
    radius: 0.365,
    fovDeg: 35,
  };

  const STORM_CLOUDS = [
    { x: 0.12, y: 0.12, rx: 0.28, ry: 0.065, speed: 0.005, layer: 'high', puffs: [[-0.3, 0, 0.7], [0, -0.1, 1.0], [0.35, 0.05, 0.65]] },
    { x: 0.65, y: 0.10, rx: 0.32, ry: 0.07, speed: 0.004, layer: 'high', puffs: [[-0.35, 0.05, 0.75], [0.05, -0.08, 1.0], [0.4, 0.04, 0.6]] },
    { x: 0.22, y: 0.26, rx: 0.22, ry: 0.10, speed: 0.011, layer: 'mid', puffs: [[-0.42, 0.14, 0.68], [-0.12, -0.12, 0.92], [0.22, -0.04, 0.85], [0.46, 0.16, 0.62]] },
    { x: 0.58, y: 0.22, rx: 0.25, ry: 0.11, speed: 0.009, layer: 'mid', puffs: [[-0.45, 0.12, 0.7], [-0.08, -0.18, 1.0], [0.26, -0.06, 0.82], [0.48, 0.14, 0.64]] },
    { x: 0.92, y: 0.29, rx: 0.21, ry: 0.095, speed: 0.012, layer: 'mid', puffs: [[-0.38, 0.1, 0.72], [0.0, -0.14, 0.96], [0.36, 0.12, 0.68]] },
    { x: 0.08, y: 0.44, rx: 0.26, ry: 0.085, speed: 0.017, layer: 'low', puffs: [[-0.36, 0.08, 0.75], [0.02, -0.08, 0.95], [0.38, 0.06, 0.7]] },
    { x: 0.46, y: 0.48, rx: 0.24, ry: 0.08, speed: 0.019, layer: 'low', puffs: [[-0.32, 0.06, 0.7], [0.05, -0.06, 0.9], [0.36, 0.08, 0.68]] },
    { x: 0.80, y: 0.41, rx: 0.27, ry: 0.09, speed: 0.015, layer: 'low', puffs: [[-0.35, 0.08, 0.72], [0, -0.1, 0.98], [0.35, 0.05, 0.7]] },
  ];

  function getLightningState(t, isPaused) {
    if (isPaused) {
      return { flash: 0.22, boltAlpha: 0.42, seed: 1 };
    }
    const cycle = 5.4;
    const idx = Math.floor(t / cycle);
    const local = t - idx * cycle;
    const p1 = local > 0.35 && local < 0.85 ? Math.exp(-Math.pow((local - 0.43) / 0.075, 2)) : 0;
    const p2 = local > 0.92 && local < 1.55 ? 0.62 * Math.exp(-Math.pow((local - 1.00) / 0.12, 2)) : 0;
    const flash = clamp(p1 + p2, 0, 1);
    return { flash, boltAlpha: flash, seed: idx };
  }

  function drawCloudPuff(ctx, cx, cy, rx, ry, topCol, botCol, alpha) {
    const g = ctx.createRadialGradient(cx, cy - ry * 0.28, rx * 0.08, cx, cy + ry * 0.1, rx);
    g.addColorStop(0, `rgba(${topCol[0]}, ${topCol[1]}, ${topCol[2]}, ${alpha})`);
    g.addColorStop(0.55, `rgba(${botCol[0]}, ${botCol[1]}, ${botCol[2]}, ${(alpha * 0.58).toFixed(3)})`);
    g.addColorStop(1, `rgba(${botCol[0]}, ${botCol[1]}, ${botCol[2]}, 0)`);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  function drawStormSky(ctx, w, h, t, light) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    const boost = light.flash * 26;
    sky.addColorStop(0, `rgb(${Math.round(5 + boost * 0.45)}, ${Math.round(9 + boost * 0.65)}, ${Math.round(20 + boost * 1.15)})`);
    sky.addColorStop(0.55, `rgb(${Math.round(10 + boost * 0.55)}, ${Math.round(18 + boost * 0.8)}, ${Math.round(38 + boost * 1.3)})`);
    sky.addColorStop(1, `rgb(${Math.round(14 + boost * 0.4)}, ${Math.round(24 + boost * 0.6)}, ${Math.round(46 + boost * 0.95)})`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const boltX = ((light.seed * 0.37) % 0.6 + 0.2) * w;

    if (light.flash > 0.02) {
      const by = h * 0.24;
      const bloom = ctx.createRadialGradient(boltX, by, 0, boltX, by, w * 0.58);
      bloom.addColorStop(0, `rgba(175, 210, 255, ${(0.34 * light.flash).toFixed(3)})`);
      bloom.addColorStop(0.45, `rgba(90, 138, 220, ${(0.16 * light.flash).toFixed(3)})`);
      bloom.addColorStop(1, 'rgba(10, 18, 38, 0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, w, h);
    }

    for (const c of STORM_CLOUDS) {
      if (c.layer !== 'high') continue;
      const xNorm = ((c.x + t * c.speed) % 1.48) - 0.24;
      const baseCx = xNorm * w;
      const baseCy = c.y * h;
      const lit = light.flash * 38;
      const topCol = [Math.round(28 + lit * 0.7), Math.round(44 + lit * 0.9), Math.round(76 + lit * 1.25)];
      const botCol = [Math.round(12 + lit * 0.4), Math.round(20 + lit * 0.5), Math.round(38 + lit * 0.8)];
      for (const [ox, oy, sc] of c.puffs) {
        drawCloudPuff(ctx, baseCx + ox * c.rx * w, baseCy + oy * c.ry * h, c.rx * w * sc, c.ry * h * sc, topCol, botCol, 0.55);
      }
    }

    if (light.boltAlpha > 0.03) {
      let cx = boltX;
      let cy = h * 0.03;
      const mainPts = [[cx, cy]];
      const branches = [];
      const steps = 9;
      for (let i = 1; i <= steps; i++) {
        const pseudo = Math.sin(light.seed * 12.9898 + i * 78.233) * 43758.5453;
        const frac = pseudo - Math.floor(pseudo);
        cx += (frac - 0.5) * w * 0.085;
        cy += (h * 0.58) / steps;
        mainPts.push([cx, cy]);
        if (i === 3 || i === 6) {
          const dir = frac > 0.5 ? 1 : -1;
          branches.push([
            [cx, cy],
            [cx + dir * w * 0.045, cy + h * 0.08],
            [cx + dir * w * 0.075, cy + h * 0.16],
          ]);
        }
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const strokeBolt = (pts, width, color) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      };

      strokeBolt(mainPts, 4.2, `rgba(110, 168, 255, ${(0.38 * light.boltAlpha).toFixed(3)})`);
      strokeBolt(mainPts, 1.6, `rgba(235, 244, 255, ${(0.92 * light.boltAlpha).toFixed(3)})`);
      for (const br of branches) {
        strokeBolt(br, 2.4, `rgba(110, 168, 255, ${(0.25 * light.boltAlpha).toFixed(3)})`);
        strokeBolt(br, 0.9, `rgba(225, 238, 255, ${(0.72 * light.boltAlpha).toFixed(3)})`);
      }
      ctx.restore();
    }

    for (const c of STORM_CLOUDS) {
      if (c.layer === 'high') continue;
      const xNorm = ((c.x + t * c.speed) % 1.48) - 0.24;
      const baseCx = xNorm * w;
      const baseCy = c.y * h;
      const prox = light.flash * Math.exp(-Math.pow((baseCx - boltX) / (w * 0.36), 2));
      const isLow = c.layer === 'low';
      const lit = (light.flash * 0.4 + prox * 0.9) * (isLow ? 34 : 52);
      const topCol = [
        Math.round((isLow ? 20 : 32) + lit * 0.72),
        Math.round((isLow ? 31 : 48) + lit * 0.88),
        Math.round((isLow ? 54 : 80) + lit * 1.28),
      ];
      const botCol = [
        Math.round((isLow ? 8 : 13) + lit * 0.32),
        Math.round((isLow ? 13 : 21) + lit * 0.42),
        Math.round((isLow ? 26 : 40) + lit * 0.68),
      ];
      const alpha = isLow ? 0.62 : 0.74;
      for (const [ox, oy, sc] of c.puffs) {
        drawCloudPuff(ctx, baseCx + ox * c.rx * w, baseCy + oy * c.ry * h, c.rx * w * sc, c.ry * h * sc, topCol, botCol, alpha);
      }
    }
  }

  const canvas = document.getElementById('b2-canvas');
  const stage = canvas.parentElement;
  const keyDir = unit3([0.45, 0.85, 0.55]);
  const fillDir = unit3([-0.55, -0.45, -0.55]);

  function render(simTime, orbitOffset) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const light = getLightningState(simTime, paused);
    drawStormSky(ctx, w, h, simTime, light);

    const alphaDeg = 7.5 + 1.0 * Math.sin(simTime * 0.55);
    const alphaRad = (alphaDeg * Math.PI) / 180;
    const theta = SWISS.theta + 0.14 * Math.sin(simTime * 0.34) + orbitOffset.dTheta;
    const phi = SWISS.phi + 0.03 * Math.cos(simTime * 0.27) + orbitOffset.dPhi;

    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const eye = [
      SWISS.radius * sinP * cosT,
      SWISS.radius * cosP,
      SWISS.radius * sinP * sinT,
    ];
    const camUp = [-cosP * cosT, sinP, -cosP * sinT];
    const vp = m4Mul(
      m4Perspective((SWISS.fovDeg * Math.PI) / 180, w / Math.max(1, h), 0.02, 10),
      m4LookAt(eye, [0, 0, 0], camUp)
    );

    const proj = (pt) => {
      const x = pt[0], y = pt[1], z = pt[2];
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cw <= 0.005) return null;
      return [(cx / cw * 0.5 + 0.5) * w, (0.5 - cy / cw * 0.5) * h, cz / cw];
    };

    const strokeScale = clamp(rect.width / 400, 0.72, 1.15);
    ctx.lineCap = 'round';

    const prims = [];

    for (const f of B2_MESH.faces) {
      const pp = f.pts.map((pt) => proj(pitchBodyToWindGL(pt, alphaRad)));
      if (pp.some((p) => !p)) continue;
      const zAvg = (pp[0][2] + pp[1][2] + pp[2][2] + pp[3][2]) * 0.25;
      const nn = pitchBodyToWindGL(f.n, alphaRad);
      const d1 = Math.max(0, dot3(nn, keyDir));
      const d2 = Math.max(0, dot3(nn, fillDir));
      const hm = 0.5 + 0.5 * nn[1];
      const ls = f.layerShade;
      const base = f.role === 'nose_fold'
        ? [218 * ls, 214 * ls, 205 * ls]
        : [(244 - 22 * f.load) * ls, (242 - 22 * f.load) * ls, (236 - 24 * f.load) * ls];
      const shade = 0.46 + 0.18 * hm + 0.40 * d1 + 0.16 * d2 + light.flash * 0.22;

      prims.push({
        kind: 'f',
        z: zAvg,
        pts: pp,
        fill: rgbaStr([base[0] * shade, base[1] * shade, (base[2] + light.flash * 22) * shade], 1.0),
      });
    }

    for (const [a, b] of B2_MESH.creases) {
      const p0 = proj(pitchBodyToWindGL(a, alphaRad));
      const p1 = proj(pitchBodyToWindGL(b, alphaRad));
      if (!p0 || !p1) continue;
      prims.push({
        kind: 'l',
        z: 0.5 * (p0[2] + p1[2]) - 0.0005,
        p0,
        p1,
        w: 0.95 * strokeScale * dpr,
        col: rgbaStr(SWISS.crease, SWISS.creaseAlpha),
      });
    }

    const fadeAtPoint = (pt) => {
      const dist = Math.hypot(pt[0], pt[1], pt[2]);
      const t = clamp((dist - 0.11) / 0.40, 0, 1);
      return (1 - t) * (1 - t);
    };

    const streams = buildStreamlines(alphaRad);
    const flowRate = 0.10;
    for (const st of streams) {
      const baseAlpha = st.isTip ? SWISS.flowAlphaTip : (st.zBase > 0 ? SWISS.flowAlphaUpper : SWISS.flowAlphaLower);
      const pProj = st.pts.map(proj);
      for (let i = 0; i < pProj.length - 1; i++) {
        const p0 = pProj[i];
        const p1 = pProj[i + 1];
        if (!p0 || !p1) continue;
        const mid3 = [
          0.5 * (st.pts[i][0] + st.pts[i + 1][0]),
          0.5 * (st.pts[i][1] + st.pts[i + 1][1]),
          0.5 * (st.pts[i][2] + st.pts[i + 1][2]),
        ];
        const segAlpha = baseAlpha * fadeAtPoint(mid3);
        if (segAlpha < 0.015) continue;
        const vT = clamp((st.vNorms[i] - 0.85) / 0.45, 0, 1);
        const col = lerpColor(SWISS.flowSlow, SWISS.flowFast, vT);
        prims.push({
          kind: 'l',
          z: 0.5 * (p0[2] + p1[2]),
          p0,
          p1,
          w: (st.isTip ? 1.15 : (st.zBase > 0 ? 1.05 : 0.85)) * strokeScale * dpr,
          col: rgbaStr(col, segAlpha),
        });
      }

      const nPts = st.pts.length;
      for (let pulse = 0; pulse < 4; pulse++) {
        const ph = (simTime * flowRate + st.ci * 0.13 + (st.zBase > 0 ? 0 : 0.37) + pulse * 0.25) % 1;
        const fIdx = ph * (nPts - 3);
        const i0 = Math.floor(fIdx);
        const frac = fIdx - i0;
        const pA = st.pts[i0], pB = st.pts[i0 + 1], pC = st.pts[i0 + 2];
        const head3 = [
          pB[0] + (pC[0] - pB[0]) * frac,
          pB[1] + (pC[1] - pB[1]) * frac,
          pB[2] + (pC[2] - pB[2]) * frac,
        ];
        const tail3 = [
          pA[0] + (pB[0] - pA[0]) * frac,
          pA[1] + (pB[1] - pA[1]) * frac,
          pA[2] + (pB[2] - pA[2]) * frac,
        ];
        const dartAlpha = (st.isTip ? 0.80 : (st.zBase > 0 ? 0.78 : 0.44)) * fadeAtPoint(head3);
        if (dartAlpha < 0.02) continue;
        const dir = sub3(head3, tail3);
        const dLen = Math.max(1e-5, norm3(dir));
        const back3 = sub3(head3, sc3(dir, Math.max(dLen * 1.15, 0.0115) / dLen));
        const phd = proj(head3);
        const pbk = proj(back3);
        if (!phd || !pbk) continue;
        const sx = phd[0] - pbk[0];
        const sy = phd[1] - pbk[1];
        const sLen = Math.hypot(sx, sy);
        if (sLen < 0.8) continue;
        const halfW = 1.95 * strokeScale * dpr;
        const nx = (-sy / sLen) * halfW;
        const ny = (sx / sLen) * halfW;
        prims.push({
          kind: 'd',
          z: 0.5 * (phd[2] + pbk[2]) - 0.0002,
          head: phd,
          l: [pbk[0] + nx, pbk[1] + ny],
          r: [pbk[0] - nx, pbk[1] - ny],
          col: rgbaStr(SWISS.dartColor, dartAlpha),
        });
      }
    }

    prims.sort((a, b) => b.z - a.z);

    for (const p of prims) {
      if (p.kind === 'f') {
        ctx.beginPath();
        ctx.moveTo(p.pts[0][0], p.pts[0][1]);
        ctx.lineTo(p.pts[1][0], p.pts[1][1]);
        ctx.lineTo(p.pts[2][0], p.pts[2][1]);
        ctx.lineTo(p.pts[3][0], p.pts[3][1]);
        ctx.closePath();
        ctx.fillStyle = p.fill;
        ctx.fill();
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = p.fill;
        ctx.stroke();
      } else if (p.kind === 'l') {
        ctx.beginPath();
        ctx.moveTo(p.p0[0], p.p0[1]);
        ctx.lineTo(p.p1[0], p.p1[1]);
        ctx.lineWidth = p.w;
        ctx.strokeStyle = p.col;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p.head[0], p.head[1]);
        ctx.lineTo(p.l[0], p.l[1]);
        ctx.lineTo(p.r[0], p.r[1]);
        ctx.closePath();
        ctx.fillStyle = p.col;
        ctx.fill();
      }
    }
  }

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const paused = prefersReduced;
  let simTime = 1.6;
  let lastMs = 0;
  let orbitOffset = { dTheta: 0, dPhi: 0 };
  let dragging = false;
  let pointerTravel = 0;
  let lx = 0, ly = 0;

  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    pointerTravel = 0;
    lx = e.clientX;
    ly = e.clientY;
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lx;
    const dy = e.clientY - ly;
    pointerTravel += Math.hypot(dx, dy);
    orbitOffset.dTheta += dx * 0.008;
    orbitOffset.dPhi -= dy * 0.006;
    lx = e.clientX;
    ly = e.clientY;
    if (paused) render(simTime, orbitOffset);
  });
  const stopDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    if (e.type === 'pointerup' && pointerTravel < 5) {
      const studioLink = document.getElementById('paper-studio-link');
      if (studioLink) studioLink.click();
    }
  };
  stage.addEventListener('pointerup', stopDrag);
  stage.addEventListener('pointercancel', stopDrag);

  const ro = new ResizeObserver(() => render(simTime, orbitOffset));
  ro.observe(stage);

  render(simTime, orbitOffset);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = lastMs ? clamp((now - lastMs) / 1000, 0.004, 0.05) : 0.016;
    lastMs = now;
    if (!paused) {
      simTime += dt;
      render(simTime, orbitOffset);
    }
  }
  requestAnimationFrame(frame);
})();
