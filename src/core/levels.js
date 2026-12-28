/**
 * Progressive Engineering Challenges (Mode 1: RC Beams — BS 8110-1:1997)
 * Each level starts with an instructive initial state (often with realistic defects
 * so the player learns by inspecting cracks and fixing the BS 8110 violation).
 */

export const BEAM_LEVELS = [
  {
    id: 'level-1',
    badge: 'التحدي 1',
    title: 'كمرة غرفة سكنية',
    subtitle: 'تصميم بسيط الارتكاز — اختبر الانحناء والترخيم',
    brief: 'صمم كمرة بسيطة الارتكاز ببحر 5.0 m لحمل ميت Gk = 14 kN/m وحمل حي Qk = 10 kN/m في بيئة خفيفة (Mild). النموذج الحالي يعاني نقصاً في تسليح الشد — اضغط "فحص التصميم" لرؤية الشروخ!',
    locked: ['supportType', 'span', 'gk', 'qk', 'exposure'],
    initial: {
      supportType: 'simple',
      span: 5.0,
      b: 250,
      h: 450,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      fyv: 250,
      gk: 14,
      qk: 10,
      includeSelfWeight: true,
      tensionCount: 2,
      tensionDia: 12,
      compCount: 2,
      compDia: 10,
      linkDia: 8,
      linkLegs: 2,
      linkSpacing: 250
    }
  },
  {
    id: 'level-2',
    badge: 'التحدي 2',
    title: 'كابولي شرفة معلّقة',
    subtitle: 'عزم سالب + فحص الترخيم الحرج (L/d = 7)',
    brief: 'صمم كمرة كابولية ببحر 2.6 m في بيئة متوسطة (Moderate). انتبه: في الكابولي يقع حديد الشد الرئيسي في الأعلى عند الركيزة الثابتة، ونسبة L/d الأساسية هي 7 فقط!',
    locked: ['supportType', 'span', 'gk', 'qk', 'exposure'],
    initial: {
      supportType: 'cantilever',
      span: 2.6,
      b: 250,
      h: 350,
      cover: 25,
      exposure: 'Moderate',
      fcu: 30,
      fy: 460,
      fyv: 250,
      gk: 12,
      qk: 8,
      includeSelfWeight: true,
      tensionCount: 3,
      tensionDia: 16,
      compCount: 2,
      compDia: 12,
      linkDia: 8,
      linkLegs: 2,
      linkSpacing: 250
    }
  },
  {
    id: 'level-3',
    badge: 'التحدي 3',
    title: 'جسر أحمال ثقيلة (تسليح مزدوج وقص)',
    subtitle: "تجاوز K' = 0.156 وشروخ قص مائلة",
    brief: 'كمرة بحر 6.0 m تحمل أحمالاً ثقيلة (Gk = 34 kN/m، Qk = 26 kN/m). ستلاحظ ظهور حاجة لتسليح الضغط As\' أو زيادة العمق وتكثيف الكانات لمقاومة القص المائل!',
    locked: ['supportType', 'span', 'gk', 'qk', 'exposure'],
    initial: {
      supportType: 'simple',
      span: 6.0,
      b: 250,
      h: 450,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      fyv: 250,
      gk: 34,
      qk: 26,
      includeSelfWeight: true,
      tensionCount: 4,
      tensionDia: 20,
      compCount: 2,
      compDia: 12,
      linkDia: 8,
      linkLegs: 2,
      linkSpacing: 320
    }
  },
  {
    id: 'level-4',
    badge: 'التحدي 4',
    title: 'كمرة مستمرة ساحلية (Severe)',
    subtitle: 'عزوم سالبة عند المساند ومتانة Table 3.3',
    brief: 'كمرة مستمرة في منطقة ساحلية شديدة التعرض (Severe) ببحر 6.5 m. يجب استيفاء متطلبات الغطاء الخرساني ودرجة الخرسانة (Table 3.3) إضافة لمقاومة العزم السالب فوق المساند.',
    locked: ['supportType', 'span', 'gk', 'qk', 'exposure'],
    initial: {
      supportType: 'continuous',
      span: 6.5,
      b: 300,
      h: 500,
      cover: 25,
      exposure: 'Severe',
      fcu: 30,
      fy: 460,
      fyv: 460,
      gk: 22,
      qk: 16,
      includeSelfWeight: true,
      tensionCount: 3,
      tensionDia: 16,
      compCount: 2,
      compDia: 12,
      linkDia: 8,
      linkLegs: 2,
      linkSpacing: 220
    }
  },
  {
    id: 'sandbox',
    badge: 'حر',
    title: 'التصميم الحر (Sandbox)',
    subtitle: 'تحكم كامل بجميع مدخلات BS 8110-1:1997',
    brief: 'عدّل جميع الأبعاد، المواد، المساند، الأحمال، والتسليح بحرية تامة، وشاهد الاستجابة ثلاثية الأبعاد ومخططات BMD و SFD لحظياً.',
    locked: [],
    initial: {
      supportType: 'simple',
      span: 5.5,
      b: 300,
      h: 500,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      fyv: 250,
      gk: 16,
      qk: 12,
      includeSelfWeight: true,
      tensionCount: 4,
      tensionDia: 20,
      compCount: 2,
      compDia: 12,
      linkDia: 10,
      linkLegs: 2,
      linkSpacing: 175
    }
  }
];

