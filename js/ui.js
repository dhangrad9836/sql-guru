/* Shared UI helpers: progress, code blocks, highlighting, toasts. */
(function () {
  const KEY = 'moisql.progress.v1';

  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  const KEYWORDS = new Set(('SELECT FROM WHERE GROUP BY ORDER HAVING LIMIT OFFSET JOIN LEFT RIGHT FULL INNER OUTER CROSS ' +
    'ON USING AS AND OR NOT IN IS NULL LIKE GLOB BETWEEN CASE WHEN THEN ELSE END DISTINCT UNION ALL INTERSECT EXCEPT ' +
    'WITH RECURSIVE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE VIEW INDEX DROP ALTER ADD COLUMN PRIMARY KEY ' +
    'FOREIGN REFERENCES UNIQUE CHECK DEFAULT CAST OVER PARTITION ROWS RANGE GROUPS PRECEDING FOLLOWING CURRENT ROW ' +
    'UNBOUNDED ASC DESC NULLS FIRST LAST EXISTS ANY MATERIALIZED TRUE FALSE INTEGER TEXT REAL BLOB NUMERIC IF ' +
    'CONFLICT DO NOTHING REPLACE RETURNING WINDOW FILTER ESCAPE').split(' '));

  function highlight(sql) {
    const src = String(sql);
    let out = '';
    let i = 0;
    const span = (cls, text) => '<span class="tok-' + cls + '">' + esc(text) + '</span>';

    while (i < src.length) {
      const ch = src[i];
      if (ch === '-' && src[i + 1] === '-') {
        let j = src.indexOf('\n', i);
        if (j < 0) j = src.length;
        out += span('com', src.slice(i, j));
        i = j;
        continue;
      }
      if (ch === '/' && src[i + 1] === '*') {
        let j = src.indexOf('*/', i + 2);
        j = j < 0 ? src.length : j + 2;
        out += span('com', src.slice(i, j));
        i = j;
        continue;
      }
      if (ch === "'" || ch === '"') {
        const quote = ch;
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === quote && src[j + 1] === quote) { j += 2; continue; }
          if (src[j] === quote) { j += 1; break; }
          j += 1;
        }
        out += span(quote === "'" ? 'str' : 'kw', src.slice(i, j));
        i = j;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9._]/.test(src[j])) j++;
        out += span('num', src.slice(i, j));
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
        const word = src.slice(i, j);
        if (KEYWORDS.has(word.toUpperCase())) {
          out += span('kw', word);
        } else {
          let k = j;
          while (k < src.length && /\s/.test(src[k])) k++;
          out += src[k] === '(' ? span('fn', word) : esc(word);
        }
        i = j;
        continue;
      }
      out += esc(ch);
      i += 1;
    }
    return out;
  }

  function toast(message) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 1900);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('SQL copied');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('SQL copied');
    }
  }

  function labLink(sql) {
    return 'lab.html?q=' + encodeURIComponent(sql);
  }

  function enhanceCodeBlocks(root) {
    const scope = root || document;
    scope.querySelectorAll('pre > code.language-sql').forEach((code) => {
      if (code.closest('.code')) return;
      const pre = code.parentElement;
      const raw = code.textContent.replace(/^\n+|\s+$/g, '');
      const fig = document.createElement('figure');
      fig.className = 'code';
      const head = document.createElement('div');
      head.className = 'code-head';
      head.innerHTML = '<span>SQL</span>';
      const actions = document.createElement('div');
      actions.className = 'code-actions';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => copy(raw));
      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.textContent = 'Open in lab';
      runBtn.addEventListener('click', () => { window.location.href = labLink(raw); });
      actions.append(copyBtn, runBtn);
      head.appendChild(actions);
      code.innerHTML = highlight(raw);
      pre.replaceWith(fig);
      fig.append(head, pre);
    });
  }

  /* ---------------- progress ---------------- */
  function all() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { lessons: {}, quizzes: {}, labs: {} };
    } catch (e) {
      return { lessons: {}, quizzes: {}, labs: {} };
    }
  }
  function save(p) {
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* storage disabled */ }
  }
  function lessonDone(id) {
    return !!all().lessons[id];
  }
  function setLessonDone(id, done) {
    const p = all();
    if (done) p.lessons[id] = true;
    else delete p.lessons[id];
    save(p);
    paintProgress();
  }
  function moduleDone(moduleId) {
    const mod = (window.MRI_COURSE && window.MRI_COURSE.modules || []).find((m) => m.id === moduleId);
    if (!mod) return { done: 0, total: 0 };
    const done = mod.lessons.filter((l) => lessonDone(moduleId + '-' + l.id)).length;
    return { done, total: mod.lessons.length };
  }
  function totals() {
    const mods = (window.MRI_COURSE && window.MRI_COURSE.modules) || [];
    let done = 0;
    let total = 0;
    for (const m of mods) {
      for (const l of m.lessons) {
        total += 1;
        if (lessonDone(m.id + '-' + l.id)) done += 1;
      }
    }
    return { done, total };
  }
  function paintProgress() {
    const t = totals();
    document.querySelectorAll('[data-progress-text]').forEach((el) => {
      el.textContent = t.done + ' / ' + t.total;
    });
    const pct = t.total ? Math.round((t.done / t.total) * 100) : 0;
    document.querySelectorAll('[data-progress-bar]').forEach((el) => { el.style.width = pct + '%'; });
    if (window.MRI_COURSE) {
      document.querySelectorAll('[data-module-progress]').forEach((el) => {
        const id = el.getAttribute('data-module-progress');
        const s = moduleDone(id);
        el.classList.toggle('done', s.total > 0 && s.done === s.total);
        if (s.total && s.done === s.total) {
          if (!el.querySelector('.done-dot')) {
            const dot = document.createElement('span');
            dot.className = 'done-dot';
            el.appendChild(dot);
          }
        }
      });
      document.querySelectorAll('[data-module-count]').forEach((el) => {
        const s = moduleDone(el.getAttribute('data-module-count'));
        el.textContent = s.done + '/' + s.total + ' lessons';
      });
    }
  }

  function fmtCell(v) {
    if (v === null) return '<span class="muted">NULL</span>';
    return esc(v);
  }

  function csv(columns, values) {
    const cell = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [columns.join(','), ...values.map((r) => r.map(cell).join(','))].join('\n');
  }

  function download(filename, text, type) {
    const blob = new Blob([text], { type: type || 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  window.MOI = {
    esc, highlight, toast, copy, labLink, enhanceCodeBlocks, fmtCell, csv, download,
    progress: { all, save, lessonDone, setLessonDone, moduleDone, totals, paint: paintProgress },
    KEYWORDS,
  };

  document.addEventListener('DOMContentLoaded', () => {
    enhanceCodeBlocks(document);
    paintProgress();
    const yearEl = document.querySelector('[data-year]');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
  });
})();
