import {
  evaluateBeamDesign,
  evaluateSolidSlabDesign,
  evaluateFlatSlabDesign,
  evaluateStaircaseDesign,
  evaluateColumnDesign,
  evaluatePadFoundationDesign,
  BS8110_CONSTANTS
} from '../core/bs8110Engine.js';
import {
  BEAM_LEVELS,
  SOLID_SLAB_PRESETS,
  FLAT_SLAB_PRESETS,
  STAIR_PRESETS,
  COLUMN_PRESETS,
  PAD_PRESETS,
  TRUSS_PRESETS
} from '../core/levels.js';
import { makePrattTruss, makeWarrenTruss, makeWeakTruss } from '../core/trussEngine.js';
import { soundEngine } from '../core/audio.js';
import { renderBmdSvg, renderSfdSvg, renderCrossSectionSvg } from './Diagrams.js';
import {
  MODE_META,
  fmtBidi,
  getRangeUnitForMode,
  getModeMetrics,
  renderModeControlsHtml,
  renderModeReportHtml
} from './ModeViews.js';
import {
  getPhase3RangeUnit,
  getPhase3Metrics,
  renderPhase3ControlsHtml,
  renderPhase3ReportHtml
} from './Phase3Views.js';

const CONC_GRADES = [25, 30, 35, 40, 45, 50];
const BAR_DIAS = [10, 12, 16, 20, 25, 32];
const COMP_DIAS = [8, 10, 12, 16, 20, 25];
const LINK_DIAS = [6, 8, 10, 12];
const EXPOSURES = ['Mild', 'Moderate', 'Severe'];

const MODE_PRESETS = {
  beam: BEAM_LEVELS,
  solid_slab: SOLID_SLAB_PRESETS,
  flat_slab: FLAT_SLAB_PRESETS,
  staircase: STAIR_PRESETS,
  column: COLUMN_PRESETS,
  pad_foundation: PAD_PRESETS,
  truss_bridge: TRUSS_PRESETS
};

const EVALUATORS = {
  beam: evaluateBeamDesign,
  solid_slab: evaluateSolidSlabDesign,
  flat_slab: evaluateFlatSlabDesign,
  staircase: evaluateStaircaseDesign,
  column: evaluateColumnDesign,
  pad_foundation: evaluatePadFoundationDesign,
  truss_bridge: () => ({ mode: 'truss_bridge', allPassed: true, violations: [] })
};

const TRUSS_BUILDERS = {
  pratt: makePrattTruss,
  warren: makeWarrenTruss,
  weak: makeWeakTruss
};

export class AppUI {
  constructor(root, beamScene) {
    this.root = root;
    this.scene = beamScene;
    this.mode = 'beam';
    this.modeStates = {
      beam: { level: BEAM_LEVELS[0], state: { ...BEAM_LEVELS[0].initial } },
      solid_slab: { level: SOLID_SLAB_PRESETS[0], state: { ...SOLID_SLAB_PRESETS[0].initial } },
      flat_slab: { level: FLAT_SLAB_PRESETS[0], state: { ...FLAT_SLAB_PRESETS[0].initial } },
      staircase: { level: STAIR_PRESETS[0], state: { ...STAIR_PRESETS[0].initial } },
      column: { level: COLUMN_PRESETS[0], state: { ...COLUMN_PRESETS[0].initial } },
      pad_foundation: { level: PAD_PRESETS[0], state: { ...PAD_PRESETS[0].initial } },
      truss_bridge: { level: TRUSS_PRESETS[0], state: { ...TRUSS_PRESETS[0].initial } }
    };
    this.trussSummary = null;
    this.level = this.modeStates.beam.level;
    this.state = this.modeStates.beam.state;
    this.result = evaluateBeamDesign(this.state);
    this.activeTab = 'geometry'; // 'geometry' | 'materials' | 'rebar'
    this.controlsOpen = false;
    this.reportOpen = false;
    this.xrayOpen = false;
    this.opacity = 0.28;
    this.soundOn = true;
    this.solvedLevels = new Set();
    this.lastTestOutcome = null; // null | 'pass' | 'fail'

    this._buildShell();
    this._renderAll(true);
    this._exposeApi();
  }

