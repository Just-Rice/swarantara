/*
 * SWARAANTARA: Swara Pitch Graph page (swara/).
 * Live pitch-time graph for Carnatic singing. No libraries; everything runs in
 * the browser and nothing is uploaded or sent anywhere.
 * The pitch maths (the ==DSP== part) is unchanged from the original page.
 * New: the ==ANALYSIS== part (swara-by-swara report and raga check) and the
 * "What you sang" panel that shows it.
 * SWARAANTARA additions:
 *  - estimatePitch(): a two-stage pitch reading (low-pass + YIN, then a fine
 *    search at the full sample rate). Much steadier in a noisy room.
 *  - the ==CLIPS== part and the "Hear what went wrong" panel: every steady
 *    note that is off is kept as a short audio clip, so the singer can play it,
 *    hear the correct pitch, compare the two, and download them as a WAV file.
 */
// ==DSP==  (pure functions, no DOM; tested offline in Node)
const SWARA_SEMITONE = { S:0, R1:1, R2:2, G1:2, R3:3, G2:3, G3:4, M1:5, M2:6, P:7,
  D1:8, D2:9, N1:9, D3:10, N2:10, N3:11 };
const DEFAULT_NAME = ["S","R1","R2","G2","G3","M1","M2","P","D1","D2","N2","N3"];
const SPOKEN = { S:"Sa", R:"Ri", G:"Ga", M:"Ma", P:"Pa", D:"Dha", N:"Ni" };
const JUST_RATIO = [1, 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 9/5, 15/8];

const MELAKARTA_NAMES = ["Kanakangi","Ratnangi","Ganamurti","Vanaspati","Manavati","Tanarupi",
  "Senavati","Hanumatodi","Dhenuka","Natakapriya","Kokilapriya","Rupavati",
  "Gayakapriya","Vakulabharanam","Mayamalavagowla","Chakravakam","Suryakantam","Hatakambari",
  "Jhankaradhwani","Natabhairavi","Keeravani","Kharaharapriya","Gourimanohari","Varunapriya",
  "Mararanjani","Charukesi","Sarasangi","Harikambhoji","Dheerashankarabharanam","Naganandini",
  "Yagapriya","Ragavardhini","Gangeyabhushani","Vagadheeswari","Shoolini","Chalanata",
  "Salagam","Jalarnavam","Jhalavarali","Navaneetam","Pavani","Raghupriya",
  "Gavambodhi","Bhavapriya","Shubhapantuvarali","Shadvidamargini","Suvarnangi","Divyamani",
  "Dhavalambari","Namanarayani","Kamavardhini","Ramapriya","Gamanashrama","Vishwambari",
  "Shamalangi","Shanmukhapriya","Simhendramadhyamam","Hemavati","Dharmavati","Neetimati",
  "Kantamani","Rishabhapriya","Latangi","Vachaspati","Mechakalyani","Chitrambari",
  "Sucharitra","Jyotiswarupini","Dhatuvardhani","Nasikabhushani","Kosalam","Rasikapriya"];

// Melakarta n (1..72) -> swaras, worked out from its number:
// Ma1 for 1-36, Ma2 for 37-72; chakra (group of 6) picks Ri-Ga, place in chakra picks Dha-Ni.
// 6 Ri-Ga pairs x 6 Dha-Ni pairs x 2 Ma = 72.
function melakartaSwaras(n) {
  const RG = [["R1","G1"],["R1","G2"],["R1","G3"],["R2","G2"],["R2","G3"],["R3","G3"]];
  const DN = [["D1","N1"],["D1","N2"],["D1","N3"],["D2","N2"],["D2","N3"],["D3","N3"]];
  const m = (n - 1) % 36;
  const [r, g] = RG[Math.floor(m / 6)];
  const [d, ni] = DN[m % 6];
  return ["S", r, g, n <= 36 ? "M1" : "M2", "P", d, ni];
}

const JANYA = {
  "Mohanam": ["S R2 G3 P D2 S", "S D2 P G3 R2 S", 28],
  "Hamsadhwani": ["S R2 G3 P N3 S", "S N3 P G3 R2 S", 29],
  "Hindolam": ["S G2 M1 D1 N2 S", "S N2 D1 M1 G2 S", 20],
  "Madhyamavati": ["S R2 M1 P N2 S", "S N2 P M1 R2 S", 22],
  "Abhogi": ["S R2 G2 M1 D2 S", "S D2 M1 G2 R2 S", 22],
  "Shuddha Saveri": ["S R2 M1 P D2 S", "S D2 P M1 R2 S", 29],
  "Revati": ["S R1 M1 P N2 S", "S N2 P M1 R1 S", 2],
  "Sriranjani": ["S R2 G2 M1 D2 N2 S", "S N2 D2 M1 G2 R2 S", 22],
  "Hamsanandi": ["S R1 G3 M2 D2 N3 S", "S N3 D2 M2 G3 R1 S", 53],
  "Bilahari": ["S R2 G3 P D2 S", "S N3 D2 P M1 G3 R2 S", 29],
  "Malahari": ["S R1 M1 P D1 S", "S D1 P M1 G3 R1 S", 15],
  "Arabhi": ["S R2 M1 P D2 S", "S N3 D2 P M1 G3 R2 S", 29],
};

function makeRaga(name, aro, ava, parent) {
  const toks = new Set([...aro, ...ava]);
  const names = {};
  for (const t of toks) names[SWARA_SEMITONE[t]] = t;
  return { name, aro, ava, parent, names, positions: new Set(Object.keys(names).map(Number)) };
}

function allRagas() {
  const list = [];
  for (const [name, [a, v, parent]] of Object.entries(JANYA))
    list.push(makeRaga(name, a.split(" "), v.split(" "), parent));
  MELAKARTA_NAMES.forEach((name, i) => {
    const s = melakartaSwaras(i + 1);
    list.push(makeRaga(name, [...s, "S"], ["S", ...s.slice(1).reverse(), "S"], i + 1));
  });
  return list;
}

function noteToHz(note, octave) {
  const idx = { C:0, "C#":1, D:2, "D#":3, E:4, F:5, "F#":6, G:7, "G#":8, A:9, "A#":10, B:11 }[note];
  const midi = 12 * (octave + 1) + idx;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// YIN pitch detector (de Cheveigne & Kawahara 2002) with parabolic interpolation.
// x: Float32Array frame, length must be >= W + tauMax. Returns Hz or null.
function yin(x, sr, fmin = 70, fmax = 1100, threshold = 0.15) {
  const tauMin = Math.max(2, Math.floor(sr / fmax));
  const tauMax = Math.floor(sr / fmin);
  const W = x.length - tauMax;
  if (W < tauMax / 2) return null;
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= x.length;
  const d = new Float64Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) { const v = x[j] - x[j + tau]; s += v * v; }
    d[tau] = s;
  }
  const c = new Float64Array(tauMax + 1);
  c[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; c[tau] = run > 0 ? d[tau] * tau / run : 1; }
  let tau = -1;
  for (let t = tauMin; t < tauMax; t++) {
    if (c[t] < threshold) {
      while (t + 1 < tauMax && c[t + 1] < c[t]) t++;
      tau = t; break;
    }
  }
  if (tau < 0) return null;
  const a = c[tau - 1], b = c[tau], cc = c[tau + 1];
  const den = a - 2 * b + cc;
  const shift = den !== 0 ? 0.5 * (a - cc) / den : 0;
  return sr / (tau + shift);
}