export const SOLID_SLAB_PRESETS = [
  {
    id: 'slab-restrained',
    badge: 'ثنائية مقيدة',
    title: 'بلاطة حافتان غير مستمرتين (Table 3.14)',
    subtitle: 'اختبر حديد اللي بالزوايا (Torsion Mats)',
    brief: 'بلاطة 4.0×5.0 m بحافتين متجاورتين غير مستمرتين. جرّب تعطيل حديد اللي (Torsion) أو تقليل السمك لرؤية شروخ الزوايا المائلة والترخيم!',
    initial: {
      lx: 4.0,
      ly: 5.0,
      edgeCondition: 'two_adj_disc',
      h: 150,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      gk: 2.0,
      qk: 3.0,
      shortDia: 10,
      shortSpacing: 175,
      longDia: 10,
      longSpacing: 200,
      topDia: 10,
      topSpacing: 200,
      torsionProvided: false
    }
  },
  {
    id: 'slab-simple',
    badge: 'بسيطة 3.13',
    title: 'بلاطة بسيطة الارتكاز (Table 3.13)',
    subtitle: 'بدون تقييد للزوايا',
    brief: 'بلاطة بسيطة 4.2×4.8 m وفق Table 3.13. قارن عزوم msx و msy واستخدم فحص الترخيم على البحر القصير lx.',
    initial: {
      lx: 4.2,
      ly: 4.8,
      edgeCondition: 'simple',
      h: 175,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      gk: 2.0,
      qk: 3.0,
      shortDia: 12,
      shortSpacing: 150,
      longDia: 10,
      longSpacing: 175,
      topDia: 10,
      topSpacing: 250,
      torsionProvided: false
    }
  },
  {
    id: 'slab-oneway',
    badge: 'اتجاه واحد',
    title: 'بلاطة اتجاه واحد (Table 3.12)',
    subtitle: 'ly / lx > 2.0',
    brief: 'بلاطة مستطيلة 2.8×6.5 m (ly/lx = 2.32 > 2.0) فتتحول تلقائياً إلى One-Way وفق Table 3.12.',
    initial: {
      lx: 2.8,
      ly: 6.5,
      edgeCondition: 'simple',
      h: 150,
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      gk: 2.0,
      qk: 3.0,
      shortDia: 10,
      shortSpacing: 150,
      longDia: 8,
      longSpacing: 250,
      topDia: 8,
      topSpacing: 250,
      torsionProvided: false
    }
  }
];

