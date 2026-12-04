/* SPPS Resin Calculator – pure calculation module.
 * Shared by the page (window.SPPSCalc), the service worker (self.SPPSCalc)
 * and the Node test suite (module.exports). No DOM access here. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SPPSCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_VERSION = '10.7';

  // Average masses (g/mol)
  const H2O = 18.0153;
  const NH3 = 17.0305;
  const HCL = 36.4609;
  const FMOC = 222.2387;   // Fmoc (C15H11O2) replacing H: net C15H10O2
  const ACETYL = 42.0367;  // Ac replacing H: net C2H2O
  const AMIDE_TERMINUS = NH3;              // C-terminal -NH2 + N-terminal H
  const ACID_TERMINUS = H2O;               // -OH + N-terminal H

  // Default resin MW corrections (g/mol), relative to the protected peptide MW
  // as entered (see README for the convention behind each value).
  const RESINS = {
    'rink-am':   { correction: -222, family: 'fmoc-amide', label: 'Rink Amide Resin AM (Fmoc)' },
    'rink-mbha': { correction: -222, family: 'fmoc-amide', label: 'Rink Amide MBHA Resin (Fmoc)' },
    'rink-peg':  { correction: -222, family: 'fmoc-amide', label: 'Rink Amide PS-PEG Resin (Fmoc)' },
    'sieber':    { correction: -222, family: 'fmoc-amide', label: 'Sieber Amide Resin (Fmoc)' },
    'wang':      { correction: -18.02, family: 'wang', label: 'Wang Resin' },
    'ctc':       { correction: -36.46, family: 'ctc', label: '2-Chlorotrityl Chloride Resin' },
    'custom':    { correction: 0, family: 'custom', label: 'Other / Custom Resin' }
  };

  // Residue masses (average, g/mol) and standard Fmoc/tBu side-chain protection.
  // pg = mass added by the side-chain protecting group (group minus the H it replaces).
  const PG = {
    tBu: 56.1063, OtBu: 56.1063, Boc: 100.1158, Trt: 242.3144, Pbf: 252.3298
  };
  const RESIDUES = {
    G: { code: 'Gly', mass: 57.0513 },
    A: { code: 'Ala', mass: 71.0779 },
    S: { code: 'Ser', mass: 87.0773, pg: 'tBu' },
    P: { code: 'Pro', mass: 97.1167 },
    V: { code: 'Val', mass: 99.1311 },
    T: { code: 'Thr', mass: 101.1039, pg: 'tBu' },
    C: { code: 'Cys', mass: 103.1429, pg: 'Trt' },
    L: { code: 'Leu', mass: 113.1576 },
    I: { code: 'Ile', mass: 113.1576 },
    N: { code: 'Asn', mass: 114.1026, pg: 'Trt' },
    D: { code: 'Asp', mass: 115.0874, pg: 'OtBu' },
    Q: { code: 'Gln', mass: 128.1292, pg: 'Trt' },
    K: { code: 'Lys', mass: 128.1723, pg: 'Boc' },
    E: { code: 'Glu', mass: 129.1140, pg: 'OtBu' },
    M: { code: 'Met', mass: 131.1961 },
    H: { code: 'His', mass: 137.1393, pg: 'Trt' },
    F: { code: 'Phe', mass: 147.1739 },
    R: { code: 'Arg', mass: 156.1857, pg: 'Pbf' },
    Y: { code: 'Tyr', mass: 163.1733, pg: 'tBu' },
    W: { code: 'Trp', mass: 186.2099, pg: 'Boc' }
  };

  // Coupling reagents. density in g/mL for liquids (volume is reported too).
  const REAGENTS = {
    DIC:      { name: 'DIC', mw: 126.20, density: 0.806 },
    Oxyma:    { name: 'Oxyma Pure', mw: 142.11 },
    HOBt:     { name: 'HOBt monohydrate', mw: 153.14 },
    HATU:     { name: 'HATU', mw: 380.23 },
    HBTU:     { name: 'HBTU', mw: 379.25 },
    HCTU:     { name: 'HCTU', mw: 413.69 },
    PyBOP:    { name: 'PyBOP', mw: 520.39 },
    DIPEA:    { name: 'DIPEA', mw: 129.24, density: 0.742 },
    NMM:      { name: 'NMM', mw: 101.15, density: 0.92 },
    Collidine:{ name: '2,4,6-Collidine', mw: 121.18, density: 0.917 }
  };

  const COUPLING_SYSTEMS = {
    'dic-oxyma':   { label: 'DIC / Oxyma', aaEq: 3, reagents: [['DIC', 3], ['Oxyma', 3]] },
    'dic-hobt':    { label: 'DIC / HOBt monohydrate', aaEq: 3, reagents: [['DIC', 3], ['HOBt', 3]] },
    'hatu-dipea':  { label: 'HATU / DIPEA', aaEq: 3, reagents: [['HATU', 2.9], ['DIPEA', 6]] },
    'hbtu-dipea':  { label: 'HBTU / DIPEA', aaEq: 3, reagents: [['HBTU', 2.9], ['DIPEA', 6]] },
    'hctu-dipea':  { label: 'HCTU / DIPEA', aaEq: 3, reagents: [['HCTU', 2.9], ['DIPEA', 6]] },
    'pybop-dipea': { label: 'PyBOP / DIPEA', aaEq: 3, reagents: [['PyBOP', 3], ['DIPEA', 6]] }
  };

  const isPos = x => typeof x === 'number' && Number.isFinite(x) && x > 0;

  /* Mass balance.
   * input: { loading, protectedMW, freeMW, correction, yieldPct, mode: 'scale'|'mass', value }
   * returns { errors: [errorKey...], result: {...}|null } */
  function massBalance(input) {
    const { loading, protectedMW, freeMW, correction, yieldPct, mode, value } = input;
    const errors = [];
    if (!isPos(loading)) errors.push('errLoading');
    if (!isPos(protectedMW)) errors.push('errProtectedMW');
    if (!isPos(freeMW)) errors.push('errFreeMW');
    if (!Number.isFinite(correction)) errors.push('errCorrection');
    if (!(yieldPct >= 0 && yieldPct <= 100)) errors.push('errYield');
    if (!isPos(value)) errors.push('errInput');
    if (Number.isFinite(protectedMW) && Number.isFinite(correction) && protectedMW + correction < 0) errors.push('errNegative');
    if (errors.length) return { errors, result: null };

    const scale = mode === 'mass' ? value * loading : value;
    const mass = mode === 'mass' ? value : value / loading;
    const contribution = scale * (protectedMW + correction) / 1000;
    const peptideResin = mass + contribution;
    const theoretical = scale * freeMW / 1000;
    const final = theoretical * yieldPct / 100;
    // Effective (substituted) loading of the finished peptide-resin
    const finalLoading = scale / peptideResin;
    return { errors, result: { scale, mass, contribution, peptideResin, theoretical, final, finalLoading } };
  }

  /* Adaptive rounding: more decimals for small numbers so mg-scale work stays readable. */
  function decimalsFor(x) {
    const a = Math.abs(x);
    if (a === 0 || a >= 10) return 2;
    if (a >= 1) return 3;
    if (a >= 0.1) return 4;
    return 5;
  }
  function formatNumber(x, decimals) {
    if (!Number.isFinite(x)) return '—';
    const d = decimals == null ? decimalsFor(x) : decimals;
    return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  /* Non-natural residues, written in brackets in a sequence, e.g. "H[Aib]EGT". Masses are in-chain
   * residue masses; pg is the side-chain protecting group of the usual Fmoc building block. */
  const NONSTD = {
    'Pen':           { code: 'Pen', desc: 'penicillamine', mass: 131.1961, pg: 'Trt' },
    'Sar':           { code: 'Sar', desc: 'sarcosine', mass: 71.0779 },
    '3Pal':          { code: '3-Pal', desc: 'pyridyl pyridylalanine', mass: 148.1619, aliases: ['3-Pal', 'Pal'] },                // 3-(3-pyridyl)alanine
    '2Nal':          { code: '2-Nal', desc: 'naphthyl naphthylalanine', mass: 197.2325, aliases: ['2-Nal', 'Nal'] },                // 3-(2-naphthyl)alanine
    'Thp':           { code: 'Thp', mass: 127.1427, bb: 'Fmoc-Thp-OH',
                       aliases: ['Thpgly', 'Thp-Gly', 'ThpGly', 'Api'] },                         // 4-amino-tetrahydro-2H-pyran-4-carboxylic acid
    '7MeTrp':        { code: '7-MeTrp', desc: 'methyltryptophan', mass: 200.2256, aliases: ['7-MeTrp', '7-Me-Trp'] },       // 7-methyltryptophan, unprotected indole
    'Lys(Ac)':       { code: 'Lys(Ac)', mass: 170.2090, bb: 'Fmoc-Lys(Ac)-OH' },                  // N6-acetyl-lysine (acetyl is permanent, not a protecting group)
    'Tyr(2-Boc-ea)': { code: 'Tyr(2-ea)', mass: 206.2411, pg: 'Boc', bb: 'Fmoc-Tyr(2-Boc-ea)-OH',
                       aliases: ['Tyr(ea)', 'Tyr(2-ea)'] },                                        // O-(2-aminoethyl)tyrosine, Boc on the amine
    'AEEA':          { code: 'AEEA', desc: 'peg spacer linker', mass: 145.1580, bb: 'Fmoc-AEEA-OH',
                       aliases: ['Fmoc-AEEA', 'PEG2', 'Ebes', 'AEEA-OH'] },                        // 8-amino-3,6-dioxaoctanoic acid (PEG2 spacer), CAS 166108-71-0
    'Lys(ivDde)':    { code: 'Lys(ivDde)', mass: 128.1723, pgMass: 206.2920, bb: 'Fmoc-Lys(ivDde)-OH' }, // CAS 204777-78-6
    'Glu-OtBu':      { code: 'Glu-OtBu', mass: 129.1140, pg: 'OtBu', bb: 'Fmoc-Glu-OtBu',
                       aliases: ['Fmoc-Glu-OtBu'] },                                               // Fmoc-L-Glu alpha-tBu ester (side-chain free), CAS 84793-07-7
    'C18diacidOtBu': { code: 'C18-diacid(OtBu)', mass: 296.4510, pgMass: 56.1063, bbMW: 370.57, bb: 'Octadecanedioic acid mono-tBu',
                       aliases: ['C18 diacid', 'Octadecanedioic mono-tBu', 'Boc-C16-COOH'] },      // octadecanedioic acid mono-tert-butyl ester, CAS 843666-40-0
    'SemaSideChain': { code: 'Sema side chain', mass: 715.8700, pgMass: 112.2126, bbMW: 846.10, bb: 'Semaglutide side chain (AEEA-AEEA-gGlu-C18)',
                       aliases: ['Semaglutide side chain', 'Sema-side-chain'] },                   // tBuO-Ste-Glu(AEEA-AEEA-OH)-OtBu, CAS 1118767-16-0
    'Aib':           { code: 'Aib', desc: 'aminoisobutyric', mass: 85.1057 },                                                // 2-aminoisobutyric acid
    'Abu':           { code: 'Abu', desc: 'aminobutyric', mass: 85.1057, aliases: ['2-Abu'] },                            // 2-aminobutyric acid
    'Nle':           { code: 'Nle', desc: 'norleucine', mass: 113.1597 },                                               // norleucine
    'Nva':           { code: 'Nva', desc: 'norvaline', mass: 99.1327 },                                                // norvaline
    'Orn':           { code: 'Orn', desc: 'ornithine', mass: 114.1477, pg: 'Boc' },                                    // ornithine
    'Dab':           { code: 'Dab', desc: 'diaminobutyric', mass: 100.1207, pg: 'Boc', aliases: ['Dbu'] },                  // 2,4-diaminobutyric acid
    'Dap':           { code: 'Dap', desc: 'diaminopropionic', mass: 86.0937, pg: 'Boc', aliases: ['Dpr'] },                   // 2,3-diaminopropionic acid
    'Cit':           { code: 'Cit', desc: 'citrulline', mass: 157.1727 },                                               // citrulline
    'Hyp':           { code: 'Hyp', desc: 'hydroxyproline', mass: 113.1157, pg: 'tBu' },                                    // 4-hydroxyproline
    'hSer':          { code: 'hSer', desc: 'homoserine', mass: 101.1047, pg: 'tBu', aliases: ['Hse'] },                 // homoserine
    'Pip':           { code: 'Pip', desc: 'pipecolic', mass: 111.1437, aliases: ['Pic', 'homoPro'] },                  // pipecolic acid
    'Cha':           { code: 'Cha', desc: 'cyclohexyl cyclohexylalanine', mass: 153.2247 },                                               // 3-cyclohexylalanine
    '1Nal':          { code: '1-Nal', desc: 'naphthyl naphthylalanine', mass: 197.2367, aliases: ['1-Nal'] },                         // 3-(1-naphthyl)alanine
    'hPhe':          { code: 'hPhe', desc: 'homophenylalanine phenyl', mass: 161.2037, aliases: ['Hph', 'homoPhe'] },                 // homophenylalanine
    'Phe(4F)':       { code: 'Phe(4-F)', desc: 'fluoro fluorophenylalanine', mass: 165.1667, aliases: ['Phe(4-F)', '4-F-Phe'] },        // 4-fluorophenylalanine
    'Phe(4Cl)':      { code: 'Phe(4-Cl)', desc: 'chloro chlorophenylalanine', mass: 181.6187, aliases: ['Phe(4-Cl)', '4-Cl-Phe'] },     // 4-chlorophenylalanine
    'Tic':           { code: 'Tic', desc: 'tetrahydroisoquinoline', mass: 159.1877 },                                               // tetrahydroisoquinoline-3-carboxylic acid
    'Bip':           { code: 'Bip', desc: 'biphenyl biphenylalanine', mass: 223.2747, aliases: ['Bph'] }                              // 4,4'-biphenylalanine
  };

  // Case-insensitive lookup for bracket contents: non-natural keys and aliases, plus three-letter standard codes.
  const BRACKET_INDEX = {};
  Object.keys(NONSTD).forEach(key => {
    [key, NONSTD[key].code].concat(NONSTD[key].aliases || []).forEach(name => { BRACKET_INDEX[name.toLowerCase()] = NONSTD[key]; });
  });
  Object.keys(RESIDUES).forEach(ch => { BRACKET_INDEX[RESIDUES[ch].code.toLowerCase()] = RESIDUES[ch]; });

  function info(def, d, label) {
    const pgMass = def.pgMass != null ? def.pgMass : (def.pg ? PG[def.pg] : 0);
    return {
      label, code: def.code, d, mass: def.mass, pg: def.pg || null, pgMass, bbMW: def.bbMW,
      bbName: def.bb
        ? def.bb.replace('Fmoc-', 'Fmoc-' + (d ? 'D-' : ''))
        : 'Fmoc-' + (d ? 'D-' : '') + def.code + (def.pg ? '(' + def.pg + ')' : '') + '-OH'
    };
  }

  /* Custom residues: [{ name, mass (in-chain, unprotected), bbMW (Fmoc building block) }].
   * The side-chain protection mass is whatever the building block carries beyond Fmoc-X-OH. */
  function customIndex(custom) {
    const index = {};
    (custom || []).forEach(c => {
      const name = String(c.name || '').trim();
      if (!name || !(c.mass > 0) || !(c.bbMW > 0)) return;
      const pgMass = c.bbMW - c.mass - H2O - FMOC;
      if (pgMass < -0.5) return; // building block lighter than Fmoc-X-OH: inconsistent entry
      index[name.toLowerCase()] = { name, mass: c.mass, pgMass: Math.max(0, pgMass), bbMW: c.bbMW };
    });
    return index;
  }

  /* Resolve one token: a one-letter code (lowercase = D-isomer) or the contents of [brackets]. */
  function resolveToken(text, bracket, customIdx) {
    if (!bracket) {
      const up = text.toUpperCase();
      if (!RESIDUES[up]) return null;
      const d = text !== up && up !== 'G';
      return info(RESIDUES[up], d, text);
    }
    let name = text.trim();
    let d = false;
    if (/^D-/i.test(name)) { d = true; name = name.slice(2); }
    const label = '[' + text.trim() + ']';
    const c = customIdx[name.toLowerCase()];
    if (c) {
      return { label, code: c.name, d, mass: c.mass, pg: null, pgMass: c.pgMass, bbName: 'Fmoc-' + (d ? 'D-' : '') + c.name + '-OH', custom: true };
    }
    const def = BRACKET_INDEX[name.toLowerCase()];
    return def ? info(def, d, label) : null;
  }

  /* Sequence parsing: one-letter codes and [bracketed] non-natural or custom residues.
   * Whitespace, digits, dashes and dots outside brackets are ignored. */
  function parseSequence(raw, custom) {
    const customIdx = customIndex(custom);
    const residues = [];
    const invalid = [];
    const re = /\[([^\]]*)\]|([A-Za-z])|([\s\-.\d]+)|(.)/g;
    const str = String(raw || '');
    let m;
    while ((m = re.exec(str))) {
      if (m[3]) continue;
      const bracket = m[1] !== undefined;
      const text = bracket ? m[1] : (m[2] || m[4]);
      const r = m[4] ? null : resolveToken(text, bracket, customIdx);
      if (r) residues.push(r);
      else invalid.push({ ch: bracket ? '[' + text + ']' : text, pos: m.index + 1 });
    }
    return { residues, invalid };
  }

  /* Peptide MW from sequence.
   * opts: { nTerm: 'H'|'Ac', cTerm: 'acid'|'amide', nFmoc: boolean (keep N-terminal Fmoc in protected MW), custom } */
  function sequenceMW(raw, opts) {
    const o = Object.assign({ nTerm: 'H', cTerm: 'amide', nFmoc: false }, opts);
    const { residues, invalid } = parseSequence(raw, o.custom);
    if (!residues.length || invalid.length) return { residues, invalid, free: NaN, protected: NaN };
    let free = residues.reduce((s, r) => s + r.mass, 0);
    free += o.cTerm === 'acid' ? ACID_TERMINUS : AMIDE_TERMINUS;
    if (o.nTerm === 'Ac') free += ACETYL;
    let prot = free + residues.reduce((s, r) => s + r.pgMass, 0);
    if (o.nFmoc && o.nTerm !== 'Ac') prot += FMOC;
    return { residues, invalid, free, protected: prot };
  }

  /* Fmoc-AA-OH building block for a residue: a parsed residue, a one-letter code or a bracket name. */
  function buildingBlock(residue, custom) {
    let r = residue;
    if (typeof residue === 'string') {
      const parsed = parseSequence(residue.length > 1 && residue[0] !== '[' ? '[' + residue + ']' : residue, custom);
      if (parsed.residues.length !== 1 || parsed.invalid.length) return null;
      r = parsed.residues[0];
    }
    return { name: r.bbName, mw: r.bbMW != null ? r.bbMW : r.mass + H2O + FMOC + r.pgMass };
  }

  /* Reagent amounts for one coupling at a given scale (mmol). */
  function reagentAmount(id, eq, scaleMmol) {
    const r = REAGENTS[id];
    const mmol = scaleMmol * eq;
    const grams = mmol * r.mw / 1000;
    const mL = r.density ? grams / r.density : NaN;
    return { id, name: r.name, mw: r.mw, eq, mmol, grams, mL };
  }

  /* Full coupling plan. Couplings run C→N, so cycle 1 is the C-terminal residue.
   * opts: { scale, resinMass, residues (parsed), aaEq, reagents: [[id, eq]...], couplings (per residue),
   *         skipFirst (first residue pre-loaded on resin), residueCount (overrides residues.length for the DMF/reagent math),
   *         swellVol, swellTimes (initial resin swelling), coupleVol, deprotVol, deprots,
   *         washCoupleVol, washesCouple (after every coupling), washDeprotVol, washesDeprot (after every deprotection) } */
  function couplingPlan(opts) {
    const o = Object.assign({
      aaEq: 3, skipFirst: false, residueCount: null,
      swellVol: 6, swellTimes: 3, coupleVol: 6, deprotVol: 6, deprots: 2,
      washCoupleVol: 6, washesCouple: 5, washDeprotVol: 6, washesDeprot: 5
    }, opts);
    const residues = o.residues || [];
    // Number of residues drives the chemistry: from the explicit count, else the sequence length.
    const nRes = Number.isFinite(o.residueCount) && o.residueCount > 0 ? Math.round(o.residueCount) : residues.length;
    // One coupling per residue, minus a pre-loaded first residue.
    const couplings = Math.max(0, nRes - (o.skipFirst ? 1 : 0));
    // Each coupling is followed by an Fmoc removal, plus the initial Fmoc removal (always, e.g. Rink amide).
    const deprotCycles = couplings + 1;

    // Per-cycle / per-amino-acid breakdown comes from the typed sequence, when there is one.
    const order = residues.slice().reverse();
    const cycles = [];
    order.forEach((r, i) => {
      if (o.skipFirst && i === 0) return;
      const bb = buildingBlock(r);
      const mmol = o.scale * o.aaEq;
      cycles.push({ cycle: cycles.length + 1, residue: r.label, code: r.code, d: r.d, name: bb.name, mw: bb.mw, mmol, grams: mmol * bb.mw / 1000 });
    });
    const aaMap = {};
    cycles.forEach(c => {
      if (!aaMap[c.name]) aaMap[c.name] = { name: c.name, code: c.code, d: c.d, mw: c.mw, count: 0, mmol: 0, grams: 0 };
      aaMap[c.name].count += 1;
      aaMap[c.name].mmol += c.mmol;
      aaMap[c.name].grams += c.grams;
    });
    const aaTotals = Object.keys(aaMap).map(k => aaMap[k]).sort((a, b) => a.name.localeCompare(b.name));

    const perCoupling = o.reagents.map(([id, eq]) => reagentAmount(id, eq, o.scale));
    const reagentTotals = perCoupling.map(r => Object.assign({}, r, {
      mmol: r.mmol * couplings, grams: r.grams * couplings, mL: r.mL * couplings
    }));

    const piperidineSolution = o.resinMass * o.deprotVol * o.deprots * deprotCycles; // mL of 20% piperidine/DMF
    const swellDMF = o.resinMass * o.swellVol * o.swellTimes;              // initial resin swelling
    const coupleDMF = o.resinMass * o.coupleVol * couplings;               // DMF the Fmoc-AA + activator are dissolved in
    const washCoupleDMF = o.resinMass * o.washCoupleVol * o.washesCouple * couplings;
    const washDeprotDMF = o.resinMass * o.washDeprotVol * o.washesDeprot * deprotCycles;
    const washDMF = washCoupleDMF + washDeprotDMF;

    // Final washes of the resin, one or more rows, each with its own solvent, number of washes
    // and volume per wash (× resin mass). Aggregated per solvent.
    const fwByName = {};
    const fwRows = (o.finalWashes || []).filter(w => w.solvent && w.washes > 0 && w.vol > 0).map(w => {
      const volume = o.resinMass * w.vol * w.washes;
      fwByName[w.solvent] = (fwByName[w.solvent] || 0) + volume;
      return { solvent: w.solvent, washes: w.washes, vol: w.vol, volume };
    });
    const finalWashes = { rows: fwRows, byName: fwByName, total: fwRows.reduce((s, w) => s + w.volume, 0) };

    return {
      nRes,
      couplings,
      cycles,
      perCoupling,
      reagentTotals,
      aaTotalGrams: cycles.reduce((s, c) => s + c.grams, 0),
      aaTotals,
      deprotCycles,
      piperidineSolution,
      piperidine: piperidineSolution * 0.2,
      swellDMF,
      coupleDMF,
      washCoupleDMF,
      washDeprotDMF,
      washDMF,
      finalWashes,
      totalDMF: swellDMF + coupleDMF + washDMF + piperidineSolution * 0.8
    };
  }

  // Cleavage cocktail scavengers. solid = weighed in grams; liquids are measured in mL.
  const SCAVENGERS = {
    'DTT':         { solid: true },
    'TIS':         { solid: false },
    'DMS':         { solid: false },
    'H2O':         { solid: false },
    'Thioanisole': { solid: false },
    'Phenol':      { solid: true },
    'EDT':         { solid: false }
  };
  const ANTISOLVENTS = ['MTBE', 'Heptane', 'Diethyl ether', 'Hexane', 'Cold MTBE', 'Petroleum ether'];

  /* Cleavage & deprotection (C&D) plan. All volumes relative to the peptide-resin mass.
   * o: { peptideResin (g),
   *      cocktailVol (mL cocktail / g peptide-resin),
   *      components: [{ name, pct, solid }] (TFA + scavengers; % of the total cocktail),
   *      tfaWashes, tfaWashVol (mL / g peptide-resin),
   *      antisolvents: [{ name, pct }], antisolventVols (× the peptide-cocktail volume) } */
  function cleavagePlan(o) {
    const pr = o.peptideResin;
    const cocktailVolume = pr * o.cocktailVol;
    const comps = (o.components || []).filter(c => c.name && c.pct > 0);
    const components = comps.map(c => ({
      name: c.name, pct: c.pct, solid: !!c.solid,
      amount: cocktailVolume * c.pct / 100,   // mL for liquids, g for solids
      unit: c.solid ? 'g' : 'mL'
    }));
    const pctSum = comps.reduce((s, c) => s + c.pct, 0);

    const tfaWashVolume = pr * o.tfaWashes * o.tfaWashVol;
    const peptideCocktailVolume = cocktailVolume + tfaWashVolume;

    const antisolventVolume = peptideCocktailVolume * o.antisolventVols;
    const anti = (o.antisolvents || []).filter(a => a.name && a.pct > 0);
    const antisolvents = anti.map(a => ({ name: a.name, pct: a.pct, volume: antisolventVolume * a.pct / 100 }));
    const antiPctSum = anti.reduce((s, a) => s + a.pct, 0);
    const precipitationVolume = peptideCocktailVolume + antisolventVolume;

    // Antisolvent washes of the precipitate. One volume = the peptide-resin mass in mL
    // (e.g. 100 g precipitated → 1 volume = 100 mL). Each row: a two-antisolvent blend
    // (names A,B), a number of washes and the volume per wash (× peptide-resin).
    const nameA = (o.antisolvents && o.antisolvents[0] && o.antisolvents[0].name) || 'Antisolvent A';
    const nameB = (o.antisolvents && o.antisolvents[1] && o.antisolvents[1].name) || 'Antisolvent B';
    const washByName = {};
    const washRows = (o.antisolventWashes || []).filter(w => w.washes > 0 && w.volumesPerWash > 0 && (w.pctA > 0 || w.pctB > 0)).map(w => {
      const volume = pr * w.volumesPerWash * w.washes;
      const a = volume * (w.pctA || 0) / 100;
      const b = volume * (w.pctB || 0) / 100;
      washByName[nameA] = (washByName[nameA] || 0) + a;
      washByName[nameB] = (washByName[nameB] || 0) + b;
      return { pctA: w.pctA || 0, pctB: w.pctB || 0, washes: w.washes, volumesPerWash: w.volumesPerWash, volume, a, b };
    });
    const antisolventWashVolume = washRows.reduce((s, w) => s + w.volume, 0);
    const antisolventWashes = { nameA, nameB, rows: washRows, byName: washByName, total: antisolventWashVolume };

    // Neat TFA needed: the TFA in the cleavage cocktail plus the TFA resin wash.
    const tfaCocktail = components.filter(c => /^tfa$/i.test(c.name)).reduce((s, c) => s + c.amount, 0);
    const tfa = { cocktail: tfaCocktail, wash: tfaWashVolume, total: tfaCocktail + tfaWashVolume };

    return {
      cocktailVolume, components, pctSum,
      tfaWashVolume, peptideCocktailVolume,
      antisolventVolume, antisolvents, antiPctSum, precipitationVolume,
      antisolventWashes, tfa
    };
  }

  // Reagents used by the acetylation / cyclization / purification steps.
  const AC2O = { name: 'Acetic anhydride', mw: 102.09, density: 1.080 };   // CAS 108-24-7
  const IODINE = { name: 'Iodine (I₂)', mw: 253.808 };                     // CAS 7553-56-2
  const ACN = { name: 'Acetonitrile', mw: 41.05, density: 0.786 };         // CAS 75-05-8

  /* Acetylation (capping) with acetic anhydride + collidine, over a number of steps.
   * o: { scale (mmol), resinMass (g), ac2oEq, collidineEq, steps, dmfVol (mL/g resin per step) } */
  function acetylationPlan(o) {
    const steps = o.steps || 0;
    const reagent = (name, mw, density, eq) => {
      const mmol = o.scale * eq * steps;
      const grams = mmol * mw / 1000;
      return { name, mw, eq, mmol, grams, mL: density ? grams / density : NaN };
    };
    const ac2o = reagent(AC2O.name, AC2O.mw, AC2O.density, o.ac2oEq);
    const collidine = reagent('2,4,6-Collidine', 121.18, 0.917, o.collidineEq);
    const dmf = o.resinMass * o.dmfVol * steps;
    return { steps, ac2o, collidine, dmf };
  }

  /* Cyclization (e.g. disulfide with iodine). Peptide amount is taken after assay.
   * o: { scale (mmol), theoretical (g, unprotected peptide), assay (%), concentration (g/L linear peptide),
   *      iodineEq, solvents: [{ name, pct }] } */
  function cyclizationPlan(o) {
    const assay = o.assay / 100;
    const effectivePeptide = o.theoretical * assay;                 // g of real peptide
    const peptideMmol = o.scale * assay;                            // mmol after assay
    const iodineMmol = o.iodineEq * peptideMmol;
    const iodine = { name: IODINE.name, mw: IODINE.mw, eq: o.iodineEq, mmol: iodineMmol, grams: iodineMmol * IODINE.mw / 1000 };
    const totalVolume = o.concentration > 0 ? effectivePeptide / o.concentration * 1000 : NaN;  // mL
    const sol = (o.solvents || []).filter(s => s.name && s.pct > 0);
    const solvents = sol.map(s => ({ name: s.name, pct: s.pct, volume: Number.isFinite(totalVolume) ? totalVolume * s.pct / 100 : NaN }));
    const pctSum = sol.reduce((s, x) => s + x.pct, 0);
    return { effectivePeptide, peptideMmol, iodine, totalVolume, solvents, pctSum };
  }

  /* Purification: acetonitrile scaled to the theoretical peptide mass.
   * o: { theoretical (g), acnPerG (L acetonitrile / g theoretical peptide) } */
  function purificationPlan(o) {
    const acnVolume = o.theoretical * o.acnPerG * 1000; // mL
    return { acnVolume };
  }

  // Densities (g/mL) of the liquids the app can meter, so a price per kg can be applied to a volume.
  const DENSITY = {
    'dmf': 0.944, 'piperidine': 0.862, 'tfa': 1.489,
    'dic': 0.806, 'dipea': 0.742, 'nmm': 0.920, 'collidine': 0.917, '2,4,6-collidine': 0.917,
    'tis': 0.773, 'dms': 0.846, 'h2o': 1.0, 'h₂o': 1.0, 'water': 1.0,
    'thioanisole': 1.058, 'edt': 1.123,
    'mtbe': 0.740, 'cold mtbe': 0.740, 'heptane': 0.684, 'diethyl ether': 0.713, 'hexane': 0.659, 'petroleum ether': 0.64,
    'acetic anhydride': 1.080, 'acetonitrile': 0.786, 'acn': 0.786, 'ethanol': 0.789, 'methanol': 0.792, 'acetic acid': 1.049,
    'ipa': 0.786, 'isopropanol': 0.786, '2-propanol': 0.786
  };
  const FINAL_WASH_SOLVENTS = ['DMF', 'Methanol', 'Ethanol', 'IPA', 'MTBE'];
  const CYCLIZATION_SOLVENTS = ['Water', 'Acetonitrile', 'Ethanol', 'Methanol', 'Acetic acid'];

  // Normalise a material name for matching: lowercase, drop a trailing "(...)" tag, collapse spaces.
  function normalizeMaterial(name) {
    return String(name || '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
  }
  function densityOf(name) {
    return DENSITY[normalizeMaterial(name)];
  }

  // Normalise a price unit to one of kg | g | L | mL.
  function normalizePriceUnit(u) {
    const s = String(u || '').toLowerCase().replace(/[\s._/]/g, '').replace(/^per/, '').replace(/^\//, '');
    if (s === 'kg' || s === 'kilo' || s === 'kilogram') return 'kg';
    if (s === 'g' || s === 'gram' || s === 'gr') return 'g';
    if (s === 'l' || s === 'lt' || s === 'liter' || s === 'litre') return 'L';
    if (s === 'ml') return 'mL';
    return '';
  }
  // Parse a price CSV. Columns, case-insensitive: material, cas, price (or price_per_kg),
  // price_unit (kg|g|L|mL — default kg, or L when the column is price_per_l), density_g_per_ml (optional), currency (optional).
  function parsePrices(text) {
    // Strip a UTF-8 BOM that Excel often adds, then split into non-empty lines.
    const clean = String(text || '').replace(/^﻿/, '');
    const lines = clean.split(/\r?\n/).filter(l => l.trim() !== '');
    if (!lines.length) return { entries: [], byName: {}, currency: '' };
    // Auto-detect the delimiter from the header line: Excel in some locales uses ';' or a tab.
    const header0 = lines[0];
    const count = ch => (header0.match(new RegExp('\\' + ch, 'g')) || []).length;
    const delim = count(';') > count(',') ? ';' : (count('\t') > count(',') ? '\t' : ',');
    // With a ';' delimiter, numbers may use a decimal comma (e.g. "2,5").
    const num = v => {
      let s = String(v == null ? '' : v).trim();
      if (s === '') return NaN;
      if (delim !== ',' && /^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
      return Number(s);
    };
    const splitRow = l => {
      const out = []; let cur = ''; let q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (c === delim && !q) { out.push(cur); cur = ''; }
        else cur += c;
      }
      out.push(cur);
      return out.map(s => s.trim());
    };
    const header = splitRow(lines[0]).map(h => h.toLowerCase().replace(/\s+/g, '_'));
    const idx = (...names) => { for (const n of names) { const i = header.indexOf(n); if (i >= 0) return i; } return -1; };
    const ci = {
      material: idx('material', 'name'), cas: idx('cas', 'cas_number'),
      price: idx('price', 'price_per_kg', 'price_kg', 'price_per_l', 'price_l'),
      unit: idx('price_unit', 'unit'), density: idx('density_g_per_ml', 'density'), currency: idx('currency')
    };
    // If the only price column was price_per_kg / price_per_l, that sets the default unit.
    const headerUnit = header.indexOf('price_per_l') >= 0 || header.indexOf('price_l') >= 0 ? 'L'
      : (header.indexOf('price_per_kg') >= 0 || header.indexOf('price_kg') >= 0 ? 'kg' : '');
    const entries = []; const byName = {}; let currency = '';
    for (let r = 1; r < lines.length; r++) {
      const cols = splitRow(lines[r]);
      const material = ci.material >= 0 ? cols[ci.material] : cols[0];
      if (!material) continue;
      const price = ci.price >= 0 ? num(cols[ci.price]) : NaN;
      const priceUnit = (ci.unit >= 0 && normalizePriceUnit(cols[ci.unit])) || headerUnit || 'kg';
      const density = ci.density >= 0 ? num(cols[ci.density]) : NaN;
      const cas = ci.cas >= 0 ? cols[ci.cas] : '';
      const cur = ci.currency >= 0 ? cols[ci.currency] : '';
      if (cur && !currency) currency = cur;
      const entry = { material, cas, price, priceUnit, density, currency: cur };
      entries.push(entry);
      byName[normalizeMaterial(material)] = entry;
    }
    return { entries, byName, currency };
  }

  /* Cost of one material line. material: { name, value, unit ('g'|'mL') }; prices from parsePrices.
   * Price can be per kg/g (mass) or per L/mL (volume); liquids priced by mass (or solids by volume)
   * use the density. Returns { price, priceUnit, qty, cost } or null when no price, with
   * needsDensity: true when a density would be required but none is known. */
  function materialCost(material, prices) {
    const entry = prices && prices.byName[normalizeMaterial(material.name)];
    if (!entry || !(entry.price > 0)) return null;
    const pu = entry.priceUnit || 'kg';
    const density = entry.density > 0 ? entry.density : densityOf(material.name);
    if (pu === 'kg' || pu === 'g') {
      let grams;
      if (material.unit === 'g') grams = material.value;
      else { if (!(density > 0)) return { price: entry.price, priceUnit: pu, cost: NaN, needsDensity: true }; grams = material.value * density; }
      const perG = pu === 'kg' ? entry.price / 1000 : entry.price;
      return { price: entry.price, priceUnit: pu, qty: grams, cost: grams * perG };
    }
    let mL;
    if (material.unit === 'mL') mL = material.value;
    else { if (!(density > 0)) return { price: entry.price, priceUnit: pu, cost: NaN, needsDensity: true }; mL = material.value / density; }
    const perML = pu === 'L' ? entry.price / 1000 : entry.price;
    return { price: entry.price, priceUnit: pu, qty: mL, cost: mL * perML };
  }

  /* A searchable catalogue of all building blocks (standard + non-natural), for the picker.
   * Each: { token (what to insert in the sequence), name (Fmoc-...-OH), code, mw, kind }. */
  function buildingBlockList() {
    const out = [];
    Object.keys(RESIDUES).forEach(ch => {
      const bb = buildingBlock(ch);
      out.push({ token: ch, name: bb.name, code: RESIDUES[ch].code, mw: bb.mw, kind: 'standard', keywords: ch + ' ' + RESIDUES[ch].code });
    });
    Object.keys(NONSTD).forEach(key => {
      const bb = buildingBlock(key);
      const d = NONSTD[key];
      out.push({ token: '[' + key + ']', name: bb.name, code: d.code, mw: bb.mw, kind: 'non-natural',
        keywords: [key, d.code].concat(d.aliases || [], d.desc ? [d.desc] : []).join(' ') });
    });
    return out;
  }

  /* Chemistry warnings from the sequence (and whether the cleavage cocktail has a scavenger).
   * residues: parsed residues (N→C). Returns [{ level:'warn'|'info', text }]. */
  function chemWarnings(residues, opts) {
    const o = opts || {};
    const warn = [];
    const codes = (residues || []).map(r => r.code);
    const has = c => codes.indexOf(c) >= 0;
    const count = c => codes.filter(x => x === c).length;
    const sideReactive = has('Met') || has('Trp') || has('Cys') || has('Arg');

    if (has('Met')) warn.push({ level: 'warn', text: 'Methionine is oxidation-prone — include a scavenger (thioanisole/EDT) and consider degassed cleavage.' });
    if (has('Trp')) warn.push({ level: 'warn', text: 'Tryptophan needs cation scavengers at cleavage (TIS/EDT/thioanisole); Boc-protected Trp is recommended.' });
    const nCys = count('Cys');
    if (nCys === 1) warn.push({ level: 'info', text: 'A free cysteine is present — use EDT/TIS at cleavage to limit oxidation.' });
    if (nCys >= 2) warn.push({ level: 'info', text: nCys + ' cysteines — plan disulfide/cyclization; the Cyclization step estimates iodine and solvents.' });

    // Aspartimide risk: Asp followed by a small/poor residue.
    const risky = { Gly: 1, Asn: 1, Ser: 1, Thr: 1, Asp: 1, Cys: 1, Arg: 1, Ala: 1 };
    for (let i = 0; i < codes.length - 1; i++) {
      if (codes[i] === 'Asp' && risky[codes[i + 1]]) {
        warn.push({ level: 'warn', text: 'Aspartimide risk at Asp-' + codes[i + 1] + ' — add 0.1 M HOBt/Oxyma to the piperidine, or use Dmb/Hmb backbone protection.' });
        break;
      }
    }
    if (codes[0] === 'Gln') warn.push({ level: 'info', text: 'N-terminal Gln can cyclise to pyroglutamate — consider Boc-Gln(Trt) or late introduction.' });
    if (codes[0] === 'Cys' || codes[codes.length - 1] === 'Cys') warn.push({ level: 'info', text: 'Terminal cysteine — watch for racemisation/oxidation during handling.' });
    if (has('His')) warn.push({ level: 'info', text: 'Histidine is prone to racemisation on coupling — use mild activation (e.g. Oxyma/DIC) and avoid strong bases.' });
    if (codes.length >= 25) warn.push({ level: 'warn', text: 'Long sequence (' + codes.length + ' residues) — watch for aggregation; consider pseudoproline dipeptides or backbone protection.' });
    if (sideReactive && o.hasScavenger === false) warn.push({ level: 'warn', text: 'The cleavage cocktail has no scavenger, but the sequence has residues (Met/Trp/Cys/Arg) that need one.' });
    return warn;
  }

  /* Import a sequence written in three-letter code (e.g. "H-Ala-Gly-Lys-OH", "Ala Gly Lys")
   * or HELM (e.g. "PEPTIDE1{A.G.[Aib].K}$$$$"). Returns { sequence, unknown:[...] } in this
   * app's one-letter / [bracket] notation. */
  const THREE_TO_ONE = {};
  Object.keys(RESIDUES).forEach(ch => { THREE_TO_ONE[RESIDUES[ch].code.toLowerCase()] = ch; });
  const TERMINI = { h: 1, oh: 1, ac: 1, nh2: 1, 'nh-2': 1, boc: 1, fmoc: 1, '': 1 };
  function tokenToNotation(tok, unknown) {
    let t = String(tok).trim();
    if (!t) return '';
    // bracketed monomer (HELM non-natural) → keep as [name]
    const br = t.match(/^\[(.+)\]$/);
    if (br) { const inner = br[1]; return parseSequence('[' + inner + ']', null).invalid.length ? (unknown.push(inner), '[' + inner + ']') : '[' + inner + ']'; }
    // single one-letter already
    if (/^[A-Za-z]$/.test(t)) return t;
    // three-letter, optional D- prefix
    let d = false;
    if (/^d-/i.test(t)) { d = true; t = t.slice(2); }
    const one = THREE_TO_ONE[t.toLowerCase()];
    if (one) return d && one.toUpperCase() !== 'G' ? one.toLowerCase() : one;
    // non-natural by code/alias
    if (!parseSequence('[' + t + ']', null).invalid.length) return '[' + (d ? 'D-' : '') + t + ']';
    unknown.push(t);
    return '[' + t + ']';
  }
  function importSequence(text) {
    const raw = String(text || '').trim();
    const unknown = [];
    if (!raw) return { sequence: '', unknown };
    const helm = raw.match(/\{([^}]*)\}/);
    let tokens;
    if (helm && /peptide|\{/i.test(raw)) {
      tokens = helm[1].split('.').map(x => x.trim()).filter(Boolean);
    } else if (/[\s\-.]/.test(raw) && /[A-Za-z]{2,}/.test(raw)) {
      const parts = raw.split(/[\s\-.]+/).map(x => x.trim()).filter(Boolean)
        .filter(x => !TERMINI[x.toLowerCase()]);  // drop H-, -OH, Ac-, -NH2 markers
      // A lone "D"/"L" is a stereo prefix for the next residue (the '-' was the separator).
      tokens = [];
      for (let i = 0; i < parts.length; i++) {
        if (/^[dl]$/i.test(parts[i]) && i + 1 < parts.length) { tokens.push(parts[i] + '-' + parts[i + 1]); i++; }
        else tokens.push(parts[i]);
      }
    } else {
      // already one-letter / bracket notation
      return { sequence: raw.replace(/\s+/g, ''), unknown };
    }
    const seq = tokens.map(tk => tokenToNotation(tk, unknown)).join('');
    return { sequence: seq, unknown };
  }

  return {
    APP_VERSION, RESINS, RESIDUES, NONSTD, PG, REAGENTS, COUPLING_SYSTEMS, SCAVENGERS, ANTISOLVENTS, DENSITY,
    constants: { H2O, NH3, HCL, FMOC, ACETYL },
    massBalance, formatNumber, decimalsFor, customIndex, parseSequence, sequenceMW, buildingBlock, reagentAmount, couplingPlan, cleavagePlan,
    acetylationPlan, cyclizationPlan, purificationPlan, CYCLIZATION_SOLVENTS, FINAL_WASH_SOLVENTS,
    normalizeMaterial, normalizePriceUnit, densityOf, parsePrices, materialCost,
    buildingBlockList, chemWarnings, importSequence
  };
});
