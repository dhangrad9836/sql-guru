/* Validates the MOI schema + deterministic seed outside the browser.
   Run: bun scripts/seed-check.mjs                                           */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dir, '..');
const initSqlJs = require(path.join(root, 'vendor/sql-wasm.js'));

const SQL = await initSqlJs({
  locateFile: (f) => path.join(root, 'vendor', f),
});

const sandbox = { window: {} };
function load(rel) {
  const code = fs.readFileSync(path.join(root, rel), 'utf8');
  new Function('window', code)(sandbox.window);
}
load('data/schema.js');
load('data/seed.js');

const { DDL } = sandbox.window.MRI_SCHEMA;
const db = new SQL.Database();
db.run(DDL);
const t0 = performance.now();
const counts = sandbox.window.MRI_SEED.build(db);
console.log('seeded in', Math.round(performance.now() - t0), 'ms', counts);

const q = (sql) => {
  const res = db.exec(sql);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
};

const checks = {
  'months covered': `SELECT COUNT(DISTINCT strftime('%Y-%m', started_at)) months,
      MIN(started_at) first, MAX(started_at) last FROM studies`,
  'order status': `SELECT status, COUNT(*) n FROM orders GROUP BY 1 ORDER BY 2 DESC`,
  'orders without a study': `SELECT COUNT(*) n FROM orders o WHERE NOT EXISTS
      (SELECT 1 FROM studies s WHERE s.order_id = o.order_id)`,
  'protocol compliance': `SELECT p.name, ROUND(AVG((julianday(s.ended_at)-julianday(s.started_at))*1440),1) avg_min,
      p.target_minutes target,
      ROUND(100.0*AVG(CASE WHEN (julianday(s.ended_at)-julianday(s.started_at))*1440 <= p.target_minutes
        THEN 1 ELSE 0 END),1) pct_within
      FROM studies s JOIN protocols p USING(protocol_id) WHERE s.status='COMPLETED'
      GROUP BY p.protocol_id ORDER BY pct_within`,
  'report TAT (h)': `WITH t AS (SELECT (julianday(r.final_at)-julianday(s.ended_at))*24 h
      FROM reports r JOIN studies s USING(study_id))
      SELECT ROUND(AVG(h),2) avg_h, ROUND(MIN(h),2) min_h, ROUND(MAX(h),2) max_h,
        ROUND(100.0*SUM(CASE WHEN h > 24 THEN 1 ELSE 0 END)/COUNT(*),1) breach_pct FROM t`,
  'contrast dose spread': `SELECT COUNT(*) n, ROUND(MIN(volume_ml),1) min_ml,
      ROUND(AVG(volume_ml),1) avg_ml, ROUND(MAX(volume_ml),1) max_ml FROM contrast_administrations`,
  'repeat + abort': `SELECT (SELECT ROUND(100.0*SUM(is_repeated)/COUNT(*),2) FROM series) repeat_pct,
      (SELECT COUNT(*) FROM studies WHERE status='ABORTED') aborted,
      (SELECT COUNT(*) FROM series) series_rows`,
  'qa events': `SELECT result, COUNT(*) n FROM qa_events GROUP BY 1`,
  'patients per cohort': `SELECT ROUND(1.0*COUNT(*)/(SELECT COUNT(DISTINCT patient_id) FROM studies),1) studies_per_patient
      FROM studies`,
  'recursive date spine': `WITH RECURSIVE d(x) AS (SELECT '2025-01-01' UNION ALL SELECT date(x,'+1 month') FROM d WHERE x < '2025-12-01')
      SELECT COUNT(*) months FROM d`,
  'series integrity': `SELECT COUNT(*) orphan FROM series se LEFT JOIN studies s USING(study_id) WHERE s.study_id IS NULL`,
  'null addendum': `SELECT SUM(addendum_at IS NULL) nulls, COUNT(*) total FROM reports`,
  'scanner volumes': `SELECT scanner_id, COUNT(*) n FROM studies GROUP BY 1 ORDER BY 2 DESC`,
};

for (const [label, sql] of Object.entries(checks)) {
  console.log('\n### ' + label);
  console.table(q(sql).slice(0, 16));
}

// Determinism
const db2 = new SQL.Database();
db2.run(DDL);
sandbox.window.MRI_SEED.build(db2);
const sig = (d) => d.exec(`SELECT COUNT(*)||'-'||SUM(LENGTH(study_id))||'-'||
  (SELECT COUNT(*) FROM series)||'-'||(SELECT SUM(duration_sec) FROM series) FROM studies`)[0].values[0][0];
console.log('\ndeterministic:', sig(db) === sig(db2), sig(db));
