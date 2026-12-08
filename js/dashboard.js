/* Intelligence report dashboard. */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = window.MOI.esc;
  const D = window.DASH_SQL;
  let state = { month: 'all', data: null, trend: null, anomalies: [], protocols: [], drills: [], scanners: [] };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = (m) => (m === 'all' ? 'FY2025 (full year)' : MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4));

  const THRESHOLDS = {
    occupancy: [65, 55],      // good at >=65, watch >=55
    within24: [92, 85],       // good at >=92
    p90: [24, 30],            // good at <=24
    compliance: [70, 55],     // good at >=70
    repeat: [6, 9],           // good at <=6
    noShow: [5, 8],           // good at <=5
    qa: [5, 10],              // good at <=5
  };

  function grade(metric, value) {
    const [good, watch] = THRESHOLDS[metric];
    const lowerIsBetter = ['p90', 'repeat', 'noShow', 'qa'].includes(metric);
    if (value === null || value === undefined) return 'none';
    if (lowerIsBetter) {
      if (value <= good) return 'good';
      if (value <= watch) return 'watch';
      return 'bad';
    }
    if (value >= good) return 'good';
    if (value >= watch) return 'watch';
    return 'bad';
  }

  const kpiClass = (g) => (g === 'bad' ? ' is-bad' : g === 'watch' ? ' is-warn' : '');
  const dotFor = (g) => g === 'good' ? 'live' : '';

  function kpiHtml(label, value, unit, sub, metric, raw) {
    const g = metric ? grade(metric, raw) : 'none';
    return '<div class="kpi' + kpiClass(g) + '">' +
      '<div class="kpi-label"><span class="dot ' + dotFor(g) + '"></span>' + label + '</div>' +
      '<div class="kpi-value">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</div>' +
      '<div class="kpi-sub">' + sub + '</div></div>';
  }

  function fmt(n, d) {
    if (n === null || n === undefined) return '—';
    return Number(n).toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  }

  /* ---------------- charts ---------------- */
  function barChart(rows, highlightMonth) {
    const W = 560, H = 216, L = 46, R = 12, T = 16, B = 30;
    const plotW = W - L - R, plotH = H - T - B;
    const max = Math.max(...rows.map((r) => r.studies)) * 1.12;
    const bw = (plotW / rows.length) * 0.62;
    const gap = plotW / rows.length;

    let grid = '';
    for (let i = 0; i <= 3; i++) {
      const y = T + plotH - (plotH * i) / 3;
      const val = Math.round((max * i) / 3);
      grid += '<line class="grid-line" x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '"/>' +
        '<text class="axis-label" x="' + (L - 8) + '" y="' + (y + 3) + '" text-anchor="end">' + val + '</text>';
    }

    const bars = rows.map((r, i) => {
      const h = Math.max(1, (r.studies / max) * plotH);
      const x = L + gap * i + (gap - bw) / 2;
      const y = T + plotH - h;
      const hot = highlightMonth && r.month === highlightMonth;
      return '<rect class="series-bar' + (hot ? ' hot' : '') + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
        '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '"><title>' + r.month + ': ' + r.studies + ' studies</title></rect>' +
        '<text class="axis-label" x="' + (x + bw / 2).toFixed(1) + '" y="' + (T + plotH + 16) + '" text-anchor="middle">' +
        MONTHS[i] + '</text>';
    }).join('');

    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Completed studies by month">' +
      grid + bars + '</svg>';
  }

  function lineChart(rows) {
    const W = 560, H = 216, L = 46, R = 12, T = 16, B = 30;
    const plotW = W - L - R, plotH = H - T - B;
    const vals = rows.map((r) => r.within_24_pct).filter((v) => v !== null);
    const lo = Math.min(...vals) - 2;
    const hi = Math.max(...vals) + 2;
    const x = (i) => L + (plotW * i) / (rows.length - 1);
    const y = (v) => T + plotH - ((v - lo) / (hi - lo)) * plotH;

    let grid = '';
    for (let i = 0; i <= 3; i++) {
      const v = lo + ((hi - lo) * i) / 3;
      const yy = y(v);
      grid += '<line class="grid-line" x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) + '"/>' +
        '<text class="axis-label" x="' + (L - 8) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end">' + Math.round(v) + '%</text>';
    }

    const pts = rows.map((r, i) => x(i).toFixed(1) + ',' + y(r.within_24_pct).toFixed(1)).join(' ');
    const area = 'M' + L + ',' + (T + plotH) + ' L' + pts.replace(/ /g, ' L') + ' L' + x(rows.length - 1).toFixed(1) + ',' + (T + plotH) + ' Z';
    const dots = rows.map((r, i) =>
      '<circle class="series-dot" cx="' + x(i).toFixed(1) + '" cy="' + y(r.within_24_pct).toFixed(1) + '" r="2.6">' +
      '<title>' + r.month + ': ' + r.within_24_pct + '% within 24 h</title></circle>').join('');
    const labels = rows.map((r, i) => i % 2 === 0
      ? '<text class="axis-label" x="' + x(i).toFixed(1) + '" y="' + (T + plotH + 16) + '" text-anchor="middle">' + MONTHS[i] + '</text>'
      : '').join('');

    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Percentage of reports signed within 24 hours by month">' +
      grid + '<path class="series-area" d="' + area + '"/><polyline class="series-line" points="' + pts + '"/>' +
      dots + labels + '</svg>';
  }

  /* ---------------- anomalies ---------------- */
  function computeAnomalies(rows) {
    const groups = {};
    for (const r of rows) (groups[r.scanner_id] ||= []).push(r);
    const out = [];
    for (const [scanner, vals] of Object.entries(groups)) {
      const mean = vals.reduce((a, b) => a + b.occupancy_pct, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, b) => a + (b.occupancy_pct - mean) ** 2, 0) / vals.length) || 1;
      for (const v of vals) {
        const z = (v.occupancy_pct - mean) / sd;
        if (Math.abs(z) >= 1.3) out.push({ scanner, month: v.month, pct: v.occupancy_pct, mean, z });
      }
    }
    return out.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  }

  function anomalyList() {
    const items = state.anomalies.slice(0, 6);
    if (!items.length) return '<p class="muted" style="font-size:.9rem">No scanner-month occupancy moved more than 1.3 standard deviations from its own baseline in this extract.</p>';
    return '<ul class="anomaly-list">' + items.map((a) => {
      const high = Math.abs(a.z) >= 2;
      const dir = a.z > 0 ? 'above' : 'below';
      return '<li class="anomaly">' +
        '<span class="z ' + (high ? 'sev-high' : 'sev-med') + '">z ' + a.z.toFixed(1) + '</span>' +
        '<span class="what"><b>' + a.scanner + ' · ' + monthLabel(a.month) + '</b>' +
        'Occupancy ' + a.pct + '%, ' + dir + ' its own mean of ' + a.mean.toFixed(1) + '%</span>' +
        '<span class="tag ' + (high ? 'sev-high' : 'sev-med') + '">' + (high ? 'high' : 'watch') + '</span>' +
        '</li>';
    }).join('') + '</ul>';
  }

  /* ---------------- narrative ---------------- */
  function narrative(k, scanners) {
    const best = scanners.filter((s) => s.occupancy_pct != null).slice().sort((a, b) => b.occupancy_pct - a.occupancy_pct)[0];
    const worst = scanners.filter((s) => s.occupancy_pct != null).slice().sort((a, b) => a.occupancy_pct - b.occupancy_pct)[0];
    const topAnom = state.anomalies[0];
    const lines = [];

    lines.push('The service completed <strong>' + fmt(k.volume.studies) + '</strong> studies for <strong>' +
      fmt(k.volume.patients) + '</strong> patients in ' + monthLabel(state.month) +
      ', across four scanners and thirteen protocols.');

    if (best && worst) {
      lines.push('Room occupancy averaged <strong>' + k.occupancy.occupancy_pct + '%</strong> of a 600-minute bookable day. ' +
        best.scanner_id + ' ran highest at ' + best.occupancy_pct + '%, ' + worst.scanner_id + ' lowest at ' +
        worst.occupancy_pct + '%' + (worst.scanner_id === 'MR04' ? ' — the 1.5 T backup is the standing capacity outlier.' : '.'));
    }

    lines.push('Report turnaround held a p90 of <strong>' + k.tat.p90_hours + ' hours</strong>, with ' +
      k.tat.within_24_pct + '% of reports signed inside 24 hours' +
      (state.drills.length ? '; the drill list below names the ' + state.drills.length + ' longest breaches, worst at ' +
        state.drills[0].hours_to_final + ' hours.' : '.'));

    lines.push('Protocol compliance was <strong>' + k.compliance.compliance_pct + '%</strong> of completed studies inside target ' +
      '(mean ' + k.compliance.avg_minutes + ' minutes against a mean target of ' + k.compliance.avg_target_minutes +
      '), and sequence repeats ran at ' + k.repeats.repeat_pct + '% of ' + fmt(k.repeats.series) + ' acquisitions.');

    lines.push('Access held: ' + k.noShow.no_show_pct + '% of ' + fmt(k.noShow.orders) + ' scheduled orders were no-shows, ' +
      'and ' + k.critical.critical_findings + ' reports (' + k.critical.critical_pct + '%) carried a critical finding. ' +
      'QA recorded ' + k.qa.failures + ' failures in ' + k.qa.checks + ' checks (' + k.qa.fail_pct + '%).');

    if (topAnom) {
      lines.push('The anomaly screen flagged <strong>' + state.anomalies.length + ' scanner-months</strong> beyond 1.3 standard ' +
        'deviations of their own baseline, led by ' + topAnom.scanner + ' in ' + monthLabel(topAnom.month) +
        ' at ' + topAnom.pct + '% occupancy (z = ' + topAnom.z.toFixed(1) + ').');
    }

    lines.push('These are descriptive associations from a synthetic extract. No tile here supports a causal claim, and every ' +
      'definition should be read with its denominator.');

    return lines.map((l) => '<p>' + l + '</p>').join('');
  }

  /* ---------------- render ---------------- */
  function render() {
    const k = state.data;
    const scanners = state.scanners;

    const scannerRows = scanners.map((s) => {
      const occ = s.occupancy_pct == null ? null : s.occupancy_pct;
      const comp = s.compliance_pct == null ? null : s.compliance_pct;
      const barClass = (v, metric) => {
        const g = grade(metric, v);
        return g === 'good' ? '' : g === 'watch' ? ' warn' : ' bad';
      };
      return '<tr>' +
        '<td><strong>' + s.scanner_id + '</strong> <span class="muted">' + s.model + '</span></td>' +
        '<td class="num">' + (s.field_strength_t || '—') + ' T</td>' +
        '<td class="num">' + fmt(s.studies) + '</td>' +
        '<td class="num">' + (s.avg_minutes == null ? '—' : s.avg_minutes) + '</td>' +
        '<td class="num"><span class="cell-bar' + barClass(occ, 'occupancy') + '" style="width:' + Math.min(60, occ || 0) + 'px"></span>' + (occ == null ? '—' : occ + '%') + '</td>' +
        '<td class="num"><span class="cell-bar' + barClass(comp, 'compliance') + '" style="width:' + Math.min(60, comp || 0) + 'px"></span>' + (comp == null ? '—' : comp + '%') + '</td>' +
        '<td class="num">' + (s.within_24_pct == null ? '—' : s.within_24_pct + '%') + '</td>' +
        '<td class="num">' + (s.repeat_pct == null ? '—' : s.repeat_pct + '%') + '</td>' +
        '</tr>';
    }).join('');

    const protocolRows = state.protocols.map((p) =>
      '<tr><td>' + esc(p.name) + '</td>' +
      '<td class="num">' + p.target_minutes + '</td>' +
      '<td class="num">' + p.avg_minutes + '</td>' +
      '<td class="num"><span class="cell-bar' + (p.compliance_pct >= 70 ? '' : p.compliance_pct >= 55 ? ' warn' : ' bad') +
      '" style="width:' + Math.min(56, p.compliance_pct) + 'px"></span>' + p.compliance_pct + '%</td>' +
      '<td class="num">' + p.repeat_pct + '%</td>' +
      '<td class="num">' + fmt(p.studies) + '</td></tr>').join('');

    const drillRows = state.drills.map((d) =>
      '<tr><td>' + d.study_id + '</td><td>' + d.scanner_id + '</td><td>' + esc(d.protocol) + '</td>' +
      '<td>' + d.radiologist_id + '</td>' +
      '<td class="num ' + (d.hours_to_final > 36 ? 'sev-high' : 'sev-med') + '">' + d.hours_to_final + ' h</td>' +
      '<td>' + (d.critical_finding ? '<span class="tag sev-high">critical</span>' : '—') + '</td></tr>').join('');

    const trendRows = state.trend;
    const selectedMonth = state.month === 'all' ? null : state.month;

    $('dash-content').innerHTML = `
      <div class="kpi-grid">
        ${kpiHtml('Scanner occupancy', k.occupancy.occupancy_pct, '%', 'Room time ÷ 600 min × ' + fmt(k.occupancy.scanner_days) + ' scanner-days', 'occupancy', k.occupancy.occupancy_pct)}
        ${kpiHtml('Completed studies', fmt(k.volume.studies), '', fmt(k.volume.patients) + ' patients · ' + k.volume.scanners + ' scanners', null, null)}
        ${kpiHtml('Reports ≤ 24 h', k.tat.within_24_pct, '%', fmt(k.tat.reports) + ' reports · median ' + k.tat.p50_hours + ' h', 'within24', k.tat.within_24_pct)}
        ${kpiHtml('p90 turnaround', k.tat.p90_hours, ' h', '90th percentile, study end → final sign', 'p90', k.tat.p90_hours)}
        ${kpiHtml('Protocol compliance', k.compliance.compliance_pct, '%', k.compliance.avg_minutes + ' min mean vs ' + k.compliance.avg_target_minutes + ' target', 'compliance', k.compliance.compliance_pct)}
        ${kpiHtml('Sequence repeats', k.repeats.repeat_pct, '%', fmt(k.repeats.repeats) + ' re-runs of ' + fmt(k.repeats.series) + ' series', 'repeat', k.repeats.repeat_pct)}
        ${kpiHtml('No-show rate', k.noShow.no_show_pct, '%', fmt(k.noShow.no_shows) + ' of ' + fmt(k.noShow.orders) + ' scheduled orders', 'noShow', k.noShow.no_show_pct)}
        ${kpiHtml('QA failures', k.qa.fail_pct, '%', k.qa.failures + ' failures in ' + k.qa.checks + ' checks', 'qa', k.qa.fail_pct)}
      </div>

      <div class="dash-grid">
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Completed studies by month</h2><span class="unit">studies · FY2025</span></div>
          <div class="dash-panel-body">${barChart(trendRows, selectedMonth)}
            <p class="muted" style="font-size:.8rem;margin:8px 0 0">Bars show raw volume; February and December have fewer working days. Compare per working day before calling a drop a decline.</p>
          </div>
        </section>
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Reports signed within 24 h</h2><span class="unit">% · FY2025</span></div>
          <div class="dash-panel-body">${lineChart(trendRows)}
            <p class="muted" style="font-size:.8rem;margin:8px 0 0">Monthly percentage of reports with a final signature inside 24 hours of study end.</p>
          </div>
        </section>
      </div>

      <div class="dash-grid">
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Scanner league table</h2><span class="unit">${monthLabel(state.month)}</span></div>
          <div class="dash-panel-body" style="padding:0;overflow-x:auto">
            <table class="metric-table">
              <thead><tr><th>Scanner</th><th>Field</th><th>Studies</th><th>Avg min</th><th>Occupancy</th><th>Compliance</th><th>≤ 24 h</th><th>Repeats</th></tr></thead>
              <tbody>${scannerRows || '<tr><td colspan="8" class="muted">No studies in this period.</td></tr>'}</tbody>
            </table>
          </div>
        </section>
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Anomaly screen</h2><span class="unit">z ≥ 1.3 vs own baseline</span></div>
          <div class="dash-panel-body">${anomalyList()}</div>
        </section>
      </div>

      <div class="dash-grid">
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Protocol performance</h2><span class="unit">lowest compliance first</span></div>
          <div class="dash-panel-body" style="padding:0;overflow-x:auto">
            <table class="metric-table">
              <thead><tr><th>Protocol</th><th>Target</th><th>Avg min</th><th>Compliance</th><th>Repeats</th><th>Studies</th></tr></thead>
              <tbody>${protocolRows || '<tr><td colspan="6" class="muted">No protocols with enough volume in this period.</td></tr>'}</tbody>
            </table>
          </div>
        </section>
        <section class="dash-panel">
          <div class="dash-panel-head"><h2>Assessment</h2><span class="unit">generated from the metrics</span></div>
          <div class="dash-panel-body">
            <div class="narrative">${narrative(k, scanners)}</div>
          </div>
        </section>
      </div>

      <section class="dash-panel" style="margin-bottom:26px">
        <div class="dash-panel-head"><h2>Drill list · reports breaching 24 h</h2><span class="unit">worst first · ${monthLabel(state.month)}</span></div>
        <div class="dash-panel-body" style="padding:0;overflow-x:auto">
          <table class="metric-table">
            <thead><tr><th>Study</th><th>Scanner</th><th>Protocol</th><th>Radiologist</th><th>Hours to final</th><th>Flag</th></tr></thead>
            <tbody>${drillRows || '<tr><td colspan="6" class="muted">No turnaround breaches in this period.</td></tr>'}</tbody>
          </table>
        </div>
      </section>

      <details class="dash-panel" style="margin-bottom:30px">
        <summary style="cursor:pointer;padding:14px 16px;font-family:var(--mono);font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--teal-deep)">
          Metric contracts — numerator, denominator and exclusions
        </summary>
        <div class="dash-panel-body" style="border-top:1px solid var(--line);font-size:.88rem;color:var(--ink-soft)">
          <table class="metric-table">
            <thead><tr><th>Tile</th><th>Numerator</th><th>Denominator</th><th>Exclusions</th></tr></thead>
            <tbody>
              <tr><td>Occupancy</td><td>Last study end − first study start, per scanner-day</td><td>600 bookable minutes per active scanner-day</td><td>Aborted studies; days with no activity</td></tr>
              <tr><td>Reports ≤ 24 h</td><td>Reports with final_at − ended_at ≤ 24 h</td><td>All reports joined to in-period studies</td><td>Studies with no report row</td></tr>
              <tr><td>p90 turnaround</td><td>90th percentile of final_at − ended_at</td><td>—</td><td>Unreported studies</td></tr>
              <tr><td>Protocol compliance</td><td>Studies with elapsed ≤ protocol target</td><td>Completed studies in period</td><td>Aborted studies</td></tr>
              <tr><td>Repeat rate</td><td>Series with is_repeated = 1</td><td>All series in completed in-period studies</td><td>Aborted studies</td></tr>
              <tr><td>No-show rate</td><td>Orders with status NO_SHOW</td><td>All orders scheduled in period</td><td>None; cancellations reported separately</td></tr>
              <tr><td>QA failure rate</td><td>QA events with result FAIL</td><td>All QA checks dated in period</td><td>None</td></tr>
            </tbody>
          </table>
          <p style="margin:12px 0 0">Anomalies use each scanner's own monthly occupancy mean and standard deviation, flagging |z| ≥ 1.3. With twelve observations per scanner this is a screening aid, not a significance test.</p>
        </div>
      </details>
    `;
  }

  /* ---------------- data ---------------- */
  async function load() {
    $('dash-content').innerHTML = '<div class="loading"><div class="spinner"></div>Building the report from SQL</div>';
    await window.MOIDB.init();
    const q = window.DASH_SQL;
    const k = q.kpis(state.month);
    const names = Object.keys(k);
    const results = await Promise.all([
      ...names.map((n) => window.MOIDB.run(k[n])),
      window.MOIDB.run(q.scannerTable(state.month)),
      window.MOIDB.run(q.monthlyTrend()),
      window.MOIDB.run(q.anomalies()),
      window.MOIDB.run(q.protocolDrift(state.month)),
      window.MOIDB.run(q.drillList(state.month)),
      window.MOIDB.run(q.freshness()),
    ]);

    const failure = results.find((r) => !r.ok);
    if (failure) {
      $('dash-content').innerHTML = '<div class="results-error" style="margin:24px 0">Dashboard query failed: ' +
        esc(failure.error) + '</div>';
      return;
    }

    const asObjects = (res) => res.values.map((row) => Object.fromEntries(res.columns.map((c, i) => [c, row[i]])));
    const kpiData = {};
    names.forEach((n, i) => { kpiData[n] = asObjects(results[i])[0] || {}; });
    const scannerRows = asObjects(results[names.length]);
    const trend = asObjects(results[names.length + 1]);
    const anomaliesRaw = asObjects(results[names.length + 2]);
    const protocols = asObjects(results[names.length + 3]);
    const drills = asObjects(results[names.length + 4]);
    const fresh = asObjects(results[names.length + 5])[0];

    state.data = kpiData;
    state.scanners = scannerRows;
    state.trend = trend;
    state.anomalies = computeAnomalies(anomaliesRaw);
    state.protocols = protocols;
    state.drills = drills;

    $('meta-through').textContent = (fresh.last_study || '').slice(0, 10);
    $('meta-extract').textContent = fmt(fresh.studies) + ' studies';
    $('meta-generated').textContent = new Date().toLocaleString();
    $('meta-period').textContent = monthLabel(state.month);
    $('fresh-left').textContent = 'MOI · ' + fmt(fresh.studies) + ' studies · ' + (fresh.first_study || '').slice(0, 10) +
      ' → ' + (fresh.last_study || '').slice(0, 10);
    $('fresh-right').textContent = '8 KPI queries + 5 supporting queries, executed locally · ' + monthLabel(state.month);

    render();
  }

  /* ---------------- boot ---------------- */
  const select = $('month-select');
  MONTHS.forEach((m, i) => {
    const opt = document.createElement('option');
    const value = '2025-' + String(i + 1).padStart(2, '0');
    opt.value = value;
    opt.textContent = m + ' 2025';
    select.appendChild(opt);
  });
  select.addEventListener('change', () => {
    state.month = select.value;
    load();
  });
  $('refresh-btn').addEventListener('click', () => load());
  $('print-btn').addEventListener('click', () => window.print());

  load();
})();