export const FLAT_SLAB_PRESETS = [
  {
    id: 'flat-punch-fail',
    badge: 'اختراق قص',
    title: 'بلاطة مسطحة — عمود داخلي (Internal)',
    subtitle: 'محيط 1.5d — فحص اختراق العمود',
    brief: 'باكية 6.5×6.5 m بسمك 200 mm وعمود داخلي 350×350 mm بدون كانات قص ثاقب. اضغط "فحص التصميم" لمشاهدة اختراق العمود للبلاطة!',
    initial: {
      lx: 6.5,
      ly: 6.5,
      h: 200,
      cx: 350,
      cy: 350,
      columnLocation: 'internal',
      cover: 25,
      exposure: 'Mild',
      fcu: 35,
      fy: 460,
      fyv: 250,
      gk: 2.5,
      qk: 4.5,
      colStripDia: 16,
      colStripSpacing: 150,
      midStripDia: 12,
      midStripSpacing: 200,
      hasPunchingLinks: false,
      punchLinkDia: 10,
      punchLinkCountPerRim: 12
    }
  },
  {
    id: 'flat-edge',
    badge: 'عمود طرفي',
    title: 'عمود طرفي (Edge — Veff = 1.4Vt)',
    subtitle: 'محيط حرج على 3 جهات',
    brief: 'عمود طرفي على حافة البلاطة بمعامل زيادة عزم β = 1.40 وفق Cl. 3.7.6.2 وسمك 225 mm مع كانات قص ثاقب.',
    initial: {
      lx: 6.0,
      ly: 6.0,
      h: 225,
      cx: 400,
      cy: 400,
      columnLocation: 'edge',
      cover: 25,
      exposure: 'Mild',
      fcu: 35,
      fy: 460,
      fyv: 460,
      gk: 2.5,
      qk: 4.0,
      colStripDia: 16,
      colStripSpacing: 150,
      midStripDia: 12,
      midStripSpacing: 200,
      hasPunchingLinks: true,
      punchLinkDia: 10,
      punchLinkCountPerRim: 12
    }
  },
  {
    id: 'flat-corner',
    badge: 'عمود ركني',
    title: 'عمود ركني (Corner — Veff = 1.25Vt)',
    subtitle: 'محيط حرج على جهتين',
    brief: 'عمود ركني بمعامل زيادة عزم β = 1.25. لاحظ تقلص المحيط الحرج 1.5d إلى جهتين فقط.',
    initial: {
      lx: 6.0,
      ly: 6.0,
      h: 225,
      cx: 350,
      cy: 350,
      columnLocation: 'corner',
      cover: 25,
      exposure: 'Mild',
      fcu: 35,
      fy: 460,
      fyv: 460,
      gk: 2.0,
      qk: 4.0,
      colStripDia: 16,
      colStripSpacing: 175,
      midStripDia: 12,
      midStripSpacing: 200,
      hasPunchingLinks: true,
      punchLinkDia: 10,
      punchLinkCountPerRim: 8
    }
  }
];