// Halve the sample rate (average pairs) so YIN is cheap enough for phones.
function decimate2(x) {
  const y = new Float32Array(x.length >> 1);
  for (let i = 0; i < y.length; i++) y[i] = 0.5 * (x[2 * i] + x[2 * i + 1]);
  return y;
}

// Low-pass FIR (Hann-windowed sinc). Cached per sample rate.
const _lpCache = new Map();
function lowpassTaps(sr, cutoff = 3000) {
  const key = sr + ":" + cutoff;
  if (_lpCache.has(key)) return _lpCache.get(key);
  const half = Math.round(sr / cutoff * 2);          // about 32 taps each side at 48 kHz
  const taps = new Float32Array(2 * half + 1);
  const fc = cutoff / sr;
  let sum = 0;
  for (let i = -half; i <= half; i++) {
    const s = i === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * i) / (Math.PI * i);
    const w = 0.5 + 0.5 * Math.cos(Math.PI * i / (half + 1));
    taps[i + half] = s * w; sum += s * w;
  }
  for (let i = 0; i < taps.length; i++) taps[i] /= sum;
  _lpCache.set(key, taps);
  return taps;
}
function lowpass(x, sr, cutoff = 3000) {
  const h = lowpassTaps(sr, cutoff), half = (h.length - 1) >> 1, n = x.length;
  const y = new Float32Array(n - 2 * half);            // only the fully-covered part
  for (let i = 0; i < y.length; i++) {
    let s = 0;
    for (let k = 0; k < h.length; k++) s += h[k] * x[i + k];
    y[i] = s;
  }
  return y;
}
// Two-stage pitch estimate.
//  1. Low-pass (3 kHz) and keep every Dth sample (about 12 kHz): YIN finds the period
//     robustly, with the hiss above the voice removed.
//  2. Back at the full sample rate, search a few samples either side of that period
//     with the plain difference function and interpolate: sub-cent precision.
function estimatePitch(frame, sr, fmin = 70, fmax = 1100) {
  const lp = lowpass(frame, sr);
  const D = Math.max(1, Math.floor(sr / 11025));
  const dec = new Float32Array(Math.floor(lp.length / D));
  for (let i = 0; i < dec.length; i++) dec[i] = lp[i * D];
  const coarse = yin(dec, sr / D, fmin, fmax);
  if (coarse == null) return null;
  const tc = sr / coarse;
  const tauMax = Math.ceil(sr / fmin) + D + 2;
  const W = lp.length - tauMax;
  if (W < 64) return coarse;
  const lo = Math.max(2, Math.floor(tc) - D - 1), hi = Math.min(tauMax - 1, Math.ceil(tc) + D + 1);
  const d = new Float64Array(hi + 2);
  for (let tau = lo - 1; tau <= hi + 1; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) { const v = lp[j] - lp[j + tau]; s += v * v; }
    d[tau] = s;
  }
  let best = lo;
  for (let tau = lo; tau <= hi; tau++) if (d[tau] < d[best]) best = tau;
  const a = d[best - 1], b = d[best], c = d[best + 1];
  const den = a - 2 * b + c;
  const shift = den > 0 ? Math.max(-1, Math.min(1, 0.5 * (a - c) / den)) : 0;
  return sr / (best + shift);
}

// Nearest swarasthana, cents off it, in/out of raga, verdict.
function classify(hz, sa, raga, tol = 20, just = false) {
  const total = 1200 * Math.log2(hz / sa);
  let octave = Math.floor((total + 50) / 1200);
  const within = total - 1200 * octave;
  const targets = [];
  for (let i = 0; i <= 12; i++) targets.push(i === 12 ? 1200 : (just ? 1200 * Math.log2(JUST_RATIO[i]) : 100 * i));
  let best = 0;
  for (let i = 1; i <= 12; i++) if (Math.abs(within - targets[i]) < Math.abs(within - targets[best])) best = i;
  const cents = within - targets[best];
  const pos = best % 12;
  if (best === 12) octave += 1;
  const name = raga ? (raga.names[pos] || DEFAULT_NAME[pos]) : DEFAULT_NAME[pos];
  const inRaga = !raga || raga.positions.has(pos);
  const verdict = Math.abs(cents) <= tol ? "IN SHRUTHI" : cents > 0 ? "HIGH" : "LOW";
  return { hz, total, pos, name, octave, cents, inRaga, verdict,
           targetHz: sa * Math.pow(2, octave + targets[best] / 1200) };
}

function prettyName(tok, octave = 0) {
  const base = (SPOKEN[tok[0]] || tok[0]) + tok.slice(1);
  const lbl = { "-2": "anumandra", "-1": "mandra", "0": "", "1": "tara", "2": "atitara" }[String(octave)];
  return lbl ? `${base} (${lbl})` : base;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

// Turns a stream of raw pitch readings into smoothed points and steady notes.
// steadyCents: max spread over the last ~0.3 s for the pitch to count as steady.
class Tracker {
  constructor(steadyCents = 60, windowS = 0.3, minNoteS = 0.25) {
    this.steadyCents = steadyCents; this.windowS = windowS; this.minNoteS = minNoteS;
    this.recent = []; this.points = []; this.notes = []; this.cur = null;
  }
  push(t, hz, sa, raga, tol, just) {
    if (hz == null) { this.recent = []; this._close(sa, raga, tol, just); this.points.push({ t, r: null }); return null; }
    this.recent.push({ t, hz });
    while (this.recent.length && t - this.recent[0].t > this.windowS) this.recent.shift();
    const sm = median(this.recent.slice(-5).map(p => p.hz));
    const hs = this.recent.map(p => p.hz);
    const spread = 1200 * Math.log2(Math.max(...hs) / Math.min(...hs));
    const steady = this.recent.length >= 4 && spread <= this.steadyCents;
    const r = classify(sm, sa, raga, tol, just);
    r.steady = steady;
    this.points.push({ t, r });
    const key = r.pos + 12 * r.octave;
    if (steady) {
      if (this.cur && this.cur.key === key) { this.cur.end = t; this.cur.hz.push(sm); }
      else { this._close(sa, raga, tol, just); this.cur = { key, start: t, end: t, hz: [sm] }; }
    } else if (this.cur && this.cur.key !== key) {
      this._close(sa, raga, tol, just);
    }
    return r;
  }
  _close(sa, raga, tol, just) {
    const c = this.cur; this.cur = null;
    if (!c || c.end - c.start < this.minNoteS) return;
    // average in the log domain over the middle 60% of the note
    const a = Math.floor(c.hz.length * 0.2), b = Math.max(a + 1, Math.floor(c.hz.length * 0.8));
    const seg = c.hz.slice(a, b);
    const hz = Math.pow(2, seg.reduce((s, h) => s + Math.log2(h), 0) / seg.length);
    const r = classify(hz, sa, raga, tol, just);
    this.notes.push({ start: c.start, end: c.end, r });
  }
  flush(sa, raga, tol, just) { this._close(sa, raga, tol, just); }
}

// Voice-like test signal: harmonics + vibrato, one tone per swara of the arohana/avarohana.
function demoSequence(raga, sa) {
  const seq = [];
  const aro = raga.aro, ava = raga.ava.slice(1);
  aro.forEach((t, i) => seq.push(sa * Math.pow(2, (SWARA_SEMITONE[t] + (i === aro.length - 1 && t === "S" && i > 0 ? 12 : 0)) / 12)));
  ava.forEach(t => seq.push(sa * Math.pow(2, SWARA_SEMITONE[t] / 12)));
  return seq;
}
function synthTone(hz, dur, sr, vibCents = 8, vibRate = 5.5) {
  const n = Math.floor(dur * sr), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = hz * Math.pow(2, vibCents * Math.sin(2 * Math.PI * vibRate * i / sr) / 1200);
    ph += 2 * Math.PI * f / sr;
    out[i] = 0.3 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph) + 0.15 * Math.sin(4 * ph)) / 1.95;
  }
  return out;
}
// ==/DSP==

