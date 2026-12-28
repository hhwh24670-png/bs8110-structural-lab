/**
 * Crisp responsive SVG Diagram Renderers (100% free, zero chart libraries):
 *  - Bending Moment Diagram (BMD, kN·m) with 1.4Gk+1.6Qk and 1.0Gk reference
 *  - Shear Force Diagram (SFD, kN) with critical shear zones highlighted
 *  - 2D RC Beam Cross-Section (mm) showing cover, links, tension/comp bars, d, d'
 */

export function renderBmdSvg(result) {
  const W = 460;
  const H = 190;
  const padL = 48;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { points, M_sag_max, M_hog_max } = result.analysis;
  const L = result.input.span;

  const maxAbs = Math.max(
    1,
    ...points.map((p) => Math.abs(p.M))
  );
  // Structural convention: plot sagging moment downward or upward?
  // Let's plot classic engineering convention: Hogging (-) UP, Sagging (+) DOWN (clearly labeled!).
  const yScale = (m) => padT + plotH * 0.5 + (m / (maxAbs * 1.18)) * (plotH * 0.45);
  const yZero = yScale(0);
  const xScale = (x) => padL + (x / L) * plotW;

  const poly = points.map((p) => `${xScale(p.x).toFixed(1)},${yScale(p.M).toFixed(1)}`).join(' ');
  const fillPath = `M ${xScale(0).toFixed(1)},${yZero.toFixed(1)} ` +
    points.map((p) => `L ${xScale(p.x).toFixed(1)},${yScale(p.M).toFixed(1)}`).join(' ') +
    ` L ${xScale(L).toFixed(1)},${yZero.toFixed(1)} Z`;

  const minCurve = points.map((p) => `${xScale(p.x).toFixed(1)},${yScale(p.Mmin).toFixed(1)}`).join(' ');

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Bending Moment Diagram">
    <defs>
      <linearGradient id="bmdGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f97316" stop-opacity="0.38"/>
        <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.45"/>
      </linearGradient>
    </defs>
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="rgba(15,23,42,0.55)" stroke="rgba(148,163,184,0.18)"/>
    <line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${padL + plotW}" y2="${yZero.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3"/>
    <path d="${fillPath}" fill="url(#bmdGrad)"/>
    <polyline points="${minCurve}" fill="none" stroke="rgba(148,163,184,0.55)" stroke-width="1.3" stroke-dasharray="4 3"/>
    <polyline points="${poly}" fill="none" stroke="#38bdf8" stroke-width="2.6" stroke-linejoin="round"/>
    <text x="${padL + 8}" y="${padT + 14}" fill="#fb923c" font-size="10" font-weight="600" text-anchor="start">− Hogging</text>
    <text x="${padL + 8}" y="${padT + plotH - 6}" fill="#38bdf8" font-size="10" font-weight="600" text-anchor="start">+ Sagging</text>
    <text x="${padL - 6}" y="${yZero + 4}" fill="#cbd5e1" font-size="10" text-anchor="end">0</text>
    ${M_sag_max > 0.1 ? `<text x="${xScale(result.analysis.x_M_sag).toFixed(1)}" y="${Math.min(H - 18, yScale(M_sag_max) + 14).toFixed(1)}" fill="#7dd3fc" font-size="11" font-weight="700" text-anchor="middle">+${M_sag_max.toFixed(1)} kN·m</text>` : ''}
    ${M_hog_max > 0.1 ? `<text x="${padL + 46}" y="${Math.max(15, yScale(-M_hog_max) - 5).toFixed(1)}" fill="#fdba74" font-size="11" font-weight="700" text-anchor="middle">−${M_hog_max.toFixed(1)} kN·m</text>` : ''}
    <text x="${padL}" y="${H - 8}" fill="#94a3b8" font-size="10" text-anchor="middle">0 m</text>
    <text x="${padL + plotW}" y="${H - 8}" fill="#94a3b8" font-size="10" text-anchor="end">${L.toFixed(1)} m</text>
    <text x="${padL + plotW / 2}" y="${H - 8}" fill="#64748b" font-size="9.5" text-anchor="middle">Solid: 1.4Gk+1.6Qk | Dashed: 1.0Gk</text>
  </svg>`;
}

export function renderSfdSvg(result) {
  const W = 460;
  const H = 190;
  const padL = 52;
  const padR = 26;
  const padT = 24;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { points, V_max } = result.analysis;
  const L = result.input.span;
  const maxAbs = Math.max(1, V_max);
  const yScale = (v) => padT + plotH * 0.5 - (v / (maxAbs * 1.25)) * (plotH * 0.45);
  const yZero = yScale(0);
  const xScale = (x) => padL + (x / L) * plotW;

  const fillPath = `M ${xScale(0).toFixed(1)},${yZero.toFixed(1)} ` +
    points.map((p) => `L ${xScale(p.x).toFixed(1)},${yScale(p.V).toFixed(1)}`).join(' ') +
    ` L ${xScale(L).toFixed(1)},${yZero.toFixed(1)} Z`;
  const poly = points.map((p) => `${xScale(p.x).toFixed(1)},${yScale(p.V).toFixed(1)}`).join(' ');

  // Threshold V_threshold = (vc + 0.4) * bv * d
  const vTh = result.shear.V_threshold_kN;
  const showTh = vTh > 0 && vTh < maxAbs * 1.2;

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Shear Force Diagram">
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="rgba(15,23,42,0.55)" stroke="rgba(148,163,184,0.18)"/>
    <line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${padL + plotW}" y2="${yZero.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2"/>
    ${showTh ? `
      <line x1="${padL}" y1="${yScale(vTh).toFixed(1)}" x2="${padL + plotW}" y2="${yScale(vTh).toFixed(1)}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${yScale(-vTh).toFixed(1)}" x2="${padL + plotW}" y2="${yScale(-vTh).toFixed(1)}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${padL + plotW - 6}" y="${(yScale(vTh) - 4).toFixed(1)}" fill="#fbbf24" font-size="9.5" text-anchor="end">vc+0.4</text>
    ` : ''}
    <path d="${fillPath}" fill="rgba(52,211,153,0.22)"/>
    <polyline points="${poly}" fill="none" stroke="${result.shear.pass ? '#34d399' : '#f97316'}" stroke-width="2.6"/>
    <text x="${padL + 8}" y="${Math.max(15, yScale(V_max) - 6).toFixed(1)}" fill="${result.shear.pass ? '#6ee7b7' : '#fdba74'}" font-size="11" font-weight="700" text-anchor="start">+${V_max.toFixed(1)} kN</text>
    ${result.input.supportType !== 'cantilever' ? `<text x="${padL + plotW - 6}" y="${Math.min(H - 18, yScale(-V_max) + 14).toFixed(1)}" fill="${result.shear.pass ? '#6ee7b7' : '#fdba74'}" font-size="11" font-weight="700" text-anchor="end">−${V_max.toFixed(1)} kN</text>` : ''}
    <text x="${padL - 6}" y="${yZero + 4}" fill="#cbd5e1" font-size="10" text-anchor="end">0</text>
    <text x="${padL}" y="${H - 8}" fill="#94a3b8" font-size="10" text-anchor="middle">0 m</text>
    <text x="${padL + plotW}" y="${H - 8}" fill="#94a3b8" font-size="10" text-anchor="end">${L.toFixed(1)} m</text>
  </svg>`;
}

export function renderCrossSectionSvg(result) {
  const W = 300;
  const H = 250;
  const inp = result.input;
  const maxDim = Math.max(inp.b, inp.h);
  const scale = 152 / maxDim;
  const bw = inp.b * scale;
  const bh = inp.h * scale;
  const x0 = (W - bw) / 2;
  const y0 = (H - bh) / 2 - 4;
  const cov = inp.cover * scale;
  const link = Math.max(2, inp.linkDia * scale);
  const isCant = inp.supportType === 'cantilever';

  const barsSvg = [];
  for (const layer of result.tensionLayout.layers) {
    const cy = isCant
      ? y0 + layer.yFromFace * scale
      : y0 + bh - layer.yFromFace * scale;
    const r = Math.max(3.5, (inp.tensionDia / 2) * scale);
    for (const xm of layer.xPositions) {
      const cx = x0 + bw / 2 + xm * scale;
      barsSvg.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#f59e0b" stroke="#fff7ed" stroke-width="0.9"/>`);
    }
  }
  for (const layer of result.compLayout.layers) {
    const cy = isCant
      ? y0 + bh - layer.yFromFace * scale
      : y0 + layer.yFromFace * scale;
    const r = Math.max(2.8, (inp.compDia / 2) * scale);
    for (const xm of layer.xPositions) {
      const cx = x0 + bw / 2 + xm * scale;
      barsSvg.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.9"/>`);
    }
  }

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg section-svg" dir="ltr" role="img" aria-label="Beam Cross Section">
    <!-- Concrete section -->
    <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="rgba(148,163,184,0.2)" stroke="#cbd5e1" stroke-width="1.8"/>
    <!-- Stirrup link -->
    <rect x="${(x0 + cov + link / 2).toFixed(1)}" y="${(y0 + cov + link / 2).toFixed(1)}" width="${Math.max(4, bw - 2 * cov - link).toFixed(1)}" height="${Math.max(4, bh - 2 * cov - link).toFixed(1)}" rx="5" fill="none" stroke="${result.shear.pass ? '#34d399' : '#f97316'}" stroke-width="${link.toFixed(1)}"/>
    ${barsSvg.join('')}
    <!-- Dimension annotations -->
    <text x="${W / 2}" y="${(y0 + bh + 18).toFixed(1)}" fill="#e2e8f0" font-size="11" font-weight="700" text-anchor="middle">b = ${inp.b} mm</text>
    <text x="${(x0 - 14).toFixed(1)}" y="${(y0 + bh / 2).toFixed(1)}" fill="#e2e8f0" font-size="11" font-weight="700" text-anchor="middle" transform="rotate(-90 ${(x0 - 14).toFixed(1)} ${(y0 + bh / 2).toFixed(1)})">h = ${inp.h} mm</text>
    <text x="${(x0 + bw + 12).toFixed(1)}" y="${(y0 + bh / 2 - 8).toFixed(1)}" fill="#fbbf24" font-size="10.5" font-weight="700" text-anchor="start">d = ${result.d.toFixed(0)} mm</text>
    <text x="${(x0 + bw + 12).toFixed(1)}" y="${(y0 + bh / 2 + 10).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="start">c = ${inp.cover} mm</text>
    <text x="${W / 2}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="middle">${inp.tensionCount}Ø${inp.tensionDia} ${isCant ? '(Top)' : '(Bot)'}  |  ${inp.compCount}Ø${inp.compDia} ${isCant ? '(Bot)' : '(Top)'}</text>
  </svg>`;
}

/**
 * Solid Slab Plan SVG (Table 3.12 / 3.13 / 3.14):
 * Shows lx x ly, continuous (solid cyan) vs discontinuous (dashed amber) edges,
 * corner torsion mats (lx/5) when applicable, and msx/msy design moments.
 */
export function renderSolidSlabPlanSvg(result) {
  const W = 460;
  const H = 224;
  const inp = result.input;
  const maxW = 300;
  const maxH = 148;
  const scale = Math.min(maxW / inp.lx, maxH / inp.ly);
  const pw = Math.max(132, inp.lx * scale);
  const ph = inp.ly * scale;
  const x0 = (W - pw) / 2;
  const y0 = (H - ph) / 2 - 4;
  const d = result.discEdges;

  const edgeLine = (x1, y1, x2, y2, isDisc) =>
    `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${isDisc ? '#f59e0b' : '#38bdf8'}" stroke-width="${isDisc ? '2.2' : '4'}" ${isDisc ? 'stroke-dasharray="6 4"' : ''}/>`;

  const matPx = Math.max(18, (result.torsionMatLengthM || inp.lx / 5) * scale);
  const cornerRects = [];
  if (result.needsTorsionCorners) {
    const color = inp.torsionProvided ? '#e879f9' : '#ef4444';
    const fill = inp.torsionProvided ? 'rgba(232,121,249,0.22)' : 'rgba(239,68,68,0.2)';
    const cMap = {
      TL: [x0, y0],
      TR: [x0 + pw - matPx, y0],
      BL: [x0, y0 + ph - matPx],
      BR: [x0 + pw - matPx, y0 + ph - matPx]
    };
    for (const c of result.corners) {
      if (c.dCount < 1) continue;
      const [cx, cy] = cMap[c.id];
      cornerRects.push(
        `<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${matPx.toFixed(1)}" height="${matPx.toFixed(1)}" fill="${fill}" stroke="${color}" stroke-width="1.3" stroke-dasharray="${inp.torsionProvided ? 'none' : '3 2'}"/>`
      );
    }
  }

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Solid Slab Plan">
    <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${pw.toFixed(1)}" height="${ph.toFixed(1)}" fill="rgba(30,41,59,0.52)"/>
    ${cornerRects.join('')}
    ${edgeLine(x0, y0, x0 + pw, y0, d.top)}
    ${edgeLine(x0, y0 + ph, x0 + pw, y0 + ph, d.bottom)}
    ${edgeLine(x0, y0, x0, y0 + ph, d.left)}
    ${edgeLine(x0 + pw, y0, x0 + pw, y0 + ph, d.right)}
    <line x1="${(x0 + 14).toFixed(1)}" y1="${(y0 + ph / 2).toFixed(1)}" x2="${(x0 + pw - 14).toFixed(1)}" y2="${(y0 + ph / 2).toFixed(1)}" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="4 3"/>
    <text x="${W / 2}" y="${(y0 + ph / 2 - 7).toFixed(1)}" fill="#fde68a" font-size="9.5" font-weight="700" text-anchor="middle">msx = ${result.moments.msxPos.toFixed(1)} kN·m/m</text>
    ${!result.isOneWay ? `<text x="${W / 2}" y="${(y0 + ph / 2 + 15).toFixed(1)}" fill="#7dd3fc" font-size="9.5" font-weight="700" text-anchor="middle">msy = ${result.moments.msyPos.toFixed(1)} kN·m/m</text>` : `<text x="${W / 2}" y="${(y0 + ph / 2 + 15).toFixed(1)}" fill="#94a3b8" font-size="9" text-anchor="middle">One-Way (${result.ratio.toFixed(2)})</text>`}
    <text x="${W / 2}" y="${(y0 + ph + 18).toFixed(1)}" fill="#e2e8f0" font-size="11" font-weight="700" text-anchor="middle">lx = ${inp.lx.toFixed(1)} m</text>
    <text x="${(x0 - 16).toFixed(1)}" y="${(y0 + ph / 2).toFixed(1)}" fill="#e2e8f0" font-size="11" font-weight="700" text-anchor="middle" transform="rotate(-90 ${(x0 - 16).toFixed(1)} ${(y0 + ph / 2).toFixed(1)})">ly = ${inp.ly.toFixed(1)} m</text>
    <text x="${W / 2}" y="${H - 6}" fill="#94a3b8" font-size="9.5" text-anchor="middle">Solid Blue: Continuous Edge | Dashed Amber: Discontinuous | Corner Box: Torsion lx/5</text>
  </svg>`;
}

/**
 * Flat Slab Plan & Punching Shear Perimeter SVG (Section 3.7 / Table 3.18 / Cl. 3.7.7).
 */
export function renderFlatSlabPlanSvg(result) {
  const W = 460;
  const H = 228;
  const inp = result.input;
  const scale = Math.min(280 / inp.lx, 152 / inp.ly);
  const pw = inp.lx * scale;
  const ph = inp.ly * scale;
  const x0 = (W - pw) / 2;
  const y0 = (H - ph) / 2 - 4;
  const cxPx = Math.max(12, (inp.cx / 1000) * scale);
  const cyPx = Math.max(12, (inp.cy / 1000) * scale);
  const offPx = 1.5 * (result.d / 1000) * scale;

  let colX = x0 + pw / 2;
  let colY = y0 + ph / 2;
  let pMinX = colX - cxPx / 2 - offPx;
  let pMaxX = colX + cxPx / 2 + offPx;
  let pMinY = colY - cyPx / 2 - offPx;
  let pMaxY = colY + cyPx / 2 + offPx;

  if (inp.columnLocation === 'edge') {
    colY = y0 + ph - cyPx / 2;
    pMaxY = y0 + ph;
  } else if (inp.columnLocation === 'corner') {
    colX = x0 + pw - cxPx / 2;
    colY = y0 + ph - cyPx / 2;
    pMaxX = x0 + pw;
    pMaxY = y0 + ph;
  }
  pMinX = Math.max(x0, pMinX);
  pMaxX = Math.min(x0 + pw, pMaxX);
  pMinY = Math.max(y0, pMinY);
  pMaxY = Math.min(y0 + ph, pMaxY);

  const stripH = ph * 0.5;
  const stripY = Math.max(y0, Math.min(y0 + ph - stripH, colY - stripH / 2));
  const pColor = result.punching.pass ? '#10b981' : '#ef4444';

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Flat Slab Punching Plan">
    <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${pw.toFixed(1)}" height="${ph.toFixed(1)}" fill="rgba(56,189,248,0.08)" stroke="#64748b" stroke-width="1.5"/>
    <!-- Column Strip highlight -->
    <rect x="${x0.toFixed(1)}" y="${stripY.toFixed(1)}" width="${pw.toFixed(1)}" height="${stripH.toFixed(1)}" fill="rgba(245,158,11,0.14)" stroke="rgba(245,158,11,0.45)" stroke-dasharray="4 3"/>
    <!-- 1.5d Critical Perimeter u1 -->
    <rect x="${pMinX.toFixed(1)}" y="${pMinY.toFixed(1)}" width="${(pMaxX - pMinX).toFixed(1)}" height="${(pMaxY - pMinY).toFixed(1)}" fill="${result.punching.pass ? 'rgba(16,185,129,0.18)' : 'rgba(239,68,68,0.22)'}" stroke="${pColor}" stroke-width="2.2" stroke-dasharray="5 3"/>
    <!-- Column -->
    <rect x="${(colX - cxPx / 2).toFixed(1)}" y="${(colY - cyPx / 2).toFixed(1)}" width="${cxPx.toFixed(1)}" height="${cyPx.toFixed(1)}" fill="#cbd5e1" stroke="#0f172a" stroke-width="1.5"/>
    <!-- Crisp outside strip callouts (never overflow bay edges) -->
    <text x="${(x0 - 10).toFixed(1)}" y="${(stripY + 18).toFixed(1)}" fill="#fbbf24" font-size="9.5" font-weight="700" text-anchor="end">Col. Strip</text>
    <text x="${(x0 - 10).toFixed(1)}" y="${(stripY + 30).toFixed(1)}" fill="#fde68a" font-size="8.8" text-anchor="end">75%− / 55%+</text>
    <text x="${(x0 + pw + 10).toFixed(1)}" y="${(y0 + 18).toFixed(1)}" fill="#7dd3fc" font-size="9.5" font-weight="700" text-anchor="start">Mid. Strip</text>
    <text x="${(x0 + pw + 10).toFixed(1)}" y="${(y0 + 30).toFixed(1)}" fill="#bae6fd" font-size="8.8" text-anchor="start">25%− / 45%+</text>
    <text x="${W / 2}" y="${(y0 - 9).toFixed(1)}" fill="${pColor}" font-size="10.5" font-weight="700" text-anchor="middle">u1 (1.5d) = ${result.punching.u1.toFixed(0)} mm  |  v1 = ${result.punching.v1.toFixed(2)} vs vc = ${result.punching.vc.toFixed(2)}</text>
    <text x="${W / 2}" y="${(y0 + ph + 17).toFixed(1)}" fill="#e2e8f0" font-size="10.5" font-weight="700" text-anchor="middle">Bay: ${inp.lx.toFixed(1)}×${inp.ly.toFixed(1)} m  |  Col: ${inp.cx}×${inp.cy} mm (${inp.columnLocation})</text>
    <text x="${W / 2}" y="${H - 5}" fill="#94a3b8" font-size="9.5" text-anchor="middle">Table 3.18 Apportionment  |  Veff = ${result.punching.Veff.toFixed(1)} kN (β = ${result.punching.betaMoment})</text>
  </svg>`;
}

/**
 * Staircase Side Profile & Scissor Detail Schematic SVG (Section 3.10).
 */
export function renderStairProfileSvg(result) {
  const W = 460;
  const H = 220;
  const inp = result.input;
  const g = result.geometry;
  const Lt = g.L_total;
  const rise = g.totalRiseM;
  const scale = Math.min(340 / Lt, 124 / Math.max(0.8, rise));
  const x0 = (W - Lt * scale) / 2;
  const yBase = H - 40;
  const fPx = inp.flightLength * scale;
  const lPx = inp.landingLength * scale;
  const rPx = rise * scale;
  const wPx = Math.max(10, (inp.waist / 1000) * scale);
  const wvPx = Math.max(12, g.waistVertM * scale);
  const steps = Math.min(18, g.numSteps);
  const sg = fPx / steps;
  const sr = rPx / steps;

  let path = `M ${x0.toFixed(1)},${(yBase + wvPx * 0.45).toFixed(1)} L ${x0.toFixed(1)},${yBase.toFixed(1)} `;
  for (let i = 0; i < steps; i++) {
    const sx = x0 + i * sg;
    const sy = yBase - i * sr;
    path += `L ${sx.toFixed(1)},${(sy - sr).toFixed(1)} L ${(sx + sg).toFixed(1)},${(sy - sr).toFixed(1)} `;
  }
  path += `L ${(x0 + fPx + lPx).toFixed(1)},${(yBase - rPx).toFixed(1)} `;
  path += `L ${(x0 + fPx + lPx).toFixed(1)},${(yBase - rPx + wPx).toFixed(1)} `;
  path += `L ${(x0 + fPx + wPx * 0.35).toFixed(1)},${(yBase - rPx + wPx).toFixed(1)} Z`;

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Staircase Section">
    <path d="${path}" fill="rgba(148,163,184,0.2)" stroke="#cbd5e1" stroke-width="1.6"/>
    <!-- Flight bottom main bar crossing up into top of landing (Scissor Detail) -->
    <polyline points="${(x0 + 5).toFixed(1)},${(yBase + wvPx * 0.2).toFixed(1)} ${(x0 + fPx + 8).toFixed(1)},${(yBase - rPx + wPx * 0.4).toFixed(1)} ${(x0 + fPx + lPx * 0.72).toFixed(1)},${(yBase - rPx + 4).toFixed(1)}" fill="none" stroke="#f59e0b" stroke-width="2.2"/>
    <!-- Landing bottom bar crossing back into top waist of flight -->
    <polyline points="${(x0 + fPx + lPx - 5).toFixed(1)},${(yBase - rPx + wPx - 3).toFixed(1)} ${(x0 + fPx - 4).toFixed(1)},${(yBase - rPx + wPx - 3).toFixed(1)} ${(x0 + fPx - 48).toFixed(1)},${(yBase - rPx + 44).toFixed(1)}" fill="none" stroke="#e879f9" stroke-width="2.2"/>
    <!-- Scissor highlight circle -->
    <circle cx="${(x0 + fPx + 2).toFixed(1)}" cy="${(yBase - rPx + wPx * 0.55).toFixed(1)}" r="14" fill="none" stroke="#e879f9" stroke-width="1.3" stroke-dasharray="3 2"/>
    <text x="${(x0 + fPx * 0.28).toFixed(1)}" y="${(yBase - rPx * 0.76 - 14).toFixed(1)}" fill="${result.comfort.pass ? '#6ee7b7' : '#fca5a5'}" font-size="10.5" font-weight="700" text-anchor="middle">2R+G = ${result.comfort.value.toFixed(0)} mm ${result.comfort.pass ? '✓' : '✗'}</text>
    <text x="${(x0 + fPx + lPx * 0.5).toFixed(1)}" y="${(yBase - rPx - 20).toFixed(1)}" fill="#e879f9" font-size="9.5" font-weight="700" text-anchor="middle">Scissor Lap</text>
    <text x="${(x0 + fPx * 0.5).toFixed(1)}" y="${H - 18}" fill="#e2e8f0" font-size="10" text-anchor="middle">Flight: ${inp.flightLength.toFixed(1)} m</text>
    <text x="${(x0 + fPx + lPx * 0.5).toFixed(1)}" y="${H - 18}" fill="#e2e8f0" font-size="10" text-anchor="middle">Landing: ${inp.landingLength.toFixed(1)} m</text>
    <text x="${W / 2}" y="${H - 5}" fill="#94a3b8" font-size="9.5" text-anchor="middle">R=${inp.riser}mm | G=${inp.going}mm | Waist=${inp.waist}mm | M=${result.analysis.M_design.toFixed(1)} kN·m/m | V=${result.analysis.V_max.toFixed(1)} kN/m</text>
  </svg>`;
}

/**
 * RC Column P-M Interaction Diagram SVG (BS 8110-1:1997 Section 3.8, 0.95fy).
 * Plots axial capacity N (kN) vs Moment M (kN·m), Nuz cap, and design point (M_initial -> M_total).
 */
export function renderColumnInteractionSvg(result) {
  const W = 460;
  const H = 225;
  const padL = 56;
  const padR = 26;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = result.interactionPts || [];
  const maxM = Math.max(40, result.M_total_kNm * 1.15, ...pts.map((p) => p.M));
  const maxN = Math.max(200, result.input.N_kN * 1.15, result.Nuz_kN * 1.08);
  const minN = Math.min(0, ...pts.map((p) => p.N));

  const xS = (m) => padL + (m / maxM) * plotW;
  const yS = (n) => padT + plotH - ((n - minN) / (maxN - minN)) * plotH;

  const poly = pts.map((p) => `${xS(p.M).toFixed(1)},${yS(p.N).toFixed(1)}`).join(' ');
  const fillPath = `M ${xS(0).toFixed(1)},${yS(pts[0]?.N ?? 0).toFixed(1)} ` +
    pts.map((p) => `L ${xS(p.M).toFixed(1)},${yS(p.N).toFixed(1)}`).join(' ') + ' Z';

  const ptSafe = result.axialOk && result.momentOk;
  const pInitX = xS(result.input.M_kNm);
  const pTotX = xS(result.M_total_kNm);
  const pY = yS(result.input.N_kN);

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Column P-M Interaction Diagram">
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="rgba(15,23,42,0.58)" stroke="rgba(148,163,184,0.2)"/>
    <line x1="${padL}" y1="${yS(0).toFixed(1)}" x2="${padL + plotW}" y2="${yS(0).toFixed(1)}" stroke="#64748b" stroke-width="1"/>
    <line x1="${padL}" y1="${yS(result.Nuz_kN).toFixed(1)}" x2="${padL + plotW}" y2="${yS(result.Nuz_kN).toFixed(1)}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3"/>
    <text x="${padL + plotW - 6}" y="${(yS(result.Nuz_kN) - 4).toFixed(1)}" fill="#fcd34d" font-size="9.5" text-anchor="end">Nuz = ${result.Nuz_kN.toFixed(0)} kN</text>
    <path d="${fillPath}" fill="rgba(56,189,248,0.18)"/>
    <polyline points="${poly}" fill="none" stroke="#38bdf8" stroke-width="2.4"/>
    ${result.M_add_kNm > 1 ? `<line x1="${pInitX.toFixed(1)}" y1="${pY.toFixed(1)}" x2="${pTotX.toFixed(1)}" y2="${pY.toFixed(1)}" stroke="#e879f9" stroke-width="2" stroke-dasharray="3 2"/><circle cx="${pInitX.toFixed(1)}" cy="${pY.toFixed(1)}" r="3.5" fill="#e879f9"/>` : ''}
    <circle cx="${pTotX.toFixed(1)}" cy="${pY.toFixed(1)}" r="5.5" fill="${ptSafe ? '#10b981' : '#ef4444'}" stroke="#ffffff" stroke-width="1.4"/>
    <text x="${Math.min(padL + plotW - 4, pTotX + 8).toFixed(1)}" y="${Math.max(padT + 14, pY - 8).toFixed(1)}" fill="${ptSafe ? '#6ee7b7' : '#fca5a5'}" font-size="9.5" font-weight="700" text-anchor="${pTotX > padL + plotW * 0.72 ? 'end' : 'start'}">(${result.M_total_kNm.toFixed(0)}, ${result.input.N_kN.toFixed(0)})</text>
    <text x="${padL - 6}" y="${(padT + 10).toFixed(1)}" fill="#cbd5e1" font-size="9.5" text-anchor="end">${maxN.toFixed(0)}</text>
    <text x="${padL - 6}" y="${(yS(0) + 4).toFixed(1)}" fill="#cbd5e1" font-size="9.5" text-anchor="end">0</text>
    <text x="${padL}" y="${H - 8}" fill="#94a3b8" font-size="9.5" text-anchor="middle">0</text>
    <text x="${padL + plotW / 2}" y="${H - 8}" fill="#cbd5e1" font-size="10" font-weight="700" text-anchor="middle">Moment M (kN·m) | 0.95fy</text>
    <text x="${padL + plotW}" y="${H - 8}" fill="#94a3b8" font-size="9.5" text-anchor="end">${maxM.toFixed(0)}</text>
    <text x="14" y="${padT + plotH / 2}" fill="#cbd5e1" font-size="10" font-weight="700" text-anchor="middle" transform="rotate(-90 14 ${padT + plotH / 2})">Axial N (kN)</text>
  </svg>`;
}

/**
 * Isolated Pad Foundation Cross-Section SVG (Section 3.11 & Cl. 3.3.1.4).
 */
export function renderPadFoundationSvg(result) {
  const W = 460;
  const H = 220;
  const inp = result.input;
  const padPxW = Math.min(300, inp.L * 92);
  const padPxH = Math.max(42, Math.min(72, (inp.h / 1000) * 105));
  const x0 = (W - padPxW) / 2;
  const yBase = 158;
  const yTop = yBase - padPxH;
  const colW = Math.max(26, (inp.cx / 1000 / inp.L) * padPxW);
  const colX = (W - colW) / 2;
  const dPx = (result.d.dx / inp.h) * padPxH;
  const blindH = inp.hasBlinding ? 11 : 0;

  return `
  <svg viewBox="0 0 ${W} ${H}" class="diagram-svg" dir="ltr" role="img" aria-label="Pad Foundation Section">
    <!-- Soil -->
    <rect x="${(x0 - 26).toFixed(1)}" y="${(yBase + blindH).toFixed(1)}" width="${(padPxW + 52).toFixed(1)}" height="28" fill="rgba(120,82,52,0.55)" stroke="#78716c"/>
    ${inp.hasBlinding ? `<rect x="${(x0 - 10).toFixed(1)}" y="${yBase.toFixed(1)}" width="${(padPxW + 20).toFixed(1)}" height="${blindH}" fill="rgba(148,163,184,0.45)" stroke="#cbd5e1"/>` : ''}
    <!-- Pad concrete -->
    <rect x="${x0.toFixed(1)}" y="${yTop.toFixed(1)}" width="${padPxW.toFixed(1)}" height="${padPxH.toFixed(1)}" fill="rgba(148,163,184,0.22)" stroke="#cbd5e1" stroke-width="1.6"/>
    <!-- Column neck -->
    <rect x="${colX.toFixed(1)}" y="${(yTop - 52).toFixed(1)}" width="${colW.toFixed(1)}" height="52" fill="rgba(148,163,184,0.28)" stroke="#cbd5e1" stroke-width="1.6"/>
    <!-- Hooked bottom mat -->
    <polyline points="${(x0 + 10).toFixed(1)},${(yTop + 10).toFixed(1)} ${(x0 + 10).toFixed(1)},${(yBase - 8).toFixed(1)} ${(x0 + padPxW - 10).toFixed(1)},${(yBase - 8).toFixed(1)} ${(x0 + padPxW - 10).toFixed(1)},${(yTop + 10).toFixed(1)}" fill="none" stroke="#f59e0b" stroke-width="2.4"/>
    <!-- 1.0d beam shear line -->
    ${colX - dPx > x0 + 6 ? `<line x1="${(colX - dPx).toFixed(1)}" y1="${(yTop - 8).toFixed(1)}" x2="${(colX - dPx).toFixed(1)}" y2="${(yBase + 4).toFixed(1)}" stroke="#fbbf24" stroke-width="1.6" stroke-dasharray="4 3"/><text x="${(colX - dPx).toFixed(1)}" y="${(yTop - 12).toFixed(1)}" fill="#fde68a" font-size="9" text-anchor="middle">1.0d</text>` : ''}
    <!-- 1.5d punching plane -->
    ${colX + colW + 1.5 * dPx < x0 + padPxW - 4 ? `<line x1="${(colX + colW + 1.5 * dPx).toFixed(1)}" y1="${(yTop - 8).toFixed(1)}" x2="${(colX + colW + 1.5 * dPx).toFixed(1)}" y2="${(yBase + 4).toFixed(1)}" stroke="${result.punching.pass ? '#34d399' : '#f87171'}" stroke-width="1.6" stroke-dasharray="4 3"/><text x="${(colX + colW + 1.5 * dPx).toFixed(1)}" y="${(yTop - 12).toFixed(1)}" fill="${result.punching.pass ? '#6ee7b7' : '#fca5a5'}" font-size="9" text-anchor="middle">1.5d</text>` : ''}
    <text x="${W / 2}" y="${(yTop - 58).toFixed(1)}" fill="#e2e8f0" font-size="10.5" font-weight="700" text-anchor="middle">N_uls = ${result.loads.N_uls.toFixed(0)} kN  |  p_sls = ${result.loads.p_sls.toFixed(0)} / qa = ${inp.qa} kN/m²</text>
    <text x="${(x0 - 12).toFixed(1)}" y="${(yTop + padPxH / 2 + 4).toFixed(1)}" fill="#cbd5e1" font-size="10" text-anchor="end">h=${inp.h}</text>
    <text x="${W / 2}" y="${H - 12}" fill="${result.cover.pass ? '#94a3b8' : '#fcd34d'}" font-size="9.5" font-weight="700" text-anchor="middle">L=${inp.L.toFixed(1)}×B=${inp.B.toFixed(1)} m  |  Cover=${inp.cover}mm (${inp.hasBlinding ? 'Blinding ≥40mm' : 'Direct Soil ≥75mm'})</text>
  </svg>`;
}

