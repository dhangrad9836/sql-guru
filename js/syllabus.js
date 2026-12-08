/* Syllabus renderer. */
(function () {
  const mods = ((window.MRI_COURSE && window.MRI_COURSE.modules) || []).slice().sort((a, b) => a.number - b.number);
  const esc = window.MOI.esc;
  const host = document.getElementById('syllabus');
  if (!host) return;

  host.innerHTML = mods.map((m) => {
    const badge = m.level === 'Advanced' ? 'advanced' : m.level === 'Core' ? 'core' : '';
    const outcomes = m.outcomes.map((o) => '<li>' + o + '</li>').join('');
    const lessonList = m.lessons.map((l, i) => {
      const done = window.MOI.progress.lessonDone(m.id + '-' + l.id);
      return '<li><a href="lesson.html?m=' + m.id + '&l=' + l.id + '">' +
        String(i + 1).padStart(2, '0') + ' · ' + esc(l.title) + '</a>' +
        (done ? ' <span class="mono" style="color:var(--teal);font-size:10px">✓ done</span>' : '') + '</li>';
    }).join('');

    return '<div class="syl-row">' +
      '<div class="syl-num">' + String(m.number).padStart(2, '0') + '</div>' +
      '<div>' +
        '<h3 class="syl-title"><a href="lesson.html?m=' + m.id + '&l=' + m.lessons[0].id + '">' + esc(m.title) + '</a></h3>' +
        '<p class="syl-tag">' + esc(m.tagline) + '</p>' +
        '<ul class="syl-outcomes">' + outcomes + '</ul>' +
        '<details style="margin-top:10px"><summary class="mono" style="font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--teal-deep);cursor:pointer">' +
        m.lessons.length + ' lessons · ' + m.hours + ' hours</summary>' +
        '<ol class="syl-outcomes" style="margin-top:10px;list-style:none;padding-left:0">' + lessonList + '</ol>' +
        '</details>' +
      '</div>' +
      '<div class="syl-meta">' +
        '<div><span class="level-badge ' + badge + '">' + esc(m.level) + '</span></div>' +
        '<div>Part ' + m.part + '</div>' +
        '<div data-module-count="' + m.id + '">0/' + m.lessons.length + ' lessons</div>' +
      '</div>' +
    '</div>';
  }).join('');

  window.MOI.progress.paint();
})();
