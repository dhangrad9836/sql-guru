/* Home page: learning path, counts, capstone strip. */
(function () {
  const mods = ((window.MRI_COURSE && window.MRI_COURSE.modules) || []).slice().sort((a, b) => a.number - b.number);
  const esc = window.MOI.esc;

  document.querySelectorAll('[data-lesson-count]').forEach((el) => {
    el.textContent = String(mods.reduce((n, m) => n + m.lessons.length, 0));
  });

  const PARTS = {
    I: {
      title: 'Foundations of clinical data',
      desc: 'Read a department as a data model. Start with the relational idea and your first SELECT, then filtering, NULL, timestamps and the normalisation decisions that make a report trustworthy.',
    },
    II: {
      title: 'Relational reasoning',
      desc: 'Reassemble a clinical record across five tables without inflating it, then express multi-step logic with subqueries, CTEs and recursion.',
    },
    III: {
      title: 'Analytical SQL',
      desc: 'Rank, compare, smooth and segment. Window functions are where operational reporting turns into analysis, and where most interviews are won.',
    },
    IV: {
      title: 'Data engineering and the capstone',
      desc: 'Model facts and dimensions, build idempotent loads, test for quality, reason about performance and governance — then ship the intelligence report dashboard.',
    },
  };

  const path = document.getElementById('path');
  if (path) {
    path.innerHTML = Object.keys(PARTS).map((p) => {
      const group = mods.filter((m) => m.part === p);
      if (!group.length) return '';
      const chips = group.map((m) =>
        '<a class="chip" href="lesson.html?m=' + m.id + '&l=' + m.lessons[0].id + '" data-module-progress="' + m.id + '">' +
        '<span class="chip-num">' + String(m.number).padStart(2, '0') + '</span>' +
        '<span>' + esc(m.title) + '</span></a>').join('');
      return '<div class="part-row">' +
        '<div class="part-num">' + p + '</div>' +
        '<div class="part-body">' +
        '<h3 class="part-title">' + PARTS[p].title + '</h3>' +
        '<p class="part-desc">' + PARTS[p].desc + '</p>' +
        '<div class="module-chips">' + chips + '</div>' +
        '</div></div>';
    }).join('');
  }

  const strip = document.getElementById('capstone-strip');
  if (strip) {
    const items = [
      ['C1', 'Scanner capacity war room', 'Is the fleet full, or is it badly shaped? Build the utilisation and gap analysis that decides whether to open a Saturday list.'],
      ['C2', 'Report turnaround and critical findings', 'Measure TAT against a 24-hour promise, attribute breaches to hour, scanner and radiologist, and audit critical-finding communication.'],
      ['C3', 'Protocol compliance and repeats', 'Find where protocols overrun, which sequences are re-run and whether the cause is scanner, technologist or patient group.'],
      ['C4', 'Patient cohort and follow-up', 'Cohort patients by first study, measure return rates, and surface patients whose follow-up recommendation has no subsequent study.'],
    ];
    strip.innerHTML = items.map(([id, title, desc]) =>
      '<a class="card" href="capstones.html#' + id.toLowerCase() + '" style="text-decoration:none;color:inherit">' +
      '<div class="card-kicker">Capstone ' + id + '</div>' +
      '<h3 class="card-title">' + title + '</h3>' +
      '<p>' + desc + '</p>' +
      '<span class="mono" style="font-size:10px;letter-spacing:.08em;color:var(--teal-deep);margin-top:auto;padding-top:10px">BRIEF AND RUBRIC →</span>' +
      '</a>').join('');
  }

  window.MOI.progress.paint();
})();