// ==ANALYSIS==  (pure functions, no DOM; tested offline in Node)
// Two things the page now tells the singer:
//  1. swara by swara: which swarasthana is off, and by how much and which way
//  2. raga check: do the swaras you held match the raga you selected?
const NEAR_CENTS = 75;    // a note this close to a swara of the raga is read as an attempt at that swara
const SIG_SHARE = 0.06;   // a swara counts as "sung" once it fills at least 6% of the steady-note time
const MIN_NOTES = 8;      // steady notes needed before judging the raga

function targetCents(p, just) { return just ? 1200 * Math.log2(JUST_RATIO[p]) : 100 * p; }

// Which swara of the raga was the singer aiming at? A note that is in the raga is itself.
// A note outside the raga but within NEAR_CENTS of a swara of the raga is read as a
// badly tuned attempt at that swara (e.g. Pa sung 60 cents flat), not as a different swara.
function effective(r, raga, just) {
  if (r.inRaga) return { pos: r.pos, cents: r.cents, inRaga: true };
  const w = ((r.total % 1200) + 1200) % 1200;
  let best = null;
  for (const p of raga.positions) {
    const t = targetCents(p, just);
    for (const k of [-1200, 0, 1200]) {
      const d = w - (t + k);
      if (!best || Math.abs(d) < Math.abs(best.cents)) best = { pos: p, cents: d };
    }
  }
  if (best && Math.abs(best.cents) <= NEAR_CENTS) return { pos: best.pos, cents: best.cents, inRaga: true };
  return { pos: r.pos, cents: r.cents, inRaga: false };
}

// Re-reads the steady notes against the raga, Sa and tuning that are selected now.
function analyseNotes(notes, sa, raga, tol, just) {
  return notes.map(n => {
    const r = classify(n.r.hz, sa, raga, tol, just);
    return { r, dur: n.end - n.start, eff: effective(r, raga, just) };
  });
}

function mean(a) { return a.reduce((s, x) => s + x, 0) / a.length; }

// One row per swara of the raga (status: none / ok / warn / bad), plus notes outside the raga.
function swaraReport(an, raga, tol) {
  const by = new Map(), stray = new Map();
  for (const a of an) {
    if (a.eff.inRaga) {
      if (!by.has(a.eff.pos)) by.set(a.eff.pos, []);
      by.get(a.eff.pos).push(a.eff.cents);
    } else stray.set(a.eff.pos, (stray.get(a.eff.pos) || 0) + 1);
  }
  const rows = [...raga.positions].sort((a, b) => a - b).map(pos => {
    const list = by.get(pos);
    if (!list) return { pos, n: 0, status: "none" };
    const avg = mean(list), absAvg = mean(list.map(Math.abs));
    const status = absAvg <= tol ? "ok" : absAvg <= 2 * tol ? "warn" : "bad";
    const wobbly = status !== "ok" && Math.abs(avg) < 0.4 * absAvg;
    return { pos, n: list.length, avg, absAvg, status, wobbly };
  });
  const off = rows.filter(r => r.status === "warn" || r.status === "bad");
  const worst = off.length ? off.reduce((a, b) => (b.absAvg > a.absAvg ? b : a)) : null;
  return { rows, stray: [...stray].map(([pos, n]) => ({ pos, n })), worst, sung: rows.filter(r => r.n > 0).length };
}

// Compares the set of swaras actually held with the selected raga, and with every raga in the list.
function ragaCheck(an, raga, all) {
  if (an.length < MIN_NOTES) return { kind: "wait", have: an.length };
  const w = new Map(); let total = 0;
  for (const a of an) { w.set(a.eff.pos, (w.get(a.eff.pos) || 0) + a.dur); total += a.dur; }
  const sig = new Set([...w].filter(([, d]) => d / total >= SIG_SHARE).map(([p]) => p));
  const outside = [...sig].filter(p => !raga.positions.has(p)).sort((a, b) => a - b);
  const missing = [...raga.positions].filter(p => !sig.has(p)).sort((a, b) => a - b);
  if (!outside.length) return { kind: "fits", missing };
  let top = 0; const scored = all.map(r => {
    let inter = 0; for (const p of sig) if (r.positions.has(p)) inter++;
    const score = inter / (sig.size + r.positions.size - inter);
    if (score > top) top = score;
    return { r, score };
  });
  const best = scored.filter(s => s.score >= top - 1e-9).map(s => s.r);
  const selScore = scored.find(s => s.r === raga).score;
  // the selected raga is the best match, or within 0.15 of it (one stray note): "mostly"
  if (selScore >= top - 0.15) return { kind: "mostly", outside, missing };
  if (top < 0.6) return { kind: "none", outside, missing };
  return { kind: "other", best, outside, missing };
}
// ==/ANALYSIS==

// ==CLIPS==  (pure functions, no DOM; tested offline in Node)
// Turning the notes that went wrong into sound the singer can hear and keep.
const CLIP_MAX_S = 3;        // longest stretch of a note kept as audio
const CLIP_PAD_S = 0.12;     // a little before and after the note

// The swara of the raga the singer should have sung, and how far off they were.
// For a note outside the raga this is the nearest swara that IS in the raga.
function nearestRagaSwara(hz, sa, raga, just) {
  const total = 1200 * Math.log2(hz / sa);
  let best = null;
  for (const p of raga.positions) {
    const t = targetCents(p, just);
    for (let oct = -3; oct <= 3; oct++) {
      const d = total - (t + 1200 * oct);
      if (!best || Math.abs(d) < Math.abs(best.cents)) best = { pos: p, oct, cents: d };
    }
  }
  return { pos: best.pos, octave: best.oct, cents: best.cents, targetHz: hz / Math.pow(2, best.cents / 1200) };
}

// The steady notes that went wrong: outside the raga, or outside the in-tune band.
function findMistakes(notes, sa, raga, tol, just) {
  const out = [];
  notes.forEach((n, i) => {
    const r = classify(n.r.hz, sa, raga, tol, just);
    const e = effective(r, raga, just);
    if (e.inRaga && Math.abs(e.cents) <= tol) return;
    const want = nearestRagaSwara(n.r.hz, sa, raga, just);
    out.push({ index: i, note: n, inRaga: e.inRaga, sungPos: r.pos, sungOct: r.octave,
               pos: want.pos, octave: want.octave, cents: want.cents, sungHz: n.r.hz, targetHz: want.targetHz });
  });
  return out;
}

