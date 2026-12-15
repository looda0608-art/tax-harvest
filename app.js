/* TaxHarvest — view layer. Reads the form, asks the engine, paints the numbers. */
(function () {
  'use strict';

  var E = window.HarvestTax;
  if (!E) return;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function money(v) {
    var n = Math.round((v || 0) * 100) / 100;
    return (n < 0 ? '−' : '') + usd0.format(Math.abs(n));
  }
  function money2(v) {
    var n = Math.round((v || 0) * 100) / 100;
    return (n < 0 ? '−' : '') + usd2.format(Math.abs(n));
  }
  function pct(v, d) { return (v * 100).toFixed(d == null ? 1 : d) + '%'; }
  function kfmt(v) {
    if (Math.abs(v) >= 1000000) return '$' + (v / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (Math.abs(v) >= 1000) return '$' + Math.round(v / 1000) + 'k';
    return '$' + Math.round(v);
  }

  var STATUS_LABEL = { single: 'Single', mfj: 'Married filing jointly', mfs: 'Married filing separately', hoh: 'Head of household' };
  var NUMBER_FIELDS = ['ordinary', 'otherInv', 'stNet', 'ltNet', 'harvestST', 'harvestLT', 'stateRate'];

  var PRESETS = {
    index:  { status: 'single', ordinary: 150000, otherInv: 2000, stNet: 0, ltNet: 12000, harvestST: 0, harvestLT: 25000, stateRate: 5 },
    tech:   { status: 'single', ordinary: 280000, otherInv: 1000, stNet: 18000, ltNet: 42000, harvestST: 18000, harvestLT: 12000, stateRate: 0 },
    lossOnly: { status: 'single', ordinary: 95000, otherInv: 500, stNet: 0, ltNet: 0, harvestST: 0, harvestLT: 20000, stateRate: 4 },
    high:   { status: 'mfj', ordinary: 520000, otherInv: 8000, stNet: 0, ltNet: 60000, harvestST: 0, harvestLT: 60000, stateRate: 6 },
    low:    { status: 'single', ordinary: 30000, otherInv: 0, stNet: 0, ltNet: 10000, harvestST: 0, harvestLT: 10000, stateRate: 0 }
  };

  var report = null;
  var curve = [];
  var xMax = 50000;
  var rangeMode = 'all';
  var frame = null;

  var chart = $('#chart');
  var ctx = chart ? chart.getContext('2d') : null;
  var chartGeom = null;

  /* ------------------------------------------------------------ form */

  function readForm() {
    var s = { status: ($('input[name="status"]:checked') || {}).value || 'single' };
    NUMBER_FIELDS.forEach(function (f) {
      var el = $('#' + f);
      s[f] = el ? (parseFloat(el.value) || 0) : 0;
    });
    s.harvestST = Math.max(0, s.harvestST);
    s.harvestLT = Math.max(0, s.harvestLT);
    return s;
  }

  function writeForm(s) {
    var radio = $('input[name="status"][value="' + s.status + '"]');
    if (radio) radio.checked = true;
    NUMBER_FIELDS.forEach(function (f) {
      var el = $('#' + f);
      if (el && document.activeElement !== el) el.value = s[f] == null ? 0 : s[f];
    });
    syncSliders();
    render();
  }

  function syncSliders() {
    var pairs = [['ordinary', 'ordinary-slider'], ['harvestST', 'harvestST-slider'], ['harvestLT', 'harvestLT-slider']];
    pairs.forEach(function (p) {
      var input = $('#' + p[0]), slider = $('#' + p[1]);
      if (!input || !slider) return;
      var v = parseFloat(input.value) || 0;
      var max = parseFloat(slider.max) || 100000;
      if (v > max) { slider.max = String(Math.ceil(v / 10000) * 10000); max = parseFloat(slider.max); }
      slider.value = String(Math.max(0, Math.min(v, max)));
    });
  }

  /* ------------------------------------------------------------ render */

  function render() {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(function () { frame = null; paint(); });
  }

  function paint() {
    var s = readForm();
    var inp = {
      status: s.status,
      ordinaryIncome: s.ordinary,
      otherInvestment: s.otherInv,
      stNet: s.stNet,
      ltNet: s.ltNet,
      harvestST: s.harvestST,
      harvestLT: s.harvestLT,
      stateRate: s.stateRate
    };
    report = E.compareHarvest(inp);

    paintVerdict(inp);
    paintCompare();
    paintBreakdown();
    paintHints(inp);
    paintChartFor(inp);
    paintWash();
    writeHash(s);
  }

  function paintVerdict(inp) {
    var r = report;
    var big = $('#save-big');
    var savedText = r.saving > 0 ? money2(r.saving) : money(0);
    big.textContent = savedText;
    big.classList.toggle('zero', !(r.saving > 0));

    var sub = $('#save-sub');
    if (r.harvested <= 0.5) {
      sub.innerHTML = 'Enter the loss you could realize to see the bill move. Your 2026 bill on this position is <b>' +
        money2(r.after.totalTax) + '</b>.';
    } else {
      var out = ['Harvesting <b>' + money(r.harvested) + '</b> takes your 2026 bill from <b>' +
        money2(r.before.totalTax) + '</b> to <b>' + money2(r.after.totalTax) + '</b>.'];
      if (r.offsetST > 0) out.push('It cancels <b>' + money(r.offsetST) + '</b> of short-term gain that would otherwise have been taxed at ordinary rates (' + pct(r.before.marginalOrdinaryRate, 0) + ' at your margin) plus surtax.');
      if (r.offsetLT > 0) out.push('It cancels <b>' + money(r.offsetLT) + '</b> of long-term gain, taxed at your capital-gain rate plus the 3.8% surtax where it applies.');
      if (r.offsetOrdinary > 0) out.push('<b>' + money(r.offsetOrdinary) + '</b> of it is deductible against ordinary income this year — the §1211(b) allowance.');
      if (r.carriedForward > 0) out.push('The remaining <b>' + money(r.carriedForward) + '</b> carries forward to 2027 and later years, with no expiry.');
      if (r.saving <= 0.005 && r.offsetLT > 0) out.push('The bill does not move because that gain already sits in the 0% band — the loss buys nothing this year.');
      if (r.saving <= 0.005 && r.offsetST > 0) out.push('The bill does not move because the gain was taxed at 0% anyway.');
      sub.innerHTML = out.join(' ');
    }

    $('#stat-before').textContent = money(r.before.totalTax);
    $('#stat-after').textContent = money(r.after.totalTax);
    $('#stat-per').textContent = r.harvested > 0.5 ? money2((r.saving / r.harvested) * 1000) : '—';

    var carryTotal = r.after.carryST + r.after.carryLT;
    var carryEl = $('#stat-carry');
    if (carryTotal <= 0.5) {
      carryEl.textContent = 'Nothing';
    } else {
      var bits = [];
      if (r.after.carryST > 0.5) bits.push(money(r.after.carryST) + ' short');
      if (r.after.carryLT > 0.5) bits.push(money(r.after.carryLT) + ' long');
      carryEl.textContent = bits.join(' · ');
    }

    // monthly value of the next $1,000 — labelled honestly by character
    var nextLabel = $('#useful-hint');
    if (nextLabel) {
      var useful = E.usefulHarvest(inp);
      var extra = r.nextThousandValue;
      nextLabel.innerHTML = 'Your gains plus the $3,000 allowance let <b>' + money(useful) +
        '</b> of loss pay for itself this year. The next $1,000 of short-term loss beyond your harvest would save <b>' +
        money2(extra) + '</b>' + (extra <= 0.005 ? ' — nothing, because it would only be carried forward.' : '.');
    }
  }

  function paintCompare() {
    var box = $('#compare');
    if (!box) return;
    var rows = [
      { key: 'before', label: 'Before', y: report.before },
      { key: 'after', label: 'After', y: report.after }
    ];
    var max = Math.max(report.before.totalTax, report.after.totalTax, 1);
    var html = rows.map(function (row) {
      var y = row.y;
      var segs = [
        { c: 'seg-ord', v: y.ordinaryTax },
        { c: 'seg-cg', v: y.capGainTax },
        { c: 'seg-niit', v: y.niit },
        { c: 'seg-state', v: y.stateTax }
      ];
      var bars = segs.map(function (sg) {
        var w = (sg.v / max) * 100;
        return w > 0.05 ? '<i class="' + sg.c + '" style="width:' + w.toFixed(2) + '%" title="' + money2(sg.v) + '"></i>' : '';
      }).join('');
      return '<div class="cmp-row ' + row.key + '"><span class="cmp-label">' + row.label + '</span>' +
        '<div class="cmp-bar">' + bars + '</div><span class="cmp-val">' + money2(y.totalTax) + '</span></div>';
    }).join('');
    box.innerHTML = html;
  }

  function paintBreakdown() {
    var box = $('#breakdown');
    if (!box) return;
    var total = Math.max(report.harvested, 1);
    var rows = [
      { c: '', k: 'Offsets short-term gain', v: report.offsetST },
      { c: '', k: 'Offsets long-term gain', v: report.offsetLT },
      { c: 'ord', k: 'Offsets ordinary income', v: report.offsetOrdinary },
      { c: 'carry', k: 'Carries forward to 2027+', v: report.carriedForward }
    ];
    box.innerHTML = rows.map(function (r) {
      var w = Math.max(0, Math.min(100, (r.v / total) * 100));
      return '<div class="bd-row ' + r.c + '"><span class="bd-name">' + r.k + '</span>' +
        '<span class="bd-bar"><i style="width:' + w.toFixed(2) + '%"></i></span>' +
        '<span class="bd-val">' + money(r.v) + '</span></div>';
    }).join('') +
      '<div class="bd-row"><span class="bd-name" style="color:var(--ink)">Harvested now</span>' +
      '<span class="bd-bar"><i style="width:100%;opacity:.35"></i></span>' +
      '<span class="bd-val">' + money(report.harvested) + '</span></div>';
  }

  function paintHints(inp) {
    var hint = $('#ordinary-hint');
    if (!hint) return;
    var a = report.after;
    var txt = STATUS_LABEL[a.status] + ' · standard deduction ' + money(a.deduction) +
      ' · taxable income ' + money(a.taxableIncome) + ' · marginal ordinary rate ' + pct(a.marginalOrdinaryRate, 0);
    if (a.effectiveRate > 0) txt += ' · all-in ' + pct(a.effectiveRate, 1) + ' of income';
    hint.textContent = txt;

    var stateHint = $('#stateRate');
    if (stateHint) {
      var stateRow = stateHint.closest('.field');
      if (stateRow) {
        var h = stateRow.querySelector('.hint');
        if (h) h.textContent = 'Applied to federal taxable income, gains treated as ordinary (most states with an income tax). ' +
          'At ' + (inp.stateRate || 0) + '% that is ' + money2(a.stateTax) + ' on this position.';
      }
    }
  }

  /* ------------------------------------------------------------ chart */

  function paintChartFor(inp) {
    var useful = E.usefulHarvest(inp);
    var have = inp.harvestST + inp.harvestLT;
    var span = rangeMode === 'all' ? Math.max(useful * 1.4, have * 1.2, 20000) : rangeMode;
    xMax = Math.max(5000, span);

    var ratio = have > 0 ? inp.harvestST / have : 1; // all short-term when nothing is entered
    var points = 64;
    var base = E.computeYear(Object.assign({}, inp, { harvestST: 0, harvestLT: 0 })).totalTax;
    curve = [];
    for (var i = 0; i <= points; i++) {
      var h = (xMax * i) / points;
      var y = E.computeYear(Object.assign({}, inp, { harvestST: h * ratio, harvestLT: h * (1 - ratio) })).totalTax;
      curve.push({ x: h, y: base - y });
    }
    drawChart(inp, useful);
  }

  function drawChart(inp, useful) {
    if (!ctx) return;
    var box = chart.parentNode.getBoundingClientRect();
    var w = Math.max(320, box.width), h = Math.max(200, box.height);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    chart.width = Math.round(w * dpr);
    chart.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    chartGeom = paintChart(ctx, { w: w, h: h, curve: curve, xMax: xMax, current: report.harvested, useful: useful, saving: report.saving });
  }

  function paintChart(c, opt) {
    var w = opt.w, h = opt.h;
    var pad = { l: 52, r: 16, t: 22, b: 30 };
    var plotW = w - pad.l - pad.r, plotH = h - pad.t - pad.b;
    c.clearRect(0, 0, w, h);

    var maxY = 0;
    opt.curve.forEach(function (p) { if (p.y > maxY) maxY = p.y; });
    if (opt.saving > maxY) maxY = opt.saving;
    maxY = Math.max(maxY, 400);
    var yTop = Math.max(500, Math.ceil((maxY * 1.12) / 500) * 500);

    function X(v) { return pad.l + Math.max(0, Math.min(1, v / opt.xMax)) * plotW; }
    function Y(v) { return pad.t + (1 - Math.max(0, Math.min(yTop, v)) / yTop) * plotH; }

    c.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textBaseline = 'middle';

    // horizontal grid
    var yStep = niceStep(yTop, 4);
    for (var gy = 0; gy <= yTop + 1e-9; gy += yStep) {
      var y = Y(gy);
      c.strokeStyle = gy === 0 ? 'rgba(143,168,161,.35)' : 'rgba(28,43,39,.9)';
      c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke();
      c.fillStyle = 'rgba(143,168,161,.8)';
      c.textAlign = 'right';
      c.fillText(kfmt(gy), pad.l - 8, y);
    }
    // vertical grid
    var xStep = niceStep(opt.xMax, 5);
    for (var gx = xStep; gx <= opt.xMax + 1e-9; gx += xStep) {
      var x = X(gx);
      c.strokeStyle = 'rgba(28,43,39,.55)';
      c.beginPath(); c.moveTo(x, pad.t); c.lineTo(x, h - pad.b); c.stroke();
      c.fillStyle = 'rgba(143,168,161,.7)';
      c.textAlign = 'center';
      c.fillText(kfmt(gx), x, h - pad.b + 14);
    }
    // useful-harvest marker
    if (opt.useful > 0 && opt.useful <= opt.xMax) {
      var ux = X(opt.useful);
      c.save();
      c.setLineDash([4, 4]);
      c.strokeStyle = 'rgba(143,168,161,.55)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(ux, pad.t); c.lineTo(ux, h - pad.b); c.stroke();
      c.restore();
      c.fillStyle = 'rgba(143,168,161,.95)';
      c.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      var labelW = c.measureText('pays for itself to ' + kfmt(opt.useful)).width;
      c.textAlign = ux + labelW + 10 > w - pad.r ? 'right' : 'left';
      c.fillText('pays for itself to ' + kfmt(opt.useful), ux + (ux + labelW + 10 > w - pad.r ? -6 : 6), h - pad.b - 8);
    }

    // area + curve
    var grad = c.createLinearGradient(0, pad.t, 0, h - pad.b);
    grad.addColorStop(0, 'rgba(53,211,153,.20)');
    grad.addColorStop(1, 'rgba(53,211,153,0)');
    c.beginPath();
    c.moveTo(X(opt.curve[0].x), Y(0));
    opt.curve.forEach(function (p) { c.lineTo(X(p.x), Y(p.y)); });
    c.lineTo(X(opt.curve[opt.curve.length - 1].x), Y(0));
    c.closePath();
    c.fillStyle = grad;
    c.fill();

    c.beginPath();
    opt.curve.forEach(function (p, i) {
      if (i === 0) c.moveTo(X(p.x), Y(p.y)); else c.lineTo(X(p.x), Y(p.y));
    });
    c.strokeStyle = '#35d399';
    c.lineWidth = 2;
    c.lineJoin = 'round';
    c.stroke();

    // today's point
    var cx = X(opt.current);
    if (opt.current > 0) {
      c.strokeStyle = 'rgba(233,242,238,.75)';
      c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(cx, pad.t); c.lineTo(cx, h - pad.b); c.stroke();
    }
    var cy = Y(opt.saving);
    c.beginPath();
    c.arc(cx, cy, 4.5, 0, Math.PI * 2);
    c.fillStyle = '#e9f2ee';
    c.fill();
    c.strokeStyle = '#060a09';
    c.lineWidth = 2;
    c.stroke();

    return { pad: pad, plotW: plotW, plotH: plotH, X: X, Y: Y, yTop: yTop, w: w, h: h };
  }

  function niceStep(span, target) {
    var raw = span / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return step * mag;
  }

  function onChartMove(ev) {
    if (!chartGeom || !curve.length) return;
    var rect = chart.getBoundingClientRect();
    var x = ev.clientX - rect.left;
    var g = chartGeom;
    var frac = (x - g.pad.l) / g.plotW;
    if (frac < 0 || frac > 1) { hideTip(); return; }
    var hx = frac * xMax;
    var best = curve[0];
    for (var i = 1; i < curve.length; i++) if (Math.abs(curve[i].x - hx) < Math.abs(best.x - hx)) best = curve[i];
    var tip = $('#tooltip');
    if (!tip) return;
    tip.hidden = false;
    tip.innerHTML = 'Harvest <b>' + money(best.x) + '</b><span>saves ' + money2(best.y) + ' this year</span>';
    tip.style.left = Math.max(70, Math.min(g.w - 70, g.X(best.x))) + 'px';
    tip.style.top = Math.max(34, g.Y(best.y) - 6) + 'px';
  }
  function hideTip() { var t = $('#tooltip'); if (t) t.hidden = true; }

  /* ------------------------------------------------------------ wash sale */

  function paintWash() {
    var el = $('#sellDate');
    if (!el) return;
    var iso = el.value || '2026-12-16';
    var ws = E.washSale(iso);
    if (!ws) return;
    $('#ws-start').textContent = shortDate(ws.windowStart);
    $('#ws-sell').textContent = shortDate(ws.sell);
    $('#ws-sell-dow').textContent = ws.sellDow;
    $('#ws-safe').textContent = shortDate(ws.safeRebuy);
    $('#ws-safe-dow').textContent = ws.safeDow + ' · 31 days later';

    var note = $('#ws-note');
    var bought = $('#boughtBefore');
    if (bought && bought.checked) {
      note.innerHTML = '<b>Disallowed to the extent of those shares.</b> The loss on the shares you replaced is not deductible this year; ' +
        'it is added to their basis and recovered when you sell them. Sell more than you repurchased and only the replaced part is hit.';
      note.style.borderLeftColor = 'var(--red)';
    } else {
      var weekend = /^(Saturday|Sunday)$/.test(ws.safeDow);
      var session = weekend ? E.nextWeekday(ws.safeRebuy) : null;
      note.innerHTML = 'Buy back on <b id="ws-safe-inline">' + longDate(ws.safeRebuy) + '</b> or later and the loss stays deductible' +
        (weekend ? ' — that date is a ' + ws.safeDow + ', so the first session you can trade is ' + longDate(session) + ' (holidays aside)' : '') +
        '. Anything bought between ' + shortDate(ws.windowStart) + ' and ' + shortDate(ws.windowEnd) + ' — including the day of sale — disallows it.';
      note.style.borderLeftColor = 'var(--mint)';
    }

    var ye = $('#ws-year-end');
    if (ye) {
      var dec31 = '2026-12-31';
      var days = E.daysUntil(iso, dec31);
      if (days === null) ye.textContent = '';
      else if (days === 0) ye.textContent = 'This is the last day of the tax year: a sale today counts for 2026 and cannot be re-bought before January 31, 2027.';
      else if (days >= 0) ye.textContent = 'A sale on ' + shortDate(dec31) + ' cannot be re-bought before January 31, 2027 — 31 days of market exposure in a different fund or none at all. This date is ' + days + ' day' + (days === 1 ? '' : 's') + ' before that deadline.';
      else ye.textContent = 'This date falls in 2027, so the loss counts against 2027 rather than 2026.';
    }

    // deadline chip
    var today = todayIso();
    var left = E.daysUntil(today, '2026-12-31');
    var chip = $('#deadline');
    var dEl = $('#deadline-days');
    if (!chip || !dEl) return;
    if (left === null) return;
    if (left > 1) {
      dEl.textContent = String(left);
      chip.lastChild.textContent = ' days left to realize a 2026 loss';
    } else if (left === 1) {
      dEl.textContent = '1';
      chip.lastChild.textContent = ' day left to realize a 2026 loss';
    } else if (left === 0) {
      dEl.textContent = '0';
      chip.lastChild.textContent = ' days — December 31 is today';
    } else {
      dEl.textContent = String(-left);
      chip.lastChild.textContent = ' days into 2027 — plan the next tax year';
    }
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function parts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    return { y: m[1], m: parseInt(m[2], 10), d: parseInt(m[3], 10) };
  }
  function shortDate(iso) {
    var p = parts(iso); if (!p) return '—';
    return MONTHS[p.m - 1] + ' ' + p.d;
  }
  function longDate(iso) {
    var p = parts(iso); if (!p) return '—';
    return MONTHS[p.m - 1] + ' ' + p.d + ', ' + p.y;
  }
  function todayIso() {
    var d = new Date();
    var mm = String(d.getMonth() + 1), dd = String(d.getDate());
    return d.getFullYear() + '-' + (mm.length < 2 ? '0' + mm : mm) + '-' + (dd.length < 2 ? '0' + dd : dd);
  }

  /* ------------------------------------------------------------ share */

  function summaryText() {
    var s = readForm(), r = report;
    var lines = [
      'TaxHarvest — 2026 tax-loss harvesting estimate',
      STATUS_LABEL[s.status] + ', ordinary income ' + money(s.ordinary) +
        (s.otherInv ? ' + ' + money(s.otherInv) + ' interest/dividends' : ''),
      'Realized: short-term ' + signed(s.stNet) + ', long-term ' + signed(s.ltNet),
      'Harvesting: short-term ' + money(s.harvestST) + ', long-term ' + money(s.harvestLT),
      'Tax before ' + money2(r.before.totalTax) + ' → after ' + money2(r.after.totalTax) +
        ' (saved ' + money2(r.saving) + ')',
      'Used: short-term gain ' + money(r.offsetST) + ', long-term gain ' + money(r.offsetLT) +
        ', ordinary income ' + money(r.offsetOrdinary) + ', carried forward ' + money(r.carriedForward),
      'Estimate only — not tax advice. https://looda0608-art.github.io/tax-harvest/'
    ];
    return lines.join('\n');
  }
  function signed(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v)); }

  function writeHash(s) {
    try {
      var payload = JSON.stringify(s);
      var b64 = btoa(unescape(encodeURIComponent(payload)));
      history.replaceState(null, '', '#s=' + b64);
    } catch (e) { /* ignore */ }
  }

  function readHash() {
    var m = /#s=([A-Za-z0-9+/=]+)/.exec(location.hash || '');
    if (!m) return null;
    try {
      return JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    } catch (e) { return null; }
  }

  function copy(text, btn, label) {
    var done = function () {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = label || 'Copied';
      setTimeout(function () { btn.textContent = old; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text, done); });
    } else fallback(text, done);
  }
  function fallback(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  /* ------------------------------------------------------------ wiring */

  function init() {
    var saved = readHash();
    if (saved && saved.status) {
      writeForm(saved);
    } else {
      writeForm(PRESETS.index);
    }

    NUMBER_FIELDS.forEach(function (f) {
      var el = $('#' + f);
      if (el) {
        el.addEventListener('input', function () { syncSliders(); render(); });
        el.addEventListener('change', function () { syncSliders(); render(); });
      }
    });

    [['ordinary-slider', 'ordinary'], ['harvestST-slider', 'harvestST'], ['harvestLT-slider', 'harvestLT']].forEach(function (p) {
      var slider = $('#' + p[0]), input = $('#' + p[1]);
      if (!slider || !input) return;
      slider.addEventListener('input', function () {
        input.value = slider.value;
        render();
      });
    });

    $$('input[name="status"]').forEach(function (el) {
      el.addEventListener('change', render);
    });

    $$('#presets button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        writeForm(PRESETS[btn.getAttribute('data-preset')] || PRESETS.index);
      });
    });

    $$('.ranges button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('.ranges button').forEach(function (b) { b.classList.remove('on'); });
        btn.classList.add('on');
        var v = btn.getAttribute('data-range');
        rangeMode = (v === 'all' || v === '0' || v === null) ? 'all' : parseInt(v, 10);
        paintChartFor(readForm());
      });
    });

    var sell = $('#sellDate');
    if (sell) {
      sell.addEventListener('change', paintWash);
      sell.addEventListener('input', paintWash);
    }
    var bought = $('#boughtBefore');
    if (bought) bought.addEventListener('change', paintWash);

    var copyBtn = $('#copy-summary');
    if (copyBtn) copyBtn.addEventListener('click', function () { copy(summaryText(), copyBtn, 'Copied'); });
    var linkBtn = $('#copy-link');
    if (linkBtn) linkBtn.addEventListener('click', function () { copy(location.href, linkBtn, 'Link copied'); });

    if (chart) {
      chart.addEventListener('mousemove', onChartMove);
      chart.addEventListener('mouseleave', hideTip);
      chart.addEventListener('touchstart', function (ev) {
        if (ev.touches[0]) onChartMove({ clientX: ev.touches[0].clientX });
      }, { passive: true });
      chart.addEventListener('touchmove', function (ev) {
        if (ev.touches[0]) onChartMove({ clientX: ev.touches[0].clientX });
      }, { passive: true });
      chart.addEventListener('touchend', hideTip);
    }

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { paintChartFor(readForm()); }, 120);
    });

    window.addEventListener('hashchange', function () {
      var s = readHash();
      if (s && s.status) writeForm(s);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // exposed for the headless check
  window.__taxharvestRender = paint;
  window.__taxharvestSummary = summaryText;
})();