export const STAIR_PRESETS = [
  {
    id: 'stair-standard',
    badge: 'درج قياسي',
    title: 'قلبة درج وبسطة (Section 3.10)',
    subtitle: 'فحص الراحة 2R+G وتداخل الحديد',
    brief: 'درج سكني بقائمة R = 165 mm ونائمة G = 280 mm (2R+G = 610 mm ✓). شاهد الوزن الذاتي على المائل وتداخل الحديد عند التقاء القلبة بالبسطة.',
    initial: {
      riser: 165,
      going: 280,
      waist: 175,
      flightLength: 2.8,
      landingLength: 1.4,
      width: 1.2,
      supportType: 'simple',
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      gkFinish: 1.5,
      qk: 3.0,
      mainDia: 12,
      mainSpacing: 150,
      secDia: 10,
      secSpacing: 250
    }
  },
  {
    id: 'stair-unsafe',
    badge: 'تحدي درج',
    title: 'درج حاد وضعيف السمك',
    subtitle: 'مخالفة 2R+G وفشل انحناء وترخيم',
    brief: 'هذا الدرج يعاني من انحدار حاد مخالف لشرط الراحة (2R+G > 700mm) وسمك مائل قليل — عدّل الأبعاد والتسليح لجعل الدرج آمناً ومريحاً!',
    initial: {
      riser: 220,
      going: 270,
      waist: 120,
      flightLength: 3.4,
      landingLength: 1.6,
      width: 1.2,
      supportType: 'simple',
      cover: 25,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      gkFinish: 1.5,
      qk: 4.0,
      mainDia: 10,
      mainSpacing: 225,
      secDia: 8,
      secSpacing: 300
    }
  }
];

export const COLUMN_PRESETS = [
  {
    id: 'col-short-ok',
    badge: 'عمود قصير',
    title: 'عمود مقيد قصير (Braced Short)',
    subtitle: 'Table 3.19 — آمن ومتوازن',
    brief: 'عمود 300×400 mm بارتفاع صافي 3.2 m وحالات نهايات (1 و 1) مقيد جانبياً (Braced). لاحظ نسبة النحافة le/b < 15.',
    initial: {
      b: 300,
      h: 400,
      lo: 3.2,
      isBraced: true,
      topEnd: 1,
      bottomEnd: 1,
      cover: 30,
      exposure: 'Mild',
      fcu: 35,
      fy: 460,
      N_kN: 1200,
      M_kNm: 85,
      barCount: 6,
      barDia: 20,
      linkDia: 8,
      linkSpacing: 200
    }
  },
  {
    id: 'col-slender-buckle',
    badge: 'انبعاج نحيف',
    title: 'عمود نحيف غير مقيد (Buckling)',
    subtitle: 'Table 3.20 / 3.21 — Madd = N·au',
    brief: 'عمود نحيف غير مقيد جانبياً (Unbraced) بارتفاع 4.4 m! اضغط "فحص التصميم" لمشاهدة الانبعاج الجانبي الناتج عن العزم الإضافي Madd.',
    initial: {
      b: 250,
      h: 300,
      lo: 4.4,
      isBraced: false,
      topEnd: 2,
      bottomEnd: 1,
      cover: 30,
      exposure: 'Mild',
      fcu: 30,
      fy: 460,
      N_kN: 950,
      M_kNm: 65,
      barCount: 6,
      barDia: 16,
      linkDia: 8,
      linkSpacing: 220
    }
  },
  {
    id: 'col-crush',
    badge: 'سحق محوري',
    title: 'تجاوز التحمل المحوري Nuz',
    subtitle: 'Crushing — 0.45fcu·Ac + 0.95fy·Asc',
    brief: 'حمل محوري ضخم يفوق سعة المقطع Nuz! شاهد تشققات السحق الخرساني حول العمود.',
    initial: {
      b: 250,
      h: 250,
      lo: 3.0,
      isBraced: true,
      topEnd: 1,
      bottomEnd: 1,
      cover: 30,
      exposure: 'Mild',
      fcu: 25,
      fy: 460,
      N_kN: 1850,
      M_kNm: 40,
      barCount: 4,
      barDia: 16,
      linkDia: 8,
      linkSpacing: 200
    }
  }
];

