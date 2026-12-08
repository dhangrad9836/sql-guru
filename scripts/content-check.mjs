/* Validates curriculum structure and runs every exercise solution + lab starter.
   Run: bun scripts/content-check.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dir, '..');
const initSqlJs = require(path.join(root, 'vendor/sql-wasm.js'));
const SQL = await initSqlJs({ locateFile: (f) => path.join(root, 'vendor', f) });
const sandbox = { window: {} };
for (const rel of ['data/schema.js', 'data/seed.js']) {
  new Function('window', fs.readFileSync(path.join(root, rel), 'utf8'))(sandbox.window);
}

const files = fs.readdirSync(path.join(root, 'data/modules')).filter((f) => f.endsWith('.js')).sort();
for (const f of files) {
  const code = fs.readFileSync(path.join(root, 'data/modules', f), 'utf8');
  try {
    new Function('window', code)(sandbox.window);
  } catch (e) {
    console.log('PARSE FAIL', f, e.message);
  }
}
const mods = sandbox.window.MRI_COURSE.modules;
console.log('modules loaded:', mods.length);

const db = new SQL.Database();
db.run(sandbox.window.MRI_SCHEMA.DDL);
sandbox.window.MRI_SEED.build(db);

const run = (sql) => {
  try {
    db.exec(sql);
    return null;
  } catch (e) {
    return e.message;
  }
};

let lessons = 0, quizQ = 0, sqlUnits = 0, failures = [];
const ids = new Set();
const allowedTags = /^(p|h3|h4|ul|ol|li|strong|em|code|pre|div|table|thead|tbody|tr|th|td|br|span)$/i;

for (const m of mods) {
  const problems = [];
  if (!/^m\d\d$/.test(m.id)) problems.push('bad module id ' + m.id);
  if (ids.has(m.id)) problems.push('duplicate module id ' + m.id);
  ids.add(m.id);
  for (const field of ['part', 'number', 'title', 'tagline', 'hours', 'level', 'outcomes', 'lessons', 'quiz', 'lab']) {
    if (m[field] === undefined) problems.push('missing ' + field);
  }
  if (!Array.isArray(m.lessons) || m.lessons.length < 3) problems.push('too few lessons');
  const lid = new Set();
  m.lessons.forEach((l, i) => {
    lessons++;
    if (lid.has(l.id)) problems.push('duplicate lesson id ' + l.id);
    lid.add(l.id);
    if (!l.body || l.body.length < 600) problems.push(m.id + ' ' + l.id + ' body too short');
    if (l.body && (l.body.includes('`') || l.body.includes('${'))) problems.push(m.id + ' ' + l.id + ' contains backtick or template marker');
    if (!l.exercise || !l.exercise.prompt || !l.exercise.solution) problems.push(m.id + ' ' + l.id + ' missing exercise');
    const tags = [...(l.body || '').matchAll(/<([a-z0-9]+)[\s>]/gi)].map((x) => x[1].toLowerCase());
    for (const t of new Set(tags)) if (!allowedTags.test(t)) problems.push(m.id + ' ' + l.id + ' tag <' + t + '>');
    if (l.exercise) {
      sqlUnits++;
      const err = run(l.exercise.solution);
      if (err) failures.push([m.id, l.id, 'solution', err, String(l.exercise.solution).replace(/\s+/g, ' ').slice(0, 240)]);
    }
  });
  (m.quiz || []).forEach((q, i) => {
    quizQ++;
    if (!q.options || q.options.length < 3) problems.push(m.id + ' quiz ' + i + ' options');
    if (typeof q.answer !== 'number' || q.answer < 0 || q.answer >= (q.options || []).length) problems.push(m.id + ' quiz ' + i + ' answer index');
    if (!q.why) problems.push(m.id + ' quiz ' + i + ' missing why');
  });
  if ((m.quiz || []).length !== 5) problems.push(m.id + ' has ' + (m.quiz || []).length + ' quiz questions');
  if (m.lab) {
    sqlUnits++;
    const err = run(m.lab.starter);
    if (err) failures.push([m.id, 'lab', 'starter', err, String(m.lab.starter).replace(/\s+/g, ' ').slice(0, 240)]);
  }
  console.log(m.id, m.part, m.lessons.length + ' lessons', '|', m.title, problems.length ? '  PROBLEMS: ' + problems.join('; ') : 'ok');
}

console.log('\ntotals: modules', mods.length, 'lessons', lessons, 'quiz questions', quizQ, 'sql units', sqlUnits);
console.log('sql failures:', failures.length);
for (const f of failures) console.log('  FAIL', f[0], f[1], f[2], '->', f[3], '\n     ', f[4]);