  _buildShell() {
    this.root.innerHTML = `
      <main class="viewport">
        <div class="canvas-wrap">
          <canvas id="beam-canvas"></canvas>
        </div>

        <header class="top-hud">
          <div class="top-row">
            <div class="brand-card">
              <span class="brand-dot"></span>
              <div>
                <div class="brand-title">مختبر BS 8110 الإنشائي</div>
                <div class="brand-sub" id="brand-sub">الوضع 1: الكمرات الخرسانية (<span dir="ltr">RC Beams</span>)</div>
              </div>
            </div>
            <div class="top-actions">
              <button class="icon-btn" id="btn-xray" title="شفافية الخرسانة">👁️ X-Ray</button>
              <button class="icon-btn active" id="btn-sound" title="الصوت">🔊</button>
            </div>
          </div>

          <nav class="mode-nav" id="mode-nav" aria-label="أوضاع التصميم">
            ${Object.entries(MODE_META)
              .map(
                ([id, meta]) =>
                  `<button class="mode-btn ${id === this.mode ? 'active' : ''}" data-mode="${id}">${meta.label}</button>`
              )
              .join('')}
          </nav>

          <div class="xray-popover" id="xray-popover">
            <span>الشفافية</span>
            <input type="range" id="range-opacity" min="0.08" max="0.85" step="0.02" value="0.28" />
            <span class="num" id="lbl-opacity">28%</span>
          </div>

          <div class="level-strip" id="level-strip"></div>
          <div class="live-metrics" id="live-metrics"></div>
          <div class="mission-brief" id="mission-brief"></div>
        </header>

        <div class="pick-toast" id="pick-toast">
          <div class="pick-toast-head">
            <span id="pick-title"></span>
            <button class="panel-close" style="display:inline-flex;width:24px;height:24px;font-size:12px;" id="pick-close">✕</button>
          </div>
          <div class="pick-toast-body" id="pick-body"></div>
        </div>

        <div class="bottom-dock">
          <div class="dock-group">
            <button class="btn-secondary mobile-controls-btn" id="btn-open-controls">⚙️ المدخلات</button>
            <button class="btn-check" id="btn-check">🔬 فحص التصميم</button>
            <button class="btn-secondary" id="btn-open-report">📊 المخططات</button>
          </div>
          <div class="dock-group">
            <div class="cam-pills" id="cam-pills">
              <button class="cam-pill active" data-view="3d">3D</button>
              <button class="cam-pill" data-view="side">جانبي</button>
              <button class="cam-pill" data-view="section">مقطع</button>
            </div>
          </div>
        </div>
      </main>

      <aside class="controls-panel" id="controls-panel">
        <div class="panel-header">
          <div class="panel-title" id="panel-title">مدخلات الكمرة — BS 8110-1:1997</div>
          <button class="panel-close" id="btn-close-controls">✕</button>
        </div>
        <div class="tabs">
          <button class="tab-btn active" data-tab="geometry">الأبعاد</button>
          <button class="tab-btn" data-tab="materials">المواد والأحمال</button>
          <button class="tab-btn" data-tab="rebar">التسليح</button>
        </div>
        <div class="panel-scroll" id="controls-body"></div>
      </aside>

      <div class="report-overlay" id="report-overlay">
        <div class="report-sheet" role="dialog" aria-modal="true" aria-label="نتائج فحص التصميم">
          <div class="report-head">
            <div>
              <div class="panel-title">تقرير الفحص الإنشائي — BS 8110-1:1997</div>
              <div class="brand-sub" id="report-sub"></div>
            </div>
            <button class="panel-close" style="display:inline-flex;" id="btn-close-report">✕</button>
          </div>
          <div class="report-body" id="report-body"></div>
        </div>
      </div>
    `;

    // Bind static events
    this.root.querySelector('#btn-xray').addEventListener('click', () => {
      soundEngine.tick();
      this.xrayOpen = !this.xrayOpen;
      this.root.querySelector('#xray-popover').classList.toggle('open', this.xrayOpen);
      this.root.querySelector('#btn-xray').classList.toggle('active', this.xrayOpen);
    });

    this.root.querySelector('#range-opacity').addEventListener('input', (e) => {
      this.opacity = Number(e.target.value);
      this.root.querySelector('#lbl-opacity').textContent = `${Math.round(this.opacity * 100)}%`;
      this.scene.setOpacity(this.opacity);
    });

    this.root.querySelector('#btn-sound').addEventListener('click', (e) => {
      this.soundOn = !this.soundOn;
      soundEngine.setEnabled(this.soundOn);
      e.currentTarget.classList.toggle('active', this.soundOn);
      e.currentTarget.textContent = this.soundOn ? '🔊' : '🔇';
      if (this.soundOn) soundEngine.tick();
    });

    this.root.querySelector('#btn-open-controls').addEventListener('click', () => {
      soundEngine.tick();
      this.setControlsOpen(true);
    });
    this.root.querySelector('#btn-close-controls').addEventListener('click', () => {
      soundEngine.tick();
      this.setControlsOpen(false);
    });

    this.root.querySelector('#btn-open-report').addEventListener('click', () => {
      soundEngine.tick();
      this._renderReport();
      this.setReportOpen(true);
    });
    this.root.querySelector('#btn-close-report').addEventListener('click', () => {
      soundEngine.tick();
      this.setReportOpen(false);
    });
    this.root.querySelector('#report-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'report-overlay') this.setReportOpen(false);
    });

    this.root.querySelector('#pick-close').addEventListener('click', () => {
      this.showPick(null);
    });

    this.root.querySelector('#btn-check').addEventListener('click', () => {
      this.runCheck();
    });