// Halve the sample rate with a proper low-pass first (keeps the voice clean).
function halfRate(x, sr) {
  const y = lowpass(x, sr, 0.45 * sr / 2);
  const out = new Float32Array(y.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = y[2 * i];
  return out;
}

// Scale a clip so its loudest point is at `peak`, with short fades at both ends.
function normalise(x, sr, peak = 0.6) {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  const g = m > 1e-4 ? peak / m : 1, y = new Float32Array(x.length), f = Math.min(x.length >> 1, Math.floor(0.015 * sr));
  for (let i = 0; i < x.length; i++) {
    const fade = Math.min(1, i / f, (x.length - 1 - i) / f);
    y[i] = x[i] * g * (isFinite(fade) ? fade : 1);
  }
  return y;
}

// The correct swara as a voice-like tone (the same sound as the Demo).
function referenceTone(hz, dur, sr) {
  const t = synthTone(hz, dur, sr, 0, 5.5);
  return normalise(t, sr, 0.45);
}

// "Yours", then "correct", then both together (the beating you hear when they
// are played together is the mistake), with short silences in between.
function comparison(clip, sr, targetHz) {
  const dur = Math.max(0.6, Math.min(CLIP_MAX_S, clip.length / sr));
  const yours = normalise(clip, sr, 0.6);
  const ref = referenceTone(targetHz, dur, sr);
  const both = new Float32Array(Math.max(yours.length, ref.length));
  for (let i = 0; i < both.length; i++) both[i] = 0.55 * ((yours[i] || 0) + (ref[i] || 0));
  const gap = n => new Float32Array(Math.floor(n * sr));
  return concat([yours, gap(0.3), ref, gap(0.3), both]);
}

function concat(parts) {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// A short two-note chime that separates the mistakes in the downloaded file.
function chime(sr) {
  const n = Math.floor(0.35 * sr), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr, f = t < 0.12 ? 1320 : 1760;
    out[i] = 0.12 * Math.sin(2 * Math.PI * f * t) * Math.exp(-6 * t);
  }
  return out;
}

// 16-bit mono WAV file.
function encodeWAV(samples, sr) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}
// ==/CLIPS==

// ---------------------------------------------------------------- UI
const $ = id => document.getElementById(id);
const NOTES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const RAGAS = allRagas();
const state = { sa: noteToHz("G#", 3), raga: null, tol: 20, just: false,
  ctx: null, src: null, stream: null, analyser: null, running: false, demo: false,
  t0: 0, tracker: new Tracker(), last: null };

function store(k, v) { try { localStorage.setItem("swaragraph." + k, v); } catch (e) {} }
function load(k) { try { return localStorage.getItem("swaragraph." + k); } catch (e) { return null; } }

function initControls() {
  for (const n of NOTES) $("note").add(new Option(n, n));
  $("note").value = load("note") || "G#";
  $("oct").value = load("oct") || "3";
  const gj = document.createElement("optgroup"); gj.label = "Janya ragas";
  const gm = document.createElement("optgroup"); gm.label = "Melakarta ragas (1-72)";
  RAGAS.forEach((r, i) => {
    const o = new Option(typeof r.parent === "number" && !(r.name in JANYA)
      ? `${r.parent}. ${r.name}` : r.name, String(i));
    (r.name in JANYA ? gj : gm).appendChild(o);
  });
  $("raga").append(gj, gm);
  const saved = load("raga");
  const idx = saved != null ? Number(saved) : RAGAS.findIndex(r => r.name === "Mohanam");
  $("raga").value = String(idx >= 0 && idx < RAGAS.length ? idx : 0);
  $("tuning").value = load("tuning") || "et";
  $("tol").value = load("tol") || "20";
  const savedHz = load("hz");
  if (savedHz) $("hz").value = savedHz;
  readControls();
  ["note","oct"].forEach(id => $(id).addEventListener("change", () => { $("hz").value = ""; store("hz", ""); readControls(); }));
  ["raga","tuning","tol","hz"].forEach(id => $(id).addEventListener("input", readControls));
}

function readControls() {
  const hz = parseFloat($("hz").value);
  state.sa = hz > 0 ? hz : noteToHz($("note").value, Number($("oct").value));
  state.raga = RAGAS[Number($("raga").value)];
  state.just = $("tuning").value === "just";
  state.tol = Number($("tol").value);
  $("tolv").textContent = "±" + state.tol;
  ["note","oct","raga","tuning","tol","hz"].forEach(id => store(id, $(id).value));
  const r = state.raga;
  const parent = typeof r.parent === "number"
    ? (r.name in JANYA ? ` · janya of melakarta ${r.parent}, ${MELAKARTA_NAMES[r.parent - 1]}` : ` · melakarta ${r.parent}`)
    : "";
  const targets = [...r.positions].sort((a, b) => a - b).map(p => {
    const c = state.just ? 1200 * Math.log2(JUST_RATIO[p]) : 100 * p;
    return `${prettyName(r.names[p])} ${(state.sa * Math.pow(2, c / 1200)).toFixed(1)} Hz`;
  });
  $("scale").innerHTML = `<b>${r.name}</b>${parent}<br>Arohana: ${r.aro.join(" ")} &nbsp; Avarohana: ${r.ava.join(" ")}` +
    `<br>Sa = ${state.sa.toFixed(2)} Hz (${state.just ? "just intonation" : "equal temperament"}): ${targets.join(" · ")}`;
  renderAnalysis();
  draw();
}

// ---------------------------------------------------------------- audio
async function ensureCtx() {
  if (!state.ctx) state.ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (state.ctx.state === "suspended") await state.ctx.resume();
  await Rec.init(state.ctx);
  return state.ctx;
}

function stopSource() {
  if (state.src) { try { state.src.stop && state.src.stop(); } catch (e) {} try { state.src.disconnect(); } catch (e) {} }
  if (state.stream) state.stream.getTracks().forEach(t => t.stop());
  state.src = null; state.stream = null; state.running = false; state.demo = false;
  state.tracker.flush(state.sa, state.raga, state.tol, state.just);
  keepClips();
  Rec.disconnect();
  $("start").textContent = "Start mic"; $("demo").textContent = "Demo";
  updateStats();
}

function attach(node, toSpeakers) {
  const ctx = state.ctx;
  state.analyser = ctx.createAnalyser();
  state.analyser.fftSize = FRAME;
  node.connect(state.analyser);
  if (toSpeakers) node.connect(ctx.destination);
  Rec.connect(node);
  state.src = node;
  state.running = true;
  state.t0 = ctx.currentTime - (state.tracker.points.length ? state.tracker.points[state.tracker.points.length - 1].t + 0.5 : 0);
  requestAnimationFrame(loop);
}

