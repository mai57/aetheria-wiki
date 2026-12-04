/* ================= damage simulator: attack skills + awakening stones =================
   Inserted into template.html by build.py (after CATS is defined, before ORDER).
   Everything is relative: damage is in "% of ATK/MATK" unless the player calibrates with
   one real damage number, because the game's ATK -> damage formula runs on the server. */
const STONES = DATA.stones.list || [];
const stoneById = new Map(STONES.map(s => [s.id, s]));
const TIERS = ['common', 'rare', 'epic', 'legendary'];
const UNLOCK = (DATA.stones.unlock || [{skillLevel:5}, {skillLevel:10}, {skillLevel:10}]).map(u => u.skillLevel);
const PER_LV = DATA.stones.level?.perLevelMainPercent ?? 4, STONE_MAXLV = DATA.stones.level?.maxLevel ?? 5;
// levels above 5 come from extending at the Rune Sage: +3% of the Lv.1 value each (fits Executioner ✦ Prey epic Lv.6 = 451, Brutality epic Lv.8 = 508.8)
const EXT = DATA.stones.level?.extend || {}, EXT_PER = EXT.perLevelMainPercent ?? 3;
const EXT_MAX = Math.max(STONE_MAXLV, 8, ...Object.values(EXT.maxByTier || {}));   // an epic Lv.8 was seen in game although the data says epic goes to 7
const lvMul = l => 1 + (PER_LV * (Math.min(l, STONE_MAXLV) - 1) + EXT_PER * Math.max(0, l - STONE_MAXLV)) / 100;
const stoneName = st => st.name || st.thai || st.id;
const isWhole = st => (st.conditions || []).some(c => c.startsWith('ใส่ได้สกิลละ 1 ก้อน'));
// extra hits whose stone says "ดาเมจที่ตีเพิ่มคูณศิลาเพิ่มดาเมจทั้งสกิลด้วย แต่ไม่ได้ + จาก Trauma / Arcane Flow / ศิลาเสริม / โบนัสบอส" (Chain, Fork, Piercing, Cleave, Meteor Shower)
// re-casts by the statue / shadow / Echo / Unleash: stones whose condition says they also work "การร่ายซ้ำจากรูปปั้น / ภาพลวง / Echo / Unleash ด้วย"
// (Meteor Shower, Chain, Cleave…) add their extra hits to every re-cast too, from the re-cast's own damage (no whole-skill stone on re-casts)
// — unless the re-cast stone says it is a bare skill ("…เป็นสกิลเปล่า ไม่นับศิลาดาเมจอื่น", all of them since the 29 Nov 2026 patch)
const RECAST = new Set(['mirage', 'spell-totem', 'unleash', 'spell-echo']);
const onRecast = st => !RECAST.has(st.id) && (st.conditions || []).some(c => c.includes('การร่ายซ้ำจากรูปปั้น / ภาพลวง / Echo / Unleash ด้วย'));
const extraTimesWhole = st => (st.conditions || []).some(c => c.startsWith('ดาเมจที่ตีเพิ่มคูณศิลา'));
const rng = (re, t, d) => { const m = (t || '').match(re); return m ? (m[2] ? (+m[1] + +m[2]) / 2 : +m[1]) : d; };
// Fire Dragon (2 Dec 2026): dragon head X% of the skill, then the ground burns everyone in the circle every 1 s for P% of the skill
const fireDragon = (X, T, e, sec0) => {
  const p = rng(/ครั้งละ (\d+)% ของดาเมจสกิล/, T, 25), sec = rng(/(\d+) วิ เผา/, T, sec0);
  return {set:X / 100, post:p / 100 * sec * e.N, note:`หัวมังกร X% + ไฟลุก ${p}% × ${sec} วิ ทุกตัวในวง`};
};
const SIM_TAGS = ['attack','physical','spell','melee','projectile','area','multihit','casttime','elemental','endow','fire','water','wind','earth','holy','poison','dark','trap','movement','stealth','longcd'];
const TAG_TH = {attack:'โจมตี', physical:'กายภาพ', spell:'เวท', melee:'ประชิด', projectile:'ยิง/กระสุน', area:'วง/พื้นที่', multihit:'ตีหลายครั้ง', casttime:'มีเวลาร่าย', elemental:'มีธาตุ', endow:'เคลือบธาตุ', fire:'ไฟ', water:'น้ำ', wind:'ลม', earth:'ดิน', holy:'ศักดิ์สิทธิ์', poison:'พิษ', dark:'มืด', trap:'กับดัก', movement:'เคลื่อนที่', stealth:'ซ่อนตัว', longcd:'คูลยาว'};

function skillInfo(s){
  const row = re => (s.rows || []).find(r => re.test(r.label));
  const per = row(/^ดาเมจต่อครั้ง/); if (!per) return null;
  const hits = row(/^จำนวนครั้ง$/), cd = row(/^คูลดาวน์/);
  const facts = (s.facts || []).join(' | '), all = facts + ' ' + (s.description || '');
  const val = (r, i) => r ? (parseFloat(String(r.values[Math.min(i, r.values.length - 1)]).replace(/[^\d.]/g, '')) || 0) : null;
  const elTh = (facts.match(/ดาเมจ(?:กายภาพ|เวท) ธาตุ(\S+)/) || [])[1];
  const el = Object.keys(EL).find(k => EL[k] === elTh) || 'neutral';
  const physical = /ดาเมจกายภาพ/.test(facts), spell = /ดาเมจเวท/.test(facts);
  const rm = facts.match(/ระยะ (\d+) ช่อง/), range = rm ? +rm[1] : (/ระยะโจมตีของอาวุธ/.test(facts) ? 1 : 0);
  const rangedFlag = /นับเป็นระยะไกล/.test(facts);
  const area = /วงรัศมี|รูปกรวย|จุดบนพื้น|ตัวเอง \/ รอบตัว|แนวยาว|แนวตรง/.test(all);
  const cm = facts.match(/ร่าย ([\d.]+) วิ(?: \+ ร่ายตายตัว ([\d.]+) วิ)?/);
  const cast = cm ? +cm[1] + (+cm[2] || 0) : 0, castV = cm ? +cm[1] : 0, castF = cm ? +cm[2] || 0 : 0;
  const statCast = /ลดตาม DEX/.test(facts);   // variable part × (1 − (2×DEX + INT) ÷ 350)
  const maxHits = hits ? Math.max(...hits.values.map(x => parseFloat(x) || 1)) : 1;
  const tags = new Set(['attack']);
  if (physical) tags.add('physical');
  if (spell) tags.add('spell');
  if (area) tags.add('area');
  if (physical && !rangedFlag && range <= 3) tags.add('melee');
  if (!area && (rangedFlag || range >= 4)) tags.add('projectile');
  if (maxHits > 1) tags.add('multihit');
  if (cast > 0) tags.add('casttime');
  if (el !== 'neutral') { tags.add('elemental'); tags.add(el === 'shadow' ? 'dark' : el); }
  if (/เคลือบอาวุธ/.test(facts)) tags.add('endow');
  if (/กับดัก/.test(s.description || '')) tags.add('trap');
  if (/ซ่อนตัว/.test(all)) tags.add('stealth');
  if (cd && Math.max(...cd.values.map(x => parseFloat(x) || 0)) >= 15) tags.add('longcd');
  return {s, per, area, el, cast, castV, castF, statCast, guess:tags, mag:/MATK/.test(per.label), levels:per.values.length,
    at: lv => ({pct:val(per, lv - 1), n:hits ? val(hits, lv - 1) : 1, cd:cd ? val(cd, lv - 1) : 0})};
}
const SIM_SKILLS = SB.skills.map(skillInfo).filter(Boolean);
const simById = new Map(SIM_SKILLS.map(i => [i.s.id, i]));
const fitsStone = (st, tags) => { const r = st.requires || {}; return (r.all || []).every(t => tags.has(t)) && (!r.any || r.any.some(t => tags.has(t))) && !(r.not || []).some(t => tags.has(t)); };

// numbers of one stone at a tier / stone level / roll
// vary: the variant's main value is the normal one × its factor, and its tooltip text replaces the normal one
function stoneNums(st, tier, lv, roll, val, vary){
  const t = st.tiers.find(x => x.tier === tier) || st.tiers[st.tiers.length - 1];
  const v = vary && VARS.get(st.id), vt = v && (v.tiers.find(x => x.tier === t.tier) || v.tiers[v.tiers.length - 1]);
  const text = vt ? vt.text : t.text, f = v ? VARIANT[v.id]?.f ?? 1 : 1;
  if (val > 0) return {X:val, raw:val, text, real:true};
  const [a, b] = t.main, base = (roll === 'min' ? a : roll === 'max' ? b : (a + b) / 2) * f;
  return {X: base * lvMul(lv), raw: base, text};
}