export const PAD_PRESETS = [
  {
    id: 'pad-safe',
    badge: 'قاعدة آمنة',
    title: 'قاعدة منفصلة فوق نظافة (Blinding)',
    subtitle: 'Cl. 3.3.1.4 — غطاء ≥ 40mm',
    brief: 'قاعدة 2.4×2.4×0.55 m فوق خرسانة نظافة Blinding بقدرة تحمل تربة qa = 200 kN/m². جميع فحوصات التربة والانحناء والقص (1.0d / 1.5d) محققة.',
    initial: {
      L: 2.4,
      B: 2.4,
      h: 550,
      cx: 400,
      cy: 400,
      gk: 650,
      qk: 350,
      qa: 200,
      hasBlinding: true,
      cover: 50,
      exposure: 'Moderate',
      fcu: 35,
      fy: 460,
      barDiaX: 16,
      barSpacingX: 150,
      barDiaY: 16,
      barSpacingY: 150
    }
  },
  {
    id: 'pad-soil-fail',
    badge: 'هبوط تربة',
    title: 'فشل التربة ونقص الغطاء (بدون نظافة)',
    subtitle: 'SLS > qa وغطاء < 75mm',
    brief: 'قاعدة صغيرة بدون خرسانة نظافة (تُصب مباشرة على التربة، المطلوب غطاء ≥ 75 mm!) — اضغط "فحص التصميم" لمشاهدة هبوط القاعدة.',
    initial: {
      L: 1.8,
      B: 1.8,
      h: 400,
      cx: 350,
      cy: 350,
      gk: 650,
      qk: 400,
      qa: 180,
      hasBlinding: false,
      cover: 45,
      exposure: 'Moderate',
      fcu: 35,
      fy: 460,
      barDiaX: 12,
      barSpacingX: 200,
      barDiaY: 12,
      barSpacingY: 200
    }
  },
  {
    id: 'pad-punch-fail',
    badge: 'قص ثاقب',
    title: 'اختراق عمود للقاعدة (Punching 1.5d)',
    subtitle: 'سمك غير كافٍ — Cl. 3.11.3.4',
    brief: 'قاعدة عريضة ولكن بسمك قليل 275 mm تحت حمل عالٍ — يفشل القص الثاقب عند محيط 1.5d ويخترق العمود القاعدة!',
    initial: {
      L: 2.8,
      B: 2.8,
      h: 275,
      cx: 300,
      cy: 300,
      gk: 950,
      qk: 550,
      qa: 220,
      hasBlinding: true,
      cover: 50,
      exposure: 'Moderate',
      fcu: 30,
      fy: 460,
      barDiaX: 16,
      barSpacingX: 175,
      barDiaY: 16,
      barSpacingY: 175
    }
  }
];

export const TRUSS_PRESETS = [
  {
    id: 'truss-pratt',
    badge: 'برات (Pratt)',
    title: 'جسر برات معدني (Pratt Truss)',
    subtitle: 'بحر 12 m — متوازن للأحمال القياسية',
    brief: 'جسر برات قياسي ببحر 12 m فوق الوادي. استخدم أدوات التحرير لإضافة أو حذف عقد وعناصر، أو اضغط "اختبار التحميل" لعبور الشاحنة!',
    initial: { kind: 'pratt', truckWeightKN: 180 }
  },
  {
    id: 'truss-warren',
    badge: 'وارن (Warren)',
    title: 'جسر وارن مثلثات متساوية',
    subtitle: 'توزيع فعّال للشد والضغط',
    brief: 'جسر وارن بكفاءة ممتازة لعناصر الضغط (الأخضر) والشد (الأحمر). جرّب زيادة وزن الشاحنة حتى نقطة الانهيار!',
    initial: { kind: 'warren', truckWeightKN: 210 }
  },
  {
    id: 'truss-weak',
    badge: 'تجربة انهيار',
    title: 'جسر معدني ضعيف (قابل للانهيار)',
    subtitle: 'فيزياء cannon-es الواقعية!',
    brief: 'مقاطع الحديد هنا نحيفة للغاية — اضغط "اختبار التحميل" لمشاهدة وميض التحذير ثم انهيار الجسر وسقوط الشاحنة في الوادي!',
    initial: { kind: 'weak', truckWeightKN: 240 }
  }
];

