/* Lesson reader: renders a module lesson from data/modules/*.js */
(function () {
  const course = window.MRI_COURSE || { modules: [] };
  const mods = course.modules.slice().sort((a, b) => a.number - b.number);
  const params = new URLSearchParams(location.search);
  const modIndex = Math.max(0, mods.findIndex((m) => m.id === params.get('m')));
  const mod = mods[modIndex] || mods[0];
  if (!mod) return;

  const lessons = mod.lessons;
  const wanted = params.get('l');
  let lessonIndex = lessons.findIndex((l) => l.id === wanted);
  if (lessonIndex < 0) lessonIndex = 0;
  const lesson = lessons[lessonIndex];

  const esc = window.MOI.esc;
  const key = mod.id + '-' + lesson.id;
  const isLast = lessonIndex === lessons.length - 1;

  const partTitles = {
    I: 'Foundations of clinical data',
    II: 'Relational reasoning',
    III: 'Analytical SQL',
    IV: 'Data engineering and capstone',
  };

  function href(m, l) {
    return 'lesson.html?m=' + m.id + '&l=' + l.id;
  }

  /* ---------------- sidebar ---------------- */
  function renderSide() {
    const done = window.MOI.progress.moduleDone(mod.id);
    const items = lessons.map((l, i) => {
      const isDone = window.MOI.progress.lessonDone(mod.id + '-' + l.id);
      return '<li><a class="side-link' + (i === lessonIndex ? ' active' : '') + (isDone ? ' done' : '') + '" href="' +
        href(mod, l) + '"><span class="n">' + String(i + 1).padStart(2, '0') + '</span><span>' + esc(l.title) + '</span></a></li>';
    }).join('');

    document.getElementById('side-nav').innerHTML = `
      <div class="side-module">
        <div class="side-module-label">Module ${String(mod.number).padStart(2, '0')} · Part ${mod.part}</div>
        <div style="font-family:var(--serif);font-size:1.02rem;margin-bottom:12px;line-height:1.3">${esc(mod.title)}</div>
        <ul class="side-lessons">${items}</ul>
      </div>
      <div class="side-progress">
        <div>${done.done} of ${done.total} lessons complete</div>
        <span class="bar-track"><span class="bar-fill" style="width:${done.total ? (done.done / done.total) * 100 : 0}%"></span></span>
      </div>
      <div class="side-module" style="margin-top:22px">
        <div class="side-module-label">Practice</div>
        <ul class="side-lessons">
          <li><a class="side-link" href="lab.html?q=${encodeURIComponent(mod.lab && mod.lab.starter || 'SELECT 1;')}">Lab: open this module's starter</a></li>
          <li><a class="side-link" href="capstones.html">Capstone briefs</a></li>
        </ul>
      </div>`;
    window.MOI.progress.paint();
  }

  /* ---------------- article ---------------- */
  function renderLesson() {
    const prev = lessonIndex > 0 ? lessons[lessonIndex - 1] : null;
    const next = lessonIndex < lessons.length - 1 ? lessons[lessonIndex + 1] : null;
    const nextMod = mods[modIndex + 1] || null;

    const exercise = lesson.exercise ? `
      <section class="exercise">
        <div class="exercise-head">Exercise · Module ${mod.number}.${lessonIndex + 1}</div>
        <div class="exercise-body">
          <p>${lesson.exercise.prompt}</p>
          ${lesson.exercise.hint ? '<p class="hint"><strong>Hint.</strong> ' + lesson.exercise.hint + '</p>' : ''}
          <details class="solution">
            <summary>Show solution</summary>
            <pre><code class="language-sql">${esc(lesson.exercise.solution)}</code></pre>
            <div class="btn-row" style="margin-top:12px">
              <a class="btn btn-sm btn-ghost" href="lab.html?q=${encodeURIComponent(lesson.exercise.solution)}">Run this in the lab</a>
            </div>
          </details>
        </div>
      </section>` : '';

    const quiz = isLast ? renderQuiz() : '';

    document.getElementById('lesson-main').innerHTML = `
      <div class="crumb">
        <a href="syllabus.html">Syllabus</a><span>/</span>
        <span>Part ${mod.part} · ${esc(partTitles[mod.part] || '')}</span><span>/</span>
        <span>Module ${String(mod.number).padStart(2, '0')}</span>
      </div>
      <h1 class="lesson-title">${esc(lesson.title)}</h1>
      <div class="lesson-meta">
        <span>${lesson.minutes} min read</span>
        <span>Lesson ${lessonIndex + 1} of ${lessons.length}</span>
        <span>${esc(mod.level)}</span>
        <span>${esc(mod.title)}</span>
      </div>
      <div class="lesson-body" id="lesson-body">${lesson.body}</div>
      ${exercise}
      ${quiz}
      <div class="lesson-foot">
        <button class="btn mark-btn${window.MOI.progress.lessonDone(key) ? ' is-done' : ''}" id="mark-btn" type="button">
          ${window.MOI.progress.lessonDone(key) ? 'Completed ✓' : 'Mark lesson complete'}
        </button>
        <div class="pager">
          ${prev ? '<a class="btn btn-ghost btn-sm" href="' + href(mod, prev) + '">← Previous</a>' : ''}
          ${next ? '<a class="btn btn-sm" href="' + href(mod, next) + '">Next lesson →</a>'
                 : nextMod ? '<a class="btn btn-sm" href="' + href(nextMod, nextMod.lessons[0]) + '">Next module →</a>'
                 : '<a class="btn btn-sm" href="capstones.html">Start the capstones →</a>'}
        </div>
      </div>`;

    window.MOI.enhanceCodeBlocks(document.getElementById('lesson-main'));
    bindQuiz();
    document.getElementById('mark-btn').addEventListener('click', (e) => {
      const nowDone = !window.MOI.progress.lessonDone(key);
      window.MOI.progress.setLessonDone(key, nowDone);
      e.currentTarget.classList.toggle('is-done', nowDone);
      e.currentTarget.textContent = nowDone ? 'Completed ✓' : 'Mark lesson complete';
      if (nowDone) window.MOI.toast('Lesson marked complete');
      renderSide();
      if (nowDone && next) window.MOI.toast('Marked complete. Next lesson is ready.');
    });
  }

  /* ---------------- quiz ---------------- */
  function renderQuiz() {
    const qs = (mod.quiz || []).map((q, qi) => {
      const opts = q.options.map((o, oi) =>
        '<button class="quiz-opt" type="button" data-q="' + qi + '" data-o="' + oi + '">' +
        '<span class="k">' + 'ABCD'[oi] + '</span><span>' + esc(o) + '</span></button>').join('');
      return '<div class="quiz-q" data-quiz="' + qi + '"><h4>' + (qi + 1) + '. ' + esc(q.q) + '</h4>' +
        '<div class="quiz-opts">' + opts + '</div>' +
        '<p class="quiz-why">' + esc(q.why) + '</p></div>';
    }).join('');

    return `
      <section class="quiz" id="module-quiz">
        <h2 class="quiz-title">Module ${mod.number} quiz</h2>
        <p class="muted" style="font-size:.92rem;margin-bottom:20px">Five questions. Answer all of them to record a score — the explanations matter more than the score.</p>
        ${qs}
        <p class="quiz-score" id="quiz-score">0 of ${mod.quiz.length} answered</p>
      </section>`;
  }

  function bindQuiz() {
    const section = document.getElementById('module-quiz');
    if (!section) return;
    const qs = mod.quiz;
    const answered = new Set();
    const results = [];

    section.querySelectorAll('.quiz-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qi = Number(btn.dataset.q);
        const oi = Number(btn.dataset.o);
        if (answered.has(qi)) return;
        answered.add(qi);
        const correct = qs[qi].answer;
        const box = section.querySelector('[data-quiz="' + qi + '"]');
        box.querySelectorAll('.quiz-opt').forEach((b) => {
          b.disabled = true;
          if (Number(b.dataset.o) === correct) b.classList.add('correct');
        });
        if (oi !== correct) btn.classList.add('incorrect');
        const why = box.querySelector('.quiz-why');
        why.classList.add('show');
        results[qi] = oi === correct;

        const score = results.filter(Boolean).length;
        document.getElementById('quiz-score').textContent =
          answered.size + ' of ' + qs.length + ' answered · ' + score + ' correct';

        if (answered.size === qs.length) {
          const p = window.MOI.progress.all();
          p.quizzes[mod.id] = { score, total: qs.length };
          window.MOI.progress.save(p);
          window.MOI.progress.setLessonDone(key, true);
          window.MOI.progress.paint();
          renderSide();
          window.MOI.toast('Quiz recorded: ' + score + ' / ' + qs.length);
        }
      });
    });
  }

  renderSide();
  renderLesson();
  document.title = lesson.title + ' · ' + mod.title + ' · MRI·SQL';
})();
