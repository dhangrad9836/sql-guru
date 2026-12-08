/* Shared SQLite layer: one seeded MOI database per page. */
(function () {
  const state = { db: null, SQL: null, ready: null, counts: null };

  async function init() {
    if (!state.ready) {
      state.ready = (async () => {
        if (typeof initSqlJs !== 'function') {
          throw new Error('sql.js failed to load. Check that vendor/sql-wasm.js is present.');
        }
        const SQL = await initSqlJs({ locateFile: (f) => 'vendor/' + f });
        const db = new SQL.Database();
        db.run(window.MRI_SCHEMA.DDL);
        state.counts = window.MRI_SEED.build(db);
        state.db = db;
        state.SQL = SQL;
        return db;
      })();
    }
    return state.ready;
  }

  async function reset() {
    if (state.db) state.db.close();
    state.db = null;
    state.ready = null;
    return init();
  }

  function normalise(v) {
    if (v === null || v === undefined) return null;
    if (v instanceof Uint8Array) {
      let s = '';
      for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i]);
      return s;
    }
    return v;
  }

  async function run(sql) {
    await init();
    const t0 = performance.now();
    let results;
    try {
      results = state.db.exec(sql);
    } catch (err) {
      return { ok: false, error: err.message, ms: Math.round(performance.now() - t0) };
    }
    const ms = Math.round(performance.now() - t0);
    if (!results.length) {
      const changed = state.db.getRowsModified();
      return {
        ok: true,
        ms,
        columns: [],
        values: [],
        message: changed
          ? 'Statement executed. ' + changed + ' row(s) changed.'
          : 'Statement executed. No result set.',
      };
    }
    const last = results[results.length - 1];
    return {
      ok: true,
      ms,
      columns: last.columns,
      values: last.values.map((r) => r.map(normalise)),
      statementCount: results.length,
    };
  }

  function counts() {
    return state.counts || {};
  }

  window.MOIDB = { init, reset, run, counts };
})();
