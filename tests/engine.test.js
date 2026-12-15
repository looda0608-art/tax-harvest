/* TaxHarvest engine tests — hand-computed expectations, 2026 law.
 *
 * Every expected value below was worked out on paper from the statute and the
 * Revenue Procedure, not read back from the engine. Run in the browser at
 * /tests/run.html, or headless with  python3 run_tests_quickjs.py .
 */
(function () {
  'use strict';
  var E = (typeof window !== 'undefined' ? window.HarvestTax : null) ||
          (typeof globalThis !== 'undefined' ? globalThis.HarvestTax : null);
  var res = { pass: 0, fail: 0, failures: [], groups: [] };
  var group = 'misc';

  function section(name) { group = name; res.groups.push(name); }

  function ok(name, cond, detail) {
    if (cond) { res.pass++; return; }
    res.fail++;
    res.failures.push('[' + group + '] ' + name + (detail ? ' — ' + detail : ''));
  }

  function eq(name, actual, expected, tol) {
    var t = tol == null ? 0.005 : tol;
    var d = Math.abs(actual - expected);
    ok(name, d <= t, 'got ' + actual + ', expected ' + expected + ' (diff ' + d.toFixed(4) + ')');
  }

  function eqMoney(name, actual, expected) {
    var a = Math.round(actual * 100) / 100;
    ok(name, Math.abs(a - expected) < 0.005, 'got ' + a + ', expected ' + expected);
  }

  if (!E) {
    res.fail++;
    res.failures.push('engine did not load (window.HarvestTax missing)');
    if (typeof window !== 'undefined') window.__taxharvestTests = res;
    return;
  }

  /* ================================================================ *
   * 1 · ordinary brackets (Rev. Proc. 2025-32 §4.01, §4.14)
   * ================================================================ */
  section('2026 brackets');

  eq('single 100k taxable 83,900', E.computeYear({ status: 'single', ordinaryIncome: 100000 }).totalTax, 13170);
  eq('mfj 200k taxable 167,800', E.computeYear({ status: 'mfj', ordinaryIncome: 200000 }).totalTax, 26340);
  eq('hoh 120k taxable 95,850', E.computeYear({ status: 'hoh', ordinaryIncome: 120000 }).totalTax, 13988);
  eq('mfs 120k taxable 103,900', E.computeYear({ status: 'mfs', ordinaryIncome: 120000 }).totalTax, 17570);
  eq('single 700k hits 37%', E.computeYear({ status: 'single', ordinaryIncome: 700000 }).ordinaryTax, 209000.25);
  eq('single 20k is under the standard deduction', E.computeYear({ status: 'single', ordinaryIncome: 20000 }).taxableIncome, 3900);
  eq('mfj standard deduction 32,200', E.computeYear({ status: 'mfj', ordinaryIncome: 100000 }).deduction, 32200);
  eq('hoh standard deduction 24,150', E.computeYear({ status: 'hoh', ordinaryIncome: 100000 }).deduction, 24150);
  eq('top bracket edge, single 640,600 (taxable 624,500)', E.computeYear({ status: 'single', ordinaryIncome: 640600 }).ordinaryTax, 187344.25);
  eq('marginal rate at 83,900 is 22%', E.computeYear({ status: 'single', ordinaryIncome: 100000 }).marginalOrdinaryRate, 0.22);

  /* ================================================================ *
   * 2 · short-term gains are ordinary, long-term gains are stacked
   * ================================================================ */
  section('character');

  eqMoney('ST gain 10k taxed at ordinary rates', E.computeYear({ status: 'single', ordinaryIncome: 100000, stNet: 10000 }).totalTax, 15370);
  eqMoney('LT gain 20k at 15%', E.computeYear({ status: 'single', ordinaryIncome: 100000, ltNet: 20000 }).totalTax, 16170);
  eqMoney('LT gain inside the 0% band', E.computeYear({ status: 'single', ordinaryIncome: 20000, ltNet: 20000 }).totalTax, 390);
  eqMoney('LT gain straddles 15% into 20%', E.computeYear({ status: 'single', ordinaryIncome: 500000, ltNet: 100000 }).totalTax, 158854.25);

  var straddle = E.computeYear({ status: 'single', ordinaryIncome: 500000, ltNet: 100000 });
  eqMoney('  band 15% part', straddle.capitalGainBands.fifteen, 61600);
  eqMoney('  band 20% part', straddle.capitalGainBands.twenty, 38400);

  // a short-term loss larger than the short-term gain turns the long-term gain into
  // a smaller net capital gain — the loss is spent at the long-term rate, not wasted.
  var cross = E.computeYear({ status: 'single', ordinaryIncome: 150000, stNet: 5000, ltNet: 10000, harvestST: 20000 });
  eqMoney('cross-netted AGI', cross.agi, 147000);
  eqMoney('cross-netted capital loss deduction', cross.capitalLossDeduction, 3000);
  eqMoney('cross-netted ST carryforward', cross.carryST, 2000);

  // the other direction: a long-term loss against a short-term gain leaves ordinary income
  var cross2 = E.computeYear({ status: 'single', ordinaryIncome: 100000, stNet: 20000, harvestLT: 5000 });
  eqMoney('LT loss against ST gain — gain left', cross2.stGain, 15000);
  eqMoney('LT loss against ST gain — no LT gain', cross2.ltGain, 0);
  eqMoney('LT loss against ST gain — taxable', cross2.taxableIncome, 98900);

  /* ================================================================ *
   * 3 · the §1211(b) limit and the carryforward
   * ================================================================ */
  section('loss limit');

  var mfsCap = E.computeYear({ status: 'mfs', ordinaryIncome: 50000, harvestLT: 10000 });
  eqMoney('MFS deducts only 1,500', mfsCap.capitalLossDeduction, 1500);
  eqMoney('MFS carries 8,500 long', mfsCap.carryLT, 8500);

  var bothLoss = E.computeYear({ status: 'single', ordinaryIncome: 60000, stNet: -4000, ltNet: -10000 });
  eqMoney('both characters: deduction 3,000', bothLoss.capitalLossDeduction, 3000);
  eqMoney('both characters: short first', bothLoss.carryST, 1000);
  eqMoney('both characters: long rest', bothLoss.carryLT, 10000);
  eqMoney('both characters: AGI', bothLoss.agi, 57000);
  eqMoney('16,000 loss becomes 3,000 deductible + 11,000 carried', bothLoss.capitalLossDeduction + bothLoss.carryST + bothLoss.carryLT, 14000);

  var capAtGain = E.computeYear({ status: 'single', ordinaryIncome: 100000, stNet: -2000, harvestST: 5000 });
  eqMoney('already-loss position: 7,000 loss, 3,000 allowed', capAtGain.capitalLossDeduction, 3000);
  eqMoney('already-loss position: 4,000 carried', capAtGain.carryST, 4000);

  /* ================================================================ *
   * 4 · 3.8% net investment income tax
   * ================================================================ */
  section('NIIT');

  eqMoney('no surtax below 200k', E.computeYear({ status: 'single', ordinaryIncome: 150000, ltNet: 40000 }).niit, 0);
  eqMoney('surtax limited by MAGI over the line', E.computeYear({ status: 'single', ordinaryIncome: 190000, ltNet: 20000 }).niit, 380);
  eqMoney('surtax limited by net investment income', E.computeYear({ status: 'single', ordinaryIncome: 205000, ltNet: 100000 }).niit, 3800);
  eqMoney('joint threshold 250k exactly', E.computeYear({ status: 'mfj', ordinaryIncome: 220000, ltNet: 30000 }).niit, 0);
  eqMoney('joint 290k with 30k gain', E.computeYear({ status: 'mfj', ordinaryIncome: 260000, ltNet: 30000 }).niit, 1140);
  eqMoney('MFS threshold 125k', E.computeYear({ status: 'mfs', ordinaryIncome: 130000, otherInvestment: 10000 }).niit, 380);
  eqMoney('interest alone trips the surtax', E.computeYear({ status: 'single', ordinaryIncome: 190000, otherInvestment: 20000 }).niit, 380);

  /* ================================================================ *
   * 5 · harvesting: before and after
   * ================================================================ */
  section('harvest savings');

  var h1 = E.compareHarvest({ status: 'single', ordinaryIncome: 120000, stNet: 8000, harvestST: 8000 });
  eqMoney('short-term gain offset: saved', h1.saving, 1884);
  eqMoney('short-term gain offset: before', h1.before.totalTax, 19454);
  eqMoney('short-term gain offset: after', h1.after.totalTax, 17570);
  eqMoney('short-term gain offset: all of it used', h1.offsetST, 8000);
  eqMoney('short-term gain offset: nothing carried', h1.carriedForward, 0);

  var h2 = E.compareHarvest({ status: 'single', ordinaryIncome: 210000, ltNet: 40000, harvestLT: 40000 });
  eqMoney('long-term gain + surtax: saved', h2.saving, 7520);
  eqMoney('long-term gain + surtax: rate', h2.savingPct * 100, 18.8, 0.05);

  var h3 = E.compareHarvest({ status: 'single', ordinaryIncome: 85000, harvestLT: 25000 });
  eqMoney('no gains: saved now', h3.saving, 660);
  eqMoney('no gains: ordinary offset', h3.offsetOrdinary, 3000);
  eqMoney('no gains: carried', h3.carriedForward, 22000);

  var h4 = E.compareHarvest({ status: 'single', ordinaryIncome: 30000, ltNet: 10000, harvestLT: 10000 });
  eqMoney('0% band: no saving', h4.saving, 0);
  eqMoney('0% band: the gain is still cancelled', h4.offsetLT, 10000);

  var h5 = E.compareHarvest({ status: 'single', ordinaryIncome: 700000, stNet: 50000, harvestST: 50000 });
  eqMoney('37% bracket: saved 37% + 3.8%', h5.saving, 20400);

  var h6 = E.compareHarvest({ status: 'single', ordinaryIncome: 100000, stNet: 10000, harvestST: 10000, stateRate: 5 });
  eqMoney('state adds 5% of the harvested gain', h6.saving, 2700);

  var h7 = E.compareHarvest({ status: 'single', ordinaryIncome: 150000, stNet: 5000, ltNet: 10000, harvestST: 20000 });
  eqMoney('overshoot short-term: 3,420', h7.saving, 3420);
  eqMoney('overshoot short-term: 5,000 of ST gain gone', h7.offsetST, 5000);
  eqMoney('overshoot short-term: 10,000 of LT gain gone', h7.offsetLT, 10000);
  eqMoney('overshoot short-term: 3,000 to ordinary', h7.offsetOrdinary, 3000);
  eqMoney('overshoot short-term: 2,000 carried', h7.carriedForward, 2000);

  var h8 = E.compareHarvest({ status: 'single', ordinaryIncome: 100000, stNet: 20000, harvestLT: 5000 });
  eqMoney('long-term loss against short-term gain saves 22%', h8.saving, 1100);

  var h9 = E.compareHarvest({ status: 'single', ordinaryIncome: 100000, stNet: -2000, harvestST: 5000 });
  eqMoney('harvest on a loss already realized saves the next 1,000', h9.saving, 220);

  var h10 = E.compareHarvest({ status: 'single', ordinaryIncome: 190000, ltNet: 20000, harvestLT: 20000 });
  eqMoney('surtax falls with the gain', h10.saving, 3380);

  // nothing entered: no change
  var h0 = E.compareHarvest({ status: 'single', ordinaryIncome: 100000 });
  eqMoney('no harvest, no change', h0.saving, 0);
  eqMoney('no harvest, harvested figure', h0.harvested, 0);

  // marginal value of the next $1,000 of short-term loss
  eqMoney('next $1,000 after that harvest is worth 220 (22% band)', h1.nextThousandValue, 220);

  /* ================================================================ *
   * 6 · how much harvest pays for itself
   * ================================================================ */
  section('useful harvest');

  eqMoney('gains + 3,000', E.usefulHarvest({ status: 'single', stNet: 5000, ltNet: 10000 }), 18000);
  eqMoney('MFS gets 1,500', E.usefulHarvest({ status: 'mfs', stNet: 5000, ltNet: 10000 }), 16500);
  eqMoney('no gains leaves the 3,000', E.usefulHarvest({ status: 'single' }), 3000);
  eqMoney('a loss position is not a gain', E.usefulHarvest({ status: 'single', stNet: -5000 }), 3000);

  var curve = E.harvestCurve({ status: 'single', ordinaryIncome: 120000, stNet: 8000, availableST: 20000, availableLT: 0 }, 40);
  ok('curve starts at zero', above(curve[0].saving, -0.005) && curve[0].saving <= 0.005, 'first ' + curve[0].saving);
  ok('curve ends above the gain', curve[curve.length - 1].saving > 1884, 'last ' + curve[curve.length - 1].saving);
  var flatFrom = -1;
  for (var i = 1; i < curve.length; i++) {
    if (Math.abs(curve[i].saving - curve[curve.length - 1].saving) < 0.005) { flatFrom = curve[i].harvest; break; }
  }
  ok('curve flattens near 11,000 (8,000 gain + 3,000)', flatFrom > 10500 && flatFrom < 12000, 'flat from ' + flatFrom);

  function above(a, b) { return a > b; }

  /* ================================================================ *
   * 7 · wash sale dates (§1091)
   * ================================================================ */
  section('wash sale');

  var w1 = E.washSale('2026-12-10');
  ok('window opens 30 days before', w1.windowStart === '2026-11-10', w1.windowStart);
  ok('window closes 30 days after', w1.windowEnd === '2027-01-09', w1.windowEnd);
  ok('safe re-purchase is day 31', w1.safeRebuy === '2027-01-10', w1.safeRebuy);
  ok('window is 61 days', w1.windowDays === 61, String(w1.windowDays));

  var w2 = E.washSale('2026-12-31');
  ok('December 31 sale cannot rebuy until January 31', w2.safeRebuy === '2027-01-31', w2.safeRebuy);

  var w3 = E.washSale('2026-03-01');
  ok('March 1 in a non-leap year: window opens Jan 30', w3.windowStart === '2026-01-30', w3.windowStart);
  ok('March 1 safe date is April 1', w3.safeRebuy === '2026-04-01', w3.safeRebuy);

  var w4 = E.washSale('2024-02-28');
  ok('leap day is counted', w4.safeRebuy === '2024-03-30', w4.safeRebuy);

  ok('bad date returns null', E.washSale('not-a-date') === null);
  ok('a Sunday safe date rolls to Monday', E.nextWeekday('2027-01-31') === '2027-02-01', E.nextWeekday('2027-01-31'));
  ok('a weekday safe date stays put', E.nextWeekday('2026-12-16') === '2026-12-16', E.nextWeekday('2026-12-16'));
  ok('a Saturday safe date rolls to Monday', E.nextWeekday('2026-12-19') === '2026-12-21', E.nextWeekday('2026-12-19'));
  ok('day of week is reported', /day$/.test(w1.safeDow), w1.safeDow);

  eq('days left in 2026 from Dec 16', E.daysUntil('2026-12-16', '2026-12-31'), 15);
  eq('days left across a year boundary', E.daysUntil('2026-12-30', '2027-01-02'), 3);

  /* ================================================================ *
   * 8 · rounding and edges
   * ================================================================ */
  section('edges');

  eqMoney('negative ordinary income is floored to zero', E.computeYear({ status: 'single', ordinaryIncome: -50000 }).totalTax, 0);
  eqMoney('negative harvest is ignored', E.computeYear({ status: 'single', ordinaryIncome: 100000, harvestST: -9999 }).totalTax, 13170);
  eqMoney('taxable income never goes negative (AGI 2,000, deduction 16,100)', E.computeYear({ status: 'single', ordinaryIncome: 5000, harvestLT: 50000 }).taxableIncome, 0);
  eqMoney('money() rounds half up at cents', E.money(1.005), 1.01);
  ok('unknown filing status falls back to single', E.computeYear({ status: 'nonsense', ordinaryIncome: 100000 }).status === 'single');

  var zeroOdd = E.computeYear({ status: 'single', ordinaryIncome: 0 });
  eqMoney('zero income is zero tax', zeroOdd.totalTax, 0);
  eqMoney('zero income effective rate', zeroOdd.effectiveRate, 0);

  // state rate is clamped to 0–25%
  var clamped = E.computeYear({ status: 'single', ordinaryIncome: 100000, stateRate: 99 });
  eqMoney('state rate clamped at 25%', clamped.stateTax, 0.25 * 83900);

  // a gain exactly at the 0% cap stays at 0%
  var atCap = E.computeYear({ status: 'single', ordinaryIncome: 16100, ltNet: 49450 });
  eqMoney('a gain that fills the 0% band exactly', atCap.capGainTax, 0);
  var overCap = E.computeYear({ status: 'single', ordinaryIncome: 16100, ltNet: 49451 });
  eqMoney('one dollar over the 0% band costs 15 cents', overCap.capGainTax, 0.15, 0.0051);

  /* ================================================================ *
   * 9 · invariants across a sweep of positions
   * ================================================================ */
  section('invariants');

  var statuses = ['single', 'mfj', 'mfs', 'hoh'];
  var incomes = [0, 25000, 60000, 120000, 210000, 400000, 700000, 1200000];
  var bad = 0, checked = 0;
  statuses.forEach(function (st) {
    incomes.forEach(function (inc) {
      [[0, 0], [12000, 0], [0, 30000], [-4000, 16000], [30000, -8000]].forEach(function (pair) {
        var y = E.computeYear({ status: st, ordinaryIncome: inc, stNet: pair[0], ltNet: pair[1], harvestST: 6000, harvestLT: 9000, stateRate: 5 });
        checked++;
        if (y.totalTax < -0.005) bad++;
        if (y.taxableIncome < -0.005) bad++;
        if (y.carryST < -0.005 || y.carryLT < -0.005) bad++;
        if (Math.abs(y.federalTax - (y.ordinaryTax + y.capGainTax)) > 0.02) bad++;
        if (Math.abs(y.totalTax - (y.federalTax + y.niit + y.stateTax)) > 0.03) bad++;
        if (y.niit < -0.005) bad++;
      });
    });
  });
  ok('no negative tax, no broken identities across ' + checked + ' positions', bad === 0, bad + ' violations');

  // harvesting can never raise the bill
  var raised = 0;
  statuses.forEach(function (st) {
    [0, 80000, 250000].forEach(function (inc) {
      var before = E.computeYear({ status: st, ordinaryIncome: inc, stNet: 20000, ltNet: 20000 });
      var after = E.computeYear({ status: st, ordinaryIncome: inc, stNet: 20000, ltNet: 20000, harvestST: 15000, harvestLT: 25000 });
      if (after.totalTax > before.totalTax + 0.005) raised++;
    });
  });
  ok('harvesting never increases the bill', raised === 0, raised + ' cases went up');

  // more harvest never saves less than a smaller harvest, in the same character
  var nonMonotone = 0;
  for (var h = 0; h <= 60000; h += 2500) {
    var small = E.computeYear({ status: 'single', ordinaryIncome: 140000, stNet: 9000, ltNet: 11000, harvestST: Math.min(h, 20000), harvestLT: Math.max(0, h - 20000) });
    var smaller = E.computeYear({ status: 'single', ordinaryIncome: 140000, stNet: 9000, ltNet: 11000, harvestST: Math.min(Math.max(0, h - 2500), 20000), harvestLT: Math.max(0, h - 22500) });
    if (small.totalTax > smaller.totalTax + 0.005) nonMonotone++;
  }
  ok('the saving curve never turns down', nonMonotone === 0, nonMonotone + ' reversals');

  // the offsets always add up to the harvested amount
  var mismatched = 0;
  [[8000, 0, 8000, 0], [0, 25000, 0, 25000], [5000, 10000, 20000, 0], [0, 0, 0, 0], [12000, 30000, 30000, 12000]].forEach(function (c) {
    var r = E.compareHarvest({ status: 'single', ordinaryIncome: 130000, stNet: c[0], ltNet: c[1], harvestST: c[2], harvestLT: c[3] });
    var sum = r.offsetST + r.offsetLT + r.offsetOrdinary + r.carriedForward;
    if (Math.abs(sum - r.harvested) > 0.02) mismatched++;
  });
  ok('offsets plus carryforward equal the harvest', mismatched === 0, mismatched + ' mismatches');

  if (typeof window !== 'undefined') window.__taxharvestTests = res;
  else if (typeof globalThis !== 'undefined') globalThis.__taxharvestTests = res;
})();