// Lists the audio inputs in the Microphone menu. Names only show once mic access is allowed.
async function refreshMics() {
  const md = navigator.mediaDevices;
  if (!md || !md.enumerateDevices) return [];
  let devs = [];
  try { devs = (await md.enumerateDevices()).filter(d => d.kind === "audioinput"); } catch (e) { return []; }
  const sel = $("mic"), want = sel.value || load("mic") || "";
  sel.innerHTML = "";
  sel.add(new Option("Default mic", ""));
  let n = 0;
  for (const d of devs) {
    if (!d.deviceId || d.deviceId === "default") continue;   // before permission Chrome hides ids
    n++;
    sel.add(new Option(d.label || "Microphone " + n, d.deviceId));
  }
  sel.value = [...sel.options].some(o => o.value === want) ? want : "";
  return devs;
}

function micErrorText(e) {
  switch (e && e.name) {
    case "NotFoundError": case "DevicesNotFoundError": case "OverconstrainedError":
      return "No microphone found. A Mac mini has no built-in mic, so connect a USB or external mic, " +
        "headphones with a mic, or AirPods. Then check System Settings > Sound > Input and " +
        "Chrome's mic setting (chrome://settings/content/microphone).";
    case "NotAllowedError": case "PermissionDeniedError":
      return "Microphone access is blocked. In Chrome, click the icon at the left of the address bar, " +
        "set Microphone to Allow, and reload. On a Mac, also turn on Google Chrome in " +
        "System Settings > Privacy & Security > Microphone, then quit and reopen Chrome.";
    case "NotReadableError": case "TrackStartError": case "AbortError":
      return "The microphone is busy or couldn't start. Close other apps or tabs using it " +
        "(Zoom, FaceTime, Meet) and press Start mic again.";
    case "SecurityError": case "InsecureContext":
      return "The mic only works on a secure page. Open it from https:// or localhost, " +
        "not as a file.";
    default:
      return "Couldn't open the microphone (" + ((e && e.name) || "unknown error") + ").";
  }
}

async function startMic() {
  if (state.running) { stopSource(); return; }
  $("msg").textContent = "";
  const md = navigator.mediaDevices;
  if (!window.isSecureContext || !md || !md.getUserMedia) {
    $("msg").textContent = micErrorText({ name: "InsecureContext" });
    return;
  }
  const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const id = $("mic").value;
  try {
    const ctx = await ensureCtx();
    let stream;
    try {
      stream = await md.getUserMedia({ audio: id ? { ...base, deviceId: { exact: id } } : base });
    } catch (e) {
      // the chosen device is gone, or Chrome's preferred input is missing: try any mic once
      if (e.name !== "NotFoundError" && e.name !== "OverconstrainedError") throw e;
      stream = await md.getUserMedia({ audio: true });
      if (id) { $("mic").value = ""; store("mic", ""); }
    }
    state.stream = stream;
    attach(ctx.createMediaStreamSource(stream), false);
    $("start").textContent = "Stop";
    refreshMics();   // names are available now
  } catch (e) {
    let text = micErrorText(e);
    if (e.name === "NotFoundError") {
      const devs = await refreshMics();
      if (devs.length === 0) text = "Chrome sees no microphone on this computer. " + text;
    }
    $("msg").textContent = text;
  }
}

async function startDemo() {
  if (state.running) { stopSource(); return; }
  const ctx = await ensureCtx();
  const seq = demoSequence(state.raga, state.sa);
  // finish with one deliberately wrong note (outside the raga, 25 cents sharp) to show the red flag
  const wrong = [5, 6, 11, 10, 3, 1, 8, 9, 2, 4].find(p => !state.raga.positions.has(p));
  if (wrong !== undefined) seq.push(state.sa * Math.pow(2, (wrong + 0.25) / 12));
  const sr = ctx.sampleRate, toneS = 0.7, gapS = 0.1;
  const buf = ctx.createBuffer(1, Math.floor((toneS + gapS) * sr) * seq.length, sr);
  const data = buf.getChannelData(0);
  seq.forEach((hz, i) => {
    const t = synthTone(hz, toneS, sr);
    const f = Math.floor(0.02 * sr);
    for (let k = 0; k < f; k++) { t[k] *= k / f; t[t.length - 1 - k] *= k / f; }
    data.set(t, i * Math.floor((toneS + gapS) * sr));
  });
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gain = ctx.createGain(); gain.gain.value = 0.5;
  src.connect(gain);
  src.onended = () => { if (state.demo) stopSource(); };
  attach(gain, true);
  state.src = src; state.demo = true;
  src.start();
  $("demo").textContent = "Stop demo";
}

async function playSa() {
  const ctx = await ensureCtx();
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "triangle"; o.frequency.value = state.sa;
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0.25, ctx.currentTime + 0.05);
  g.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.5);
  o.connect(g).connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + 1.6);
}


// ---------------------------------------------------------------- recording the notes
// A 4096-sample frame (about 85 ms) gives far steadier readings than 2048.
const FRAME = 4096;
const FRAME_DELAY = () => (state.ctx ? FRAME / state.ctx.sampleRate / 2 : 0);

// Keeps the last RING_S seconds of what the mic (or the Demo) heard, in memory only.
// When a steady note ends, its audio is copied out and kept with the note, so the
// "Hear what went wrong" panel can play it. Nothing is uploaded or saved anywhere
// unless the singer presses Download.
const RING_S = 30, MAX_CLIPS = 120;
const Rec = {
  node: null, sink: null, chunks: [], ready: null, src: null,
  async init(ctx) {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      if (ctx.audioWorklet && window.AudioWorkletNode) {
        try {
          const code = `class SwrRec extends AudioWorkletProcessor {
            constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; this.t = 0; }
            process(inputs) {
              const ch = inputs[0] && inputs[0][0];
              if (ch) {
                if (this.n === 0) this.t = currentTime;
                this.buf.set(ch, this.n); this.n += ch.length;
                if (this.n >= this.buf.length) { this.port.postMessage({ t: this.t, d: this.buf }); this.buf = new Float32Array(2048); this.n = 0; }
              }
              return true;
            }
          }
          registerProcessor("swr-rec", SwrRec);`;
          const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
          await ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          this.node = new AudioWorkletNode(ctx, "swr-rec", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
          this.node.port.onmessage = e => this.add(e.data.t, e.data.d);
        } catch (e) { this.node = null; }
      }
      if (!this.node && ctx.createScriptProcessor) {
        this.node = ctx.createScriptProcessor(2048, 1, 1);
        this.node.onaudioprocess = e => {
          const d = e.inputBuffer.getChannelData(0);
          this.add((e.playbackTime || ctx.currentTime) - d.length / ctx.sampleRate, new Float32Array(d));
        };
      }
      if (this.node) {   // must reach the speakers to keep running, so through a silent gain
        this.sink = ctx.createGain(); this.sink.gain.value = 0;
        this.node.connect(this.sink).connect(ctx.destination);
      }
    })();
    return this.ready;
  },
  add(t, d) {
    this.chunks.push({ t, d });
    const sr = state.ctx.sampleRate;
    while (this.chunks.length && t - this.chunks[0].t > RING_S + this.chunks[0].d.length / sr) this.chunks.shift();
  },
  connect(node) {
    this.disconnect();
    if (!this.node) return;
    this.src = node;
    try { node.connect(this.node); } catch (e) {}
  },
  disconnect() {
    if (this.src && this.node) { try { this.src.disconnect(this.node); } catch (e) {} }
    this.src = null;
  },
  // Audio between two AudioContext times, or null if it is no longer in memory.
  slice(t0, t1) {
    const sr = state.ctx.sampleRate;
    const n = Math.floor((t1 - t0) * sr);
    if (n <= 0 || !this.chunks.length || this.chunks[0].t > t0 + 0.05) return null;
    const out = new Float32Array(n);
    let got = 0;
    for (const c of this.chunks) {
      const a = Math.round((c.t - t0) * sr);          // where this chunk starts in "out"
      for (let i = Math.max(0, -a); i < c.d.length && a + i < n; i++) { out[a + i] = c.d[i]; got++; }
    }
    return got > n * 0.8 ? out : null;
  },
  clear() { this.chunks = []; }
};

