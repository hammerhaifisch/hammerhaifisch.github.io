(() => {
  'use strict';

  const canvas = document.getElementById('isomap-canvas');
  const stage = canvas?.parentElement;
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const ASPECT = 1.6;
  const FIELD_W = 220;
  const FIELD_H = 138;
  const HORIZON_MIN = 60;
  const CONTOUR_STEP_MIN = 15;
  const OFFROAD_MIN_PER_UNIT = 178;
  const HIGHWAY_RATE = 44;
  const ARTERIAL_RATE = 74;

  const HEATMAP_RAMP = [
    [0.00, 56, 209, 199],
    [0.28, 115, 224, 194],
    [0.54, 247, 207, 120],
    [0.78, 242, 147, 114],
    [1.00, 229, 110, 120],
  ];

  const LABEL_RAMP = [
    [0.00, 29, 78, 216],
    [0.50, 67, 56, 202],
    [1.00, 134, 25, 143],
  ];

  // Stylized coastal road network in normalized [0..1, 0..1] card coordinates.
  const NODES = [
    [0.51, 0.50], // 0 central hub
    [0.53, 0.25], // 1 north highway
    [0.57, 0.03], // 2 far north
    [0.74, 0.36], // 3 east-northeast pass
    [0.97, 0.28], // 4 far east valley
    [0.68, 0.68], // 5 southeast corridor
    [0.90, 0.89], // 6 far southeast
    [0.45, 0.77], // 7 south highway
    [0.39, 0.98], // 8 far south
    [0.34, 0.45], // 9 west bay crossing
    [0.24, 0.31], // 10 northwest cape
    [0.42, 0.16], // 11 north ridge link
    [0.77, 0.56], // 12 east connector
    [0.33, 0.66], // 13 southwest shoreline
    [0.61, 0.43], // 14 inner east arterial
  ];

  // [nodeA, nodeB, costPerUnit, quadraticBend]
  const EDGES = [
    [0, 1, HIGHWAY_RATE, -0.045],
    [1, 2, HIGHWAY_RATE, 0.035],
    [0, 14, HIGHWAY_RATE, -0.03],
    [14, 3, HIGHWAY_RATE, 0.04],
    [3, 4, ARTERIAL_RATE, -0.05],
    [0, 5, HIGHWAY_RATE, 0.04],
    [5, 6, HIGHWAY_RATE, -0.035],
    [0, 7, HIGHWAY_RATE, 0.04],
    [7, 8, HIGHWAY_RATE, -0.03],
    [0, 9, ARTERIAL_RATE, 0.035],
    [9, 10, ARTERIAL_RATE, -0.03],
    [1, 11, ARTERIAL_RATE, -0.025],
    [11, 10, ARTERIAL_RATE, -0.025],
    [14, 12, ARTERIAL_RATE, 0.03],
    [12, 5, ARTERIAL_RATE, -0.025],
    [9, 13, ARTERIAL_RATE, 0.03],
    [13, 7, ARTERIAL_RATE, -0.025],
    [3, 12, ARTERIAL_RATE, 0.03],
  ];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function sampleRamp(stops, t) {
    const c = clamp(t, 0, 1);
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (c >= a[0] && c <= b[0]) {
        const f = (c - a[0]) / (b[0] - a[0]);
        return [
          Math.round(a[1] + (b[1] - a[1]) * f),
          Math.round(a[2] + (b[2] - a[2]) * f),
          Math.round(a[3] + (b[3] - a[3]) * f),
        ];
      }
    }
    const last = stops[stops.length - 1];
    return [last[1], last[2], last[3]];
  }

  function buildCurvedEdgePoints(aIdx, bIdx, bend, steps = 10) {
    const ax = NODES[aIdx][0];
    const ay = NODES[aIdx][1];
    const bx = NODES[bIdx][0];
    const by = NODES[bIdx][1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.max(1e-6, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const cx = 0.5 * (ax + bx) + nx * bend;
    const cy = 0.5 * (ay + by) + ny * bend;

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      pts.push([
        mt * mt * ax + 2 * mt * t * cx + t * t * bx,
        mt * mt * ay + 2 * mt * t * cy + t * t * by,
      ]);
    }
    return pts;
  }

  const CURVED_EDGES = EDGES.map(([a, b, rate, bend]) => {
    const pts = buildCurvedEdgePoints(a, b, bend, 10);
    let length = 0;
    const cumLen = [0];
    for (let i = 1; i < pts.length; i++) {
      length += Math.hypot((pts[i][0] - pts[i - 1][0]) * ASPECT, pts[i][1] - pts[i - 1][1]);
      cumLen.push(length);
    }
    return { a, b, rate, pts, cumLen, cost: length * rate };
  });

  const ADJ = NODES.map(() => []);
  for (const edge of CURVED_EDGES) {
    ADJ[edge.a].push([edge.b, edge.cost]);
    ADJ[edge.b].push([edge.a, edge.cost]);
  }

  // Organic coastal sound along the western side using layered harmonic displacement.
  function shorelineX(y) {
    return (
      0.205 +
      0.055 * Math.sin(y * 5.2 + 0.6) +
      0.028 * Math.sin(y * 12.1 - 1.1) +
      0.015 * Math.sin(y * 23.7 + 0.4) +
      0.008 * Math.cos(y * 41.3 - 0.8) +
      Math.max(0, y - 0.66) * 0.24
    );
  }

  function waterSignedDist(x, y) {
    // Positive = land, negative = open sound or small coastal inlet.
    const soundDist = x - shorelineX(y);
    const inletCenterX = 0.56 + 0.04 * Math.sin(y * 9.0);
    const inletCenterY = 0.50 + 0.03 * Math.cos(x * 11.0);
    const lakeW = (x - inletCenterX) / 0.048;
    const lakeH = (y - inletCenterY) / 0.145;
    const lakeWarp =
      0.16 * Math.sin(y * 26.0 + 0.5) +
      0.09 * Math.cos(x * 38.0 - 0.4);
    const innerLake = Math.hypot(lakeW, lakeH) - (0.72 + lakeWarp);
    // Only carve narrow lake channel slightly east of the hub to echo Lake Washington.
    const lakeSigned = Math.min(0.4, innerLake * 0.05);
    return soundDist < 0 ? soundDist : Math.min(soundDist, lakeSigned > 0 ? soundDist : lakeSigned);
  }

  function terrainElevation(x, y) {
    const ridge1 = Math.max(0, x - 0.60) * 1.65;
    const hillA = 0.38 * Math.sin(x * 6.8 + 0.4) * Math.cos(y * 5.4 - 0.6);
    const hillB = 0.22 * Math.sin((x * 1.2 + y) * 11.8 + 0.9);
    const hillC = 0.10 * Math.cos((x * 2.1 - y * 1.7) * 17.5);
    const foothill = 0.24 * Math.exp(-((x - 0.84) ** 2 / 0.06 + (y - 0.22) ** 2 / 0.08));
    return ridge1 + hillA + hillB + hillC + foothill;
  }

  function buildBaseCanvas(w, h) {
    const base = document.createElement('canvas');
    base.width = w;
    base.height = h;
    const bctx = base.getContext('2d');
    const img = bctx.createImageData(w, h);
    const data = img.data;
    const epsX = 1 / w;
    const epsY = 1 / h;

    for (let py = 0; py < h; py++) {
      const y = py / (h - 1);
      for (let px = 0; px < w; px++) {
        const x = px / (w - 1);
        const wDist = waterSignedDist(x, y);
        const p = (py * w + px) * 4;

        if (wDist < 0) {
          const depth = clamp(-wDist * 8.0, 0, 1);
          const nearShore = 1 - clamp(-wDist / 0.009, 0, 1);
          data[p] = Math.round(212 - depth * 12 - nearShore * 22);
          data[p + 1] = Math.round(226 - depth * 10 - nearShore * 14);
          data[p + 2] = Math.round(237 - depth * 7 - nearShore * 6);
          data[p + 3] = 255;
        } else {
          const elev = terrainElevation(x, y);
          const gx = (terrainElevation(x + epsX, y) - terrainElevation(x - epsX, y)) / (2 * epsX);
          const gy = (terrainElevation(x, y + epsY) - terrainElevation(x, y - epsY)) / (2 * epsY);
          // NW-to-SE directional relief hillshade.
          const shade = clamp((gx * 0.7 + gy * 0.7) * 3.8, -12, 12);
          const contourFrac = Math.abs((((elev * 4.2) % 1) + 1) % 1 - 0.5);
          const contourDip = contourFrac < 0.032 ? 6.5 : 0;
          const coastLine = wDist < 0.0045 ? 16 : 0;

          data[p] = Math.round(clamp(238 - shade - contourDip - coastLine, 198, 248));
          data[p + 1] = Math.round(clamp(239 - shade - contourDip - coastLine * 0.75, 204, 249));
          data[p + 2] = Math.round(clamp(236 - shade * 0.85 - contourDip - coastLine * 0.35, 206, 247));
          data[p + 3] = 255;
        }
      }
    }
    bctx.putImageData(img, 0, 0);
    return base;
  }

  function solveNodeTimes(originX, originY) {
    const n = NODES.length;
    const dist = new Float64Array(n);
    const visited = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const dx = (NODES[i][0] - originX) * ASPECT;
      const dy = NODES[i][1] - originY;
      dist[i] = Math.hypot(dx, dy) * OFFROAD_MIN_PER_UNIT * 0.58;
    }

    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!visited[i] && dist[i] < best) {
          best = dist[i];
          u = i;
        }
      }
      if (u === -1) break;
      visited[u] = 1;
      for (const [v, cost] of ADJ[u]) {
        const cand = best + cost;
        if (cand < dist[v]) dist[v] = cand;
      }
    }
    return dist;
  }

  function buildHeatmapField(originX, originY) {
    const nodeTimes = solveNodeTimes(originX, originY);
    const segs = [];
    for (const edge of CURVED_EDGES) {
      const tA = nodeTimes[edge.a];
      const tB = nodeTimes[edge.b];
      const total = Math.max(1e-6, edge.cumLen[edge.cumLen.length - 1]);
      for (let i = 0; i < edge.pts.length - 1; i++) {
        const p0 = edge.pts[i];
        const p1 = edge.pts[i + 1];
        segs.push({
          ax: p0[0] * ASPECT,
          ay: p0[1],
          ta: tA + (edge.cumLen[i] / total) * (tB - tA),
          bx: p1[0] * ASPECT,
          by: p1[1],
          tb: tA + (edge.cumLen[i + 1] / total) * (tB - tA),
        });
      }
    }

    const field = new Float32Array(FIELD_W * FIELD_H);
    const ox = originX * ASPECT;
    const oy = originY;

    for (let py = 0; py < FIELD_H; py++) {
      const y = py / (FIELD_H - 1);
      for (let px = 0; px < FIELD_W; px++) {
        const rawX = px / (FIELD_W - 1);
        const wDist = waterSignedDist(rawX, y);
        const x = rawX * ASPECT;
        let bestT = Math.hypot(x - ox, y - oy) * OFFROAD_MIN_PER_UNIT;

        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const vx = s.bx - s.ax;
          const vy = s.by - s.ay;
          const lenSq = vx * vx + vy * vy;
          const proj = lenSq > 1e-8 ? clamp(((x - s.ax) * vx + (y - s.ay) * vy) / lenSq, 0, 1) : 0;
          const dx = x - (s.ax + proj * vx);
          const dy = y - (s.ay + proj * vy);
          const roadT = s.ta + proj * (s.tb - s.ta);
          const cand = roadT + Math.hypot(dx, dy) * OFFROAD_MIN_PER_UNIT;
          if (cand < bestT) bestT = cand;
        }

        if (wDist < -0.008) bestT = Math.max(bestT + 28, HORIZON_MIN * 1.25);
        field[py * FIELD_W + px] = bestT;
      }
    }

    const off = document.createElement('canvas');
    off.width = FIELD_W;
    off.height = FIELD_H;
    const octx = off.getContext('2d');
    const img = octx.createImageData(FIELD_W, FIELD_H);
    const data = img.data;
    const maxShow = HORIZON_MIN * 1.04;

    for (let py = 0; py < FIELD_H; py++) {
      for (let px = 0; px < FIELD_W; px++) {
        const idx = py * FIELD_W + px;
        const mins = field[idx];
        if (mins > maxShow) continue;

        const ratio = mins / HORIZON_MIN;
        let [r, g, b] = sampleRamp(HEATMAP_RAMP, ratio);
        const outerFade = 1.0 - smoothstep(0.76, 1.04, ratio);
        let alpha = 0.65 * outerFade;

        if (outerFade > 0.35 && mins > CONTOUR_STEP_MIN * 0.5 && mins <= HORIZON_MIN) {
          const band = Math.floor(mins / CONTOUR_STEP_MIN);
          const rM = px < FIELD_W - 1 ? field[idx + 1] : mins;
          const dM = py < FIELD_H - 1 ? field[idx + FIELD_W] : mins;
          if (Math.floor(rM / CONTOUR_STEP_MIN) !== band || Math.floor(dM / CONTOUR_STEP_MIN) !== band) {
            r = Math.round(r * 0.45 + 255 * 0.55);
            g = Math.round(g * 0.45 + 255 * 0.55);
            b = Math.round(b * 0.45 + 255 * 0.55);
            alpha = Math.min(0.88, alpha + 0.16);
          }
        }

        const p = idx * 4;
        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = Math.round(clamp(alpha, 0, 1) * 255);
      }
    }
    octx.putImageData(img, 0, 0);

    const labels = [];
    for (const mark of [15, 30, 45]) {
      let placed = 0;
      for (let i = 0; i < segs.length && placed < 2; i++) {
        const s = segs[i];
        const lo = Math.min(s.ta, s.tb);
        const hi = Math.max(s.ta, s.tb);
        if (mark < lo || mark > hi || hi - lo < 0.1) continue;
        const frac = (mark - s.ta) / (s.tb - s.ta);
        const lx = (s.ax + frac * (s.bx - s.ax)) / ASPECT;
        const ly = s.ay + frac * (s.by - s.ay);
        if (lx < 0.25 || lx > 0.90 || ly < 0.12 || ly > 0.88) continue;
        if (waterSignedDist(lx, ly) < 0.01) continue;
        if (labels.some((l) => Math.hypot(l.x - lx, l.y - ly) < 0.16)) continue;
        labels.push({ x: lx, y: ly, text: `${mark}m`, norm: mark / HORIZON_MIN });
        placed++;
      }
    }

    return { heatmap: off, labels };
  }

  const baseCanvas = buildBaseCanvas(FIELD_W * 2, FIELD_H * 2);
  let origin = { x: 0.49, y: 0.50 };
  let cachedField = buildHeatmapField(origin.x, origin.y);
  let pulsePhase = 0;
  let lastMs = 0;

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  function render() {
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(baseCanvas, 0, 0, w, h);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const edge of CURVED_EDGES) {
      ctx.beginPath();
      ctx.moveTo(edge.pts[0][0] * w, edge.pts[0][1] * h);
      for (let i = 1; i < edge.pts.length; i++) {
        ctx.lineTo(edge.pts[i][0] * w, edge.pts[i][1] * h);
      }
      ctx.lineWidth = edge.rate === HIGHWAY_RATE ? 2.4 : 1.4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.stroke();
    }

    ctx.save();
    if ('filter' in ctx) ctx.filter = 'blur(1.2px)';
    ctx.drawImage(cachedField.heatmap, 0, 0, w, h);
    ctx.restore();

    for (const edge of CURVED_EDGES) {
      ctx.beginPath();
      ctx.moveTo(edge.pts[0][0] * w, edge.pts[0][1] * h);
      for (let i = 1; i < edge.pts.length; i++) {
        ctx.lineTo(edge.pts[i][0] * w, edge.pts[i][1] * h);
      }
      ctx.lineWidth = edge.rate === HIGHWAY_RATE ? 0.95 : 0.6;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.stroke();
    }

    ctx.font = '700 10.5px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lbl of cachedField.labels) {
      const [lr, lg, lb] = sampleRamp(LABEL_RAMP, lbl.norm);
      const lx = lbl.x * w;
      const ly = lbl.y * h;
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeText(lbl.text, lx, ly);
      ctx.fillStyle = `rgb(${lr},${lg},${lb})`;
      ctx.fillText(lbl.text, lx, ly);
    }

    const ox = origin.x * w;
    const oy = origin.y * h;
    if (!prefersReduced) {
      const ringR = 8 + pulsePhase * 18;
      ctx.beginPath();
      ctx.arc(ox, oy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(13, 148, 136, ${((1 - pulsePhase) * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(ox, oy, 6.2, 0, Math.PI * 2);
    ctx.fillStyle = '#14b8a6';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  let dragging = false;
  let pointerTravel = 0;
  let startX = 0;
  let startY = 0;

  function moveOriginFromPointer(e) {
    const rect = stage.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / rect.width, 0.24, 0.92);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0.12, 0.88);
    if (waterSignedDist(nx, ny) < 0.01) return;
    origin = { x: nx, y: ny };
    cachedField = buildHeatmapField(origin.x, origin.y);
    if (prefersReduced) render();
  }

  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    pointerTravel = 0;
    startX = e.clientX;
    startY = e.clientY;
    stage.setPointerCapture(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    pointerTravel = Math.max(pointerTravel, Math.hypot(e.clientX - startX, e.clientY - startY));
    if (pointerTravel >= 5) moveOriginFromPointer(e);
  });

  const stopDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    if (e.type === 'pointerup' && pointerTravel < 5) {
      const link = document.getElementById('isomap-link');
      if (link) link.click();
    }
  };
  stage.addEventListener('pointerup', stopDrag);
  stage.addEventListener('pointercancel', stopDrag);

  const ro = new ResizeObserver(() => render());
  ro.observe(stage);

  render();
  if (!prefersReduced) {
    const frame = (now) => {
      const dt = lastMs ? clamp((now - lastMs) / 1000, 0.004, 0.05) : 0.016;
      lastMs = now;
      pulsePhase = (pulsePhase + dt * 0.42) % 1;
      render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
})();
