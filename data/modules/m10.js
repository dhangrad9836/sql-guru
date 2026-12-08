window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm10',
  part: 'IV',
  number: 10,
  title: 'ELT Pipelines, Incremental Loads and Data Quality',
  tagline: 'From raw files to trusted marts: staging, watermarks, upserts and the tests that keep a warehouse honest.',
  hours: 6,
  level: 'Advanced',
  outcomes: [
    'Design landing, staging and mart layers with audit columns and explicit typing',
    'Write idempotent loads using upserts, partition reloads and watermark tables',
    'Deduplicate accessions, quarantine rejected rows and reconcile RIS against PACS',
    'Express data quality tests, backfills and run logging as runnable SQL',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Landing, Staging and Mart Layers',
      minutes: 30,
      body: `
<p>A pipeline is a sequence of layers, and each layer has a different job. Collapsing them is the fastest way to build a warehouse nobody trusts, because when a number is wrong you cannot tell whether the source was wrong, the typing was wrong, or the business rule was wrong.</p>
<h3>The zones</h3>
<ul>
<li><strong>Landing</strong> is a faithful copy of what arrived: files, API payloads, changed rows from a source extract. Everything is text, nothing is interpreted, and nothing is overwritten. If a load is wrong, landing is the evidence you re-derive from.</li>
<li><strong>Staging</strong> is typed, trimmed, renamed and deduplicated. It is still close to the source grain, with one staging table per source entity, and it is rebuilt rather than edited.</li>
<li><strong>Mart</strong> is modelled for consumption: the star from module 9, summary tables, and the views a dashboard reads. Business rules live here, written down once.</li>
</ul>
<p>The letters ELT describe the order: extract, load the raw data first, transform inside the warehouse. ETL transforms before loading, which means the raw payload is gone by the time anyone asks why a number changed. For clinical data, where an audit trail is not optional, ELT is the defensible default.</p>
<h3>Building staging tables</h3>
<pre><code class="language-sql">DROP TABLE IF EXISTS stg_study;
CREATE TABLE stg_study AS
SELECT TRIM(study_id)          AS study_id,
       TRIM(accession)         AS accession,
       TRIM(order_id)          AS order_id,
       TRIM(patient_id)        AS patient_id,
       TRIM(scanner_id)        AS scanner_id,
       TRIM(protocol_id)       AS protocol_id,
       TRIM(technologist_id)   AS technologist_id,
       datetime(started_at)    AS started_at,
       datetime(ended_at)      AS ended_at,
       UPPER(TRIM(status))     AS status,
       datetime('now')         AS loaded_at,
       'studies_extract'       AS source_file
FROM studies;</code></pre>
<p>Three details matter more than they look. <code>TRIM</code> removes the trailing spaces that make two identifiers that print identically fail to join. <code>UPPER</code> normalises the status vocabulary, so a source that sends <code>completed</code> and <code>Completed</code> does not split one category into three. The audit columns <code>loaded_at</code> and <code>source_file</code> answer the first question of every incident review: when did this row arrive and from where.</p>
<p>Casting is a contract. A staging table that leaves duration as text will happily sort <code>'100'</code> before <code>'20'</code>, and a <code>SUM</code> will concatenate instead of adding. Cast deliberately, and decide what happens to values that refuse to cast:</p>
<pre><code class="language-sql">SELECT CAST('not-a-number' AS REAL) AS bad_cast,
       CAST('  42 ' AS INTEGER)     AS trimmed_by_cast;</code></pre>
<p>SQLite returns <code>0.0</code> for the first expression rather than raising an error, which is convenient and dangerous: a malformed duration silently becomes zero and drags down every average. Validate before you cast in production, and quarantine the rows that fail.</p>
<h3>Naming and rebuildability</h3>
<p>Prefix staging tables consistently, for example <code>stg_</code>, so a reader knows the layer before reading the DDL. Keep staging tables rebuildable from landing at any time; if a staging table can only be produced by a transform that no longer exists, it has become a source of truth by accident.</p>
<div class="note">Idempotency starts at the layer boundary. A staging rebuild that truncates and re-selects from landing can run twice and produce the same result. A staging table that appends will double every time the scheduler retries, and schedulers retry.</div>
<div class="warn">Never net a clinical identifier. MRNs can have leading zeros, and casting them to integers destroys them. Store identifiers as text all the way through the pipeline, even when they look numeric.</div>
`,
      exercise: {
        prompt: 'Build a staging table for series with typed numeric columns, a duration in minutes, a repeat flag coerced to 0 or 1, and audit columns. Then count how many staged rows have a null or non-positive duration, which is the population you would reject.',
        hint: 'Use CAST for the numeric columns and a CASE expression for the flag. Compute the rejected count in a second query over the staging table.',
        solution: `DROP TABLE IF EXISTS stg_series;
CREATE TABLE stg_series AS
SELECT TRIM(series_id)                AS series_id,
       TRIM(study_id)                 AS study_id,
       UPPER(TRIM(sequence_type))     AS sequence_type,
       UPPER(TRIM(plane))             AS plane,
       CAST(tr_ms AS REAL)            AS tr_ms,
       CAST(te_ms AS REAL)            AS te_ms,
       CAST(slices AS INTEGER)        AS slices,
       CAST(images AS INTEGER)        AS images,
       CAST(duration_sec AS INTEGER)  AS duration_sec,
       ROUND(CAST(duration_sec AS REAL) / 60.0, 2) AS duration_min,
       CASE WHEN CAST(is_repeated AS INTEGER) = 1 THEN 1 ELSE 0 END AS is_repeated,
       datetime('now')                AS loaded_at,
       'series_extract'              AS source_file
FROM series;

SELECT COUNT(*) AS rejected_rows
FROM stg_series
WHERE duration_sec IS NULL OR duration_sec <= 0;`,
      },
    },
    {
      id: 'l2',
      title: 'Idempotent Loads and Watermarks',
      minutes: 35,
      body: `
<p>An idempotent load produces the same final state whether it runs once or five times. This is the single most important property of a pipeline, because every scheduler retries, every operator reruns, and every incident is debugged by running the job again. Two patterns cover almost everything.</p>
<h3>Pattern one: upsert</h3>
<p>An upsert inserts a new key and updates an existing one in a single statement. SQLite implements it with <code>ON CONFLICT</code> against a uniqueness constraint:</p>
<pre><code class="language-sql">CREATE TABLE IF NOT EXISTS dim_patient (
  patient_key      TEXT PRIMARY KEY,
  mrn              TEXT NOT NULL UNIQUE,
  birth_date       TEXT,
  sex              TEXT,
  referring_clinic TEXT,
  weight_kg        REAL,
  loaded_at        TEXT
);

INSERT INTO dim_patient
  (patient_key, mrn, birth_date, sex, referring_clinic, weight_kg, loaded_at)
SELECT patient_id, mrn, birth_date, sex, referring_clinic, weight_kg, datetime('now')
FROM patients
WHERE 1 = 1
ON CONFLICT(mrn) DO UPDATE SET
  referring_clinic = excluded.referring_clinic,
  weight_kg        = excluded.weight_kg,
  loaded_at        = excluded.loaded_at;</code></pre>
<p>Two mechanical details are easy to miss. The <code>WHERE 1 = 1</code> is not decoration: in SQLite, an <code>INSERT ... SELECT ... ON CONFLICT</code> followed by a <code>SELECT</code> without a <code>WHERE</code> clause is ambiguous, because the parser can read <code>ON</code> as the start of a join condition. The dummy predicate disambiguates it. The second is that <code>excluded</code> refers to the row you tried to insert, so the update can choose per column whether the incoming value wins.</p>
<h3>Pattern two: partition reload</h3>
<p>For fact tables, replacing a whole time partition is simpler and faster to reason about than merging row by row:</p>
<pre><code class="language-sql">BEGIN;

DELETE FROM fact_study
WHERE study_date >= '2025-12-01' AND study_date &lt; '2026-01-01';

INSERT INTO fact_study
  (study_key, study_date, scanner_key, study_minutes, series_count)
SELECT s.study_id,
       date(s.started_at),
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440.0, 1),
       (SELECT COUNT(*) FROM series se WHERE se.study_id = s.study_id)
FROM studies s
WHERE s.started_at >= '2025-12-01'
  AND s.started_at &lt;  '2026-01-01';

COMMIT;</code></pre>
<p>The delete and the insert are one transaction, so a failure between them cannot leave a month half loaded. Running the block twice produces exactly the same rows, because the second run deletes everything the first one wrote for that month. This is the workhorse pattern for daily or monthly fact loads, and it makes backfills trivial: call it with a different month.</p>
<h3>Watermarks</h3>
<p>Replacing a partition needs a partition. When the fact is loaded continuously instead, the pipeline needs to know where it stopped last time. That value is a watermark, kept in a small control table:</p>
<pre><code class="language-sql">CREATE TABLE IF NOT EXISTS etl_watermark (
  pipeline       TEXT PRIMARY KEY,
  last_loaded_at TEXT NOT NULL
);

INSERT INTO etl_watermark (pipeline, last_loaded_at)
VALUES ('fact_study', '1900-01-01 00:00:00')
ON CONFLICT(pipeline) DO NOTHING;

INSERT INTO fact_study (study_key, study_date, scanner_key, study_minutes, series_count)
SELECT s.study_id,
       date(s.started_at),
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440.0, 1),
       (SELECT COUNT(*) FROM series se WHERE se.study_id = s.study_id)
FROM studies s
WHERE s.started_at > (SELECT last_loaded_at FROM etl_watermark WHERE pipeline = 'fact_study')
  AND s.started_at &lt;= datetime('now');

UPDATE etl_watermark
SET last_loaded_at = (SELECT MAX(started_at) FROM studies)
WHERE pipeline = 'fact_study';</code></pre>
<p>Two hazards are hiding here. A strict greater-than comparison can miss a row whose timestamp equals the watermark, so pipelines either use greater-or-equal with a deduplicating load or subtract a safety overlap of a few minutes. And a row that arrives late, with a timestamp older than the watermark, will never be picked up by this query at all; that is why the watermark is paired with a periodic reconciliation or a partition reload.</p>
<div class="note">Store the watermark only after the write commits. A job that advances the watermark and then fails leaves a permanent hole that no retry will fill, and the hole is invisible because the pipeline reports success.</div>
`,
      exercise: {
        prompt: 'Write a rerunnable load for December 2025 into fact_study: delete the December partition, insert completed studies with study key, date, scanner key, study minutes and series count, and log the window in a watermark table. The block must produce identical results if executed twice.',
        hint: 'Wrap the delete and insert in a transaction. Derive study minutes from ended_at minus started_at in minutes, and count series with a scalar subquery so the fact grain is preserved.',
        solution: `-- Prerequisite: the star from Module 9, rebuilt compactly
DROP TABLE IF EXISTS dim_scanner;
CREATE TABLE dim_scanner AS
SELECT ROW_NUMBER() OVER (ORDER BY sc.scanner_id) AS scanner_key,
       sc.scanner_id, sc.site_id, si.name AS site_name, si.region,
       sc.vendor, sc.model, sc.field_strength_t, sc.software_version, sc.status
FROM scanners AS sc
JOIN sites AS si ON si.site_id = sc.site_id;

DROP TABLE IF EXISTS dim_protocol;
CREATE TABLE dim_protocol AS
SELECT ROW_NUMBER() OVER (ORDER BY protocol_id) AS protocol_key,
       protocol_id, name, body_region, contrast, target_minutes
FROM protocols;

DROP TABLE IF EXISTS fact_study;
CREATE TABLE fact_study AS
SELECT s.study_id AS study_key, s.accession, date(s.started_at) AS study_date,
       CAST(strftime('%Y%m%d', s.started_at) AS INTEGER) AS date_key,
       d.scanner_key, p.protocol_key, s.patient_id AS patient_key,
       s.technologist_id AS technologist_key, o.priority, s.status,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440.0, 1) AS study_minutes,
       COALESCE(x.series_count, 0) AS series_count,
       COALESCE(x.repeated_series, 0) AS repeated_series,
       COALESCE(x.image_count, 0) AS image_count, p.contrast
FROM studies AS s
JOIN orders AS o ON o.order_id = s.order_id
LEFT JOIN dim_scanner AS d ON d.scanner_id = s.scanner_id
LEFT JOIN dim_protocol AS p ON p.protocol_id = s.protocol_id
LEFT JOIN (SELECT study_id, COUNT(*) AS series_count, SUM(is_repeated) AS repeated_series,
                  SUM(images) AS image_count
           FROM series GROUP BY study_id) AS x ON x.study_id = s.study_id;

CREATE TABLE IF NOT EXISTS etl_watermark (
  pipeline       TEXT PRIMARY KEY,
  last_loaded_at TEXT NOT NULL
);
INSERT INTO etl_watermark (pipeline, last_loaded_at)
VALUES ('fact_study', '1900-01-01 00:00:00')
ON CONFLICT(pipeline) DO NOTHING;

BEGIN;

DELETE FROM fact_study
WHERE study_date >= '2025-12-01' AND study_date < '2026-01-01';

INSERT INTO fact_study
  (study_key, study_date, scanner_key, study_minutes, series_count)
SELECT s.study_id,
       date(s.started_at),
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440.0, 1),
       (SELECT COUNT(*) FROM series se WHERE se.study_id = s.study_id)
FROM studies s
WHERE s.status = 'COMPLETED'
  AND s.started_at >= '2025-12-01'
  AND s.started_at <  '2026-01-01';

INSERT INTO etl_watermark (pipeline, last_loaded_at)
VALUES ('fact_study_dec2025', '2025-12-31 23:59:59')
ON CONFLICT(pipeline) DO UPDATE SET last_loaded_at = excluded.last_loaded_at;

COMMIT;`,
      },
    },
    {
      id: 'l3',
      title: 'Data Quality: Deduplication, Reconciliation and Quarantine',
      minutes: 40,
      body: `
<p>A data quality test is a query that returns the rows that violate an expectation. If it returns no rows, the expectation holds. Writing tests this way has a useful consequence: the test is SQL, it lives in version control next to the model, and it runs the same way in development and production.</p>
<h3>Duplicates</h3>
<p>Duplicate accessions are the classic imaging data defect: a rescheduled exam creates a new order and a new accession, or an interface replays a message. Detecting them is a ranking problem:</p>
<pre><code class="language-sql">WITH ranked AS (
  SELECT accession,
         study_id,
         started_at,
         ROW_NUMBER() OVER (
           PARTITION BY accession
           ORDER BY started_at DESC, study_id DESC) AS rn
  FROM studies
)
SELECT accession, study_id, started_at, rn
FROM ranked
WHERE rn > 1;</code></pre>
<p>The ordering inside the partition is the business rule, and it must be written down. Keeping the most recent acquisition is reasonable when duplicates come from a replay; keeping the earliest is right when a late duplicate is a stale copy. The <code>study_id</code> tiebreaker makes the choice deterministic when timestamps collide.</p>
<h3>Reconciliation</h3>
<p>Three systems must agree on the same patient journey: the RIS holds orders, the scanner holds studies, and the reporting system holds signed reports. Counting each per day and comparing the columns exposes interface gaps that no single-system check can see.</p>
<pre><code class="language-sql">SELECT date(o.scheduled_for)     AS day,
       COUNT(DISTINCT o.order_id) AS orders,
       COUNT(DISTINCT s.study_id) AS studies,
       COUNT(DISTINCT r.report_id) AS reports
FROM orders o
LEFT JOIN studies s ON s.order_id = o.order_id
LEFT JOIN reports r ON r.study_id = s.study_id
GROUP BY date(o.scheduled_for)
ORDER BY day;</code></pre>
<p><code>COUNT(DISTINCT ...)</code> is doing real work here: without it, an order with three studies and two reports would produce six rows and inflate every count. The left joins preserve days where a system produced nothing, which is exactly the pattern you are looking for.</p>
<h3>Integrity, freshness and drift</h3>
<pre><code class="language-sql">-- Referential integrity: studies that reference an order that does not exist
SELECT COUNT(*) AS orphan_studies
FROM studies s
LEFT JOIN orders o ON o.order_id = s.order_id
WHERE o.order_id IS NULL;

-- Freshness: how stale is the newest study relative to the reporting date
SELECT MAX(started_at) AS newest_study,
       CAST(julianday('2026-01-05') - julianday(MAX(started_at)) AS INTEGER) AS days_stale
FROM studies;

-- Distribution drift: priority mix against an expected baseline
WITH actual AS (
  SELECT priority, COUNT(*) * 1.0 / (SELECT COUNT(*) FROM orders) AS share
  FROM orders GROUP BY priority
),
baseline(priority, expected) AS (
  VALUES ('ROUTINE', 0.70), ('URGENT', 0.22), ('STAT', 0.08)
)
SELECT a.priority,
       ROUND(a.share, 3)    AS actual_share,
       b.expected           AS expected_share,
       ROUND(ABS(a.share - b.expected), 3) AS deviation
FROM actual a
LEFT JOIN baseline b ON b.priority = a.priority
ORDER BY deviation DESC;</code></pre>
<p>A freshness test with a fixed report date is reproducible; using <code>date('now')</code> makes the result depend on the day it runs, which is fine for production alerting and confusing in a course. Pick deliberately, and put the as-of date in the pipeline's parameters rather than inside the query.</p>
<h3>Quarantine</h3>
<p>Rejected rows should not disappear. Move them to a table with the reason and the arrival time, then let a human decide:</p>
<pre><code class="language-sql">CREATE TABLE IF NOT EXISTS quarantine_study (
  raw_row    TEXT,
  reason     TEXT,
  loaded_at  TEXT
);

INSERT INTO quarantine_study (raw_row, reason, loaded_at)
SELECT 'study_id=' || study_id || '; accession=' || COALESCE(accession, 'NULL'),
       CASE WHEN accession IS NULL      THEN 'missing accession'
            WHEN ended_at IS NULL       THEN 'missing ended_at'
            WHEN ended_at &lt; started_at THEN 'negative duration'
            ELSE 'unknown' END,
       datetime('now')
FROM stg_study
WHERE accession IS NULL
   OR ended_at IS NULL
   OR ended_at &lt; started_at;</code></pre>
<p>Quarantine is not a graveyard. Give it an owner and a review cadence, and track the count over time; a quarantine table that only grows is a pipeline that is quietly dropping clinical data.</p>
<div class="warn">Row counts alone are a weak test. A load that silently duplicates every row and then deletes half of them can land on the expected count. Test distributions, null rates and referential integrity as well, and compare against the previous run rather than a constant.</div>
`,
      exercise: {
        prompt: 'Write a single data quality report that returns one row per test with the test name, the number of failing rows and a severity. Include: studies without a matching order, reports without a matching study, studies with non-positive duration, and studies whose scanner is retired or unknown.',
        hint: 'Use UNION ALL of small aggregate queries with the same three columns. Each branch counts failures with a left join or a predicate.',
        solution: `SELECT 'studies without order' AS test,
       COUNT(*) AS failures,
       'critical' AS severity,
       1 AS severity_rank
FROM studies s
LEFT JOIN orders o ON o.order_id = s.order_id
WHERE o.order_id IS NULL

UNION ALL
SELECT 'reports without study', COUNT(*), 'critical', 1
FROM reports r
LEFT JOIN studies s ON s.study_id = r.study_id
WHERE s.study_id IS NULL

UNION ALL
SELECT 'non-positive study duration', COUNT(*), 'high', 2
FROM studies
WHERE ended_at IS NULL OR julianday(ended_at) <= julianday(started_at)

UNION ALL
SELECT 'study on inactive scanner', COUNT(*), 'medium', 3
FROM studies s
LEFT JOIN scanners sc ON sc.scanner_id = s.scanner_id
WHERE sc.scanner_id IS NULL OR sc.status = 'RETIRED'

ORDER BY severity_rank, test;`,
      },
    },
    {
      id: 'l4',
      title: 'Orchestration, Backfills and Change Detection',
      minutes: 35,
      body: `
<p>SQL does not schedule itself. A pipeline needs something to decide what runs, in what order, and what to do when a step fails. The concepts are few, and each has a SQL-visible consequence.</p>
<h3>Dependencies and the DAG</h3>
<p>A directed acyclic graph expresses order: staging series depends on staging studies, the fact depends on both dimensions, and the summary depends on the fact. The graph is acyclic because a cycle would mean a job that can never start. In practice the dependency is enforced by the orchestrator, but it should also be visible in the pipeline's table names and in a run log, so an operator can see that the summary failed because the fact never completed.</p>
<h3>Run logging</h3>
<pre><code class="language-sql">CREATE TABLE IF NOT EXISTS etl_run_log (
  run_id          INTEGER PRIMARY KEY,
  pipeline        TEXT NOT NULL,
  window_start    TEXT,
  window_end      TEXT,
  idempotency_key TEXT UNIQUE,
  started_at      TEXT,
  finished_at     TEXT,
  status          TEXT,
  rows_written    INTEGER
);</code></pre>
<p>The unique idempotency key is the scheduler's guarantee that a retry registers as the same run rather than a new one. Compose it from the pipeline name and the window, for example <code>fact_study:2025-12-01:2025-12-31</code>. Where the orchestrator supports it, the key also prevents two workers from processing the same window concurrently.</p>
<h3>Backfills</h3>
<p>A backfill reruns history: a bug fixed in the transform, a month loaded with the wrong business rule, a new column that must be populated everywhere. The driver is a generated date spine joined to the windows you need:</p>
<pre><code class="language-sql">WITH RECURSIVE days(day) AS (
  SELECT '2025-10-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM days WHERE day &lt; '2025-12-31'
)
SELECT day,
       day || ' 00:00:00'                  AS window_start,
       date(day, '+1 day') || ' 00:00:00'  AS window_end,
       'fact_study:' || day                AS idempotency_key
FROM days
ORDER BY day;</code></pre>
<p>Each row is one unit of work. Feeding those keys to the same partition-reload block from lesson two means the backfill is naturally safe to interrupt and restart, and progress is observable by counting distinct idempotency keys in the run log. Backfilling a hundred days sequentially may be slow; run independent windows in parallel, but only after confirming the transform has no cross-window dependency such as a running total.</p>
<h3>Change detection</h3>
<p>Comparing every column of every row against last night's snapshot is expensive. A fingerprint collapses the comparison into one value per row:</p>
<pre><code class="language-sql">SELECT s.study_id,
       s.accession || '|' ||
       COALESCE(s.ended_at, '') || '|' ||
       COALESCE(s.status, '')   AS row_fingerprint
FROM studies s;</code></pre>
<p>Store the fingerprint alongside the row in the mart. The next load joins on the key and inserts only where the fingerprint differs or the row is new. Use a delimiter that cannot appear in the data, and normalise nulls explicitly, because a concatenation with a null returns null and every such row would look unchanged. Where the platform provides a hash function, hash the canonical string; SQLite does not ship one, so the concatenated value is the pragmatic choice, and it is still far cheaper than comparing thirty columns in a join predicate.</p>
<h3>Restatements and slowly changing facts</h3>
<p>Sometimes the past genuinely changes: a report is amended, a study's end time is corrected, a cancelled order is reopened. A restatement writes new history rather than silently overwriting it, usually by keeping a version column or an append-only change log, so a report printed last month can be reproduced. The rule of thumb is that facts are append-only and corrections arrive as a new version with a reason; dimensions are versioned only where the change has analytical meaning, as module nine described.</p>
<div class="note">Write the failure policy before the first incident. Which tests block the load, which only warn, and who is paged? A pipeline that stops on every warning is abandoned within a month; one that stops on nothing is trusted until the day it quietly loads zeros.</div>
`,
      exercise: {
        prompt: 'Generate a backfill driver for the fourth quarter of 2025: one row per day with the window start, window end, idempotency key and the expected number of completed studies in that window. Order by day.',
        hint: 'Build the day spine with a recursive CTE, then left join a daily count of completed studies so days with no activity still appear.',
        solution: `WITH RECURSIVE days(day) AS (
  SELECT '2025-10-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM days WHERE day < '2025-12-31'
),
daily AS (
  SELECT date(started_at) AS day, COUNT(*) AS studies
  FROM studies
  WHERE status = 'COMPLETED'
  GROUP BY date(started_at)
)
SELECT d.day,
       d.day || ' 00:00:00'                 AS window_start,
       date(d.day, '+1 day') || ' 00:00:00' AS window_end,
       'fact_study:' || d.day               AS idempotency_key,
       COALESCE(x.studies, 0)               AS expected_studies
FROM days d
LEFT JOIN daily x ON x.day = d.day
ORDER BY d.day;`,
      },
    },
  ],
  quiz: [
    {
      q: 'What does it mean for a load to be idempotent?',
      options: [
        'It runs faster on the second execution',
        'It never fails',
        'It only inserts rows that do not already exist',
        'It produces the same final state whether it runs once or several times',
      ],
      answer: 3,
      why: 'Idempotency is about the resulting state, not the mechanism. Upserts and partition reloads both achieve it; a plain append does not.',
    },
    {
      q: 'Why is WHERE 1 = 1 often written before ON CONFLICT in an INSERT ... SELECT?',
      options: [
        'It improves the query plan',
        'It disambiguates the parser, which could otherwise read ON as part of a join in the SELECT',
        'It is required by the SQL standard',
        'It prevents duplicate rows',
      ],
      answer: 1,
      why: 'SQLite documents this ambiguity for INSERT ... SELECT ... ON CONFLICT. A WHERE clause makes the boundary between the SELECT and the conflict clause unambiguous.',
    },
    {
      q: 'A watermark is advanced before the fact write commits and the job then fails. What is the consequence?',
      options: [
        'A permanent gap appears because the next run starts after the missing data',
        'The next run reloads the same window and corrects itself',
        'The transaction rolls back automatically',
        'Nothing, because the watermark is only advisory',
      ],
      answer: 0,
      why: 'The watermark must move only after a successful commit. Advancing early creates a hole that no retry will revisit, and the job still reports success.',
    },
    {
      q: 'Which query shape is the right way to express a data quality test?',
      options: [
        'A query that returns a boolean true when data is good',
        'A query that returns the violating rows, so zero rows means the expectation holds',
        'A stored procedure that raises an error',
        'A count of all rows in the table',
      ],
      answer: 1,
      why: 'Row-returning tests are composable, inspectable and easy to log. An empty result is the pass condition, and the returned rows tell you what broke.',
    },
    {
      q: 'Why is COUNT(DISTINCT ...) necessary in the RIS versus PACS reconciliation query?',
      options: [
        'Because SQLite cannot count text columns',
        'Because left joins remove duplicates automatically',
        'Because the joins fan out one order into several study and report rows, which would inflate plain counts',
        'Because reports may have duplicate IDs',
      ],
      answer: 2,
      why: 'A one-to-many join multiplies the parent row. Distinct counts restore the entity-level count at each stage of the journey.',
    },
  ],
  lab: {
    title: 'Lab 10 — Run the Pipeline End to End',
    brief: 'Build a miniature pipeline over MOI: stg_study from the source with typing and audit columns, a dimension load into dim_scanner with an upsert, a November 2025 partition into fact_study, a watermark update, and a data quality report. Run the whole sequence twice and confirm the fact row count does not change. Then reconcile orders, studies and reports per day for November and list the days where the three systems disagree.',
    starter: `DROP TABLE IF EXISTS stg_study;
CREATE TABLE stg_study AS
SELECT TRIM(study_id)       AS study_id,
       TRIM(accession)      AS accession,
       TRIM(order_id)       AS order_id,
       TRIM(scanner_id)     AS scanner_id,
       TRIM(protocol_id)    AS protocol_id,
       datetime(started_at) AS started_at,
       datetime(ended_at)   AS ended_at,
       UPPER(TRIM(status))  AS status,
       datetime('now')      AS loaded_at,
       'studies_extract'    AS source_file
FROM studies;

CREATE TABLE IF NOT EXISTS etl_watermark (
  pipeline       TEXT PRIMARY KEY,
  last_loaded_at TEXT NOT NULL
);

-- Continue: build dim_scanner, fact_study, load November, run DQ checks,
-- then execute the partition reload a second time and compare row counts.`,
    checks: [
      'stg_study row count equals the studies source row count',
      'fact_study contains exactly one row per completed November study',
      'Running the partition reload twice leaves the row count unchanged',
      'The watermark row exists and its timestamp is after the loaded window',
      'The DQ report returns zero critical failures for the November slice',
      'The reconciliation query exposes at least one day where counts differ, and you can explain why',
    ],
  },
});
