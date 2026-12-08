/* SQL lab: editor, execution, schema browser, CSV export. */
(function () {
  const $ = (id) => document.getElementById(id);
  const editor = $('sql-editor');
  const gutter = $('gutter');
  const results = $('results');
  const statusEl = $('lab-status');
  const metaEl = $('run-meta');
  let last = null;

  const SAMPLES = [
    ['Fleet overview', `SELECT scanner_id, vendor, model, field_strength_t, status
FROM scanners
ORDER BY scanner_id;`],
    ['Monthly volume (CTE)', `WITH monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  WHERE status = 'COMPLETED'
  GROUP BY month
)
SELECT month, studies,
       studies - LAG(studies) OVER (ORDER BY month) AS change_vs_previous
FROM monthly
ORDER BY month;`],
    ['Report TAT p50 / p90', `WITH tat AS (
  SELECT (julianday(r.final_at) - julianday(s.ended_at)) * 24 AS hours
  FROM reports AS r
  JOIN studies AS s ON s.study_id = r.study_id
),
ranked AS (
  SELECT hours,
         ROW_NUMBER() OVER (ORDER BY hours) AS rn,
         COUNT(*) OVER () AS n
  FROM tat
)
SELECT ROUND(MAX(CASE WHEN rn = CAST(n * 0.50 AS INTEGER) THEN hours END), 1) AS p50_hours,
       ROUND(MAX(CASE WHEN rn = CAST(n * 0.90 AS INTEGER) THEN hours END), 1) AS p90_hours,
       ROUND(AVG(hours), 1) AS mean_hours
FROM ranked;`],
    ['Recursive date spine', `WITH RECURSIVE months(m) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(m, '+1 month') FROM months WHERE m < '2025-12-01'
)
SELECT m AS month_start,
       (SELECT COUNT(*) FROM studies s
        WHERE strftime('%Y-%m', s.started_at) = strftime('%Y-%m', months.m)) AS studies
FROM months;`],
    ['Repeats by sequence', `SELECT sequence_type,
       COUNT(*) AS series,
       SUM(is_repeated) AS repeats,
       ROUND(100.0 * SUM(is_repeated) / COUNT(*), 1) AS repeat_pct
FROM series
GROUP BY sequence_type
ORDER BY repeat_pct DESC;`],
  ];

  const SCHEMA_SAMPLES = [
    ['Create a table', `CREATE TABLE IF NOT EXISTS protocol_notes (
  protocol_id TEXT PRIMARY KEY,
  owner       TEXT,
  reviewed_on TEXT
);

INSERT INTO protocol_notes VALUES ('P01', 'Lead technologist', '2025-06-01');

SELECT * FROM protocol_notes;`],
  ];

  /* ---------------- editor chrome ---------------- */
  function syncGutter() {
    const lines = editor.value.split('\n').length;
    gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
  }
  function syncScroll() {
    gutter.scrollTop = editor.scrollTop;
  }

  function setStatus(kind, text) {
    const dotClass = kind === 'ready' ? 'live' : kind === 'error' ? 'err' : '';
    statusEl.innerHTML = '<span class="dot ' + dotClass + '"></span><span>' + window.MOI.esc(text) + '</span>';
  }

  /* ---------------- schema ---------------- */
  async function renderSchema() {
    const host = $('schema-list');
    const counts = {};
    for (const t of window.MRI_SCHEMA.TABLES) {
      try {
        const r = await window.MOIDB.run('SELECT COUNT(*) AS n FROM ' + t.name);
        counts[t.name] = r.values[0][0];
      } catch (e) {
        counts[t.name] = null;
      }
    }
    host.innerHTML = window.MRI_SCHEMA.TABLES.map((t) => {
      const cols = t.columns.map(([name, type, desc]) =>
        '<li title="' + window.MOI.esc(desc) + '"><span>' + window.MOI.esc(name) + '</span><span>' + window.MOI.esc(type) + '</span></li>').join('');
      return '<details class="schema-table" data-name="' + (t.name + ' ' + t.columns.map((c) => c[0]).join(' ')).toLowerCase() + '">' +
        '<summary><span>' + window.MOI.esc(t.name) + '</span><span class="rows">' + (counts[t.name] != null ? counts[t.name] : '?') + '</span></summary>' +
        '<p class="grain">' + window.MOI.esc(t.grain) + '</p>' +
        '<ul class="schema-cols">' + cols + '</ul></details>';
    }).join('');
    $('schema-count').textContent = window.MRI_SCHEMA.TABLES.length + ' tables';
  }

  function filterSchema(term) {
    const needle = term.trim().toLowerCase();
    document.querySelectorAll('.schema-table').forEach((el) => {
      const hit = !needle || el.dataset.name.includes(needle);
      el.style.display = hit ? '' : 'none';
      if (hit && needle) el.open = true;
    });
  }

  /* ---------------- run ---------------- */
  function renderResult(res) {
    if (!res.ok) {
      results.innerHTML = '<div class="results-error">' + window.MOI.esc(res.error) + '</div>';
      $('results-title').textContent = 'Error';
      metaEl.textContent = res.ms + ' ms';
      $('csv-btn').disabled = true;
      return;
    }
    if (res.message) {
      results.innerHTML = '<div class="results-message">' + window.MOI.esc(res.message) + '</div>';
      $('results-title').textContent = 'Result';
      metaEl.textContent = res.ms + ' ms';
      $('csv-btn').disabled = true;
      return;
    }

    const shown = res.values.slice(0, 500);
    const head = res.columns.map((c) => '<th>' + window.MOI.esc(c) + '</th>').join('');
    const body = shown.map((row) => '<tr>' + row.map((v) =>
      v === null ? '<td class="null">NULL</td>'
        : '<td' + (typeof v === 'number' ? ' class="num"' : '') + '>' + window.MOI.esc(v) + '</td>').join('') + '</tr>').join('');

    results.innerHTML = '<table class="results-table"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>' +
      (res.values.length > shown.length
        ? '<div class="results-empty">Showing the first ' + shown.length + ' of ' + res.values.length + ' rows. Export CSV for all rows.</div>'
        : '');
    $('results-title').textContent = res.values.length + ' rows × ' + res.columns.length + ' columns';
    metaEl.textContent = res.ms + ' ms';
    $('csv-btn').disabled = res.values.length === 0;
    last = res;
  }

  async function runQuery(sqlText) {
    const sql = (sqlText !== undefined ? sqlText : editor.value).trim();
    if (!sql) return;
    metaEl.textContent = 'running…';
    await window.MOIDB.init();
    const res = await window.MOIDB.run(sql);
    renderResult(res);
    setStatus('ready', (window.MOIDB.counts().studies || 0).toLocaleString() + ' studies · ' + (window.MOIDB.counts().series || 0).toLocaleString() + ' series');
  }

  /* ---------------- init ---------------- */
  async function boot() {
    setStatus('loading', 'Booting SQLite');
    syncGutter();
    try {
      await window.MOIDB.init();
    } catch (err) {
      setStatus('error', 'SQLite failed to load');
      results.innerHTML = '<div class="results-error">' + window.MOI.esc(err.message) + '</div>';
      return;
    }
    setStatus('ready', (window.MOIDB.counts().studies || 0).toLocaleString() + ' studies · ' + (window.MOIDB.counts().series || 0).toLocaleString() + ' series');
    await renderSchema();

    const params = new URLSearchParams(location.search);
    const fromLesson = params.get('q');
    const saved = sessionStorage.getItem('moisql.editor');
    if (fromLesson) editor.value = fromLesson;
    else if (saved) editor.value = saved;
    syncGutter();

    if (fromLesson) runQuery();
    else metaEl.textContent = 'ready · ' + (window.MOIDB.counts().studies || 0).toLocaleString() + ' studies';
  }

  /* ---------------- wiring ---------------- */
  const sampleHost = $('samples');
  [...SAMPLES, ...SCHEMA_SAMPLES].forEach(([label, sql]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sample-btn';
    b.textContent = label;
    b.addEventListener('click', () => {
      editor.value = sql;
      syncGutter();
      editor.focus();
      runQuery();
    });
    sampleHost.appendChild(b);
  });

  editor.addEventListener('input', () => {
    syncGutter();
    sessionStorage.setItem('moisql.editor', editor.value);
  });
  editor.addEventListener('scroll', syncScroll);
  editor.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      const sel = editor.value.slice(editor.selectionStart, editor.selectionEnd);
      runQuery(sel || editor.value);
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = editor.selectionStart;
      editor.setRangeText('  ', start, editor.selectionEnd, 'end');
      syncGutter();
    }
  });

  $('run-btn').addEventListener('click', () => runQuery());
  $('clear-btn').addEventListener('click', () => {
    editor.value = '';
    syncGutter();
    results.innerHTML = '<div class="results-empty">Editor cleared. Your schema is untouched.</div>';
    $('results-title').textContent = 'Results';
    $('csv-btn').disabled = true;
    editor.focus();
  });
  $('reset-btn').addEventListener('click', async () => {
    metaEl.textContent = 'rebuilding…';
    await window.MOIDB.reset();
    await renderSchema();
    results.innerHTML = '<div class="results-message">Database rebuilt to its original deterministic state.</div>';
    $('results-title').textContent = 'Reset';
    metaEl.textContent = 'ready';
    setStatus('ready', (window.MOIDB.counts().studies || 0).toLocaleString() + ' studies');
    window.MOI.toast('Database reset');
  });
  $('csv-btn').addEventListener('click', () => {
    if (!last || !last.values) return;
    const text = window.MOI.csv(last.columns, last.values);
    window.MOI.download('moi-query-' + new Date().toISOString().slice(0, 10) + '.csv', text);
  });
  $('schema-search').addEventListener('input', (e) => filterSchema(e.target.value));

  boot();
})();
