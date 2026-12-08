window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm09',
  part: 'IV',
  number: 9,
  title: 'Dimensional Modelling for Analytics',
  tagline: 'Facts, dimensions, grain and history — designing tables that answer questions instead of recording transactions.',
  hours: 5,
  level: 'Advanced',
  outcomes: [
    'Distinguish transactional and analytical models and declare the grain of a fact table',
    'Build a star schema over MOI with surrogate keys using CREATE TABLE and INSERT INTO SELECT',
    'Implement Type 1 and Type 2 slowly changing dimensions and join them point in time',
    'Recognise grain traps, use bridge tables and conformed dimensions to prevent double counting',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Facts, Dimensions and the Grain Sentence',
      minutes: 30,
      body: `
<p>The MOI database you have been querying is an operational model. It was designed for correctness under concurrent writes: one row per order, one row per study, normalised so that a patient's weight is stored once and a scanner's model is not repeated in every study. Analytical work has the opposite pressure. It reads millions of rows, groups by attributes, and cares about speed and clarity rather than write efficiency. Dimensional modelling is the discipline that reorganises an operational schema into something a report can query without a seven-way join.</p>
<h3>Two kinds of table</h3>
<p>A <strong>fact table</strong> records a business event or a state at a point in time. It is tall and narrow in meaning: one row per event, foreign keys to the things involved, and numeric measures you can add up. A <strong>dimension table</strong> describes the things: scanner, protocol, patient, date. It is wide and descriptive, with one row per entity, and its columns are what you group by and filter on.</p>
<table>
<thead><tr><th>MOI table</th><th>Star role</th><th>Why</th></tr></thead>
<tbody>
<tr><td>studies</td><td>fact (transaction)</td><td>One row per acquisition event, measures include duration and series counts.</td></tr>
<tr><td>series</td><td>fact (line item)</td><td>One row per sequence run, measures are acquisition duration and images.</td></tr>
<tr><td>scanner_downtime</td><td>fact (accumulating snapshot)</td><td>An incident with a start and an end, updated as it progresses.</td></tr>
<tr><td>scanners</td><td>dimension</td><td>Vendor, field strength, software version, site.</td></tr>
<tr><td>protocols</td><td>dimension</td><td>Body region, contrast flag, scheduled slot length.</td></tr>
<tr><td>patients</td><td>dimension</td><td>Age band, sex, referring clinic.</td></tr>
<tr><td>orders</td><td>fact and degenerate dimension</td><td>Priority is a fact attribute; order_id is a degenerate key with no dimension of its own.</td></tr>
</tbody>
</table>
<h3>The grain sentence</h3>
<p>Before writing any DDL, write one sentence that begins: "One row of this table is ...". For the study fact the sentence is: one row is one completed or aborted acquisition session on one scanner, at one point in time, for one patient. That sentence decides which columns are measures, which are keys, and — crucially — which questions the table can and cannot answer. A study-grain fact cannot tell you how many DWI sequences were run; that question needs a series-grain fact or a bridge table.</p>
<p>Grain is not a description of the source. Two tables can hold the same data at different grains, and both are correct. What is never correct is a table with an ambiguous grain, where some rows represent studies and others represent series, because every aggregate over it silently mixes units.</p>
<h3>Star and snowflake</h3>
<p>A star schema keeps each dimension as a single flat table with the descriptive attributes denormalised into it. A snowflake normalises dimensions further — a separate site dimension hanging off the scanner dimension, for example. Snowflakes save storage and enforce consistency; stars are faster and simpler to query, and analytical engines handle the redundancy cheaply. For MOI we keep <code>dim_scanner</code> flat, carrying site name and region inside it, because a report that groups by region should not need two joins.</p>
<div class="note">Surrogate keys are warehouse-assigned integers that have no meaning in the operational system. <code>scanner_key = 7</code> means nothing clinically, which is the point: it is stable even if a source system reuses or recycles its own identifiers, and it is small enough for a fact table to carry millions of times.</div>
<div class="warn">Do not put measures in dimensions or descriptions in facts. If you find yourself storing a patient's weight in the fact table, ask whether weight at the time of the scan is a measurement — in which case it is a fact measure — or an attribute, in which case it belongs in a dimension with history. The answer is usually the former, and getting it wrong is the origin of most slowly changing dimension debates.</div>
`,
      exercise: {
        prompt: 'Write the grain sentence for a fact table at series level, list three measures it would carry, and state one question the study-level fact cannot answer but the series-level fact can.',
        hint: 'Start from "One row is one ...". Measures should be numeric and additive or semi-additive; the question should be about something that varies within a study.',
        solution: `-- Grain: one row is one acquired series (one sequence run) within one study,
-- on one scanner, at one point in time.
-- Measures: duration_sec, images, slices, is_repeated (as a count flag).
-- Question the study fact cannot answer: how many DWI series were re-run
-- for motion, and what share of total acquisition time went to repeats.
SELECT sequence_type,
       COUNT(*) AS series,
       SUM(is_repeated) AS repeats,
       ROUND(SUM(duration_sec) / 60.0, 1) AS minutes
FROM series
GROUP BY sequence_type
ORDER BY minutes DESC;`,
      },
    },
    {
      id: 'l2',
      title: 'Building the Star',
      minutes: 35,
      body: `
<p>A star schema is built with the same SQL you already know: <code>CREATE TABLE ... AS SELECT</code> for a first pass, or explicit DDL followed by <code>INSERT INTO ... SELECT</code> when you want declared keys and types. The second form is worth the extra typing because it documents the contract and lets you add constraints.</p>
<h3>The date dimension</h3>
<p>Dates deserve their own dimension even when the source has a timestamp. A date dimension makes it trivial to group by weekday, week number or fiscal period, and it guarantees that days with no activity still appear in a left join. Build it with a recursive CTE:</p>
<pre><code class="language-sql">CREATE TABLE dim_date AS
WITH RECURSIVE spine(day) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM spine WHERE day &lt; '2025-12-31'
)
SELECT CAST(strftime('%Y%m%d', day) AS INTEGER) AS date_key,
       day                                        AS date_day,
       CAST(strftime('%Y', day) AS INTEGER)       AS year_num,
       CAST(strftime('%m', day) AS INTEGER)       AS month_num,
       strftime('%Y-%m', day)                     AS month,
       CAST(strftime('%W', day) AS INTEGER)       AS week_num,
       CAST(strftime('%w', day) AS INTEGER)       AS weekday_num,
       CASE CAST(strftime('%w', day) AS INTEGER)
            WHEN 0 THEN 'Sunday'    WHEN 1 THEN 'Monday'
            WHEN 2 THEN 'Tuesday'   WHEN 3 THEN 'Wednesday'
            WHEN 4 THEN 'Thursday'  WHEN 5 THEN 'Friday'
            ELSE 'Saturday' END                    AS weekday_name,
       CASE WHEN CAST(strftime('%w', day) AS INTEGER) IN (0, 6)
            THEN 1 ELSE 0 END                      AS is_weekend
FROM spine;</code></pre>
<p>The integer key <code>20250314</code> is a smart key: readable, sortable, and joinable without a lookup. Surrogate keys are better when the dimension has no natural integer key or when history is versioned; date is the one dimension where a smart key is conventional and harmless.</p>
<h3>Dimension tables</h3>
<pre><code class="language-sql">CREATE TABLE dim_scanner (
  scanner_key      INTEGER PRIMARY KEY,
  scanner_id       TEXT NOT NULL UNIQUE,
  site_id          TEXT,
  site_name        TEXT,
  region           TEXT,
  vendor           TEXT,
  model            TEXT,
  field_strength_t REAL,
  software_version TEXT,
  status           TEXT
);

INSERT INTO dim_scanner
  (scanner_id, site_id, site_name, region, vendor, model,
   field_strength_t, software_version, status)
SELECT sc.scanner_id, sc.site_id, si.name, si.region, sc.vendor, sc.model,
       sc.field_strength_t, sc.software_version, sc.status
FROM scanners sc
JOIN sites si ON si.site_id = sc.site_id;

CREATE TABLE dim_protocol (
  protocol_key   INTEGER PRIMARY KEY,
  protocol_id    TEXT NOT NULL UNIQUE,
  name           TEXT,
  body_region    TEXT,
  contrast       INTEGER,
  target_minutes INTEGER
);

INSERT INTO dim_protocol (protocol_id, name, body_region, contrast, target_minutes)
SELECT protocol_id, name, body_region, contrast, target_minutes
FROM protocols;</code></pre>
<p>Note that the surrogate key is not supplied. SQLite assigns it because the column is <code>INTEGER PRIMARY KEY</code>, and the business key is preserved in <code>scanner_id</code> with a unique constraint so the load cannot create duplicates.</p>
<h3>The fact table</h3>
<p>The fact joins dimensions by key and carries measures. The important move here is pre-aggregating series to study grain before joining, because joining a study-grain row to several series rows multiplies the study measures:</p>
<pre><code class="language-sql">CREATE TABLE fact_study (
  study_key        TEXT PRIMARY KEY,
  accession        TEXT,
  study_date       TEXT,
  date_key         INTEGER,
  scanner_key      INTEGER,
  protocol_key     INTEGER,
  patient_key      TEXT,
  technologist_key TEXT,
  priority         TEXT,
  status           TEXT,
  study_minutes    REAL,
  series_count     INTEGER,
  repeated_series  INTEGER,
  image_count      INTEGER,
  contrast         INTEGER
);

INSERT INTO fact_study
SELECT s.study_id,
       s.accession,
       date(s.started_at),
       CAST(strftime('%Y%m%d', s.started_at) AS INTEGER),
       d.scanner_key,
       p.protocol_key,
       s.patient_id,
       s.technologist_id,
       o.priority,
       s.status,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440.0, 1),
       COALESCE(x.series_count, 0),
       COALESCE(x.repeated_series, 0),
       COALESCE(x.image_count, 0),
       p.contrast
FROM studies s
JOIN orders o            ON o.order_id    = s.order_id
LEFT JOIN dim_scanner d  ON d.scanner_id  = s.scanner_id
LEFT JOIN dim_protocol p ON p.protocol_id = s.protocol_id
LEFT JOIN (
  SELECT study_id,
         COUNT(*)          AS series_count,
         SUM(is_repeated)  AS repeated_series,
         SUM(images)       AS image_count
  FROM series
  GROUP BY study_id
) x ON x.study_id = s.study_id;</code></pre>
<p>The derived table <code>x</code> has exactly one row per study, so the fact grain survives the join. Left joins are used for dimensions because a missing scanner or protocol should not silently delete a study from the fact table; the cost is that unmatched keys become null, which downstream queries must handle with <code>COALESCE</code> or an explicit unknown row in the dimension.</p>
<div class="note">Build dimensions before facts. A fact that references a key the dimension does not yet contain is an orphan, and the integrity check you write in module 10 will find it. Loading order is part of the pipeline contract, not an implementation detail.</div>
`,
      exercise: {
        prompt: 'Build a series-grain fact table named fact_series with the series key, study key, scanner key, protocol key, study date key, sequence type, plane, duration in minutes and the repeat flag, then query the five sequence types with the longest total acquisition time.',
        hint: 'Join series to studies, and to dim_scanner and dim_protocol for the surrogate keys. Use CREATE TABLE ... AS SELECT for a first build, and divide duration_sec by 60.0.',
        solution: `-- Prerequisite: dimensions with surrogate keys (lesson 2)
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

DROP TABLE IF EXISTS fact_series;
CREATE TABLE fact_series AS
SELECT se.series_id          AS series_key,
       s.study_id            AS study_key,
       d.scanner_key,
       p.protocol_key,
       CAST(strftime('%Y%m%d', s.started_at) AS INTEGER) AS date_key,
       se.sequence_type,
       se.plane,
       ROUND(se.duration_sec / 60.0, 2) AS duration_min,
       se.is_repeated
FROM series se
JOIN studies s           ON s.study_id    = se.study_id
LEFT JOIN dim_scanner d  ON d.scanner_id  = s.scanner_id
LEFT JOIN dim_protocol p ON p.protocol_id = s.protocol_id;

SELECT sequence_type,
       COUNT(*) AS series,
       ROUND(SUM(duration_min), 1) AS total_minutes
FROM fact_series
GROUP BY sequence_type
ORDER BY total_minutes DESC
LIMIT 5;`,
      },
    },
    {
      id: 'l3',
      title: 'Slowly Changing Dimensions',
      minutes: 35,
      body: `
<p>Attributes change. A scanner is upgraded from one software release to another; a patient's weight changes between visits; a protocol is renamed. If the dimension table is overwritten in place, every historical fact silently acquires today's attribute values and last quarter's report restates itself. Slowly changing dimensions are the discipline of deciding, attribute by attribute, whether history matters.</p>
<h3>Type 1: overwrite</h3>
<p>Type 1 keeps no history. The row is updated and the old value is gone. It is correct for fixing errors — a misspelled clinic name, a transposed digit in a model number — and wrong for anything you might later want to compare across time.</p>
<pre><code class="language-sql">UPDATE dim_scanner
SET software_version = 'XA32'
WHERE scanner_id = 'MR01';</code></pre>
<h3>Type 2: version rows</h3>
<p>Type 2 keeps every version of the row with a validity interval and a current flag. Facts join to the version that was true when the event happened, so history stays intact and you can compare performance before and after an upgrade.</p>
<pre><code class="language-sql">CREATE TABLE dim_scanner_scd2 (
  scanner_sk       INTEGER PRIMARY KEY,
  scanner_id       TEXT NOT NULL,
  software_version TEXT,
  valid_from       TEXT NOT NULL,
  valid_to         TEXT,
  is_current       INTEGER NOT NULL DEFAULT 1
);

INSERT INTO dim_scanner_scd2 (scanner_id, software_version, valid_from, valid_to, is_current)
SELECT scanner_id, software_version, install_date, NULL, 1
FROM scanners;

CREATE UNIQUE INDEX ux_scanner_current
  ON dim_scanner_scd2 (scanner_id)
  WHERE is_current = 1;

-- An upgrade closes the open version and opens a new one.
UPDATE dim_scanner_scd2
SET valid_to = '2025-07-01', is_current = 0
WHERE scanner_id = 'MR01' AND is_current = 1;

INSERT INTO dim_scanner_scd2 (scanner_id, software_version, valid_from, valid_to, is_current)
VALUES ('MR01', 'XA32', '2025-07-01', NULL, 1);</code></pre>
<p>The partial unique index is the constraint that makes the pattern safe: at most one current row per scanner, enforced by the database rather than by the loader's good intentions. <code>valid_to</code> is null for the open interval rather than a far-future sentinel, which makes "is this row current" a simple predicate.</p>
<h3>Joining point in time</h3>
<pre><code class="language-sql">SELECT d.software_version,
       COUNT(*) AS studies
FROM studies s
JOIN dim_scanner_scd2 d
  ON d.scanner_id = s.scanner_id
 AND date(s.started_at) &gt;= d.valid_from
 AND (d.valid_to IS NULL OR date(s.started_at) &lt; d.valid_to)
GROUP BY d.software_version
ORDER BY studies DESC;</code></pre>
<p>The join is on the business key plus a date range, not on the surrogate key, because the fact does not know which version was current when it was loaded. That is the cost of Type 2: every fact query carries a range predicate. The alternative is to resolve the version at load time and stamp the surrogate key into the fact, which makes reporting cheap and history immutable — the right choice when the fact table is rebuilt from an append-only event log.</p>
<h3>What not to version</h3>
<p>Patient weight illustrates the boundary. Weight measured at the time of the scan is a measurement, so it belongs in the fact table or in a dedicated measurement table, not as a Type 2 dimension attribute. Versioning it would create a new patient row for every kilogram and force every fact to choose a version of a person, which is not what "patient" means. Reserve Type 2 for attributes whose change has analytical meaning to the entity itself: contract terms, address region, care pathway, software platform.</p>
<div class="warn">Type 2 dimensions grow. A weekly-changing attribute on a million-row dimension becomes an expensive join. Decide the change frequency and the history horizon before you commit: monthly snapshots of a small dimension are cheap, per-event versioning of a large one is not.</div>
`,
      exercise: {
        prompt: 'Create a Type 2 scanner dimension with an initial row per scanner, then simulate an upgrade for MR01 on 2025-07-01 to version XA32. Finally, count MR01 studies performed before and after that date and show which software version each group joined to.',
        hint: 'Close the open row with valid_to and is_current = 0, insert the new version, then join studies to the dimension on the business key and a date range.',
        solution: `DROP TABLE IF EXISTS dim_scanner_scd2;
CREATE TABLE dim_scanner_scd2 (
  scanner_sk       INTEGER PRIMARY KEY,
  scanner_id       TEXT NOT NULL,
  software_version TEXT,
  valid_from       TEXT NOT NULL,
  valid_to         TEXT,
  is_current       INTEGER NOT NULL DEFAULT 1
);

INSERT INTO dim_scanner_scd2 (scanner_id, software_version, valid_from, is_current)
SELECT scanner_id, software_version, install_date, 1 FROM scanners;

UPDATE dim_scanner_scd2
SET valid_to = '2025-07-01', is_current = 0
WHERE scanner_id = 'MR01' AND is_current = 1;

INSERT INTO dim_scanner_scd2 (scanner_id, software_version, valid_from, is_current)
VALUES ('MR01', 'XA32', '2025-07-01', 1);

SELECT d.software_version,
       CASE WHEN date(s.started_at) < '2025-07-01' THEN 'before' ELSE 'after' END AS period,
       COUNT(*) AS studies
FROM studies s
JOIN dim_scanner_scd2 d
  ON d.scanner_id = s.scanner_id
 AND date(s.started_at) >= d.valid_from
 AND (d.valid_to IS NULL OR date(s.started_at) < d.valid_to)
WHERE s.scanner_id = 'MR01'
GROUP BY d.software_version, period
ORDER BY period;`,
      },
    },
    {
      id: 'l4',
      title: 'Grain Traps, Bridge Tables and Conformed Dimensions',
      minutes: 35,
      body: `
<p>Most wrong numbers in an analytics warehouse are not caused by bad SQL syntax. They are caused by a join that changed the grain of the data and a <code>SUM</code> that then added the same value several times. This lesson is about seeing that failure before it reaches a report.</p>
<h3>The fan-out trap</h3>
<p>Suppose a scanner's busy minutes are stored at study grain and you want to know how many series each scanner ran alongside those minutes.</p>
<pre><code class="language-sql">-- Wrong: joining a study-grain measure to series rows multiplies the measure
SELECT f.scanner_key,
       COUNT(DISTINCT f.study_key) AS studies,
       ROUND(SUM(f.study_minutes), 1) AS busy_minutes,
       COUNT(*) AS series_rows
FROM fact_study f
JOIN series se ON se.study_id = f.study_key
GROUP BY f.scanner_key;</code></pre>
<p>Each study row is repeated once per series, so <code>SUM(f.study_minutes)</code> counts a thirty-minute study with five series as one hundred and fifty minutes. The <code>COUNT(DISTINCT ...)</code> is correct, which makes the error harder to spot: one column is right and the other is inflated. The fix is to never mix grains in one <code>GROUP BY</code>; aggregate each fact to the common grain first, then join:</p>
<pre><code class="language-sql">WITH study_side AS (
  SELECT scanner_key,
         COUNT(*)             AS studies,
         SUM(study_minutes)   AS busy_minutes
  FROM fact_study
  GROUP BY scanner_key
),
series_side AS (
  SELECT f.scanner_key,
         COUNT(*) AS series_rows
  FROM fact_series f
  GROUP BY f.scanner_key
)
SELECT s.scanner_key, s.studies, ROUND(s.busy_minutes, 1) AS busy_minutes,
       COALESCE(x.series_rows, 0) AS series_rows
FROM study_side s
LEFT JOIN series_side x ON x.scanner_key = s.scanner_key
ORDER BY s.scanner_key;</code></pre>
<p>Both sides are aggregated to scanner grain before the join, so each measure is counted once. As a rule: if a measure appears in a <code>SUM</code>, every other table joined into that query must have at most one matching row, or must itself be aggregated to the same grain.</p>
<h3>Bridge tables for multi-valued attributes</h3>
<p>Some questions involve many-to-many relationships: which studies contained a DWI sequence, and how many distinct sequence types did a study use? Joining studies to series and counting rows answers a different question — series, not studies — and a study with two DWI runs would be counted twice.</p>
<pre><code class="language-sql">CREATE TABLE bridge_study_sequence (
  study_key     TEXT NOT NULL,
  sequence_type TEXT NOT NULL,
  PRIMARY KEY (study_key, sequence_type)
);

INSERT OR IGNORE INTO bridge_study_sequence (study_key, sequence_type)
SELECT study_id, sequence_type FROM series;

SELECT COUNT(*) AS studies_with_dwi
FROM bridge_study_sequence
WHERE sequence_type = 'DWI';</code></pre>
<p>The composite primary key enforces one row per study and sequence type, which is exactly the grain the question needs. <code>INSERT OR IGNORE</code> makes the load idempotent. With the bridge in place, "share of studies containing DWI" has an unambiguous denominator: rows in <code>fact_study</code>.</p>
<h3>Conformed and role-playing dimensions</h3>
<p>A conformed dimension is shared, with identical keys and meanings, across facts that must be compared. <code>dim_date</code> joined to the study fact and to the order fact supports a report that compares the day an order was placed with the day the study was performed. The same physical dimension appears twice under different aliases — role-playing — and the aliases are what keep the query readable:</p>
<pre><code class="language-sql">SELECT od.month          AS ordered_month,
       sd.month          AS performed_month,
       COUNT(*)          AS studies
FROM fact_study f
JOIN studies s      ON s.study_id = f.study_key
JOIN orders o       ON o.order_id = s.order_id
JOIN dim_date od    ON od.date_key = CAST(strftime('%Y%m%d', o.ordered_at) AS INTEGER)
JOIN dim_date sd    ON sd.date_key = f.date_key
GROUP BY 1, 2
ORDER BY 1, 2
LIMIT 20;</code></pre>
<h3>Summary tables</h3>
<p>When a question is asked every morning, precompute it. A summary table is a fact at a coarser grain, rebuilt or incrementally refreshed by the pipeline:</p>
<pre><code class="language-sql">CREATE TABLE daily_scanner_summary AS
SELECT date_key,
       scanner_key,
       COUNT(*)              AS studies,
       SUM(study_minutes)    AS busy_minutes,
       SUM(repeated_series)  AS repeat_series
FROM fact_study
WHERE status = 'COMPLETED'
GROUP BY date_key, scanner_key;</code></pre>
<p>Summary tables are not a substitute for a fact table; they are a cache with a declared grain. Document the grain and the filter in the table comment, because the first person who sums <code>busy_minutes</code> across a join to another table will reproduce the fan-out trap in a table that looked safe.</p>
`,
      exercise: {
        prompt: 'Without double counting, return per scanner: completed studies, total study minutes, average series per study, and the share of studies that included a DWI sequence. Use the fact tables and the bridge table.',
        hint: 'Aggregate studies at study grain, count DWI studies through the bridge, and join the two scanner-level results. Do not sum study measures after joining series rows.',
        solution: `-- Prerequisite: dimensions, study fact and bridge (lesson 2 and above)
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

DROP TABLE IF EXISTS bridge_study_sequence;
CREATE TABLE bridge_study_sequence (
  study_key     TEXT NOT NULL,
  sequence_type TEXT NOT NULL,
  PRIMARY KEY (study_key, sequence_type)
);
INSERT OR IGNORE INTO bridge_study_sequence (study_key, sequence_type)
SELECT study_id, sequence_type FROM series;

WITH study_side AS (
  SELECT scanner_key,
         COUNT(*)           AS studies,
         SUM(study_minutes) AS busy_minutes,
         SUM(series_count)  AS series_total
  FROM fact_study
  WHERE status = 'COMPLETED'
  GROUP BY scanner_key
),
dwi AS (
  SELECT f.scanner_key,
         COUNT(*) AS dwi_studies
  FROM fact_study f
  JOIN bridge_study_sequence b ON b.study_key = f.study_key
  WHERE b.sequence_type = 'DWI'
    AND f.status = 'COMPLETED'
  GROUP BY f.scanner_key
)
SELECT s.scanner_key,
       s.studies,
       ROUND(s.busy_minutes, 1) AS study_minutes,
       ROUND(1.0 * s.series_total / s.studies, 2) AS series_per_study,
       ROUND(100.0 * COALESCE(d.dwi_studies, 0) / s.studies, 1) AS dwi_share_pct
FROM study_side s
LEFT JOIN dwi d ON d.scanner_key = s.scanner_key
ORDER BY s.scanner_key;`,
      },
    },
  ],
  quiz: [
    {
      q: 'What is the grain of a fact table?',
      options: [
        'The number of rows it contains',
        'The exact business meaning of one row, stated before the table is designed',
        'The primary key data type',
        'The largest dimension it joins to',
      ],
      answer: 1,
      why: 'Grain is a definition of one row. Every measure and key decision follows from it, and an ambiguous grain makes every aggregate untrustworthy.',
    },
    {
      q: 'Which situation calls for a Type 2 slowly changing dimension?',
      options: [
        'A clinic name was misspelled and needs correcting everywhere',
        'A scanner was upgraded to new software and you need to compare throughput before and after',
        'A patient changed address and you only care about the current one',
        'A nullable column needs a default value',
      ],
      answer: 1,
      why: 'Type 2 preserves history so facts keep the attribute value that was true when they occurred. Misspellings and other pure corrections are Type 1 overwrites.',
    },
    {
      q: 'A study-grain fact is joined to several series rows, then SUM(study_minutes) is computed. What happens?',
      options: [
        'The sum is correct because SQLite deduplicates the rows',
        'The sum is correct only if COUNT(DISTINCT study_key) is also selected',
        'The sum becomes null',
        'The sum is inflated by the number of matching series rows per study',
      ],
      answer: 3,
      why: 'The join fans out the fact row, so the measure is repeated for each match. Aggregate each fact to a common grain before joining.',
    },
    {
      q: 'Why does a bridge table use a composite primary key on (study_key, sequence_type)?',
      options: [
        'To enforce exactly one row per combination, which is the grain the question needs and makes reloads idempotent',
        'Because SQLite cannot index text columns',
        'To store the sequence duration',
        'To avoid joining the study fact',
      ],
      answer: 0,
      why: 'The key encodes the many-to-many grain: a study may have many sequence types, each at most once. Uniqueness prevents duplicate counting on reload.',
    },
    {
      q: 'What makes a dimension "conformed"?',
      options: [
        'It has been normalised into a snowflake',
        'It contains no nulls',
        'It uses identical keys and meanings wherever it is joined, so facts can be compared across processes',
        'It is rebuilt every night',
      ],
      answer: 2,
      why: 'Conformed dimensions are the shared vocabulary of a warehouse. Without them, "month" or "patient" means something different in each mart and comparisons are invalid.',
    },
  ],
  lab: {
    title: 'Lab 9 — Build the MOI Star',
    brief: 'Create dim_date over fiscal year 2025, dim_scanner with site attributes flattened in, dim_protocol, and fact_study at study grain with pre-aggregated series measures. Then answer three questions from the star only: monthly study volume by field strength, average study minutes by body region, and the share of studies with contrast by site. Validate that fact_study has exactly one row per study and that no measure was multiplied by the series join.',
    starter: `-- Step 1: date spine
DROP TABLE IF EXISTS dim_date;
CREATE TABLE dim_date AS
WITH RECURSIVE spine(day) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(day, '+1 day') FROM spine WHERE day < '2025-12-31'
)
SELECT CAST(strftime('%Y%m%d', day) AS INTEGER) AS date_key,
       day AS date_day,
       strftime('%Y-%m', day) AS month,
       CAST(strftime('%w', day) AS INTEGER) AS weekday_num,
       CASE WHEN CAST(strftime('%w', day) AS INTEGER) IN (0, 6) THEN 1 ELSE 0 END AS is_weekend
FROM spine;

-- Step 2: dimensions and fact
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

-- Step 3: validation — one fact row per study, measures not inflated
SELECT (SELECT COUNT(*) FROM fact_study) AS fact_rows,
       (SELECT COUNT(*) FROM studies)    AS source_rows;

-- Step 4: the three star queries
SELECT sc.field_strength_t,
       d.month,
       COUNT(*) AS studies
FROM fact_study f
JOIN dim_date d     ON d.date_key    = f.date_key
JOIN dim_scanner sc ON sc.scanner_key = f.scanner_key
WHERE f.status = 'COMPLETED'
GROUP BY sc.field_strength_t, d.month
ORDER BY d.month, sc.field_strength_t;

SELECT p.body_region,
       ROUND(AVG(f.study_minutes), 1) AS avg_minutes,
       COUNT(*) AS studies
FROM fact_study f
JOIN dim_protocol p ON p.protocol_key = f.protocol_key
WHERE f.status = 'COMPLETED'
GROUP BY p.body_region
ORDER BY avg_minutes DESC;

SELECT sc.region,
       COUNT(*) AS studies,
       ROUND(100.0 * SUM(f.contrast) / COUNT(*), 1) AS contrast_share_pct
FROM fact_study f
JOIN dim_scanner sc ON sc.scanner_key = f.scanner_key
WHERE f.status = 'COMPLETED'
GROUP BY sc.region;`,
    checks: [
      'dim_date contains one row per calendar day of 2025 with no gaps',
      'dim_scanner has one row per scanner and carries site name and region',
      'fact_study row count equals the studies row count exactly',
      'The series measures (series_count, image_count) are not inflated by the join',
      'All three star queries return one row per expected group with no null keys',
    ],
  },
});
