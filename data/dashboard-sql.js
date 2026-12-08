/* SQL contract for the intelligence report dashboard.
   Every tile is a documented query; period filters are half-open ranges. */
(function () {
  const FY_START = '2025-01-01';
  const FY_END = '2026-01-01';

  function nextMonth(month) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(Date.UTC(y, m, 1));
    return d.toISOString().slice(0, 7) + '-01';
  }

  function bounds(month) {
    if (!month || month === 'all') return { start: FY_START, end: FY_END };
    return { start: month + '-01', end: nextMonth(month) };
  }

  const studyWhere = (b) => `s.started_at >= '${b.start}' AND s.started_at < '${b.end}'`;
  const orderWhere = (b) => `o.scheduled_for >= '${b.start}' AND o.scheduled_for < '${b.end}'`;
  const qaWhere = (b) => `q.event_date >= '${b.start.slice(0, 7)}-01' AND q.event_date < '${b.end.slice(0, 7)}-01'`;

  function kpis(month) {
    const b = bounds(month);
    return {
      occupancy: `
        WITH per_day AS (
          SELECT s.scanner_id, date(s.started_at) AS day,
                 (julianday(MAX(s.ended_at)) - julianday(MIN(s.started_at))) * 1440 AS span_min
          FROM studies AS s
          WHERE s.status = 'COMPLETED' AND ${studyWhere(b)}
          GROUP BY s.scanner_id, day
        )
        SELECT ROUND(AVG(span_min) / 600 * 100, 1) AS occupancy_pct,
               COUNT(*) AS scanner_days,
               ROUND(AVG(span_min), 0) AS avg_span_min
        FROM per_day;`,

      volume: `
        SELECT COUNT(*) AS studies,
               COUNT(DISTINCT s.patient_id) AS patients,
               COUNT(DISTINCT s.scanner_id) AS scanners
        FROM studies AS s
        WHERE s.status = 'COMPLETED' AND ${studyWhere(b)};`,

      tat: `
        WITH tat AS (
          SELECT (julianday(r.final_at) - julianday(s.ended_at)) * 24 AS hours
          FROM reports AS r
          JOIN studies AS s ON s.study_id = r.study_id
          WHERE ${studyWhere(b)}
        ),
        ranked AS (
          SELECT hours,
                 ROW_NUMBER() OVER (ORDER BY hours) AS rn,
                 COUNT(*) OVER () AS n
          FROM tat
        )
        SELECT COUNT(*) AS reports,
               ROUND(AVG(hours), 1) AS mean_hours,
               ROUND(MAX(CASE WHEN rn = CAST(n * 0.50 AS INTEGER) THEN hours END), 1) AS p50_hours,
               ROUND(MAX(CASE WHEN rn = CAST(n * 0.90 AS INTEGER) THEN hours END), 1) AS p90_hours,
               ROUND(100.0 * SUM(CASE WHEN hours <= 24 THEN 1 ELSE 0 END) / COUNT(*), 1) AS within_24_pct
        FROM ranked;`,

      compliance: `
        SELECT COUNT(*) AS studies,
               ROUND(100.0 * SUM(CASE WHEN (julianday(s.ended_at) - julianday(s.started_at)) * 1440
                                      <= p.target_minutes THEN 1 ELSE 0 END) / COUNT(*), 1) AS compliance_pct,
               ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440), 1) AS avg_minutes,
               ROUND(AVG(p.target_minutes), 1) AS avg_target_minutes
        FROM studies AS s
        JOIN protocols AS p ON p.protocol_id = s.protocol_id
        WHERE s.status = 'COMPLETED' AND ${studyWhere(b)};`,

      repeats: `
        SELECT COUNT(*) AS series,
               SUM(se.is_repeated) AS repeats,
               ROUND(100.0 * SUM(se.is_repeated) / COUNT(*), 2) AS repeat_pct
        FROM series AS se
        JOIN studies AS s ON s.study_id = se.study_id
        WHERE s.status = 'COMPLETED' AND ${studyWhere(b)};`,

      noShow: `
        SELECT COUNT(*) AS orders,
               SUM(CASE WHEN o.status = 'NO_SHOW' THEN 1 ELSE 0 END) AS no_shows,
               SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
               ROUND(100.0 * SUM(CASE WHEN o.status = 'NO_SHOW' THEN 1 ELSE 0 END) / COUNT(*), 1) AS no_show_pct
        FROM orders AS o
        WHERE ${orderWhere(b)};`,

      critical: `
        SELECT SUM(CASE WHEN r.critical_finding = 1 THEN 1 ELSE 0 END) AS critical_findings,
               COUNT(*) AS reports,
               ROUND(100.0 * SUM(CASE WHEN r.critical_finding = 1 THEN 1 ELSE 0 END) / COUNT(*), 1) AS critical_pct
        FROM reports AS r
        JOIN studies AS s ON s.study_id = r.study_id
        WHERE ${studyWhere(b)};`,

      qa: `
        SELECT COUNT(*) AS checks,
               SUM(CASE WHEN q.result = 'FAIL' THEN 1 ELSE 0 END) AS failures,
               ROUND(100.0 * SUM(CASE WHEN q.result = 'FAIL' THEN 1 ELSE 0 END) / COUNT(*), 1) AS fail_pct
        FROM qa_events AS q
        WHERE ${qaWhere(b)};`,
    };
  }

  function scannerTable(month) {
    const b = bounds(month);
    return `
      WITH occ AS (
        SELECT scanner_id, AVG(span_min) AS avg_span
        FROM (
          SELECT s.scanner_id, date(s.started_at) AS day,
                 (julianday(MAX(s.ended_at)) - julianday(MIN(s.started_at))) * 1440 AS span_min
          FROM studies AS s
          WHERE s.status = 'COMPLETED' AND ${studyWhere(b)}
          GROUP BY s.scanner_id, day
        )
        GROUP BY scanner_id
      ),
      perf AS (
        SELECT s.scanner_id,
               COUNT(*) AS studies,
               ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440), 1) AS avg_minutes,
               ROUND(100.0 * SUM(CASE WHEN (julianday(s.ended_at) - julianday(s.started_at)) * 1440
                                      <= p.target_minutes THEN 1 ELSE 0 END) / COUNT(*), 1) AS compliance_pct
        FROM studies AS s
        JOIN protocols AS p ON p.protocol_id = s.protocol_id
        WHERE s.status = 'COMPLETED' AND ${studyWhere(b)}
        GROUP BY s.scanner_id
      ),
      rep AS (
        SELECT s.scanner_id,
               ROUND(100.0 * SUM(CASE WHEN (julianday(r.final_at) - julianday(s.ended_at)) * 24 <= 24
                                      THEN 1 ELSE 0 END) / COUNT(*), 1) AS within_24_pct
        FROM reports AS r
        JOIN studies AS s ON s.study_id = r.study_id
        WHERE ${studyWhere(b)}
        GROUP BY s.scanner_id
      ),
      ser AS (
        SELECT s.scanner_id, ROUND(100.0 * SUM(se.is_repeated) / COUNT(*), 2) AS repeat_pct
        FROM series AS se
        JOIN studies AS s ON s.study_id = se.study_id
        WHERE s.status = 'COMPLETED' AND ${studyWhere(b)}
        GROUP BY s.scanner_id
      )
      SELECT sc.scanner_id,
             sc.model,
             sc.field_strength_t,
             COALESCE(perf.studies, 0) AS studies,
             perf.avg_minutes,
             perf.compliance_pct,
             ROUND(occ.avg_span / 600 * 100, 1) AS occupancy_pct,
             rep.within_24_pct,
             ser.repeat_pct
      FROM scanners AS sc
      LEFT JOIN perf ON perf.scanner_id = sc.scanner_id
      LEFT JOIN occ  ON occ.scanner_id  = sc.scanner_id
      LEFT JOIN rep  ON rep.scanner_id  = sc.scanner_id
      LEFT JOIN ser  ON ser.scanner_id  = sc.scanner_id
      ORDER BY occupancy_pct DESC;`;
  }

  function monthlyTrend() {
    return `
      SELECT strftime('%Y-%m', s.started_at) AS month,
             COUNT(*) AS studies,
             ROUND(100.0 * SUM(CASE WHEN (julianday(r.final_at) - julianday(s.ended_at)) * 24 <= 24
                                    THEN 1 ELSE 0 END) / COUNT(r.report_id), 1) AS within_24_pct
      FROM studies AS s
      LEFT JOIN reports AS r ON r.study_id = s.study_id
      WHERE s.status = 'COMPLETED'
        AND s.started_at >= '${FY_START}'
        AND s.started_at <  '${FY_END}'
      GROUP BY month
      ORDER BY month;`;
  }

  function anomalies() {
    return `
      SELECT scanner_id, month, ROUND(AVG(span_min) / 600 * 100, 1) AS occupancy_pct
      FROM (
        SELECT s.scanner_id AS scanner_id,
               strftime('%Y-%m', s.started_at) AS month,
               date(s.started_at) AS day,
               (julianday(MAX(s.ended_at)) - julianday(MIN(s.started_at))) * 1440 AS span_min
        FROM studies AS s
        WHERE s.status = 'COMPLETED'
        GROUP BY s.scanner_id, month, day
      )
      GROUP BY scanner_id, month
      ORDER BY scanner_id, month;`;
  }

  function protocolDrift(month) {
    const b = bounds(month);
    return `
      WITH series_agg AS (
        SELECT study_id, COUNT(*) AS series, SUM(is_repeated) AS repeats
        FROM series
        GROUP BY study_id
      )
      SELECT p.name,
             p.body_region,
             p.target_minutes,
             COUNT(*) AS studies,
             ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440), 1) AS avg_minutes,
             ROUND(100.0 * SUM(CASE WHEN (julianday(s.ended_at) - julianday(s.started_at)) * 1440
                                    <= p.target_minutes THEN 1 ELSE 0 END) / COUNT(*), 1) AS compliance_pct,
             ROUND(100.0 * SUM(sa.repeats) / SUM(sa.series), 2) AS repeat_pct
      FROM studies AS s
      JOIN protocols AS p ON p.protocol_id = s.protocol_id
      JOIN series_agg AS sa ON sa.study_id = s.study_id
      WHERE s.status = 'COMPLETED' AND ${studyWhere(b)}
      GROUP BY p.protocol_id
      HAVING COUNT(*) >= 20
      ORDER BY compliance_pct ASC
      LIMIT 7;`;
  }

  function drillList(month) {
    const b = bounds(month);
    return `
      SELECT r.report_id,
             s.study_id,
             s.scanner_id,
             p.name AS protocol,
             r.radiologist_id,
             ROUND((julianday(r.final_at) - julianday(s.ended_at)) * 24, 1) AS hours_to_final,
             r.critical_finding
      FROM reports AS r
      JOIN studies AS s ON s.study_id = r.study_id
      JOIN protocols AS p ON p.protocol_id = s.protocol_id
      WHERE ${studyWhere(b)}
        AND (julianday(r.final_at) - julianday(s.ended_at)) * 24 > 24
      ORDER BY hours_to_final DESC
      LIMIT 10;`;
  }

  function freshness() {
    return `
      SELECT MIN(started_at) AS first_study,
             MAX(started_at) AS last_study,
             COUNT(*) AS studies
      FROM studies;`;
  }

  window.DASH_SQL = {
    bounds, kpis, scannerTable, monthlyTrend, anomalies, protocolDrift, drillList, freshness,
    FY_START, FY_END,
  };
})();
