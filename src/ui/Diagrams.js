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
