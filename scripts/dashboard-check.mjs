/* Validates the dashboard SQL contract. Run: bun scripts/dashboard-check.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dir, '..');
const initSqlJs = require(path.join(root, 'vendor/sql-wasm.js'));
const SQL = await initSqlJs({ locateFile: (f) => path.join(root, 'vendor', f) });
const sandbox = { window: {} };
for (const rel of ['data/schema.js', 'data/seed.js', 'data/dashboard-sql.js']) {
  new Function('window', fs.readFileSync(path.join(root, rel), 'utf8'))(sandbox.window);
}
const db = new SQL.Database();
db.run(sandbox.window.MRI_SCHEMA.DDL);
sandbox.window.MRI_SEED.build(db);
const q = (sql) => {
  const r = db.exec(sql);
  if (!r.length) return [];
  return r[0].values.map((v) => Object.fromEntries(r[0].columns.map((c, i) => [c, v[i]])));
};
const D = sandbox.window.DASH_SQL;

for (const month of ['all', '2025-03', '2025-12']) {
  console.log('\n================ period:', month, '================');
  const k = D.kpis(month);
  for (const [name, sql] of Object.entries(k)) {
    try {
      console.log(name, q(sql)[0]);
    } catch (e) {
      console.log('FAIL', name, e.message);
    }
  }
  for (const [name, sql] of Object.entries({
    scannerTable: D.scannerTable(month),
    monthlyTrend: D.monthlyTrend(),
    anomalies: D.anomalies(),
    protocolDrift: D.protocolDrift(month),
    drillList: D.drillList(month),
    freshness: D.freshness(),
  })) {
    try {
      const rows = q(sql);
      console.log('\n--', name, '(' + rows.length + ' rows)');
      console.table(rows.slice(0, 6));
    } catch (e) {
      console.log('FAIL', name, e.message);
    }
  }
}

// z-score source sanity: scanner-month occupancy spread
const an = q(D.anomalies());
const byScanner = {};
for (const r of an) (byScanner[r.scanner_id] ||= []).push(r.occupancy_pct);
for (const [s, vals] of Object.entries(byScanner)) {
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
  const worst = vals.map((v) => Math.abs((v - mean) / (sd || 1))).sort((a, b) => b - a)[0];
  console.log(s, 'months', vals.length, 'mean', mean.toFixed(1), 'sd', sd.toFixed(1), 'max|z|', worst.toFixed(2));
}
