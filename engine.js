/*!
 * TaxHarvest engine — 2026 US federal capital-gains, tax-loss-harvesting and
 * wash-sale arithmetic. Zero dependencies. Runs in the browser (window.HarvestTax)
 * and in Node / QuickJS (module.exports, or a global read by the test harness).
 *
 * Constants are 2026 statutory or inflation-adjusted figures, each with its source:
 *   Rev. Proc. 2025-32  §4.01 ordinary brackets · §4.03 maximum capital-gain rates ·
 *                       §4.14 standard deduction
 *   26 U.S.C. §1211(b)  $3,000 capital-loss deduction limit ($1,500 married filing separately)
 *   26 U.S.C. §1222      short-term / long-term netting, net capital gain, net capital loss
 *   26 U.S.C. §1(h)      the 0% / 15% / 20% rate bands applied on top of ordinary income
 *   26 U.S.C. §1411      3.8% net investment income tax ($200,000 / $250,000 / $125,000)
 *   26 U.S.C. §1091      wash sale: 30 days before through 30 days after, substantially identical
 *
 * Scope: federal income tax plus the 3.8% surtax plus an optional flat state rate.
 * Not modeled: AMT, itemized deductions, credits, QBI, Social Security taxation,
 * state-specific capital-gain preferences, or the character of a carryforward beyond ST/LT.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof root !== 'undefined') root.HarvestTax = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAX_YEAR = 2026;

  /* ------------------------------------------------------------------ *
   * 2026 constants
   * ------------------------------------------------------------------ */

  // Rev. Proc. 2025-32 §4.01 — [upper bound of band, rate]
  var BRACKETS = {
    single: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [640600, 0.35], [Infinity, 0.37]],
    mfj:    [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24], [512450, 0.32], [768700, 0.35], [Infinity, 0.37]],
    mfs:    [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [384350, 0.35], [Infinity, 0.37]],
    hoh:    [[17700, 0.10], [67450, 0.12], [105700, 0.22], [201750, 0.24], [256200, 0.32], [640600, 0.35], [Infinity, 0.37]]
  };

  // Rev. Proc. 2025-32 §4.14
  var STD = { single: 16100, mfj: 32200, mfs: 16100, hoh: 24150 };

  // Rev. Proc. 2025-32 §4.03 — [top of the 0% band, top of the 15% band]
  var LTCG = {
    single: [49450, 545500],
    mfj:    [98900, 613700],
    mfs:    [49450, 306850],
    hoh:    [66200, 579600]
  };

  var LTCG_RATES = { zero: 0, fifteen: 0.15, twenty: 0.20 };

  // §1211(b): the annual deduction against ordinary income
  var CAP_LOSS_LIMIT = { single: 3000, mfj: 3000, mfs: 1500, hoh: 3000 };

  // §1411 — not indexed
  var NIIT_RATE = 0.038;
  var NIIT_THRESHOLD = { single: 200000, mfj: 250000, mfs: 125000, hoh: 200000 };

  // §1091
  var WASH_WINDOW_DAYS = 30;

  var STATUSES = ['single', 'mfj', 'mfs', 'hoh'];

  /* ------------------------------------------------------------------ *
   * helpers
   * ------------------------------------------------------------------ */

  function num(v, dflt) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n)) return dflt || 0;
    return n;
  }

  /** cents, half away from zero — the same helper runs in the Python cross-check. */
  function money(x) {
    var s = x < 0 ? -1 : 1;
    return s * Math.round(Math.abs(x) * 100 + 1e-9) / 100;
  }

  function clamp(x, lo, hi) {
    return Math.min(hi, Math.max(lo, x));
  }

  function statusOf(inp) {
    var s = inp && inp.status;
    return STATUSES.indexOf(s) >= 0 ? s : 'single';
  }

  /** Ordinary income tax on `ti` for `status`. */
  function ordinaryTax(ti, status) {
    if (ti <= 0) return 0;
    var rows = BRACKETS[status] || BRACKETS.single;
    var tax = 0, prev = 0;
    for (var i = 0; i < rows.length; i++) {
      var top = rows[i][0], rate = rows[i][1];
      if (ti > prev) {
        tax += (Math.min(ti, top) - prev) * rate;
        prev = top;
      } else break;
    }
    return tax;
  }

  /** Marginal ordinary rate on the dollar at `ti` — used by the UI only. */
  function ordinaryMarginal(ti, status) {
    var rows = BRACKETS[status] || BRACKETS.single;
    for (var i = 0; i < rows.length; i++) {
      if (ti < rows[i][0]) return rows[i][1];
    }
    return 0.37;
  }

  /**
   * §1(h) preferential rates: the long-term gain is stacked on top of ordinary
   * taxable income, so the 0%/15%/20% bands are measured from `ordinaryTi`.
   */
  function capGainParts(ordinaryTi, ltPref, status) {
    var bands = LTCG[status] || LTCG.single;
    var zeroTop = bands[0], fifteenTop = bands[1];
    var zero = clamp(zeroTop - ordinaryTi, 0, ltPref);
    var rest = ltPref - zero;
    var fifteen = clamp(fifteenTop - Math.max(ordinaryTi, zeroTop), 0, rest);
    var twenty = rest - fifteen;
    return {
      zero: zero,
      fifteen: fifteen,
      twenty: twenty,
      tax: zero * LTCG_RATES.zero + fifteen * LTCG_RATES.fifteen + twenty * LTCG_RATES.twenty
    };
  }

  /**
   * §1222 netting.
   *
   *   st  = net short-term result (gain +, loss −)
   *   lt  = net long-term result (gain +, loss −)
   *
   * When one side is a loss and the other a gain they offset: a net short-term
   * loss taken against long-term gain leaves what remains a *net capital gain*
   * taxed at the long-term rates; a net long-term loss taken against short-term
   * gain leaves what remains ordinary.
   */
  function netCapital(st, lt, status) {
    var stGain = 0, ltGain = 0, stLoss = 0, ltLoss = 0;

    if (st >= 0 && lt >= 0) {
      stGain = st;
      ltGain = lt;
    } else if (st < 0 && lt >= 0) {
      var a = lt + st;                    // long-term gain less short-term loss
      if (a >= 0) ltGain = a;             // net capital gain, long-term character
      else stLoss = -a;
    } else if (st >= 0 && lt < 0) {
      var b = st + lt;                    // short-term gain less long-term loss
      if (b >= 0) stGain = b;             // ordinary
      else ltLoss = -b;                   // net capital loss, long-term character
    } else {
      stLoss = -st;
      ltLoss = -lt;
    }

    var netLoss = stLoss + ltLoss;
    var limit = CAP_LOSS_LIMIT[status] || 3000;
    var allowed = Math.min(netLoss, limit);
    // Schedule D carries the deduction against the short-term loss first.
    var usedST = Math.min(allowed, stLoss);
    var usedLT = allowed - usedST;

    return {
      stGain: stGain,
      ltGain: ltGain,
      stLoss: stLoss,
      ltLoss: ltLoss,
      netLoss: netLoss,
      lossAllowed: allowed,          // deduction against ordinary income this year
      carryST: stLoss - usedST,
      carryLT: ltLoss - usedLT
    };
  }

  /* ------------------------------------------------------------------ *
   * one tax year
   * ------------------------------------------------------------------ */

  /**
   * inp = {
   *   status: 'single' | 'mfj' | 'mfs' | 'hoh',
   *   ordinaryIncome: wages, business profit, IRA withdrawals …,
   *   otherInvestment: interest and non-qualified dividends,
   *   stNet, ltNet: realized net short-term / long-term result, signed,
   *   harvestST, harvestLT: losses realized by selling now (>= 0),
   *   stateRate: percent, 0–15,
   *   deduction: optional override of the standard deduction
   * }
   */
  function computeYear(inp) {
    inp = inp || {};
    var status = statusOf(inp);

    var ordinaryIncome = Math.max(0, num(inp.ordinaryIncome, 0));
    var otherInvestment = Math.max(0, num(inp.otherInvestment, 0));
    var stNet = num(inp.stNet, 0);
    var ltNet = num(inp.ltNet, 0);
    var harvestST = Math.max(0, num(inp.harvestST, 0));
    var harvestLT = Math.max(0, num(inp.harvestLT, 0));
    var stateRate = clamp(num(inp.stateRate, 0), 0, 25);

    var st = stNet - harvestST;
    var lt = ltNet - harvestLT;

    var net = netCapital(st, lt, status);

    var stdDefault = STD[status];
    var deduction = (inp.deduction === 0 || inp.deduction) ? Math.max(0, num(inp.deduction)) : stdDefault;

    // AGI: ordinary plus investment income, plus the net capital result — but a net
    // capital loss enters AGI only up to the §1211(b) limit.
    var capitalInAgi = (net.stGain + net.ltGain) - net.lossAllowed;
    var agi = ordinaryIncome + otherInvestment + capitalInAgi;

    var taxable = Math.max(0, agi - deduction);
    var ltPref = net.ltGain;
    var prefInTaxable = Math.min(ltPref, taxable);
    var ordinaryTaxable = taxable - prefInTaxable;

    var ordTax = ordinaryTax(ordinaryTaxable, status);
    var cg = capGainParts(ordinaryTaxable, prefInTaxable, status);
    var federal = ordTax + cg.tax;

    // §1411: the lesser of net investment income and MAGI over the threshold.
    // A net capital loss reduces other investment income in this base, not below zero;
    // the §1211(b) annual limit is not applied to the surtax base.
    var nii = Math.max(0, otherInvestment + st + lt);
    var niitExcess = Math.max(0, agi - (NIIT_THRESHOLD[status] || 200000));
    var niit = NIIT_RATE * Math.min(nii, niitExcess > 0 ? niitExcess : 0);

    // State: a flat rate on federal taxable income, gains treated as ordinary income
    // (how most states with an income tax treat them).
    var state = (stateRate / 100) * taxable;

    var total = federal + niit + state;

    return {
      status: status,
      year: TAX_YEAR,
      agi: money(agi),
      deduction: money(deduction),
      taxableIncome: money(taxable),
      ordinaryTaxable: money(ordinaryTaxable),
      prefTaxable: money(prefInTaxable),
      ordinaryTax: money(ordTax),
      capGainTax: money(cg.tax),
      federalTax: money(federal),
      capitalGainBands: { zero: money(cg.zero), fifteen: money(cg.fifteen), twenty: money(cg.twenty) },
      niitBase: money(Math.min(nii, niitExcess > 0 ? niitExcess : 0)),
      niit: money(niit),
      stateTax: money(state),
      totalTax: money(total),
      effectiveRate: agi > 0 ? total / agi : 0,
      marginalOrdinaryRate: ordinaryMarginal(ordinaryTaxable, status),

      netShortTerm: money(st),
      netLongTerm: money(lt),
      stGain: money(net.stGain),
      ltGain: money(net.ltGain),
      stLoss: money(net.stLoss),
      ltLoss: money(net.ltLoss),
      netCapitalLoss: money(net.netLoss),
      capitalLossDeduction: money(net.lossAllowed),
      carryST: money(net.carryST),
      carryLT: money(net.carryLT)
    };
  }

  /* ------------------------------------------------------------------ *
   * harvest comparison
   * ------------------------------------------------------------------ */

  /**
   * Compare two years that differ only by the losses realized through harvesting.
   * Returns the before/after bills, the saving, what each harvested dollar did
   * (offset gains, offset ordinary income, carry forward) and the marginal value
   * of the next $1,000.
   */
  function compareHarvest(inp) {
    var before = computeYear(Object.assign({}, inp, { harvestST: 0, harvestLT: 0 }));
    var after = computeYear(inp);

    var saving = money(before.totalTax - after.totalTax);
    var harvested = Math.max(0, num(inp.harvestST, 0)) + Math.max(0, num(inp.harvestLT, 0));

    // How the harvested dollars were spent this year.
    var gainBefore = Math.max(0, num(inp.stNet, 0) + num(inp.ltNet, 0));
    var gainAfter = Math.max(0, after.stGain + after.ltGain);
    var offsetGains = money(Math.max(0, gainBefore - gainAfter));
    var offsetST = money(Math.max(0, before.stGain - after.stGain));
    var offsetLT = money(Math.max(0, before.ltGain - after.ltGain));
    var offsetOrdinary = money(Math.max(0, after.capitalLossDeduction - before.capitalLossDeduction));
    var carryBefore = before.carryST + before.carryLT;
    var carryAfter = after.carryST + after.carryLT;
    var carried = money(Math.max(0, carryAfter - carryBefore));

    // The next $1,000 of loss.
    var step = 1000;
    var bumped = computeYear(Object.assign({}, inp, {
      harvestST: Math.max(0, num(inp.harvestST, 0)) + step
    }));
    var nextValue = money(after.totalTax - bumped.totalTax);

    return {
      before: before,
      after: after,
      harvested: money(harvested),
      saving: saving,
      savingPct: harvested > 0 ? saving / harvested : 0,
      offsetGains: offsetGains,
      offsetST: offsetST,
      offsetLT: offsetLT,
      offsetOrdinary: offsetOrdinary,
      carriedForward: carried,
      nextThousandValue: nextValue,
      nextThousandRate: nextValue / step
    };
  }

  /**
   * Tax saving as a function of the short-term loss harvested, everything else fixed.
   * The curve is flat past the point where the loss stops paying for itself this year.
   */
  function harvestCurve(inp, points) {
    points = points || 40;
    var maxH = Math.max(0, num(inp.availableST, 0) + num(inp.availableLT, 0));
    var base = computeYear(Object.assign({}, inp, { harvestST: 0, harvestLT: 0 }));
    var out = [];
    for (var i = 0; i <= points; i++) {
      var h = (maxH * i) / points;
      // Fill short-term capacity first: a short-term loss offsets the most tax.
      var availST = Math.max(0, num(inp.availableST, 0));
      var hST = Math.min(h, availST);
      var hLT = Math.max(0, h - hST);
      var y = computeYear(Object.assign({}, inp, { harvestST: hST, harvestLT: hLT }));
      out.push({ harvest: money(h), saving: money(base.totalTax - y.totalTax) });
    }
    return out;
  }

  /**
   * The harvest that still produces savings this year: net gains plus the §1211(b)
   * allowance. Past that, another dollar only moves basis forward.
   */
  function usefulHarvest(inp) {
    var stNet = num(inp.stNet, 0), ltNet = num(inp.ltNet, 0);
    var gains = Math.max(0, stNet) + Math.max(0, ltNet);
    var limit = CAP_LOSS_LIMIT[statusOf(inp)] || 3000;
    return money(gains + limit);
  }

  /* ------------------------------------------------------------------ *
   * wash sale
   * ------------------------------------------------------------------ */

  var DAY_MS = 24 * 60 * 60 * 1000;

  function parseDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  }

  function fmtDay(ms) {
    var d = new Date(ms);
    var mm = String(d.getUTCMonth() + 1);
    var dd = String(d.getUTCDate());
    return d.getUTCFullYear() + '-' + (mm.length < 2 ? '0' + mm : mm) + '-' + (dd.length < 2 ? '0' + dd : dd);
  }

  /**
   * §1091: the 61-day window runs from 30 days before the sale through 30 days
   * after it. The first day you can buy the same or a substantially identical
   * security and still keep the loss is the 31st day after the sale.
   */
  function washSale(sellDate) {
    var ms = parseDay(sellDate);
    if (ms === null) return null;
    var start = ms - WASH_WINDOW_DAYS * DAY_MS;
    var end = ms + WASH_WINDOW_DAYS * DAY_MS;
    var safe = ms + (WASH_WINDOW_DAYS + 1) * DAY_MS;
    // Day-of-week names, in UTC so a date string cannot drift a day.
    var names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function dow(x) { return names[new Date(x).getUTCDay()]; }
    return {
      sell: fmtDay(ms),
      windowStart: fmtDay(start),
      windowEnd: fmtDay(end),
      safeRebuy: fmtDay(safe),
      windowDays: 61,
      sellDow: dow(ms),
      safeDow: dow(safe),
      buysBackBefore: fmtDay(start) + ' through ' + fmtDay(ms - DAY_MS),
      buysBackAfter: fmtDay(ms + DAY_MS) + ' through ' + fmtDay(end)
    };
  }

  /**
   * The first weekday on or after an ISO day — the first session on which a
   * re-purchase could actually be executed. Exchange holidays are not modelled.
   */
  function nextWeekday(iso) {
    var ms = parseDay(iso);
    if (ms === null) return null;
    var guard = 0;
    while (guard++ < 10) {
      var dow = new Date(ms).getUTCDay();
      if (dow !== 0 && dow !== 6) return fmtDay(ms);
      ms += DAY_MS;
    }
    return fmtDay(ms);
  }

  /** Days from `today` (ISO) to a statutory deadline such as 2026-12-31. */
  function daysUntil(todayIso, targetIso) {
    var a = parseDay(todayIso), b = parseDay(targetIso);
    if (a === null || b === null) return null;
    return Math.round((b - a) / DAY_MS);
  }

  var api = {
    TAX_YEAR: TAX_YEAR,
    BRACKETS: BRACKETS,
    STD: STD,
    LTCG: LTCG,
    CAP_LOSS_LIMIT: CAP_LOSS_LIMIT,
    NIIT_RATE: NIIT_RATE,
    NIIT_THRESHOLD: NIIT_THRESHOLD,
    WASH_WINDOW_DAYS: WASH_WINDOW_DAYS,
    ordinaryTax: ordinaryTax,
    ordinaryMarginal: ordinaryMarginal,
    capGainParts: capGainParts,
    netCapital: netCapital,
    computeYear: computeYear,
    compareHarvest: compareHarvest,
    harvestCurve: harvestCurve,
    usefulHarvest: usefulHarvest,
    washSale: washSale,
    nextWeekday: nextWeekday,
    daysUntil: daysUntil,
    money: money
  };

  return api;
});