// Copies the audio of every newly finished steady note out of the ring.
let clipCount = 0;
function keepClips() {
  const notes = state.tracker.notes, sr = state.ctx ? state.ctx.sampleRate : 0;
  if (!sr) return;
  for (const n of notes) {
    if (n.clip !== undefined) continue;
    n.clip = null;
    let a = n.start, b = n.end;
    if (b - a > CLIP_MAX_S) { const mid = (a + b) / 2; a = mid - CLIP_MAX_S / 2; b = mid + CLIP_MAX_S / 2; }
    let x = Rec.slice(a - CLIP_PAD_S + state.t0, b + CLIP_PAD_S + state.t0);
    if (!x) continue;
    let rate = sr;
    if (sr > 32000) { x = halfRate(x, sr); rate = sr / 2; }
    n.clip = { data: x, sr: rate };
    clipCount++;
  }
  // keep memory small: only the most recent clips
  let kept = 0;
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].clip && ++kept > MAX_CLIPS) notes[i].clip = null;
}

const frame = new Float32Array(FRAME);
let lastAnalysis = 0;
function loop() {
  if (!state.running) { draw(); return; }
  const now = state.ctx.currentTime;
  if (now - lastAnalysis >= 0.025) {          // ~40 readings a second
    lastAnalysis = now;
    state.analyser.getFloatTimeDomainData(frame);
    let rms = 0;
    for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
    rms = Math.sqrt(rms / frame.length);
    const hz = rms > 0.01 ? estimatePitch(frame, state.ctx.sampleRate) : null;
    // the reading describes the middle of the frame, which ends "now"
    const r = state.tracker.push(now - state.t0 - FRAME_DELAY(), hz, state.sa, state.raga, state.tol, state.just);
    keepClips();
    state.last = r;
    showReading(r);
    updateStats();
  }
  draw();
  requestAnimationFrame(loop);
}

function colorFor(r) {
  return "--" + lightFor(r);
}

// Traffic light: green inside the in-tune band, yellow up to twice it, red beyond (or outside the raga).
// A note that is a badly tuned attempt at a swara of the raga is judged against that swara.
function lightFor(r) {
  const e = effective(r, state.raga, state.just);
  const off = Math.abs(e.cents);
  if (!e.inRaga || off > 2 * state.tol) return "bad";
  return off <= state.tol ? "ok" : "warn";
}

function swaraLabel(pos, raga) { return prettyName(raga.names[pos] || DEFAULT_NAME[pos]); }

function showReading(r) {
  const c = $("rCents"), v = $("rVerdict");
  const lamps = { bad: $("lR"), warn: $("lY"), ok: $("lG") };
  for (const k in lamps) lamps[k].classList.remove("on");
  if (!r) { c.textContent = "–"; c.className = ""; v.textContent = "listening"; v.className = ""; return; }
  const cls = lightFor(r);
  lamps[cls].classList.add("on");
  const e = effective(r, state.raga, state.just);
  const n = Math.round(e.cents);
  c.textContent = (n > 0 ? "+" : "") + n + "¢";
  c.className = cls;
  const sw = swaraLabel(e.pos, state.raga);
  v.textContent = !e.inRaga ? `${sw} · NOT IN RAGA`
    : Math.abs(e.cents) <= state.tol ? `${sw} · IN SHRUTI`
    : `${sw} · ${e.cents > 0 ? "TOO HIGH" : "TOO LOW"}`;
  v.className = cls;
}

function updateStats() {
  const n = state.tracker.notes;
  if (!n.length) { $("stats").textContent = "No steady notes yet."; renderAnalysis(); return; }
  const an = analyseNotes(n, state.sa, state.raga, state.tol, state.just);
  const ok = an.filter(a => a.eff.inRaga && Math.abs(a.eff.cents) <= state.tol).length;
  const out = an.filter(a => !a.eff.inRaga).length;
  const avg = an.reduce((s, a) => s + Math.abs(a.eff.cents), 0) / an.length;
  $("stats").textContent = `${an.length} steady notes · ${ok} in shruti (${Math.round(100 * ok / an.length)}%) · ` +
    `average error ${avg.toFixed(1)}¢ · ${out} outside the raga`;
  renderAnalysis();
}

// ---------------------------------------------------------------- "What you sang" panel
const STATUS_CLASS = { ok: "ok", warn: "warn", bad: "bad", none: "none" };

function ragaTitle(r) { return typeof r.parent === "number" && !(r.name in JANYA) ? `${r.parent}. ${r.name}` : r.name; }

function buildAnalysisPanel() {
  const after = $("stats").closest("section");
  const sec = document.createElement("section");
  sec.className = "card";
  sec.setAttribute("aria-labelledby", "anaTitle");
  sec.innerHTML = `<span class="corners" aria-hidden="true"></span>
    <h2 id="anaTitle" class="ornate">What you sang</h2>
    <p id="anaRaga" class="ana-raga" aria-live="polite"></p>
    <h3 class="ana-h">Swara by swara</h3>
    <div id="anaWorst" class="ana-worst" aria-live="polite"></div>
    <div id="anaSwaras" class="ana-rows"></div>
    <p class="small muted ana-note">This listens to the swaras you hold steady, not to phrases or gamakas, and compares them with the ragas in this page's list. Everything is measured from the Sa you set above, so check the shruti first.</p>`;
  const div = document.createElement("div");
  div.className = "lotus-divider"; div.setAttribute("aria-hidden", "true");
  div.innerHTML = document.querySelector(".lotus-divider").innerHTML;
  const hear = document.createElement("section");
  hear.className = "card";
  hear.setAttribute("aria-labelledby", "hearTitle");
  hear.innerHTML = `<span class="corners" aria-hidden="true"></span>
    <h2 id="hearTitle" class="ornate">Hear what went wrong</h2>
    <p class="muted">Every steady note that was off is kept here as sound. Play what you sang, then the correct swara, then both together: when two pitches are close but not the same, you hear a slow wobble (beating). The faster the wobble, the bigger the mistake.</p>
    <div id="mistakes" class="mistakes" aria-live="polite"></div>
    <div class="actions">
      <button id="wavAll" class="btn primary" type="button" disabled>Download all as audio (WAV)</button>
      <button id="stopPlay" class="btn" type="button" disabled>Stop sound</button>
    </div>
    <p class="small muted ana-note">The audio stays in this browser. It is only saved if you press Download. The file plays, for each mistake: a short chime, your note, the correct note, then both together.</p>`;
  after.after(sec, div, hear);
}