/* Each modelled stone returns how it changes one cast. Units:
   plus  = bonus added to the whole-skill multiplier (1 = +100%)
   pre   = extra damage in "skill damage before stones" units, summed over all targets
   post  = extra damage in "skill damage after the whole-skill stone" units, summed over all targets */
const MODEL = {
  // whole-skill stones (one per skill)
  // confirmed in game (epic +5, 233.2%): the skill comes out as 2 rounds at X% each, no normal round
  multistrike: (X, T) => ({repeat:2, repeatX:X / 100, cdMul:1 + rng(/คูลดาวน์ \+(\d+)%/, T, 20) / 100, note:'สกิลออก 2 รอบ รอบละ X% (ยืนยันกับในเกมแล้ว)'}),
  ruthless: X => ({ruthless:X / 100, note:'ทุกครั้งที่ 3 ×X อื่น ๆ −5%'}),
  concentrate: X => ({plus:X / 100, note:'พื้นที่ −1 ช่อง (ไม่ได้คิดว่าโดนมอนน้อยลง)'}),
  aftershock: (X, T, e) => ({post:X / 100 * e.skillT}),
  static: (X, T, e) => { const k = rng(/(\d+)(?:-(\d+))? ตัว \(ระยะกระโดด/, T, 2); return {post:X / 100 * (e.N > 1 ? Math.min(k, e.N - 1) : 0.5)}; },
  'elemental-focus': X => ({plus:X / 100}),
  'arcane-flow': X => ({arcane:X / 100, note:'บัฟ 5 วิหลังร่าย — ครั้งแรกยังไม่ได้'}),
  'controlled-destruction': X => ({plus:X / 100, castMul:1.2}),
  brutality: X => ({sep:1 + X / 100, neutral:true, note:'ตีเป็นไร้ธาตุเสมอ (ตัวคูณธาตุ = 1)'}),
  executioner: (X, T, e) => { const third = rng(/ดาเมจ \+(\d+)(?:-(\d+))?% กับทุกเป้า/, T, X / 3), below = rng(/ต่ำกว่า (\d+)%/, T, 50);
    if (e.oneHit) return {plus:third / 100, note:'ตีทีเดียวตาย: เป้าเลือดเต็มตอนโดนตี ได้แค่ส่วน "กับทุกเป้า"'};
    return {plus:(third + (X - third) * below / 100) / 100, note:`เฉลี่ยตามเลือดเป้า: ต่ำกว่า ${below}% ได้เต็ม`}; },
  bloodlust: (X, T, e) => ({plus:e.bleed ? X / 100 : 0, note:e.bleed ? 'เป้าเลือดไหลจากศิลาฝังบาดแผล' : 'ต้องใส่คู่ศิลาฝังบาดแผล ไม่งั้นไม่ทำงาน'}),
  volley: (X, T, e) => ({post:X / 100}),
  'far-shot': X => ({plus:X / 200, note:'คิดที่ระยะกลาง ได้ครึ่งหนึ่ง'}),
  'point-blank': (X, T, e) => ({plus:e.near ? X / 100 : -0.15}),
  epicenter: (X, T, e) => ({primary:X / 100}),
  overcharge: (X, T, e) => ({hitsAdd:1, plus:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100 * e.lvScale, cdMul:1 + X / 100 / e.lvScale}),
  combo: X => ({combo:X / 100, note:'ทุกครั้งที่ 5 ในการร่าย คริแน่นอน + ดาเมจคริ X%'}),
  flurry: X => ({plus:X / 100}),
  'focused-channel': X => ({plus:X / 100, castMul:1.2}),
  shatter: (X, T, e) => ({plus:e.frozen ? X / 100 : 0, note:e.frozen ? '' : 'ต้องให้เป้าแข็งก่อน'}),
  'trap-support': X => ({plus:X / 100, note:'ต้องวางล่วงหน้าเป็นกับดัก'}),
  archmage: X => ({plus:X / 100, note:'SP +80%'}),
  pinpoint: X => ({plus:X / 100}),
  jackpot: (X, T) => { const p = rng(/โอกาส (\d+)%/, T, 7) / 100; return {jackpot:1 + p * (X - 1), note:`ค่าเฉลี่ย: โอกาส ${p * 100}% คูณ ×X`}; },
  'fire-dragon': (X, T, e) => fireDragon(X, T, e, 4),
  berserk: (X, T, e) => ({plus:X / 100 * Math.min(1, Math.max(0, (90 - e.myHp) / 60))}),
  // support stones whose in-game tooltip says their "ดาเมจสกิลนี้ +P%" is taken from the damage before stones and added on,
  // not multiplied by whole-skill stones (checked 26 Nov 2026): out = P in the same units as the skill-damage pool
  precision: (X, T) => ({critAdd:X, out:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'Critical +X ทั้งสกิล · ดาเมจ +P% บวกนอกศิลาทั้งสกิล (tooltip)'}),
  cull: (X, T) => ({out:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'ดาเมจ +P% บวกนอกศิลาทั้งสกิล (tooltip) · ฆ่าทันทีตอนเลือดต่ำไม่ได้คิด'}),
  swift: (X, T) => ({castMul:Math.max(0, 1 + X / 100), out:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'ร่ายเร็วขึ้น · ดาเมจ +P% บวกนอกศิลาทั้งสกิล (tooltip)'}),
  // support stone: cooldown −X% (adds to other cooldown cuts) and the tier's own flat "ดาเมจสกิลนี้ +P%"
  // (no tooltip checked yet for this one, so its +P% is still multiplied like before)
  'cooldown-recovery': (X, T) => ({plus:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, cdCut:X / 100, note:'คูลดาวน์ −X% และดาเมจตามที่เขียนในศิลา'}),
  'charged-cast': X => ({plus:X / 100, castAdd:2.4, note:'ชาร์จ 3 ขั้น +2.4 วิ'}),
  'divine-dice': X => ({plus:X / 100, note:'ธาตุสุ่มทุกครั้ง (ไม่ได้คิดตัวคูณธาตุ)'}),
  'party-combo': (X, T, e) => ({post:e.party ? X / 100 * e.N : 0, note:e.party ? '' : 'ต้องตีพร้อมปาร์ตี้'}),
  'time-bomb': (X, T, e) => ({post:X / 100 * e.N, cdMul:1.1}),
  'gold-rush': X => ({plus:X / 100, note:'Zeny +400%'}),
  // ---- added 27 Nov 2026 ----
  // Second Wind: chance to reset the cooldown ≈ the cooldown cut by that chance on average; +P% like Cooldown Recovery (tooltip not checked)
  'second-wind': (X, T) => ({cdCut:X / 100, plus:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'เฉลี่ย: โอกาสรีเซ็ตคูลดาวน์ ≈ คูลดาวน์ลดเท่าโอกาส · ติดเฉพาะตอนกดเอง'}),
  spread: X => ({plus:X / 100, note:'พื้นที่ +1 ช่อง — ปรับ "มอนในระยะ" เอง'}),
  // explosion = X% of the dead monster's Max HP; with one-hit kills Max HP ≈ the killing hit. A single-target skill's kill hits the other N−1
  detonate: (X, T, e) => ({post:e.oneHit && e.skillT === 1 ? X / 100 * (e.N - 1) : 0, note:!e.oneHit ? 'คิดเฉพาะโหมดตีทีเดียวตาย (ต้องรู้ HP มอน)' : e.skillT > 1 ? 'สกิลวงฆ่าทุกตัวพร้อมกัน ระเบิดไม่มีตัวให้โดน' : 'ถือว่า HP มอน ≈ ดาเมจที่ฆ่า · ไม่ได้คิดระเบิดต่อทอด'}),
  // seals: one every ~3 s (game text only says "every few seconds"), full at 2–3 → released on the next cast
  unleash: (X, T, e) => ({preTime:{dur:2.5 * 3, every:3, per:X / 100 * e.skillT}, note:'ถือว่าได้ผนึกทุก 3 วิ เต็ม 2.5 ดวง (เกมบอกแค่ "ทุกไม่กี่วิ") · ติดเฉพาะตอนกดเอง'}),
  'landing-blast': (X, T, e) => ({pre:X / 100 * e.N, note:'ถือว่ามอนทุกตัวอยู่รอบจุดลง'}),
  'cluster-trap': (X, T) => ({directMul:2 * (1 - rng(/ดาเมจกับดัก -(\d+)%/, T, 30) / 100), note:'ถือว่ากับดักทั้ง 2 อันโดน'}),
  sanctify: (X, T, e) => ({directMul:e.undead ? 1 + X / 100 : 1, note:e.undead ? '' : 'ได้เฉพาะเป้าอันเดด / ปีศาจ (ติ๊ก "เป้าเป็นอันเดด / ปีศาจ")'}),
  penetration: (X, T, e) => ({pen:X / 100, note:e.elMult < 1 ? 'ลดโทษการต้านธาตุ' : 'ได้เฉพาะเป้าที่ต้านธาตุ (ตัวคูณธาตุต่ำกว่า 1)'}),
  // Element Shift: set "ตัวคูณธาตุ" to the new element; common −5%, rare+ +X% on targets weak to it
  convert: (X, T, e) => ({directMul:X <= 0 ? 0.95 : e.elMult > 1 ? 1 + X / 100 : 1, note:'ตั้ง "ตัวคูณธาตุ" เป็นธาตุใหม่เอง' + (X > 0 && e.elMult <= 1 ? ' · โบนัสได้เฉพาะเป้าที่แพ้ธาตุ' : '')}),
  // extra hits, based on damage before stones
  chain: (X, T, e) => ({pre:X / 100 * Math.min(rng(/ทีละตัว (\d+) ตัว/, T, 2), e.N - 1)}),
  fork: (X, T, e) => ({pre:X / 100 * Math.min(2, e.N - 1)}),
  piercing: (X, T, e) => ({pre:X / 100 * (e.N - 1)}),
  cleave: (X, T, e) => ({pre:X / 100 * (e.N - 1)}),
  'spell-echo': (X, T, e) => ({pre:X / 100 * e.skillT, cdMul:1.3}),
  'spell-cascade': (X, T, e) => ({pre:X / 100 * e.N}),
  'meteor-core': (X, T, e) => ({pre:X / 100 * e.N}),
  returning: (X, T, e) => ({pre:X / 100 * e.N}),
  mirage: (X, T, e) => ({preTime:{dur:4, every:1, per:X / 100 * e.skillT}, note:'ร่างเงาใช้สกิลซ้ำทุก 1 วิ นาน 4 วิ'}),
  'spell-totem': (X, T, e) => ({preTime:{dur:8, every:1.2, per:X / 100 * e.skillT}, cdMul:1.3}),
  'blade-storm': (X, T, e) => ({preTime:{dur:4, every:0.5, per:X / 100 * e.N}}),
  'storm-follow': (X, T, e) => ({preTime:{dur:rng(/อีก (\d+)-(\d+) วิ/, T, 3), every:1, per:X / 100 * e.N}}),
  'meteor-shower': (X, T, e) => ({pre:X / 100 * Math.min(2 * e.N, rng(/(\d+)-(\d+) ลูก/, T, 6)), cdMul:1.2}),
  'scatter-rain': (X, T, e) => ({pre:X / 100 * rng(/(\d+)-(\d+) จุด/, T, 7) * Math.min(1, e.N / 2), note:'ถือว่าครึ่งหนึ่งของจุดตกโดนมอน (ถ้ามอน 1 ตัว)'}),
  'fan-shot': (X, T, e) => ({pre:X / 100 * Math.min(rng(/ลูกเพิ่ม (\d+)-(\d+) ลูก/, T, 3), e.N - 1)}),
  'nova-burst': (X, T, e) => ({pre:X / 100 * e.N, cdMul:1.15}),
  shockwave: (X, T, e) => ({pre:X / 100 * (e.N - 1)}),
  // status stones that turn into damage
  impale: X => ({dot:{pct:X / 100, sec:4}, bleed:true}),
  ignite: X => ({dot:{pct:X / 100, sec:3}}),
  trauma: X => ({trauma:X / 100, delayMul:1.15, note:'ซ้อน 1 ชั้นต่อครั้งที่ตีโดน สูงสุด 10 ชั้น (หายถ้าไม่ได้ตี 4 วิ)'}),
  hex: X => ({hex:X / 100, note:'เป้ารับดาเมจเพิ่ม 4 วิ'}),
  proliferation: () => ({directMul:0.85, note:'ดาเมจตรง −15% (ส่วนสถานะที่ลามไม่ได้คิด)'}),
};
/* Variant stones (5% roll): f = main value vs the normal stone (from the game's own variant text),
   m = how the variant changes the mechanic; without m the normal model is used */
const VARIANT = {
  'chain-split': {f:1, m:(X, T, e) => ({pre:X / 100 * Math.min(rng(/พร้อมกัน (\d+) ตัว/, T, 2), e.N - 1)})},
  'jackpot-steady': {f:0.5},
  'cooldown-recovery-rapid': {f:2},
  // big meteors hit 2 cells around: monsters in the pack are taken to get their max 2 each
  'meteor-heavy': {f:2.2, m:(X, T, e) => ({pre:X / 100 * 2 * e.N, cdMul:1.2, note:'ดาวตกยักษ์ 3 ลูก รัศมี 2 ช่อง: ถือว่ามอนในกลุ่มโดนครบตัวละ 2 ลูก'})},
  'blade-wide': {f:1, m:(X, T, e) => ({preTime:{dur:3, every:0.5, per:X / 100 * e.N}, note:'หมุน 3 วิ รัศมีกว้างขึ้น'})},
  // Tamed: 60% of the normal value, but the skill keeps its weapon / endow element
  // 29 Nov 2026 patch: full value on neutral hits, 60% (and keeps the element) on elemental hits; may go with Element Shift
  'brutality-tamed': {f:1, m:(X, T, e) => { const neu = e.skillEl === 'neutral' && e.elMult === 1;
    return {sep:1 + X / 100 * (neu ? 1 : 0.6), note:neu ? 'ตีไร้ธาตุ: ได้ค่าเต็ม (สกิลไร้ธาตุและตัวคูณธาตุ 1 = ถือว่าไม่มีเอ็นโดว)' : 'ตีมีธาตุ: ได้ 60% และยังได้ธาตุนั้น'}; }},
  'berserk-calm': {f:1, m:(X, T, e) => ({plus:X / 100 * Math.min(1, Math.max(0, (e.myHp - 50) / 40)), note:'เต็มค่าที่ HP 90% ขึ้นไป หมดที่ 50%'})},
  'executioner-prey': {f:1, m:(X, T, e) => { const third = rng(/ดาเมจ \+(\d+)(?:-(\d+))?% กับทุกเป้า/, T, X / 3), above = rng(/มากกว่า (\d+)%/, T, 70);
    if (e.oneHit) return {plus:X / 100, note:`ตีทีเดียวตาย: เป้าเลือดเต็ม (มากกว่า ${above}%) ได้เต็มทุกครั้ง`};
    return {plus:(third + (X - third) * (100 - above) / 100) / 100, note:`เฉลี่ยตามเลือดเป้า: มากกว่า ${above}% ได้เต็ม`}; }},
  'multistrike-triple': {f:0.697, m:(X, T) => ({repeat:3, repeatX:X / 100, cdMul:1 + rng(/คูลดาวน์ \+(\d+)%/, T, 10) / 100, note:'สกิลออก 3 รอบ รอบละ X%'})},
  'flurry-opener': {f:1.1},
  // Deadly: crit damage +25/30/35/40% by tier (+1% per stone level above 1; +2% per refine not counted) instead of Critical
  'precision-deadly': {f:1, m:(X, T, e) => ({critDmgAdd:rng(/ดาเมจคริ \+(\d+)%/, T, 25) + Math.round((e.lvScale - 1) * 100 / PER_LV), out:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'ดาเมจคริเพิ่ม แทน Critical · ดาเมจ +P% บวกนอกศิลาทั้งสกิล'})},
  'cull-reaper': {f:1.5},
  'swift-blitz': {f:1, m:(X, T) => ({castMul:Math.max(0, 1 - rng(/เวลาร่ายสกิลนี้ -(\d+)%/, T, 45) / 100), out:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'ร่ายเร็วขึ้น 45% · ดาเมจ +P% บวกนอกศิลาทั้งสกิล'})},
  'trauma-quick': {f:2.2, m:X => ({trauma:X / 100, traumaMax:5, traumaReset:3, delayMul:1.15, note:'สูงสุด 5 ชั้น (หายถ้าไม่ได้ตี 3 วิ)'})},
  'spell-totem-giant': {f:2.2, m:(X, T, e) => ({preTime:{dur:8, every:2.4, per:X / 100 * e.skillT}, cdMul:1.3})},
  'mirage-assassin': {f:3.6, m:(X, T, e) => ({preTime:{dur:1.2, every:1.2, per:X / 100 * e.skillT, onCast:true}, note:'ร่างเงาพุ่งใส่ครั้งเดียวต่อการกด (ออกได้ทุก 1.2 วิ)'})},
  'time-bomb-short-fuse': {f:1},
  'aftershock-double': {f:0.55, m:(X, T, e) => ({post:2 * X / 100 * e.skillT, note:'พื้นสั่น 2 ครั้ง ครั้งละ X%'})},
  'storm-follow-anchor': {f:0.75, m:(X, T, e) => ({preTime:{dur:6, every:1, per:X / 100 * e.N}, note:'พื้นที่ค้างตรงที่ร่าย 6 วิ (ถือว่ามอนยังอยู่ในวง)'})},
  'ignite-smolder': {f:0.55, m:X => ({dot:{pct:X / 100, sec:6}})},
  'impale-deep': {f:2.2, m:X => ({dot:{pct:X / 100, sec:2}, bleed:true})},
  'fork-scatter': {f:0.55, m:(X, T, e) => ({pre:X / 100 * Math.min(4, e.N - 1)})},
  'fire-dragon-blaze': {f:0.75, m:(X, T, e) => fireDragon(X, T, e, 6)},
  'divine-dice-loaded': {f:1},
  'combo-rhythm': {f:0.66, m:X => ({combo:X / 100, comboEvery:3, note:'ทุกครั้งที่ 3 ในการร่าย คริแน่นอน + ดาเมจคริ X%'})},
  'arcane-flow-tide': {f:1.3, m:(X, T) => { const p = rng(/โอกาส (\d+)%/, T, 70); return {tide:{x:X / 100, p:p / 100, dur:10, out:/ไม่คูณกับศิลาอื่น/.test(T)}, note:`โอกาส ${p}% ต่อการร่าย บัฟ 10 วิ — ครั้งแรกยังไม่ได้`}; }},
  'cleave-wide': {f:1},   // range 5 instead of 3, same damage as the normal stone (variant text)
  'ruthless-quick': {f:0.85, m:X => ({ruthless:X / 100, ruthlessEvery:2, note:'ทุกครั้งที่ 2 ×X อื่น ๆ −5%'})},
  'concentrate-loose': {f:0.5, m:X => ({plus:X / 100, note:'ไม่ลดพื้นที่'})},
  'static-web': {f:0.66, m:(X, T, e) => ({post:X / 100 * (e.N > 1 ? Math.min(5, e.N - 1) : 0.5)})},
  'elemental-focus-tempered': {f:0.55},
  'spell-echo-twin': {f:0.55, m:(X, T, e) => ({pre:2 * X / 100 * e.skillT, cdMul:1.3, note:'ร่ายซ้ำ 2 ครั้ง ครั้งละ X%'})},
  'volley-rain': {f:0.55, m:X => ({post:2 * X / 100, note:'ยิงซ้ำ 2 ลูก ลูกละ X%'})},
  'scatter-rain-focus': {f:1.85, m:(X, T, e) => ({pre:X / 100 * 4 * (e.N > 1 ? Math.min(e.N, 2) : 0.75), note:'ตก 4 จุดวงแคบ (ถือว่าโดนเป้า 3 ใน 4 จุดถ้ามอน 1 ตัว)'})},
  'proliferation-plague': {f:0.65},
  'point-blank-close': {f:0.75, m:(X, T, e) => ({plus:e.near ? X / 100 : -0.25, note:'นับใกล้ถึง 5 ช่อง ไกลกว่านั้น −25%'})},
  // ---- variants of stones already modelled above (added 27 Nov 2026; f = variant main value ÷ normal, from the variant's own text) ----
  'piercing-wide': {f:1, m:(X, T, e) => ({pre:X / 100 * (e.N - 1), note:'แนวสั้นลงแต่กว้างขึ้น (พื้นที่เท่าเดิม)'})},
  'far-shot-steady': {f:0.55, m:(X, T, e) => ({plus:e.near ? 0 : X / 100, note:e.near ? 'เป้าอยู่ใกล้ 3 ช่อง ไม่ได้ผล' : 'เป้าไกลเกิน 3 ช่อง ได้เต็มคงที่'})},
  'epicenter-rim': {f:0.6, m:(X, T, e) => ({primary:X / 100 * Math.max(0, e.N - 1) / 2, note:'เฉพาะมอนที่ขอบวง — ถือว่าครึ่งหนึ่งของมอนตัวอื่นอยู่ขอบ (เป้าที่เล็งอยู่กลางวง)'})},
  'bloodlust-predator': {f:0.65, m:(X, T, e) => ({plus:e.bleed || e.frozen ? X / 100 : 0, note:e.bleed || e.frozen ? 'เป้าติดสถานะ' : 'ต้องให้เป้าติดสถานะก่อน (เลือดไหล มึน แช่แข็ง ช้า พิษ) — ติ๊ก "เป้าแข็งอยู่" หรือใส่ Impale'})},
  'overcharge-focus': {f:1, m:(X, T, e) => ({sep:(e.n + 1) / e.n * 1.05, plus:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100 * e.lvScale, cdMul:1 + X / 100 / e.lvScale, note:'ไม่ตีเพิ่ม แต่แต่ละครั้งแรงขึ้น (จำนวนครั้ง+1)/จำนวนครั้ง × 1.05'})},
  'controlled-destruction-rest': {f:1, m:X => ({plus:X / 100, cdMul:1.25, note:'คูลดาวน์ +25% แทนเวลาร่าย'})},
  'focused-channel-calm': {f:1.3, m:(X, T, e) => ({plus:e.calm ? X / 100 : 0, castMul:1.2, note:e.calm ? 'ไม่โดนดาเมจ 3 วิก่อนสกิลออก' : 'ได้เฉพาะเมื่อไม่โดนดาเมจ 3 วิก่อนสกิลออก (ติ๊ก "ไม่โดนตี 3 วิก่อนสกิลออก")'})},
  'archmage-blood': {f:0.85, m:X => ({plus:X / 100, note:'SP ที่เพิ่มจ่ายเป็น HP'})},
  'pinpoint-sniper': {f:1.5, m:(X, T, e) => ({plus:e.near ? X / 100 * 2 / 7 : X / 200, note:e.near ? 'เป้าใกล้ (ถือว่า 3 ช่อง) ได้ 2/7' : 'ถือว่าระยะกลาง ได้ครึ่งหนึ่ง (เต็มที่ 8 ช่อง)'})},
  'returning-wide': {f:0.7},
  'fan-shot-ring': {f:0.6, m:(X, T, e) => ({pre:X / 100 * Math.min(6, e.N - 1), note:'6 ลูกรอบตัว 360°'})},
  'nova-burst-impact': {f:0.95},
  'shockwave-arc': {f:0.9},
  'spell-cascade-seek': {f:0.9},
  'charged-cast-snap': {f:0.33, m:X => ({plus:X / 100, castAdd:0.5, note:'ชาร์จขั้นเดียว 0.5 วิ ไม่หลุด'})},
  'party-combo-solo': {f:0.6, m:(X, T, e) => ({post:X / 100 * e.N, note:'นับสกิลตัวเองที่โดนเป้าใน 2 วิ (ตัวจำลองถือว่ากดทัน)'})},
  'shatter-frost': {f:0.6, m:(X, T, e) => ({plus:e.frozen ? X / 100 : 0, note:e.frozen ? '' : 'ต้องให้เป้าแข็งหรือช้าก่อน (ติ๊ก "เป้าแข็งอยู่")'})},
  'meteor-core-frost': {f:0.8, m:(X, T, e) => ({pre:X / 100 * e.N, note:'ระเบิดเป็นธาตุน้ำ (ไม่ได้คิดตัวคูณธาตุ) + โอกาสแข็ง'})},
  'trap-support-alert': {f:0.85, m:X => ({plus:X / 100, note:'กับดักทำงานเมื่อศัตรูเข้าใกล้ 3 ช่อง'})},
  'second-wind-reset': {f:1, m:(X, T) => ({cdCut:rng(/โอกาส (\d+)(?:-(\d+))?%/, T, 30) / 100, plus:rng(/ดาเมจสกิลนี้ \+(\d+)%/, T, 0) / 100, note:'โอกาสรีเซ็ตสูงขึ้น ดาเมจเพิ่มครึ่งเดียว'})},
  'spread-vast': {f:1, m:() => ({plus:-0.2, note:'พื้นที่ +2 ช่อง แต่ดาเมจ −20% — ปรับ "มอนในระยะ" เอง'})},
  'detonate-chain': {f:0.9},   // 29 Nov 2026 patch: 90% (was 65%), radius 7, chains 3 times when the blast kills (chains not counted)
  'unleash-quick': {f:0.9, m:(X, T, e) => ({preTime:{dur:1.5, every:1.5, per:X / 100 * e.skillT}, note:'ผนึกทุก 1.5 วิ เต็ม 1 ดวง'})},
  'landing-blast-twin': {f:0.65, m:(X, T, e) => ({pre:2 * X / 100 * e.N, note:'ระเบิดทั้งจุดออกตัวและจุดลง (ถือว่าโดนทุกตัวทั้ง 2 จุด)'})},
  'cluster-trap-swarm': {f:1, m:(X, T) => ({directMul:3 * (1 - rng(/ดาเมจกับดัก -(\d+)%/, T, 47) / 100), note:'ถือว่ากับดักทั้ง 3 อันโดน'})},
  'sanctify-judgement': {f:0.4, m:X => ({directMul:1 + X / 100, note:'ทุกเผ่า'})},
  // 4 Dec 2026: a 5 s debuff on every enemy hit, no longer only those weak to the element; bosses get half; several players don't stack
  'penetration-exploit': {f:0.4, m:X => ({directMul:1 + X / 100, note:'ศัตรูทุกตัวที่โดน รับดาเมจสกิลธาตุเดียวกัน (ของทุกคน) เพิ่ม 5 วิ · บอสได้ครึ่งเดียว'})},
  // Split: half the damage takes the new element (ตัวคูณธาตุ), half keeps the skill's own (taken as ×1); the bonus is on that half
  'convert-split': {f:1, m:(X, T, e) => ({elHalf:true, directMul:e.elMult > 1 ? 1 + rng(/แพ้ธาตุ\? \+(\d+)%/, T, 20) / 200 : 1, note:'ครึ่งหนึ่งเป็นธาตุใหม่ อีกครึ่งถือว่า ×1'})},
};
const VARS = new Map((DATA.stones.variants?.list || []).map(v => [v.stone, v]));
const varOf = st => VARS.get(st.id);
const modelFn = (st, vary) => { const v = vary && varOf(st), vm = v && VARIANT[v.id]; return v ? (vm ? vm.m || MODEL[st.id] : null) : MODEL[st.id]; };
const modelled = (st, vary) => !!modelFn(st, vary);
// suffix after the stone id ("trauma-quick" -> Quick); a few ids don't repeat the stone id ("meteor-heavy" for meteor-shower) -> last part
const vShort = v => (v.id.startsWith(v.stone + '-') ? v.id.slice(v.stone.length + 1) : v.id.split('-').pop()).replace(/(^|-)(\w)/g, (_, s, c) => (s ? ' ' : '') + c.toUpperCase());
const pickName = p => `${isWhole(p.st) ? '◆ ' : ''}${stoneName(p.st)}${p.vary && varOf(p.st) ? ` ✦ ${vShort(varOf(p.st))}` : ''}`;

/* simulate casting the skill back-to-back for env.D seconds */
function simulate(info, lv, picks, env){
  const b = info.at(lv), pct = b.pct / 100;
  const lvScale = 1;
  const effs = [], warn = [];
  const bleed = picks.some(p => p.st.id === 'impale');
  const e0 = {...env, bleed, lvScale, skillT:info.area ? env.N : 1, n:b.n, skillEl:info.el};
  for (const p of picks) {
    const {X, text} = stoneNums(p.st, p.tier, p.lv, env.roll, p.val, p.vary);
    const f = modelFn(p.st, p.vary);
    effs.push({p, X, text, eff:f ? f(X, text, {...e0, lvScale:lvMul(p.lv)}) : null});
  }
  const agg = {plus:0, set:null, sep:1, cdAdd:0, castMul:1, castAdd:0, delayMul:1, hitsAdd:0, directMul:1, jackpot:1, wplus:0, primary:0, neutral:false, trauma:0, combo:0, ruthless:0, arcane:0, hex:0, pen:0, elHalf:false, critAdd:0, critDmgAdd:0, repeat:0, repeatX:0, traumaMax:10, traumaReset:4, comboEvery:5, ruthlessEvery:3, tide:null};
  for (const {eff} of effs) if (eff) {
    if (eff.repeat) { agg.repeat = eff.repeat; agg.repeatX = eff.repeatX; }
    for (const k of ['plus','hitsAdd','castAdd','primary','trauma','combo','ruthless','arcane','hex','critAdd','critDmgAdd','pen']) if (eff[k]) agg[k] += eff[k];
    if (eff.elHalf) agg.elHalf = true;
  }
  for (const {p, eff} of effs) if (eff && eff.plus && isWhole(p.st)) agg.wplus += eff.plus;
  for (const {eff} of effs) if (eff) {
    for (const k of ['sep','castMul','delayMul','directMul','jackpot']) if (eff[k]) agg[k] *= eff[k];
    // cooldown changes add up (in-game counts: Cooldown Recovery ✦ −29% + a −4% line ≈ −33%)
    if (eff.cdMul) agg.cdAdd += eff.cdMul - 1;
    if (eff.cdCut) agg.cdAdd -= eff.cdCut;
    if (eff.set != null) agg.set = eff.set;
    if (eff.neutral) agg.neutral = true;
    for (const k of ['traumaMax','traumaReset','comboEvery','ruthlessEvery','tide']) if (eff[k]) agg[k] = eff[k];
  }
  const recastMul = 1 + effs.reduce((a, {p, eff}) => a + (eff && eff.pre && onRecast(p.st) ? eff.pre : 0), 0) / e0.skillT;
  // Penetration lowers only a resist penalty (multiplier below 1); Element Shift Split puts half the damage on the new element
  let E = agg.neutral ? 1 : env.elMult < 1 ? 1 - (1 - env.elMult) * (1 - Math.min(1, agg.pen)) : env.elMult;
  if (agg.elHalf && !agg.neutral) E = (E + 1) / 2;
  const c = Math.min(1, Math.max(0, (env.crit + agg.critAdd) / 100)), cmul = (env.critDmg + agg.critDmgAdd) / 100;
  const sdmg = picks.reduce((a, p) => a + (+p.sdmg || 0), 0);
  for (const p of picks) if (p.cspd) agg.castMul *= Math.max(0, 1 - p.cspd / 100);
  for (const p of picks) if (p.cdr) agg.cdAdd -= p.cdr / 100;
  // confirmed in game: a stone's "ดาเมจสกิลนี้ +%" line adds to the same pool as other skill-damage bonuses
  const cf = 1 + c * (cmul - 1), base = pct * E * (1 + (env.bonus + sdmg) / 100), base0 = pct * E * (1 + env.bonus / 100);
  const n = b.n + agg.hitsAdd, N = env.N, skillT = info.area ? N : 1;
  // "ร่ายเร็วขึ้น %" from the character screen (DEX/INT and gear together) shortens only the variable part
  const statMul = info.statCast ? Math.max(0, 1 - env.castPct / 100) : 1;
  const cdT = b.cd * Math.max(0.05, 1 + agg.cdAdd), castT = (info.castV * statMul + info.castF) * agg.castMul + agg.castAdd, minI = env.minI * agg.delayMul;
  const cycle = Math.max(cdT, castT + minI, 0.2);
  const B0 = base0 * b.n * cf;                      // one target, before stones
  const src = new Map(); const add = (k, v) => src.set(k, (src.get(k) || 0) + v);
  let t = 0, casts = 0, stacks = 0, lastHit = -99, dmgCount = 0;
  const hexOn = () => agg.hex && cycle <= 4 && casts > 1 ? 1 + agg.hex : 1;
  while (t < env.D - 1e-9) {
    casts++;
    if (t - lastHit > agg.traumaReset) stacks = 0;
    // every hit of the cast in order: the normal round, then any repeat rounds (Multistrike);
    // each hit can add a Trauma stack, count toward Combo's 5th hit and Ruthless' 3rd hit
    let hs = 0, hsW = 0, k = 0;
    // one-hit kills: the first round kills, so Multistrike's later rounds have nothing left to hit
    const rounds = env.oneHit ? 1 : agg.repeat || 1, w = agg.repeat ? agg.repeatX : 1;
    for (let round = 0; round < rounds; round++) {
      for (let j = 1; j <= n; j++) {
        k++;
        let m = (agg.combo && k % agg.comboEvery === 0) ? cmul + agg.combo : cf;
        let tm = 1;
        if (agg.trauma) { tm = 1 + stacks * agg.trauma; stacks = Math.min(agg.traumaMax, stacks + 1); }
        if (agg.ruthless) { dmgCount++; m *= dmgCount % agg.ruthlessEvery === 0 ? agg.ruthless : 0.95; }
        hs += m * tm * w; hsW += m * w;
      }
    }
    lastHit = t;
    // Arcane Flow tide variant: buff is up if any earlier cast inside its 10 s window rolled the 45%
    const tideN = agg.tide ? Math.min(casts - 1, Math.floor(agg.tide.dur / cycle + 1e-9)) : 0;
    const tideX = agg.tide ? agg.tide.x * (1 - Math.pow(1 - agg.tide.p, tideN)) : 0;
    const arc = (agg.arcane && casts > 1 && cycle <= 5 ? agg.arcane : 0) + (agg.tide && !agg.tide.out ? tideX : 0);
    // tide buff that is "บวกจากดาเมจก่อนศิลา ไม่คูณกับศิลาอื่น": added outside like a support's +P%
    if (agg.tide?.out && tideX) add('arcane-flow', pct * E * tideX * n * cf * agg.directMul * hexOn() * skillT);
    const wMul = agg.set != null ? agg.set + agg.plus + arc : 1 + agg.plus + arc;
    const hx = hexOn();
    const direct = base * hs * Math.max(0, wMul) * agg.sep * agg.directMul * agg.jackpot * hx;
    add('skill', direct * skillT + direct * agg.primary);
    for (const {p, eff, text} of effs) {
      if (!eff) continue;
      const key = p.st.id, rc = RECAST.has(key) && !/ไม่นับศิลาดาเมจอื่น/.test(text || '') ? recastMul : 1;
      if (eff.post) add(key, base * hs * agg.sep * agg.jackpot * hx * eff.post);
      // support +P% from the tooltip rule: once per cast on the skill's own hits (with crit), outside whole-skill stones, Trauma, Combo and Multistrike rounds
      if (eff.out) add(key, pct * E * eff.out * n * cf * agg.directMul * hx * skillT);
      // extra hits that the whole-skill stone multiplies (rounds, Combo, Ruthless, its +% / ×) but not Trauma, Arcane Flow, support +% or boss bonus
      if (eff.pre) add(key, B0 * eff.pre * hx * rc * (extraTimesWhole(p.st) ? hsW / (b.n * cf) * Math.max(0, (agg.set != null ? agg.set : 1) + agg.wplus) * agg.sep * agg.directMul * agg.jackpot : 1));
      // onCast: comes out only when the skill is pressed and it is off its own cooldown → once every ceil(every / cycle) presses
      if (eff.preTime) add(key, B0 * eff.preTime.per * rc * (eff.preTime.onCast ? 1 / Math.max(1, Math.ceil(eff.preTime.every / cycle - 1e-9)) : Math.min(eff.preTime.dur, cycle) / eff.preTime.every) * hx);
      if (eff.dot) add(key, B0 * eff.dot.pct * Math.min(eff.dot.sec, cycle) * skillT * hx);
    }
    t += cycle;
  }
  const total = [...src.values()].reduce((a, v) => a + v, 0);
  for (const {p, eff} of effs) if (!eff) warn.push(`${pickName(p)}: ยังไม่ได้คำนวณผลของศิลานี้`);
  if (env.oneHit) for (const {p} of effs) {
    const id = p.st.id;
    if (agg.repeat && id === 'multistrike') warn.push(`${pickName(p)}: ตีทีเดียวตาย — นับแค่รอบแรก รอบที่เหลือไม่มีเป้าให้ตี`);
    if (id === 'trauma') warn.push(`${pickName(p)}: ตีทีเดียวตาย — ชั้นอยู่ต่อเฉพาะถ้าตีมอนตัวต่อไปภายใน ${agg.traumaReset} วิ (ตัวจำลองถือว่าทัน)`);
    if (id === 'mirage') warn.push(`${pickName(p)}: ตีทีเดียวตาย — เงาต้องมีมอนอีกตัวในระยะ 6 ช่อง ไม่งั้นเสียเปล่า (ตัวจำลองถือว่ามี)`);
  }
  return {total, dps:total / env.D, casts, cycle, src, effs, B0, base, cf, n, warn};
}
// a variant whose text lifts the pair rule (Brutality ✦ Tamed: "ใส่คู่ศิลาเปลี่ยนธาตุได้")
const pairOk = x => x.vary && /ใส่คู่ศิลาเปลี่ยนธาตุได้/.test(varOf(x.st)?.tiers?.[0]?.text || '');
function checkPicks(info, tags, picks){
  const issues = [];
  const whole = picks.filter(p => isWhole(p.st));
  if (whole.length > 1) issues.push(`ศิลาป้าย "ดาเมจทั้งสกิล" ใส่ได้สกิลละ 1 ก้อน: ${whole.map(p => stoneName(p.st)).join(', ')}`);
  // "ใส่สกิลเดียวกับศิลาเหล่านี้ไม่ได้: …" in the stone's conditions (e.g. Brutality × Element Shift, Second Wind × Cooldown Recovery)
  for (const p of picks) for (const c of p.st.conditions || []) { const m = c.match(/^ใส่สกิลเดียวกับศิลาเหล่านี้ไม่ได้: (.*)/); if (!m) continue;
    for (const n of m[1].split(/,\s*/)) { const q = picks.find(x => x !== p && x.st.thai === n.trim()); if (q && picks.indexOf(q) > picks.indexOf(p) && !pairOk(p) && !pairOk(q)) issues.push(`${stoneName(p.st)} ใส่คู่กับ ${stoneName(q.st)} ไม่ได้`); } }
  if (picks.some(p => p.st.id === 'pinpoint') && picks.some(p => ['fork','volley','chain','returning'].includes(p.st.id))) issues.push('ศิลาลูกเดียวแรงใส่คู่กับศิลาที่ให้ลูกเพิ่มไม่ได้');
  const ids = picks.map(p => p.st.id); if (new Set(ids).size < ids.length) issues.push('ใส่ศิลาชนิดเดียวกันซ้ำ');
  for (const p of picks) if (!fitsStone(p.st, tags)) issues.push(`${stoneName(p.st)} อาจใส่กับสกิลนี้ไม่ได้ (ต้องการ: ${reqText(p.st)})`);
  return issues;
}
const reqText = st => { const r = st.requires || {}, f = a => a.map(t => TAG_TH[t] || t).join(' + ');
  return [r.all?.length ? f(r.all) : '', r.any?.length ? 'อย่างใดอย่างหนึ่ง: ' + r.any.map(t => TAG_TH[t] || t).join(' / ') : '', r.not?.length ? 'ไม่ใช่: ' + r.not.map(t => TAG_TH[t] || t).join(' / ') : ''].filter(Boolean).join(' · '); };

/* ---------- state ---------- */
calc.sim = Object.assign({N:1, D:30, crit:0, critDmg:150, elMult:1, myHp:100, minI:0.2, castPct:0, bonus:0, party:false, frozen:false, near:true, oneHit:false, undead:false, calm:false, roll:'avg', searchTier:'legendary', searchLv:1, searchVary:false, per:{}}, calc.sim || {});
// v2: default delay 0.5 → 0.2 s (in-game counts showed ~0.2 s or less); move players still on the old default
if ((calc.sim.v || 1) < 2) { if (+calc.sim.minI === 0.5) calc.sim.minI = 0.2; calc.sim.v = 2; }
const simState = id => calc.sim.per[id] ||= {lv:null, stones:[], tags:null, real:0};
const simTags = info => new Set(simState(info.s.id).tags || [...info.guess]);
const sockets = lv => UNLOCK.filter(u => lv >= u).length;
const envOf = () => { const s = calc.sim; return {N:Math.max(1, +s.N || 1), D:Math.max(1, +s.D || 30), crit:+s.crit || 0, critDmg:+s.critDmg || 150, elMult:+s.elMult || 0, myHp:+s.myHp || 100, minI:Number.isFinite(+s.minI) && s.minI !== '' ? Math.max(0, +s.minI) : 0.2, castPct:Math.min(100, Math.max(0, +s.castPct || 0)), bonus:+s.bonus || 0, party:!!s.party, frozen:!!s.frozen, near:!!s.near, oneHit:!!s.oneHit, undead:!!s.undead, calm:!!s.calm, roll:s.roll}; };
const picksOf = (info, st) => (st.stones || []).slice(0, sockets(st.lv)).filter(x => x && stoneById.has(x.id)).map(x => ({st:stoneById.get(x.id), tier:x.tier || 'legendary', lv:x.lv || 1, val:+x.val || 0, sdmg:+x.sdmg || 0, cspd:+x.cspd || 0, cdr:+x.cdr || 0, vary:!!(x.vary && VARS.has(x.id))}));

function bestCombos(info, lv, tags, env){
  const k = sockets(lv); if (!k) return [];
  // candidates are (stone, variant?) pairs; a stone and its own variant never go together (same stone twice)
  const cand = STONES.filter(st => fitsStone(st, tags)).flatMap(st => [false, true].filter(v => (!v || calc.sim.searchVary && VARS.has(st.id)) && modelled(st, v)).map(vary => ({st, vary})));
  const mk = c => ({st:c.st, vary:c.vary, tier:calc.sim.searchTier, lv:+calc.sim.searchLv || 1});
  const out = [], base = simulate(info, lv, [], env).total;
  const rec = (start, cur) => {
    if (cur.length) {
      const picks = cur.map(mk);
      if (!checkPicks(info, tags, picks).length) { const r = simulate(info, lv, picks, env); out.push({picks, total:r.total, dps:r.dps}); }
    }
    if (cur.length === k) return;
    for (let i = start; i < cand.length; i++) rec(i + 1, [...cur, cand[i]]);
  };
  rec(0, []);
  // best first; on a tie the set with fewer stones wins, and sets that only add useless stones are dropped
  out.sort((a, b) => b.total - a.total || a.picks.length - b.picks.length);
  const list = [];
  for (const x of out) {
    if (list.some(y => Math.abs(y.total - x.total) < 1e-6 * Math.max(1, x.total))) continue;
    list.push(x); if (list.length === 8) break;
  }
  return {list, base, cand:cand.length};
}

/* ---------- UI ---------- */
const fmtD = (v, scale) => scale ? Math.round(v * scale).toLocaleString('en-US') : (v * 100).toFixed(0) + '%';
function simDetail(info){
  const s = info.s, st = simState(s.id), env = envOf(), S = calc.sim;
  if (!st.lv) st.lv = Math.min(s.learnMaxLevel || info.levels, info.levels);
  const tags = simTags(info), k = sockets(st.lv), b = info.at(st.lv);
  const unit = info.mag ? 'MATK' : 'ATK';
  const stoneOpt = (cur) => {
    const groups = [['ใส่ได้ · คำนวณได้', x => fitsStone(x, tags) && modelled(x)], ['ใส่ได้ · ยังไม่คำนวณ', x => fitsStone(x, tags) && !modelled(x)], ['ประเภทไม่ตรง (เผื่อระบบเดาประเภทสกิลผิด)', x => !fitsStone(x, tags)]];
    return `<option value="">— ไม่ใส่ —</option>` + groups.map(([g, f]) => `<optgroup label="${g}">${STONES.filter(f).map(x => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${isWhole(x) ? '◆ ' : ''}${esc(stoneName(x))} (${esc(x.thai)})</option>`).join('')}</optgroup>`).join('');
  };
  const num = (k2, label, w = 70, step = 'any', unitTxt = '') => `<label>${label} <input type="number" data-sim="${k2}" step="${step}" value="${esc(S[k2])}" style="width:${w}px">${unitTxt}</label>`;
  const chk = (k2, label) => `<label><input type="checkbox" data-sim="${k2}"${S[k2] ? ' checked' : ''}> ${label}</label>`;
  let h = `<div class="dh"><div class="big">${img(skillIcon(s.id))}</div><div><h1>${esc(s.name)} <span class="note" style="font-size:14px">${esc(s.thai || '')}</span></h1>
    <div class="sub">${esc(className.get(s.classId) || s.classId)} · Lv.${st.lv}: ${b.pct}% ของ ${unit} × ${b.n} ครั้ง · คูลดาวน์ ${b.cd} วิ${info.cast ? ` · ร่าย ${info.cast} วิ` : ''} · ${info.area ? 'โดนเป็นวง' : 'เป้าเดียว'}</div>
    <div class="tags"><a class="tag" href="#skills/${s.id}">ดูข้อมูลสกิล</a></div></div></div>`;
  h += `<section><h2>ประเภทสกิล (ใช้เช็กว่าใส่ศิลาอะไรได้)</h2>
    <p class="note">ข้อมูลเกมไม่ได้บอกประเภทสกิล ระบบเดาจากคำอธิบาย — กดเพื่อแก้ถ้าเดาผิด${st.tags ? ' · <button class="chipbtn" data-sim-tagreset>กลับไปค่าที่ระบบเดา</button>' : ''}</p>
    <div class="cc-els">${SIM_TAGS.map(t => `<label class="${tags.has(t) ? 'on' : ''}"><input type="checkbox" data-sim-tag="${t}"${tags.has(t) ? ' checked' : ''}><span class="tag">${TAG_TH[t]}</span></label>`).join('')}</div></section>`;
  h += `<section><h2>ตั้งค่า</h2>
    <div class="cc-ctl"><label>เลเวลสกิล <select data-sim-lv>${Array.from({length:info.levels}, (_, i) => `<option${i + 1 === st.lv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      ${num('N', 'มอนในระยะ', 56, 1, ' ตัว')}${num('D', 'ตีต่อเนื่อง', 60, 1, ' วิ')}${num('minI', 'ดีเลย์ขั้นต่ำต่อการกด', 60, 0.1, ' วิ')}${info.statCast ? num('castPct', 'ร่ายเร็วขึ้น', 56, 1, ' %') : ''}</div>
    ${info.statCast ? `<p class="note" style="margin-top:-4px">"ร่ายเร็วขึ้น" = ตัวเลขในหน้าตัวละคร (รวม DEX/INT และอุปกรณ์แล้ว) ลดเฉพาะเวลาร่ายส่วนแรก ร่ายตายตัวไม่ลด → ร่ายจริง ${((info.castV * Math.max(0, 1 - Math.min(100, +S.castPct || 0) / 100)) + info.castF).toFixed(2)} วิ (ไม่รวมศิลา) · ดีเลย์ 0.2 วิมาจากการนับในเกม (Blizzard / Thunder ใส่ครบ 3 สกิลใน auto)</p>` : ''}
    <div class="cc-ctl">${num('crit', 'CRIT', 60, 1, ' %')}${num('critDmg', 'ดาเมจคริ', 64, 1, ' %')}${num('elMult', 'ตัวคูณธาตุ', 56, 0.05)}${num('bonus', 'ดาเมจสกิลนี้เพิ่ม (อาวุธ/พาสซีฟ/เจม)', 64, 1, ' %')}</div>
    <div class="cc-ctl">${num('myHp', 'HP ตัวเอง', 56, 1, ' %')}${chk('party', 'ตีพร้อมปาร์ตี้')}${chk('frozen', 'เป้าแข็งอยู่')}${chk('near', 'เป้าอยู่ใกล้ 3 ช่อง')}${chk('oneHit', 'ตีทีเดียวตาย (เป้าเลือดเต็มทุกครั้ง)')}${chk('undead', 'เป้าเป็นอันเดด / ปีศาจ')}${chk('calm', 'ไม่โดนตี 3 วิก่อนสกิลออก')}
      <label>ค่าศิลา <select data-sim="roll">${[['min','ต่ำสุด'],['avg','กลาง'],['max','สูงสุด']].map(([v, l]) => `<option value="${v}"${S.roll === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="cc-ctl"><label>ดาเมจจริงของสกิลนี้ 1 ครั้ง (ไม่ใส่ศิลา) <input type="number" data-sim-real value="${st.real || ''}" placeholder="ไม่ใส่ก็ได้" style="width:120px"></label>
      <span class="note">ใส่แล้วจะแสดงเป็นตัวเลขดาเมจโดยประมาณ แทน % ของ ${unit}</span></div>
    <p class="note">"ดาเมจสกิลนี้เพิ่ม" = รวมโบนัสดาเมจสกิลนี้จากพาสซีฟ อาวุธ และเจม เช่น Shadow Fang: Swift Fang +100% + Voidpiercer +10 +85% + เจม — บรรทัด "ดาเมจสกิลนี้ +%" ของศิลาจะบวกเข้ากองนี้ (ยืนยันกับในเกมแล้ว) · ยกเว้นดาเมจ +P% ในตัวของศิลาเสริม Precision / Culling / Swift Cast ซึ่งบวกแยกนอกศิลาทั้งสกิล ไม่โดนคูณด้วย Brutality / Berserk / Multistrike / Trauma (ตาม tooltip ในเกม) · CRIT 100% ขึ้นไป = คริทุกครั้ง · "ดาเมจคริ" ตามหน้า status (เช่น 198% = ตอนคริแรง 1.98 เท่า) · ตัวคูณธาตุดูได้จากหน้าแผนที่ (เช่นพิษตีน้ำ = 1.25)</p></section>`;
  h += `<section><h2>ศิลาที่ใส่ <span class="note">(สกิล Lv.${st.lv} มี ${k} ช่อง — ปลดช่องที่ Lv.${UNLOCK.join(' / ')})</span></h2>
    ${k ? Array.from({length:k}, (_, i) => { const x = (st.stones || [])[i] || {}; return `<div class="cc-ctl"><b>ช่อง ${i + 1}</b>
      <select data-sim-stone="${i}" style="flex:1;min-width:200px">${stoneOpt(x.id)}</select>
      <select data-sim-tier="${i}">${TIERS.map(t => `<option value="${t}"${(x.tier || 'legendary') === t ? ' selected' : ''}>${RARITY[t]}</option>`).join('')}</select>
      <label>เลเวล <select data-sim-slv="${i}">${Array.from({length:EXT_MAX}, (_, j) => `<option${(x.lv || 1) === j + 1 ? ' selected' : ''}>${j + 1}</option>`).join('')}</select></label>
      ${x.id && VARS.has(x.id) ? `<label title="${esc(VARS.get(x.id).effect)}"><input type="checkbox" data-sim-vary="${i}"${x.vary ? ' checked' : ''}> ✦ แปรผัน (${esc(VARS.get(x.id).thai)})</label>` : ''}
      <label title="ดูได้จาก tooltip ศิลาในเกม หัวข้อ 'เลเวลศิลา' → ค่าหลัก — ใส่แล้วใช้แทนค่าตามระดับ/เลเวล (รวมตีบวกแล้ว)">ค่าหลัก <input type="number" step="any" data-sim-sval="${i}" value="${x.val || ''}" placeholder="—" style="width:70px"></label></div>
      ${x.id ? `<div class="cc-ctl" style="margin-top:-4px;padding-left:52px"><span class="note">บรรทัดเสริมใน tooltip:</span>
        <label>ดาเมจสกิลนี้ + <input type="number" step="any" data-sim-sdmg="${i}" value="${x.sdmg || ''}" placeholder="0" style="width:56px"> %</label>
        <label>ร่ายสกิลนี้เร็วขึ้น <input type="number" step="any" data-sim-cspd="${i}" value="${x.cspd || ''}" placeholder="0" style="width:56px"> %</label>
        <label title="บรรทัด 'คูลดาวน์สกิลนี้สั้นลง X%' — ถ้าเป็น 'คูลดาวน์นานขึ้น' ใส่ติดลบ">คูลดาวน์สกิลนี้สั้นลง <input type="number" step="any" data-sim-cdr="${i}" value="${x.cdr || ''}" placeholder="0" style="width:56px"> %</label></div>` : ''}`; }).join('') : '<p class="empty">สกิลเลเวลนี้ยังไม่มีช่องศิลา</p>'}
    <div id="sim-stones"></div></section>
    <section><h2>ผลจำลอง</h2><div id="sim-out"></div></section>
    <section><h2>ชุดศิลาที่ดีที่สุดสำหรับสกิลนี้</h2>
      <div class="cc-ctl"><label>ค้นหาด้วยศิลาระดับ <select data-sim="searchTier">${TIERS.map(t => `<option value="${t}"${S.searchTier === t ? ' selected' : ''}>${RARITY[t]}</option>`).join('')}</select></label>
      <label>เลเวลศิลา <select data-sim="searchLv">${Array.from({length:STONE_MAXLV}, (_, j) => `<option${+S.searchLv === j + 1 ? ' selected' : ''}>${j + 1}</option>`).join('')}</select></label>
      ${chk('searchVary', '✦ รวมศิลาแปรผันด้วย')}</div>
      <div id="sim-best"></div></section>
    <p class="note">สูตรเป็นการประมาณ: ไม่รู้สูตรดาเมจจริงของเกม (ATK → ดาเมจ, DEF) จึงแสดงเป็น % ของ ${unit} · ศิลาป้าย "ดาเมจทั้งสกิล" (◆) ใส่ได้ก้อนเดียว · ศิลาที่ตีเพิ่ม/เลือดไหลคิดจากดาเมจก่อนศิลาตามที่เกมเขียนไว้ ยกเว้น Chain / Fork / Piercing / Cleave / Meteor Shower ที่คูณศิลาทั้งสกิลด้วย (แต่ไม่ได้ + จาก Trauma / Arcane Flow / ศิลาเสริม) · การร่ายซ้ำจากรูปปั้น / ภาพลวง / Echo / Unleash เป็นสกิลเปล่า ไม่นับศิลาดาเมจอื่น (แพตช์ 29 พ.ย. 2026) ·
    เลเวลศิลาเพิ่มค่าหลัก ${PER_LV}% ต่อเลเวล · ส่วนลด/เพิ่มคูลดาวน์ทุกแหล่งบวกกัน (ตรงกับที่นับในเกม) · ไม่นับ DEF ของมอน ความเร็วโจมตี และการ์ด</p>`;
  return h;
}
function runSim(info){
  const out = $('#sim-out'); if (!out) return;
  const st = simState(info.s.id), env = envOf(), tags = simTags(info);
  const picks = picksOf(info, st), r = simulate(info, st.lv, picks, env), r0 = simulate(info, st.lv, [], env);
  const scale = st.real > 0 ? st.real / r0.B0 : 0, unit = info.mag ? 'MATK' : 'ATK';
  const issues = checkPicks(info, tags, picks);
  const name = k => k === 'skill' ? 'ดาเมจสกิล' : (picks.find(p => p.st.id === k) ? pickName(picks.find(p => p.st.id === k)) : stoneById.has(k) ? stoneName(stoneById.get(k)) : k);
  $('#sim-stones').innerHTML = picks.map(p => { const {X, text, real} = stoneNums(p.st, p.tier, p.lv, env.roll, p.val, p.vary); const e = r.effs.find(x => x.p === p)?.eff;
    return `<div class="note" style="margin-top:4px"><b>${esc(pickName(p))}</b> ${esc(RARITY[p.tier])} Lv.${p.lv}: ${esc(text)} → ใช้ค่า <b>${+X.toFixed(1)}</b>${real ? ' (ค่าจริงที่ใส่เอง)' : ''}${e?.note ? ` · ${esc(e.note)}` : ''}${!e ? ' · <span style="color:var(--warn)">ยังไม่คำนวณ</span>' : ''}</div>`; }).join('');
  out.innerHTML = `${issues.length ? `<div class="mul w" style="display:block;text-align:left;padding:6px 10px;margin-bottom:8px">${issues.map(esc).join('<br>')}</div>` : ''}
    <div class="kv">
      <div><span>ดาเมจรวม ${env.D} วิ</span><b>${fmtD(r.total, scale)}</b></div>
      <div><span>ต่อวินาที</span><b>${fmtD(r.dps, scale)}</b></div>
      <div><span>เฉลี่ยต่อการกด</span><b>${fmtD(r.total / r.casts, scale)}</b></div>
      <div><span>กดได้</span><b>${r.casts} ครั้ง (ทุก ${r.cycle.toFixed(2)} วิ)</b></div>
      <div><span>เทียบไม่ใส่ศิลา</span><b>${r0.total ? `${r.total >= r0.total ? '+' : ''}${Math.round((r.total / r0.total - 1) * 100)}%` : '-'}</b></div>
    </div>
    <div class="tw" style="margin-top:10px"><table><tr><th>แหล่งดาเมจ</th><th class="num">รวม ${env.D} วิ</th><th class="num">สัดส่วน</th></tr>
    ${[...r.src].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(name(k))}</td><td class="num">${fmtD(v, scale)}</td><td class="num">${r.total ? Math.round(v / r.total * 100) : 0}%</td></tr>`).join('')}
    <tr><td class="note">ไม่ใส่ศิลา</td><td class="num note">${fmtD(r0.total, scale)}</td><td></td></tr></table></div>
    <p class="note">${scale ? 'ตัวเลขเทียบจากดาเมจจริงที่ใส่ไว้' : `ตัวเลขเป็น % ของ ${unit} รวมทุกเป้า (มอน ${env.N} ตัว)`}${r.warn.length ? ' · ' + r.warn.map(esc).join(' · ') : ''}</p>`;
  const best = bestCombos(info, st.lv, tags, env);
  $('#sim-best').innerHTML = !best.list?.length ? `<p class="empty">${sockets(st.lv) ? 'ไม่มีศิลาที่คำนวณได้สำหรับสกิลประเภทนี้' : 'สกิลเลเวลนี้ยังไม่มีช่องศิลา'}</p>`
    : `<div class="tw"><table><tr><th>#</th><th>ศิลา</th><th class="num">รวม ${env.D} วิ</th><th class="num">เทียบไม่ใส่</th><th></th></tr>
      ${best.list.map((x, i) => `<tr class="${i === 0 ? 'best' : ''}"><td>${i + 1}</td><td>${x.picks.map(p => esc(pickName(p))).join(' + ')}</td><td class="num">${fmtD(x.total, scale)}</td><td class="num"><b>+${Math.round((x.total / best.base - 1) * 100)}%</b></td>
      <td><button class="chipbtn" data-sim-use="${i}">ใส่ชุดนี้</button></td></tr>`).join('')}</table></div>
      <p class="note">ลองทุกชุดจากศิลาที่ใส่ได้และคำนวณได้ ${best.cand} แบบ${calc.sim.searchVary ? ' (รวมแบบแปรผัน ✦)' : ''} ตามประเภทสกิลด้านบนและสถานการณ์ที่ตั้งไว้</p>`;
  window.__simBest = best.list;
}

CATS.sim = {
  label:'จำลองดาเมจ',
  all: SIM_SKILLS,
  filters: st => `<input type="search" data-k="q" placeholder="ค้นหาสกิลโจมตี" value="${esc(st.q)}">
    <select data-k="cls">${opts(Object.fromEntries(SB.classes.filter(c => SIM_SKILLS.some(i => i.s.classId === c.id)).map(c => [c.id, `${c.name} · ${c.thai || ''}`])), 'ทุกอาชีพ', st.cls)}</select>`,
  match: (i, st) => !st.cls || i.s.classId === st.cls,
  text: i => `${i.s.name} ${i.s.thai} ${className.get(i.s.classId) || ''}`,
  row: i => { const b = i.at(i.levels); return {ic:img(skillIcon(i.s.id)), name:esc(i.s.name), sub:`${esc(i.s.thai || '')} · ${esc(className.get(i.s.classId) || '')}`, right:`${b.n > 1 ? b.n + '×' : ''}${b.pct}%`}; },
  get: id => simById.get(id),
  detail: simDetail,
};
CATS.sim.all.forEach(i => { i.id = i.s.id; i.name = i.s.name; });