    this.root.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        this.activeTab = btn.dataset.tab;
        this.root.querySelectorAll('.tab-btn').forEach((b) =>
          b.classList.toggle('active', b.dataset.tab === this.activeTab)
        );
        this._renderControls();
      });
    });

    this.root.querySelectorAll('.cam-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        const view = btn.dataset.view;
        this.root.querySelectorAll('.cam-pill').forEach((b) =>
          b.classList.toggle('active', b.dataset.view === view)
        );
        this.scene.setView(view);
      });
    });

    this.root.querySelectorAll('#mode-nav .mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        this.setMode(btn.dataset.mode);
      });
    });
  }

  getCanvas() {
    return this.root.querySelector('#beam-canvas');
  }

  setScene(beamScene) {
    this.scene = beamScene;
    this.scene.setOpacity(this.opacity);
    this.scene.updateModel(this.mode, this.result, { frameCamera: true });
  }

  setMode(mode) {
    if (!MODE_META[mode] || mode === this.mode) return;
    this.modeStates[this.mode] = { level: this.level, state: { ...this.state } };
    this.mode = mode;
    const saved = this.modeStates[mode];
    this.level = saved.level;
    this.state = { ...saved.state };
    this.activeTab = 'geometry';
    this.lastTestOutcome = null;
    this.setReportOpen(false);
    this.setControlsOpen(false);
    this.showPick(null);

    this.root.querySelectorAll('#mode-nav .mode-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.mode === mode)
    );
    const tabsEl = this.root.querySelector('.tabs');
    if (tabsEl) tabsEl.style.display = mode === 'truss_bridge' ? 'none' : '';
    this.root.querySelectorAll('.tab-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.tab === this.activeTab)
    );
    this.root.querySelector('#brand-sub').innerHTML = MODE_META[mode].sub;
    this.root.querySelector('#panel-title').textContent = MODE_META[mode].panelTitle;
    this.root.querySelectorAll('.cam-pill').forEach((b) => {
      b.textContent = MODE_META[mode].camLabels[b.dataset.view] || b.dataset.view;
      b.classList.toggle('active', b.dataset.view === '3d');
    });
    if (this.scene) this.scene.activeView = '3d';
    if (mode === 'truss_bridge' && this.scene) {
      const tb = this.scene.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
      const builder = TRUSS_BUILDERS[this.state.kind] || makePrattTruss;
      tb.setTruss(builder(), this.state.truckWeightKN || 180);
      this.trussSummary = tb.getSummary();
    }
    this._renderAll(true);
  }

  _onTrussUpdate(sum) {
    this.trussSummary = sum;
    if (this.mode !== 'truss_bridge') return;
    this._renderMetrics();
    const checkBtn = this.root.querySelector('#btn-check');
    if (checkBtn) {
      checkBtn.classList.remove('pass', 'fail');
      if (sum.simState === 'collapsed') {
        checkBtn.classList.add('fail');
        checkBtn.textContent = '💥 انهار — إعادة ضبط';
      } else if (sum.simState === 'passed') {
        checkBtn.classList.add('pass');
        checkBtn.textContent = '✅ عبرت بأمان!';
      } else if (sum.simState === 'running' || sum.simState === 'warning') {
        checkBtn.textContent = '🚚 الشاحنة تعبر...';
      } else {
        checkBtn.textContent = '🚚 اختبار التحميل';
      }
    }
    const tbEl = this.root.querySelector('#controls-body');
    if (tbEl && !tbEl.querySelector('input[data-trussweight]:focus')) {
      this._renderControls();
    }
  }

  setControlsOpen(open) {
    this.controlsOpen = open;
    this.root.querySelector('#controls-panel').classList.toggle('open', open);
  }

  setReportOpen(open) {
    this.reportOpen = open;
    this.root.querySelector('#report-overlay').classList.toggle('open', open);
  }

  showPick(info) {
    const toast = this.root.querySelector('#pick-toast');
    if (!info) {
      toast.classList.remove('open');
      return;
    }
    this.root.querySelector('#pick-title').textContent = info.title;
    this.root.querySelector('#pick-body').textContent = info.detail;
    toast.classList.add('open');
  }

  loadLevel(levelId) {
    const list = MODE_PRESETS[this.mode] || BEAM_LEVELS;
    const found = list.find((l) => l.id === levelId) || list[0];
    this.level = found;
    this.state = { ...found.initial };
    this.modeStates[this.mode] = { level: this.level, state: { ...this.state } };
    this.lastTestOutcome = null;
    this.setReportOpen(false);
    this.showPick(null);
    if (this.mode === 'truss_bridge' && this.scene) {
      const tb = this.scene.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
      const builder = TRUSS_BUILDERS[this.state.kind] || makePrattTruss;
      tb.setTruss(builder(), this.state.truckWeightKN || 180);
      this.trussSummary = tb.getSummary();
    }
    this._renderAll(true);
  }

  loadPreset(presetId) {
    for (const [m, list] of Object.entries(MODE_PRESETS)) {
      const found = list.find((p) => p.id === presetId);
      if (found) {
        if (this.mode !== m) {
          this.modeStates[m] = { level: found, state: { ...found.initial } };
          this.setMode(m);
        } else {
          this.loadLevel(presetId);
        }
        return;
      }
    }
  }

  setInput(key, value) {
    if ((this.level.locked || []).includes(key)) return;
    this.state[key] = value;
    this.lastTestOutcome = null;
    this._renderAll(false);
  }

  runCheck({ instant = false } = {}) {
    if (this.mode === 'truss_bridge') {
      const tb = this.scene?.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
      if (!tb) return;
      this.setControlsOpen(false);
      this.showPick(null);
      if (tb.simState === 'collapsed') tb.resetSimulation();
      else tb.runTest();
      return;
    }

    this.result = EVALUATORS[this.mode](this.state);
    this.setControlsOpen(false);
    this.showPick(null);

    const checkBtn = this.root.querySelector('#btn-check');
    checkBtn.classList.remove('pass', 'fail');

    const finish = (res) => {
      this.lastTestOutcome = res.allPassed ? 'pass' : 'fail';
      if (res.allPassed) {
        soundEngine.pass();
        this.solvedLevels.add(`${this.mode}:${this.level.id}`);
        checkBtn.classList.add('pass');
        checkBtn.textContent = '✅ تصميم آمن';
      } else {
        soundEngine.crack();
        checkBtn.classList.add('fail');
        checkBtn.textContent = '❌ فشل الفحص';
      }
      this._renderLevels();
      this._renderMetrics();
      this._renderReport();
      this.setReportOpen(true);
    };

    if (instant) {
      this.scene.applyFinalInspection(this.result);
      finish(this.result);
    } else {
      soundEngine.loadTest();
      checkBtn.textContent = '⏳ جارٍ التحميل...';
      this.scene.runInspectionAnimation(this.result, { onComplete: finish });
    }
  }

  _renderAll(frameCamera = false) {
    this.result = EVALUATORS[this.mode](this.state);
    if (this.scene) {
      this.scene.updateModel(this.mode, this.result, { keepTestState: false, frameCamera });
    }

    const checkBtn = this.root.querySelector('#btn-check');
    if (this.mode === 'truss_bridge') {
      checkBtn.classList.remove('pass', 'fail');
      checkBtn.textContent = '🚚 اختبار التحميل';
    } else if (this.lastTestOutcome === null) {
      checkBtn.classList.remove('pass', 'fail');
      checkBtn.textContent = '🔬 فحص التصميم';
    }

    this._renderLevels();
    this._renderMetrics();
    this._renderControls();
    this.root.querySelector('#mission-brief').textContent = this.level.brief;
  }

  _renderLevels() {
    const strip = this.root.querySelector('#level-strip');
    const list = MODE_PRESETS[this.mode] || BEAM_LEVELS;
    strip.innerHTML = list.map((l) => {
      const cls = ['level-chip'];
      if (l.id === this.level.id) cls.push('active');
      const solved = this.solvedLevels.has(`${this.mode}:${l.id}`);
      if (solved) cls.push('solved');
      const tick = solved ? '✓ ' : '';
      return `<button class="${cls.join(' ')}" data-lvl="${l.id}">${tick}${l.badge}: ${l.title}</button>`;
    }).join('');
    strip.querySelectorAll('.level-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        this.loadLevel(btn.dataset.lvl);
      });
    });
  }

  _renderMetrics() {
    const r = this.result;
    let pills;
    if (this.mode === 'beam') {
      pills = [
        { lbl: 'wu', val: `${r.loads.wu.toFixed(1)} kN/m` },
        { lbl: 'd', val: `${r.d.toFixed(0)} mm` },
        {
          lbl: 'K',
          val: `${r.flexure.K.toFixed(3)}`,
          status: r.flexure.K > 0.156 && !r.flexure.compSteelOk ? 'bad' : ''
        },
        {
          lbl: 'As',
          val: `${r.As_tension.toFixed(0)} mm²`,
          status: this.lastTestOutcome ? (r.flexurePass ? 'ok' : 'bad') : ''
        },
        {
          lbl: 'v',
          val: `${r.shear.v.toFixed(2)} N/mm²`,
          status: this.lastTestOutcome ? (r.shear.pass ? 'ok' : 'bad') : ''
        }
      ];
    } else if (this.mode === 'column' || this.mode === 'pad_foundation' || this.mode === 'truss_bridge') {
      pills = getPhase3Metrics(this.mode, r, this.lastTestOutcome, this.trussSummary);
    } else {
      pills = getModeMetrics(this.mode, r, this.lastTestOutcome);
    }
    this.root.querySelector('#live-metrics').innerHTML = pills
      .map(
        (p) => `<div class="metric-pill ${p.status || ''}"><span dir="ltr">${p.lbl}</span><strong dir="ltr">${p.val}</strong></div>`
      )
      .join('');
  }

  _renderControls() {
    const s = this.state;
    const locked = new Set(this.level.locked || []);
    const body = this.root.querySelector('#controls-body');
    const isCant = s.supportType === 'cantilever';
    const isCont = s.supportType === 'continuous';

    const rangeField = (key, label, unit, min, max, step, display = null) => {
      const isL = locked.has(key);
      return `
        <div class="field ${isL ? 'locked' : ''}">
          <div class="field-head">
            <span>${label}${isL ? ' 🔒' : ''}</span>
            <span class="field-val" dir="ltr">${display ?? s[key]} ${unit}</span>
          </div>
          <input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}" ${isL ? 'disabled' : ''} />
        </div>`;
    };

    const chipField = (key, label, options) => {
      const isL = locked.has(key);
      return `
        <div class="field ${isL ? 'locked' : ''}">
          <div class="field-head"><span>${label}${isL ? ' 🔒' : ''}</span></div>
          <div class="chip-row">
            ${options
              .map(
                (o) =>
                  `<button class="chip ${s[key] === o.val ? 'active' : ''}" data-ckey="${key}" data-cval="${o.val}" ${isL ? 'disabled' : ''}>${o.label}</button>`
              )
              .join('')}
          </div>
        </div>`;
    };

    if (this.mode === 'column' || this.mode === 'pad_foundation' || this.mode === 'truss_bridge') {
      body.innerHTML = renderPhase3ControlsHtml(this.mode, this.activeTab, s, this.result, this.trussSummary);
    } else if (this.mode !== 'beam') {
      body.innerHTML = renderModeControlsHtml(this.mode, this.activeTab, s, this.result);
    } else if (this.activeTab === 'geometry') {
      body.innerHTML = `
        ${chipField('supportType', 'نوع المساند (Supports)', [
          { val: 'simple', label: 'بسيط' },
          { val: 'cantilever', label: 'كابولي' },
          { val: 'continuous', label: 'مستمر' }
        ])}
        ${rangeField('span', 'طول البحر L', 'm', 2.0, 12.0, 0.2, Number(s.span).toFixed(1))}
        ${rangeField('b', 'عرض الكمرة b', 'mm', 200, 600, 25)}
        ${rangeField('h', 'الارتفاع الكلي h', 'mm', 300, 1000, 25)}
        ${rangeField('cover', 'الغطاء الخرساني Cover', 'mm', 15, 60, 5)}
        ${chipField('exposure', 'بيئة التعرض (Table 3.3)', EXPOSURES.map((e) => ({
          val: e,
          label: e === 'Mild' ? 'Mild خفيفة' : e === 'Moderate' ? 'Moderate متوسطة' : 'Severe قاسية'
        })))}
        <div class="field mobile-cam-row">
          <div class="field-head"><span>زاوية الكاميرا</span></div>
          <div class="chip-row">
            <button class="chip" data-mobview="3d">منظور 3D</button>
            <button class="chip" data-mobview="side">واجهة جانبية</button>
            <button class="chip" data-mobview="section">مقطع عرضي</button>
          </div>
        </div>
      `;
    } else if (this.activeTab === 'materials') {
      body.innerHTML = `
        ${chipField('fcu', 'رتبة الخرسانة fcu (N/mm²)', CONC_GRADES.map((g) => ({ val: g, label: `C${g}` })))}
        ${chipField('fy', 'حديد التسليح الرئيسي fy (N/mm²)', [
          { val: 460, label: '460 (T)' },
          { val: 250, label: '250 (R)' }
        ])}
        ${chipField('fyv', 'حديد الكانات fyv (N/mm²)', [
          { val: 250, label: '250 (R)' },
          { val: 460, label: '460 (T)' }
        ])}
        ${rangeField('gk', 'الحمل الميت Gk', 'kN/m', 2, 60, 1)}
        ${rangeField('qk', 'الحمل الحي Qk', 'kN/m', 0, 50, 1)}
        <div class="field">
          <div class="toggle-row">
            <span>احتساب الوزن الذاتي للكمرة (<span dir="ltr">24 kN/m³</span>)</span>
            <button class="switch-btn ${s.includeSelfWeight ? 'on' : ''}" id="btn-sw">${s.includeSelfWeight ? 'مفعّل' : 'مغلق'}</button>
          </div>
          <div class="brand-sub" style="margin-top:5px;" dir="ltr">
            SW = ${this.result.loads.selfWeight.toFixed(2)} kN/m | wu = ${this.result.loads.wu.toFixed(2)} kN/m
          </div>
        </div>
        <div class="field">
          <div class="brand-sub" style="line-height:1.5;">
            معاملات <strong>BS 8110-1:1997</strong>:
            <br/><span dir="ltr">γm (steel) = 1.05 → 0.95fy | γm (concrete) = 1.50 | γm (shear) = 1.25</span>
            <br/><span dir="ltr">ULS = 1.4Gk + 1.6Qk | Min = 1.0Gk</span>
          </div>
        </div>
      `;
    } else {
      const tensionLabel = isCant
        ? "أسياخ الشد العلوية As (أعلى الكابولي)"
        : isCont
          ? "الأسياخ السفلية (منتصف البحر — Sagging)"
          : "أسياخ الشد السفلية As";
      const compLabel = isCant
        ? "أسياخ الضغط السفلية As' (أسفل الكابولي)"
        : isCont
          ? "الأسياخ العلوية (المساند — Hogging)"
          : "أسياخ الضغط العلوية As'";

      body.innerHTML = `
        <div class="field" style="border-color:rgba(245,158,11,0.35);">
          <div class="field-head">
            <span style="color:#fbbf24;">${tensionLabel}</span>
            <span class="field-val" dir="ltr">${s.tensionCount}Ø${s.tensionDia} = ${this.result.As_tension.toFixed(0)} mm²</span>
          </div>
          <input type="range" data-key="tensionCount" min="2" max="8" step="1" value="${s.tensionCount}" />
          <div class="chip-row" style="margin-top:6px;">
            ${BAR_DIAS.map((d) => `<button class="chip ${s.tensionDia === d ? 'active' : ''}" data-ckey="tensionDia" data-cval="${d}">Ø${d}</button>`).join('')}
          </div>
        </div>

        <div class="field" style="border-color:rgba(56,189,248,0.35);">
          <div class="field-head">
            <span style="color:#7dd3fc;">${compLabel}</span>
            <span class="field-val" dir="ltr">${s.compCount}Ø${s.compDia} = ${this.result.As_comp.toFixed(0)} mm²</span>
          </div>
          <input type="range" data-key="compCount" min="0" max="6" step="1" value="${s.compCount}" />
          <div class="chip-row" style="margin-top:6px;">
            ${COMP_DIAS.map((d) => `<button class="chip ${s.compDia === d ? 'active' : ''}" data-ckey="compDia" data-cval="${d}">Ø${d}</button>`).join('')}
          </div>
        </div>

        ${chipField('linkDia', 'قطر الكانات (Links Diameter)', LINK_DIAS.map((d) => ({ val: d, label: `Ø${d}` })))}
        ${chipField('linkLegs', 'عدد أفرع الكانة (Legs)', [
          { val: 2, label: '2 أفرع' },
          { val: 4, label: '4 أفرع' }
        ])}
        ${rangeField('linkSpacing', 'تباعد الكانات sv', 'mm', 75, 400, 25)}
      `;
    }

    // Bind dynamic control events
    body.querySelectorAll('input[type="range"][data-key]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const key = e.target.dataset.key;
        const val = Number(e.target.value);
        this.state[key] = val;
        this.lastTestOutcome = null;
        this.result = EVALUATORS[this.mode](this.state);
        const needFrame = ['span', 'lx', 'ly', 'flightLength', 'landingLength', 'L', 'B', 'lo'].includes(key);
        this.scene.updateModel(this.mode, this.result, { keepTestState: false, frameCamera: needFrame });
        this._renderMetrics();
        const valSpan = e.target.closest('.field').querySelector('.field-val');
        if (valSpan) {
          if (key === 'tensionCount') valSpan.textContent = `${val}Ø${this.state.tensionDia} = ${this.result.As_tension.toFixed(0)} mm²`;
          else if (key === 'compCount') valSpan.textContent = `${val}Ø${this.state.compDia} = ${this.result.As_comp.toFixed(0)} mm²`;
          else {
            const { unit, fixed } =
              this.mode === 'column' || this.mode === 'pad_foundation'
                ? getPhase3RangeUnit(key)
                : getRangeUnitForMode(this.mode, key);
            valSpan.textContent = `${fixed ? val.toFixed(fixed) : val}${unit ? ' ' + unit : ''}`;
          }
        }
        const checkBtn = this.root.querySelector('#btn-check');
        checkBtn.classList.remove('pass', 'fail');
        checkBtn.textContent = '🔬 فحص التصميم';
      });
    });

    const strKeys = new Set(['supportType', 'exposure', 'edgeCondition', 'columnLocation']);
    const boolKeys = new Set(['isBraced']);
    body.querySelectorAll('button[data-ckey]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        const key = btn.dataset.ckey;
        const raw = btn.dataset.cval;
        const val = boolKeys.has(key) ? raw === 'true' : strKeys.has(key) ? raw : Number(raw);
        this.setInput(key, val);
        if (key === 'supportType' || key === 'columnLocation' || key === 'edgeCondition' || key === 'isBraced') {
          this.scene.setView(this.scene.activeView);
        }
      });
    });

    const swBtn = body.querySelector('#btn-sw');
    if (swBtn) {
      swBtn.addEventListener('click', () => {
        soundEngine.tick();
        this.state.includeSelfWeight = !this.state.includeSelfWeight;
        this.lastTestOutcome = null;
        this._renderAll(false);
      });
    }

    body.querySelectorAll('button[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        const key = btn.dataset.toggle;
        this.state[key] = !this.state[key];
        this.lastTestOutcome = null;
        this._renderAll(false);
      });
    });

    // Truss Bridge Editor Bindings
    body.querySelectorAll('button[data-trusstool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        const tb = this.scene?.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
        if (tb) tb.setEditTool(btn.dataset.trusstool);
      });
    });
    const twRange = body.querySelector('input[data-trussweight]');
    if (twRange) {
      twRange.addEventListener('input', (e) => {
        const w = Number(e.target.value);
        this.state.truckWeightKN = w;
        const span = e.target.closest('.field').querySelector('.field-val');
        if (span) span.textContent = `${w} kN`;
        const tb = this.scene?.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
        if (tb) tb.setTruckWeight(w);
      });
    }
    body.querySelectorAll('button[data-trussact]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tb = this.scene?.ensureTrussBridge((sum) => this._onTrussUpdate(sum));
        if (!tb) return;
        if (btn.dataset.trussact === 'run') {
          this.setControlsOpen(false);
          tb.runTest();
        } else {
          soundEngine.tick();
          tb.resetSimulation();
        }
      });
    });

    body.querySelectorAll('button[data-mobview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.tick();
        this.scene.setView(btn.dataset.mobview);
        this.setControlsOpen(false);
      });
    });
  }

  _renderReport() {
    const r = this.result;
    if (this.mode === 'truss_bridge') {
      const ts = this.trussSummary || { nodeCount: 0, memberCount: 0, truckWeightKN: 180, maxUtilPct: 0, maxDeflMm: 0, stable: true, simState: 'idle' };
      this.root.querySelector('#report-sub').textContent = `تحليل جسر معدني بطريقة المصفوفات (DSM) + فيزياء cannon-es`;
      this.root.querySelector('#report-body').innerHTML = `
        <div class="verdict-banner ${ts.stable && ts.simState !== 'collapsed' && ts.allSafe !== false ? 'pass' : 'fail'}">
          <div>
            <div class="verdict-title">${ts.simState === 'collapsed' ? '💥 انهار الجسر تحت حمل الشاحنة!' : !ts.stable ? '⚠️ الجسر غير مستقر هندسياً' : ts.allSafe === false ? '⚠️ تجاوز أحد العناصر حد التحمل' : '✅ الجسر مستقر وآمن حالياً'}</div>
            <div class="verdict-meta"><span dir="ltr">Truck = ${ts.truckWeightKN} kN | Max Util = ${ts.maxUtilPct}% | Max Defl = ${Number(ts.maxDeflMm || 0).toFixed(1)} mm</span></div>
          </div>
          <div class="score-badge"><div class="score-val" dir="ltr">${ts.maxUtilPct}%</div><div class="score-lbl">الإجهاد الأقصى</div></div>
        </div>
        <div class="checks-grid">
          <div class="check-card"><div class="check-card-head"><span>معلومات المنشأ</span></div><div class="check-kv"><span>العقد (Nodes)</span><span dir="ltr">${ts.nodeCount}</span><span>العناصر (Members)</span><span dir="ltr">${ts.memberCount}</span><span>وزن الشاحنة</span><span dir="ltr">${ts.truckWeightKN} kN</span></div></div>
          <div class="check-card"><div class="check-card-head"><span>دليل الألوان</span></div><div class="check-kv"><span style="color:#34d399;">■ أخضر</span><span>ضغط (Compression)</span><span style="color:#f87171;">■ أحمر</span><span>شد (Tension)</span><span style="color:#facc15;">■ وميض أصفر</span><span>تحذير <span dir="ltr">≥ 80%</span></span></div></div>
        </div>`;
      return;
    }
    if (this.mode === 'column' || this.mode === 'pad_foundation') {
      const { sub, body } = renderPhase3ReportHtml(this.mode, r);
      this.root.querySelector('#report-sub').textContent = sub;
      this.root.querySelector('#report-body').innerHTML = body;
      return;
    }
    if (this.mode !== 'beam') {
      const { sub, body } = renderModeReportHtml(this.mode, r);
      this.root.querySelector('#report-sub').textContent = sub;
      this.root.querySelector('#report-body').innerHTML = body;
      return;
    }

    const f = r.flexure;
    const sh = r.shear;
    const df = r.deflection;
    const cv = r.cover;

    this.root.querySelector('#report-sub').textContent =
      `${BS8110_CONSTANTS.SUPPORT_LABELS_AR[r.input.supportType]} | ${r.input.b}×${r.input.h} mm | L = ${r.input.span.toFixed(1)} m | C${r.input.fcu} / fy ${r.input.fy}`;

    const starsText = r.allPassed ? '★'.repeat(r.metrics.stars) + '☆'.repeat(3 - r.metrics.stars) : '—';

    const violationsHtml =
      r.violations.length > 0 || r.spacingWarning || cv.relaxedGradeNote
        ? `<div class="violations-list">
            ${r.violations
              .map(
                (v) => `
              <div class="violation-item">
                <div class="v-clause" dir="ltr">${v.clause}</div>
                <div class="v-title">❌ ${v.title}</div>
                <div class="v-msg">${fmtBidi(v.message)}</div>
                <div class="v-fix">💡 الحل: ${fmtBidi(v.fix)}</div>
              </div>`
              )
              .join('')}
            ${r.spacingWarning ? `<div class="violation-item warn"><div class="v-clause">Cl. 3.12.11.1</div><div class="v-msg">⚠️ ${fmtBidi(r.spacingWarning)}</div></div>` : ''}
            ${cv.relaxedGradeNote ? `<div class="violation-item warn"><div class="v-clause">Table 3.3 Note</div><div class="v-msg">ℹ️ ${fmtBidi(cv.relaxedGradeNote)}</div></div>` : ''}
          </div>`
        : '';

    this.root.querySelector('#report-body').innerHTML = `
      <div class="verdict-banner ${r.allPassed ? 'pass' : 'fail'}">
        <div>
          <div class="verdict-title">${r.allPassed ? '✅ التصميم آمن ومطابق لكود BS 8110-1:1997' : '❌ التصميم غير آمن — توجد مخالفات'}</div>
          <div class="verdict-meta">
            <span dir="ltr">${r.loads.combinationMaxText}</span> &nbsp;|&nbsp; <span dir="ltr">${r.loads.combinationMinText}</span>
          </div>
        </div>
        <div class="score-badge">
          <div class="score-val" dir="ltr">${r.metrics.score}/100</div>
          <div class="score-lbl">${starsText}</div>
        </div>
      </div>

      ${violationsHtml}

      <div class="checks-grid">
        <div class="check-card ${r.flexurePass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>1. الانحناء (<span dir="ltr">Cl. 3.4.4.4</span>)</span>
            <span class="status-tag ${r.flexurePass ? 'pass' : 'fail'}">${r.flexurePass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>العزم التصميمي M</span><span dir="ltr">${f.M_kNm.toFixed(1)} kN·m</span>
            <span>مقاومة المقطع M_cap</span><span dir="ltr">${f.M_cap_kNm.toFixed(1)} kN·m</span>
            <span>معامل K / K'</span><span dir="ltr">${f.K.toFixed(3)} / 0.156</span>
            <span>ذراع العزم z</span><span dir="ltr">${f.z.toFixed(1)} mm</span>
            <span>As مطلوب / موفر</span><span dir="ltr">${f.As_req.toFixed(0)} / ${f.As_prov.toFixed(0)} mm²</span>
            <span>As' مطلوب / موفر</span><span dir="ltr">${f.As_prime_req.toFixed(0)} / ${f.As_prime_prov.toFixed(0)} mm²</span>
            <span>نوع التسليح</span><span>${f.requiresCompressionSteel ? 'مزدوج (Doubly)' : 'مفرد (Singly)'}</span>
          </div>
        </div>

        <div class="check-card ${sh.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>2. القص والكانات (<span dir="ltr">Cl. 3.4.5</span>)</span>
            <span class="status-tag ${sh.pass ? 'pass' : 'fail'}">${sh.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>قوة القص القصوى V</span><span dir="ltr">${sh.V_max_kN.toFixed(1)} kN</span>
            <span>إجهاد القص v</span><span dir="ltr">${sh.v.toFixed(2)} N/mm²</span>
            <span>الحد الأقصى v_max</span><span dir="ltr">${sh.v_max.toFixed(2)} N/mm²</span>
            <span>مقاومة الخرسانة vc</span><span dir="ltr">${sh.vc.toFixed(2)} N/mm²</span>
            <span>Asv/sv مطلوب / موفر</span><span dir="ltr">${sh.Asv_sv_req.toFixed(2)} / ${sh.Asv_sv_prov.toFixed(2)}</span>
            <span>التباعد sv / 0.75d</span><span dir="ltr">${sh.sv} / ${sh.sv_max.toFixed(0)} mm</span>
          </div>
        </div>

        <div class="check-card ${df.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>3. الترخيم (<span dir="ltr">Tables 3.9–3.11</span>)</span>
            <span class="status-tag ${df.pass ? 'pass' : 'fail'}">${df.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>النسبة الأساسية L/d</span><span dir="ltr">${df.basicLd}</span>
            <span>إجهاد الخدمة fs</span><span dir="ltr">${df.fs.toFixed(1)} N/mm²</span>
            <span>معامل الشد MF_t</span><span dir="ltr">${df.MF_t.toFixed(2)} (≤ 2.0)</span>
            <span>معامل الضغط MF_c</span><span dir="ltr">${df.MF_c.toFixed(2)} (≤ 1.5)</span>
            <span>المسموح (L/d)</span><span dir="ltr">${df.allowableLd.toFixed(1)}</span>
            <span>الفعلي (L/d)</span><span dir="ltr">${df.actualLd.toFixed(1)}</span>
          </div>
        </div>

        <div class="check-card ${cv.pass ? 'pass' : 'fail'}">
          <div class="check-card-head">
            <span>4. الغطاء والمتانة (<span dir="ltr">Table 3.3</span>)</span>
            <span class="status-tag ${cv.pass ? 'pass' : 'fail'}">${cv.pass ? 'ناجح' : 'فشل'}</span>
          </div>
          <div class="check-kv">
            <span>بيئة التعرض</span><span>${cv.exposureLabelAr}</span>
            <span>الرتبة المختارة / الأدنى</span><span dir="ltr">C${cv.fcu} / C${cv.minGradeRequired}</span>
            <span>الغطاء المطلوب</span><span dir="ltr">${cv.requiredCover} mm</span>
            <span>الغطاء الموفر</span><span dir="ltr">${cv.providedCover} mm</span>
            <span>وزن الحديد التقريبي</span><span dir="ltr">${r.metrics.steelKg.toFixed(0)} kg</span>
            <span>حجم الخرسانة</span><span dir="ltr">${r.metrics.concreteVolumeM3.toFixed(2)} m³</span>
          </div>
        </div>
      </div>

      <div class="diagrams-grid">
        <div class="diagram-box">
          <div class="diagram-title">
            <span>مخطط عزوم الانحناء</span>
            <span dir="ltr" style="color:#7dd3fc;">BMD (kN·m)</span>
          </div>
          ${renderBmdSvg(r)}
        </div>
        <div class="diagram-box">
          <div class="diagram-title">
            <span>مخطط قوى القص</span>
            <span dir="ltr" style="color:#6ee7b7;">SFD (kN)</span>
          </div>
          ${renderSfdSvg(r)}
        </div>
        <div class="diagram-box wide">
          <div class="diagram-title">
            <span>المقطع العرضي للتسليح</span>
            <span dir="ltr" style="color:#cbd5e1;">${r.input.b}×${r.input.h} mm</span>
          </div>
          ${renderCrossSectionSvg(r)}
        </div>
      </div>
    `;
  }

  _exposeApi() {
    window.__BEAM_LAB__ = {
      setMode: (mode) => this.setMode(mode),
      loadLevel: (id) => this.loadLevel(id),
      loadPreset: (id) => this.loadPreset(id),
      setInput: (k, v) => this.setInput(k, v),
      runCheck: (instant = true) => this.runCheck({ instant }),
      setView: (mode, instant = true) => this.scene?.setView(mode, instant),
      setOpacity: (v) => {
        this.opacity = v;
        this.scene?.setOpacity(v);
      },
      setReportOpen: (open) => {
        if (open) this._renderReport();
        this.setReportOpen(open);
      },
      setControlsOpen: (open) => this.setControlsOpen(open),
      setTab: (tab) => {
        this.activeTab = tab;
        this.root.querySelectorAll('.tab-btn').forEach((b) =>
          b.classList.toggle('active', b.dataset.tab === tab)
        );
        this._renderControls();
      },
      setTrussTool: (tool) => this.scene?.trussBridge?.setEditTool(tool),
      resetTruss: () => this.scene?.trussBridge?.resetSimulation(),
      runTrussTest: () => this.scene?.trussBridge?.runTest(),
      setTruckWeight: (w) => {
        this.state.truckWeightKN = w;
        this.scene?.trussBridge?.setTruckWeight(w);
      },
      getTrussSummary: () => this.scene?.trussBridge?.getSummary() || this.trussSummary || null,
      getState: () => ({ mode: this.mode, level: this.level.id, input: this.state, allPassed: this.result.allPassed, violations: this.result.violations.length }),
      getStats: () => this.scene?.getStats()
    };
  }
}