function ragaMessage(v, raga) {
  const sel = `<b>${ragaTitle(raga)}</b>`;
  const list = ps => ps.map(p => swaraLabel(p, raga)).join(", ");
  switch (v.kind) {
    case "wait":
      return { color: "none", html: `Sing at least ${MIN_NOTES} steady notes and I will check the raga. So far: ${v.have}.` };
    case "fits":
      return { color: "ok", html: `The swaras you sang fit ${sel}.` +
        (v.missing.length ? ` You have not sung: ${list(v.missing)}.` : " You used every swara of the raga.") };
    case "mostly":
      return { color: "warn", html: `Mostly ${sel}, but you also held ${list(v.outside)}, which is not in it.` };
    case "other": {
      const names = v.best.slice(0, 4).map(r => `<b>${ragaTitle(r)}</b>`).join(", ") + (v.best.length > 4 ? " and others" : "");
      return { color: "bad", html: `You are singing ${names}, not ${sel}.` +
        (v.best.length > 1 ? " (Those ragas use the same swaras, so the notes alone cannot tell them apart.)" : "") +
        `<br><span class="small">Not in ${raga.name}: ${list(v.outside)}.` +
        (v.missing.length ? ` Not sung from ${raga.name}: ${list(v.missing)}.` : "") + `</span>` };
    }
    default:
      return { color: "bad", html: `Some notes (${list(v.outside)}) are outside ${sel}, and no raga in this list matches what you sang.` };
  }
}

function swaraRowText(row) {
  const amt = Math.round(row.absAvg);
  if (row.status === "none") return "not sung yet";
  const notes = `${row.n} note${row.n > 1 ? "s" : ""}`;
  if (row.status === "ok") return `in tune · ${notes}`;
  if (row.wobbly) return `unsteady, sometimes high and sometimes low (about ${amt}¢ off) · ${notes}`;
  return `${amt}¢ ${row.avg > 0 ? "too high" : "too low"} · ${notes}`;
}

let anaKey = "";
function renderAnalysis() {
  const box = $("anaRaga");
  if (!box) return;
  const raga = state.raga, notes = state.tracker.notes;
  const key = [notes.length, clipCount, raga.name, state.sa.toFixed(3), state.tol, state.just].join("|");
  if (key === anaKey) return;
  anaKey = key;
  const an = analyseNotes(notes, state.sa, raga, state.tol, state.just);
  const m = ragaMessage(ragaCheck(an, raga, RAGAS), raga);
  box.innerHTML = `<span class="sdot ${STATUS_CLASS[m.color]}" aria-hidden="true"></span>${m.html}`;
  const rep = swaraReport(an, raga, state.tol);
  $("anaWorst").innerHTML = !an.length ? ""
    : rep.worst ? `<b>Work on ${swaraLabel(rep.worst.pos, raga)} first:</b> ${swaraRowText(rep.worst)}.`
    : rep.stray.length ? ""
    : "<b>Every swara you sang was in tune.</b>";
  const rowHtml = (label, cls, text) =>
    `<div class="ana-row"><span class="ana-sw">${label}</span>` +
    `<span class="sdot ${cls}" aria-hidden="true"></span><span>${text}</span></div>`;
  $("anaSwaras").innerHTML =
    rep.rows.map(r => rowHtml(swaraLabel(r.pos, raga), STATUS_CLASS[r.status], swaraRowText(r))).join("") +
    rep.stray.map(s => rowHtml(prettyName(DEFAULT_NAME[s.pos]), STATUS_CLASS.bad,
      `not in ${raga.name} · held ${s.n} time${s.n > 1 ? "s" : ""}`)).join("");
  renderMistakes();
}

// ---------------------------------------------------------------- "Hear what went wrong" panel
let mistakeList = [];
function mistakeText(m) {
  const want = prettyName(state.raga.names[m.pos] || DEFAULT_NAME[m.pos], m.octave);
  const amt = Math.round(Math.abs(m.cents));
  if (!m.inRaga) {
    const sung = prettyName(DEFAULT_NAME[m.sungPos], m.sungOct);
    return `You sang <b>${sung}</b>, which is not in ${state.raga.name}. Nearest swara of the raga: <b>${want}</b> (${amt}¢ ${m.cents > 0 ? "above" : "below"} it).`;
  }
  return `<b>${want}</b> was ${amt}¢ ${m.cents > 0 ? "too high" : "too low"}.`;
}

function renderMistakes() {
  const box = $("mistakes");
  if (!box) return;
  mistakeList = findMistakes(state.tracker.notes, state.sa, state.raga, state.tol, state.just);
  const withAudio = mistakeList.filter(m => m.note.clip);
  $("wavAll").disabled = !withAudio.length;
  if (!state.tracker.notes.length) { box.innerHTML = `<p class="mistake-empty">Nothing yet. Sing (or press Demo), and any note that goes off will appear here.</p>`; return; }
  if (!mistakeList.length) { box.innerHTML = `<p class="mistake-empty ok">No mistakes to hear: every steady note was in shruti.</p>`; return; }
  box.innerHTML = mistakeList.map((m, i) => {
    const cls = !m.inRaga || Math.abs(m.cents) > 2 * state.tol ? "bad" : "warn";
    const when = `${m.note.start.toFixed(1)}–${m.note.end.toFixed(1)} s`;
    const btns = m.note.clip
      ? `<button class="btn small" type="button" data-play="yours" data-i="${i}">Your note</button>` +
        `<button class="btn small" type="button" data-play="correct" data-i="${i}">Correct note</button>` +
        `<button class="btn small primary" type="button" data-play="compare" data-i="${i}">Compare</button>` +
        `<button class="btn small" type="button" data-play="wav" data-i="${i}" aria-label="Download this mistake as a WAV file">WAV</button>`
      : `<button class="btn small" type="button" data-play="correct" data-i="${i}">Correct note</button>` +
        `<span class="small muted">(audio no longer kept)</span>`;
    return `<div class="mistake ${cls}"><span class="sdot ${cls}" aria-hidden="true"></span>` +
      `<div class="mistake-text">${mistakeText(m)} <span class="small muted">${when}</span></div>` +
      `<div class="mistake-btns">${btns}</div></div>`;
  }).join("");
}

let playing = null;
function stopPlayback() {
  if (playing) { try { playing.stop(); } catch (e) {} playing = null; }
  $("stopPlay").disabled = true;
}
async function playSamples(x, sr) {
  const ctx = await ensureCtx();
  stopPlayback();
  const buf = ctx.createBuffer(1, x.length, sr);
  buf.getChannelData(0).set(x);
  const s = ctx.createBufferSource();
  s.buffer = buf; s.connect(ctx.destination);
  s.onended = () => { if (playing === s) stopPlayback(); };
  playing = s; $("stopPlay").disabled = false;
  s.start();
}
function mistakeAudio(m, kind) {
  const c = m.note.clip;
  const sr = c ? c.sr : 24000;
  const dur = c ? Math.max(0.6, Math.min(CLIP_MAX_S, c.data.length / sr)) : Math.max(0.6, Math.min(CLIP_MAX_S, m.note.end - m.note.start));
  if (kind === "correct") return { x: referenceTone(m.targetHz, dur, sr), sr };
  if (kind === "yours") return { x: normalise(c.data, sr, 0.6), sr };
  return { x: comparison(c.data, sr, m.targetHz), sr };
}
function fileSafe(s) { return s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function saveWAV(x, sr, name) {
  const blob = new Blob([encodeWAV(x, sr)], { type: "audio/wav" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function downloadAllWAV() {
  const list = mistakeList.filter(m => m.note.clip);
  if (!list.length) return;
  const sr = list[0].note.clip.sr;
  const parts = [];
  for (const m of list) {
    if (m.note.clip.sr !== sr) continue;
    parts.push(chime(sr), new Float32Array(Math.floor(0.25 * sr)), comparison(m.note.clip.data, sr, m.targetHz), new Float32Array(Math.floor(0.7 * sr)));
  }
  saveWAV(concat(parts), sr, `swaraantara-mistakes-${fileSafe(state.raga.name)}.wav`);
}
function onMistakeClick(e) {
  const b = e.target.closest("button[data-play]");
  if (!b) return;
  const m = mistakeList[Number(b.dataset.i)];
  if (!m) return;
  const kind = b.dataset.play;
  if (kind === "wav") {
    const { x, sr } = mistakeAudio(m, "compare");
    const want = prettyName(state.raga.names[m.pos] || DEFAULT_NAME[m.pos], m.octave);
    saveWAV(x, sr, `swaraantara-${fileSafe(want)}-${m.note.start.toFixed(1)}s.wav`);
    return;
  }
  const { x, sr } = mistakeAudio(m, kind);
  playSamples(x, sr);
}

function downloadCSV() {
  const rows = [["start_s","end_s","detected_hz","expected_hz","swara","octave","cents_off","verdict","in_raga","raga","sa_hz","tuning"]];
  for (const { start, end, r } of state.tracker.notes)
    rows.push([start.toFixed(2), end.toFixed(2), r.hz.toFixed(2), r.targetHz.toFixed(2), r.name, r.octave,
      r.cents.toFixed(1), r.verdict, r.inRaga ? "yes" : "no", state.raga.name, state.sa.toFixed(2), state.just ? "just" : "equal"]);
  const blob = new Blob([rows.map(r => r.join(",")).join("\n") + "\n"], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "swara-results.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- drawing
const VIEW_S = 10;           // seconds shown
const LO = -500, HI = 1900;  // cents from Sa: mandra Pa to tara Pa

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function draw() {
  const cv = $("cv"), dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const left = 92, right = w - 8, top = 8, bottom = h - 22;
  const y = c => bottom - (c - LO) / (HI - LO) * (bottom - top);
  const raga = state.raga;
  g.font = "13px " + cssVar("--font-head");
  g.textBaseline = "middle";
  // swara gridlines
  for (let oct = -1; oct <= 1; oct++) {
    for (let p = 0; p < 12; p++) {
      const c = oct * 1200 + (state.just ? 1200 * Math.log2(JUST_RATIO[p]) : 100 * p);
      if (c < LO || c > HI) continue;
      const inR = raga.positions.has(p);
      g.strokeStyle = cssVar(inR ? "--gridraga" : "--grid");
      g.lineWidth = inR ? (p === 0 ? 1.6 : 1) : 0.6;
      g.setLineDash(inR ? [] : [3, 4]);
      g.beginPath(); g.moveTo(left, y(c)); g.lineTo(right, y(c)); g.stroke();
      if (inR) {
        g.fillStyle = cssVar("--text");
        g.fillText(prettyName(raga.names[p] || DEFAULT_NAME[p], oct), 6, y(c));
      }
    }
  }
  g.setLineDash([]);
  // time axis
  const pts = state.tracker.points;
  const tEnd = pts.length ? Math.max(VIEW_S, pts[pts.length - 1].t) : VIEW_S;
  const tStart = tEnd - VIEW_S;
  const x = t => left + (t - tStart) / VIEW_S * (right - left);
  g.fillStyle = cssVar("--muted");
  g.textBaseline = "top";
  for (let s = Math.ceil(tStart); s <= tEnd; s++) g.fillText(s + "s", x(s) - 6, bottom + 6);
  // tolerance band around the current target
  const last = state.last;
  if (state.running && last) {
    const c0 = last.total - last.cents;
    g.fillStyle = cssVar("--ok"); g.globalAlpha = 0.12;
    g.fillRect(left, y(c0 + state.tol), right - left, y(c0 - state.tol) - y(c0 + state.tol));
    g.globalAlpha = 1;
  }
  // pitch trace, coloured by verdict; thin when moving (gamaka)
  g.lineCap = "round";
  let prev = null;
  for (const p of pts) {
    if (p.t < tStart || !p.r) { prev = null; continue; }
    const c = 1200 * Math.log2(p.r.hz / state.sa);
    if (c < LO - 100 || c > HI + 100) { prev = null; continue; }
    if (prev) {
      g.strokeStyle = cssVar(colorFor(p.r));
      g.lineWidth = p.r.steady ? 3 : 1.5;
      g.beginPath(); g.moveTo(x(prev.t), y(prev.c)); g.lineTo(x(p.t), y(c)); g.stroke();
    }
    prev = { t: p.t, c };
  }
  if (!pts.length) {
    g.fillStyle = cssVar("--muted"); g.textBaseline = "middle"; g.textAlign = "center";
    g.fillText("Press Start mic and sing, or press Demo", (left + right) / 2, (top + bottom) / 2);
    g.textAlign = "left";
  }
}

buildAnalysisPanel();
initControls();
refreshMics();
$("mic").addEventListener("change", () => {
  store("mic", $("mic").value);
  if (state.running && !state.demo) { stopSource(); startMic(); }
});
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener)
  navigator.mediaDevices.addEventListener("devicechange", refreshMics);
$("start").onclick = startMic;
$("demo").onclick = startDemo;
$("sa").onclick = playSa;
$("csv").onclick = downloadCSV;
$("clear").onclick = () => { stopPlayback(); Rec.clear(); state.tracker = new Tracker(); state.last = null; showReading(null); updateStats(); draw(); };
$("mistakes").addEventListener("click", onMistakeClick);
$("wavAll").onclick = downloadAllWAV;
$("stopPlay").onclick = stopPlayback;
renderMistakes();
window.addEventListener("resize", draw);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);

// ---------------------------------------------------------------- Swaraantara page wiring
// Accessibility settings (shared with the rest of the site), redraw on any change.
Settings.applyToPage();
Settings.init();
Settings.onChange(() => requestAnimationFrame(draw));
// Show the page once the heading font is in (at most 1 s), like the other pages.
(function () {
  let done = false;
  const show = () => { if (done) return; done = true; requestAnimationFrame(() => { document.documentElement.classList.add("ready"); draw(); }); };
  if (document.fonts && document.fonts.load) {
    document.fonts.load('1em "Tiro Devanagari Sanskrit"', "स्वरान्तर").then(show, show);
    setTimeout(show, 1000);
  } else show();
})();
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("../sw.js").catch(() => {}); });
}
