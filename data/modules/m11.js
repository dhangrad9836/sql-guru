window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm11',
  part: 'IV',
  number: 11,
  title: 'Performance, Operations and Governance',
  tagline: 'Make the query fast, the load safe and the metric defensible.',
  hours: 5,
  level: 'Advanced',
  outcomes: [
    'Read an EXPLAIN QUERY PLAN and explain which loop drives a join.',
    'Design indexes that match real predicates and recognise non-sargable expressions.',
    'Run loads and migrations inside transactions that can be rolled back safely.',
    'Apply PHI minimisation, least privilege and audit practice to an analytics database.',
    'Write a metric contract that fixes one definition of a KPI for the whole department.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'How SQLite Executes a Query',
      minutes: 30,
      body: `<p>When you send SQL to SQLite it does four things: it parses the statement, the query planner chooses an access path and a join order, the code generator emits bytecode for the virtual machine (VDBE), and the VM steps through that bytecode returning rows. Only the second step is your responsibility as a data engineer, and it is the one you can inspect.</p>
<p><code>EXPLAIN QUERY PLAN</code> returns one row per nested loop in the plan. Three details matter:</p>
<ul>
<li><strong>SCAN</strong> means read the whole table (or whole index). At small scale that is fine; at a million studies it is not.</li>
<li><strong>SEARCH</strong> means a B-tree lookup using an index with a stated key range. This is what you want on large tables.</li>
<li><strong>USE TEMP B-TREE FOR ORDER BY</strong> means the engine had to materialise and sort rows because no index supplied the requested order.</li>
</ul>
<pre><code class="language-sql">EXPLAIN QUERY PLAN
SELECT s.scanner_id, COUNT(*) AS studies
FROM studies AS s
WHERE s.started_at >= '2025-03-01'
  AND s.started_at &lt;  '2025-04-01'
GROUP BY s.scanner_id;</code></pre>
<p>The plan should show a SEARCH on <code>idx_studies_started</code> with the range encoded in the detail column, then a temporary B-tree for the grouping. If it shows a full SCAN, compare against the same query with the filter removed: identical plans mean the predicate is being ignored for index selection, usually because it is not sargable (next lesson).</p>
<p>Joins are nested loops from the outside in. The first table mentioned in the plan is not necessarily the one you wrote first; the planner reorders inner joins by estimated cost. Read the plan bottom-up as indentation increases: the innermost loop executes once per row of its parent loop, so a wrong driving table multiplies work. This plan filters series by sequence type before joining studies, which is the right order at scale:</p>
<pre><code class="language-sql">EXPLAIN QUERY PLAN
SELECT st.study_id, se.sequence_type
FROM series AS se
JOIN studies AS st ON st.study_id = se.study_id
WHERE se.sequence_type = 'DWI'
  AND st.started_at >= '2025-06-01';</code></pre>
<p>SQLite is cost-based but it only knows the statistics you give it. <code>ANALYZE</code> samples indexes and writes <code>sqlite_stat1</code>, after which the planner can tell a 4-row scanner table from a 3,000-row studies table and stop driving joins from the wrong side. Run <code>ANALYZE</code> after a bulk load, not before it. In the browser lab the dataset is small enough that nearly everything scans; the discipline of reading plans is what transfers to the production warehouse.</p>
<p>Two cautions. First, a plan is an explanation, not a benchmark: measure elapsed time and rows returned before changing anything. Second, the cheapest plan for a single query can be a bad plan for the workload; a scan of a 40-row protocol table is cheaper than an index lookup, and the planner is right to say so.</p>
<p>As a data engineer you will also meet plan output from PostgreSQL or BigQuery. The vocabulary changes (Seq Scan, Hash Join, shuffle, broadcast) but the questions do not: which side drives, how many rows per loop, is the filter pushed down, is there a sort or exchange I did not ask for.</p>`,
      exercise: {
        prompt: 'Write an EXPLAIN QUERY PLAN for a query listing DWI series acquired on MR03 in Q3 2025, joined to studies. Identify whether the plan uses an index for the scanner filter and whether a temporary B-tree is needed for ordering by started_at.',
        hint: 'Put the selective predicates on studies, join series after, and add ORDER BY st.started_at. Look for SEARCH versus SCAN in the detail column and for USE TEMP B-TREE.',
        solution: `EXPLAIN QUERY PLAN
SELECT st.study_id, st.started_at, se.sequence_type
FROM studies AS st
JOIN series AS se ON se.study_id = st.study_id
WHERE st.scanner_id = 'MR03'
  AND st.started_at >= '2025-07-01'
  AND st.started_at <  '2025-10-01'
  AND se.sequence_type = 'DWI'
ORDER BY st.started_at;`
      }
    },
    {
      id: 'l2',
      title: 'Indexes, Sargability and the Cost of a Convenient Expression',
      minutes: 35,
      body: `<p>An index is a sorted B-tree of key values with row pointers. That one sentence explains almost every rule that follows. Because the tree is sorted, it can answer equality, range and prefix questions, and it can supply an ORDER BY for free when the leading columns match.</p>
<p>A composite index <code>(scanner_id, started_at)</code> is usable when the query filters on <code>scanner_id</code> alone, or on <code>scanner_id</code> and a range of <code>started_at</code>, but not for a query that filters only on <code>started_at</code>. Leftmost prefix first. If the index also contains every column the query needs, SQLite reports <strong>COVERING INDEX</strong> and never touches the table at all: fewer random reads, faster dashboards.</p>
<p><strong>Sargability</strong> is whether the engine can turn your expression into a key range. Wrapping a column in a function destroys that ability. The month report every analyst writes first is the classic offender:</p>
<pre><code class="language-sql">-- Not sargable: the index on started_at cannot be used
SELECT COUNT(*) FROM studies
WHERE strftime('%Y-%m', started_at) = '2025-03';

-- Sargable: a half-open range on the raw column
SELECT COUNT(*) FROM studies
WHERE started_at >= '2025-03-01'
  AND started_at &lt;  '2025-04-01';</code></pre>
<p>The rule generalises: do arithmetic and casting on constants, not on columns. <code>CAST(weight_kg AS INTEGER) = 80</code> is a scan; <code>weight_kg >= 80 AND weight_kg &lt; 81</code> is a range. <code>LIKE 'Brain%'</code> can use an index (prefix); <code>LIKE '%brain%'</code> cannot, by definition, because the tree is sorted from the left.</p>
<p>The second trap is the convenient expression that hides a filter: <code>WHERE status != 'ABORTED'</code> reads naturally but a negation across most of the table is often cheaper as a scan, especially when the value list is long. For genuinely sparse slices, a partial index is better than a general one:</p>
<pre><code class="language-sql">CREATE INDEX idx_studies_aborted
  ON studies(scanner_id, started_at)
  WHERE status = 'ABORTED';

CREATE INDEX idx_reports_tat
  ON reports(study_id, final_at)
  WHERE final_at IS NOT NULL;</code></pre>
<p>A covering index for the utilisation tile is a good worked example. The tile needs one month of completed studies per scanner; an index on <code>(scanner_id, started_at, status)</code> lets the engine walk each scanner's slice in order and evaluate status without a table lookup. Add <code>study_id</code> as a fourth column and the count itself is answered from the index.</p>
<p>Indexes are not free. Every insert, update and delete maintains each one. Bulk loads into a staging table are measurably faster if you drop the secondary indexes, load, and recreate them, and a table with nine indexes pays nine writes per row forever. The engineering judgement is: index the predicates your tiles and joins actually use, verify with EXPLAIN QUERY PLAN, and remove indexes no query names.</p>
<p>One more subtlety in SQLite: <code>INTEGER PRIMARY KEY</code> is an alias for the rowid, so it is the table itself, while <code>TEXT PRIMARY KEY</code> like our <code>study_id</code> creates a real index. Joining on <code>study_id</code> therefore searches an index rather than doing a rowid lookup, which is acceptable but worth knowing when you compare with a warehouse that uses surrogate integer keys.</p>`,
      exercise: {
        prompt: 'A daily operations query filters studies by scanner and a date range, selects study_id, started_at and status, and orders by started_at. Write the index you would add and a query that proves with EXPLAIN QUERY PLAN that it is used as a covering index.',
        hint: 'Column order in the index follows the equality predicate first, then the range. Include the selected columns so no table lookup is needed.',
        solution: `CREATE INDEX idx_studies_scanner_day
  ON studies(scanner_id, started_at, status);

EXPLAIN QUERY PLAN
SELECT study_id, started_at, status
FROM studies
WHERE scanner_id = 'MR01'
  AND started_at >= '2025-05-01'
  AND started_at <  '2025-06-01'
ORDER BY started_at;`
      }
    },
    {
      id: 'l3',
      title: 'Transactions, Locking and Safe Change',
      minutes: 35,
      body: `<p>A transaction is the difference between a load you can retry and a table you have to reconstruct. SQLite gives you ACID semantics on a single file: changes are atomic, the database stays consistent, isolation is serialisable for writers, and a committed transaction survives a crash. The practical consequences are simple and easy to get wrong.</p>
<p>Wrap multi-statement changes in <code>BEGIN</code> and <code>COMMIT</code>. If anything fails, <code>ROLLBACK</code>. A nightly load that inserts studies, then series, then reports must not leave series behind for studies that were never committed. Use <code>BEGIN IMMEDIATE</code> when you intend to write: it takes the write lock at the start and fails fast rather than upgrading mid-transaction and hitting a busy error.</p>
<pre><code class="language-sql">BEGIN IMMEDIATE;
DELETE FROM series
WHERE study_id IN (
  SELECT study_id FROM studies WHERE started_at &lt; '2025-01-01'
);
DELETE FROM studies WHERE started_at &lt; '2025-01-01';
COMMIT;</code></pre>
<p>For a full reload, never truncate the live table and insert into it. Load a staging table, validate it, then swap inside one transaction. The window in which the dashboard sees half a year of data is exactly the window in which someone screenshots it.</p>
<pre><code class="language-sql">CREATE TABLE studies_staging AS SELECT * FROM studies WHERE 0;

BEGIN IMMEDIATE;
DELETE FROM studies_staging;
INSERT INTO studies_staging
SELECT * FROM studies WHERE started_at >= '2025-01-01';
DELETE FROM studies WHERE started_at >= '2025-01-01';
INSERT INTO studies SELECT * FROM studies_staging;
COMMIT;

DROP TABLE studies_staging;</code></pre>
<p>In production the swap is usually <code>ALTER TABLE ... RENAME</code> of a freshly built table, which is cheaper than moving rows, and keeps the old table available for a rollback until you drop it next morning. Record every schema change in a migrations journal so a colleague can reconstruct the database without reading your chat history:</p>
<pre><code class="language-sql">CREATE TABLE schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL,
  description TEXT
);

INSERT INTO schema_migrations(version, applied_at, description)
VALUES ('2026-01-01-001', '2026-01-05 09:00:00',
        'Add partial index for aborted studies');</code></pre>
<p>Idempotency is the other half of safety. If the accession number is unique, a retried load can use <code>INSERT OR IGNORE</code> or <code>ON CONFLICT DO NOTHING</code> and converge instead of duplicating. If no natural key exists, add one: a load without a uniqueness constraint cannot be re-run safely, and every pipeline eventually gets re-run.</p>
<p>Concurrency in SQLite is a single writer. Enable WAL mode so readers keep working while a write transaction is open, keep write transactions short, and set a busy timeout so a writer waits rather than failing instantly. Do not hold a transaction open while calling an external API or while a human approves something; in a warehouse that pattern is how a lock queue builds and every dashboard times out. Readers do not block writers in WAL, but long-running readers prevent checkpointing, which is why you still keep reporting queries bounded by date filters.</p>`,
      exercise: {
        prompt: 'Write a safe, idempotent load of one study and its three series, using a transaction and ON CONFLICT so that re-running the script does not duplicate rows. Assume series_id and study_id are unique.',
        hint: 'Use INSERT INTO ... VALUES ... ON CONFLICT(study_id) DO NOTHING for the study and ON CONFLICT(series_id) DO NOTHING for each series. Put the whole unit inside BEGIN IMMEDIATE and COMMIT.',
        solution: `BEGIN IMMEDIATE;
INSERT INTO studies (study_id, accession, patient_id, scanner_id, protocol_id,
                     technologist_id, started_at, ended_at, status)
VALUES ('STU09999', 'ACC999999', 'PT0001', 'MR01', 'P01', 'T01',
        '2025-11-04 09:15:00', '2025-11-04 09:48:00', 'COMPLETED')
ON CONFLICT(study_id) DO NOTHING;

INSERT INTO series (series_id, study_id, sequence_type, plane, tr_ms, te_ms,
                    flip_angle_deg, slice_thickness_mm, slices, images,
                    duration_sec, is_repeated)
VALUES ('SER900001', 'STU09999', 'T1', 'SAGITTAL', 500, 9, 90, 4, 24, 24, 150, 0)
ON CONFLICT(series_id) DO NOTHING;
COMMIT;`
      }
    },
    {
      id: 'l4',
      title: 'Governance: PHI, Least Privilege, Audit and Metric Contracts',
      minutes: 35,
      body: `<p>An analytics database built from imaging operations contains protected health information. Under HIPAA the Safe Harbor route requires removing eighteen categories of identifier, including names, MRNs, full dates and any other unique identifying number. Under GDPR the same instinct is called data minimisation: if the dashboard does not need a date of birth, do not ship it.</p>
<p>De-identification is a design decision, not a <code>SELECT</code> you remember to write. Build a view that exposes only what analysis needs, and give analysts the view rather than the base table:</p>
<pre><code class="language-sql">CREATE VIEW v_patients_deidentified AS
SELECT patient_id,
       sex,
       CAST((julianday('2025-06-30') - julianday(birth_date)) / 365.25 AS INTEGER) AS age_at_2025_06_30,
       weight_kg,
       referring_clinic
FROM patients;

-- What an analyst sees and what they must never see
SELECT * FROM v_patients_deidentified LIMIT 5;
SELECT mrn, birth_date, weight_kg FROM patients LIMIT 5;  -- privileged only</code></pre>
<p>Hash the MRN if you need to link records across systems, with a secret salt held outside the database; a plain hash of a nine-digit MRN is trivially reversible by enumeration. Shift dates per patient by a consistent random offset rather than truncating them, because truncation destroys the intervals that turnaround and follow-up analysis depend on. Suppress any cell with a count below your disclosure threshold, typically eleven, rather than publishing a table from which a single patient can be inferred.</p>
<p>Least privilege means separate credentials for the loader, the dashboard and the analyst, and no <code>SELECT *</code> in a published tile: a wildcard view is a schema change away from exposing a new identifier column. Row-level restriction is expressed with views in SQLite, since there is no native row-level security:</p>
<pre><code class="language-sql">CREATE VIEW v_studies_site1 AS
SELECT st.*
FROM studies AS st
JOIN scanners AS sc ON sc.scanner_id = st.scanner_id
WHERE sc.site_id = 'S1';</code></pre>
<p>Audit logging covers writes reliably through triggers, because every change passes through them. Reads cannot be audited inside SQLite; record them at the application or proxy layer, and say so in your data governance note instead of implying coverage you do not have.</p>
<pre><code class="language-sql">CREATE TABLE audit_log (
  audit_id   INTEGER PRIMARY KEY,
  table_name TEXT,
  row_key    TEXT,
  action     TEXT,
  changed_at TEXT
);

CREATE TRIGGER trg_reports_audit AFTER UPDATE ON reports
BEGIN
  INSERT INTO audit_log(table_name, row_key, action, changed_at)
  VALUES ('reports', NEW.report_id, 'UPDATE', datetime('now'));
END;</code></pre>
<p>The final governance artefact is the one engineers skip and directors notice: a metric contract. Two teams will otherwise compute "utilisation" with different denominators and argue for a week. Store the definition beside the data, version it, and make the dashboard cite the version.</p>
<pre><code class="language-sql">CREATE TABLE metric_contract (
  metric_name TEXT PRIMARY KEY,
  definition  TEXT,
  numerator   TEXT,
  denominator TEXT,
  exclusions  TEXT,
  owner       TEXT,
  version     TEXT
);

INSERT INTO metric_contract VALUES (
  'scanner_utilisation_pct',
  'Share of scheduled operating minutes occupied by completed acquisitions',
  'Sum of (ended_at - started_at) for completed studies',
  'Weekday operating minutes (09:00-17:00) minus recorded downtime',
  'Aborted studies, acquisitions outside operating hours, QA and research scans',
  'MRI Operations Lead', '1.2'
);</code></pre>
<p>Retention and archival are part of the same contract. Studies older than the retention window move to an archive table, and the reporting layer unions the live and archive partitions behind one view so historical tiles keep working. Reconcile systems monthly: compare RIS order counts with PACS study counts and with report counts by month, and treat any gap as a defect to explain, not a rounding error.</p>`,
      exercise: {
        prompt: 'Write a de-identified view for a referral-mix dashboard that exposes patient age band, sex, clinic and a hashed MRN, and a reconciliation query comparing monthly study counts with report counts to find months where reports are missing.',
        hint: 'Build the age band with CASE over julianday difference. Hash with the built-in hex() if you cannot install a crypto extension, and say in a comment that production would use a salted hash. Reconcile with a LEFT JOIN from studies to reports grouped by month.',
        solution: `CREATE VIEW v_referral_mix AS
SELECT p.patient_id,
       CASE
         WHEN (julianday('2025-06-30') - julianday(p.birth_date)) / 365.25 < 40 THEN 'under 40'
         WHEN (julianday('2025-06-30') - julianday(p.birth_date)) / 365.25 < 65 THEN '40-64'
         ELSE '65 plus'
       END AS age_band,
       p.sex,
       p.referring_clinic,
       hex(p.mrn) AS mrn_token  -- use a salted hash in production
FROM patients AS p;

SELECT strftime('%Y-%m', st.started_at) AS month,
       COUNT(DISTINCT st.study_id) AS studies,
       COUNT(DISTINCT r.report_id) AS reports,
       COUNT(DISTINCT st.study_id) - COUNT(DISTINCT r.report_id) AS missing_reports
FROM studies AS st
LEFT JOIN reports AS r ON r.study_id = st.study_id
WHERE st.started_at >= '2025-01-01'
GROUP BY month
ORDER BY month;`
      }
    }
  ],
  quiz: [
    {
      q: 'Which EXPLAIN QUERY PLAN detail indicates that an index answered the whole query without reading the table?',
      options: ['USE TEMP B-TREE FOR ORDER BY', 'COVERING INDEX', 'SCAN TABLE studies', 'CORRELATED SCALAR SUBQUERY'],
      answer: 1,
      why: 'A covering index contains every column the query needs, so SQLite reads only the index.'
    },
    {
      q: 'Why does WHERE strftime(\'%Y-%m\', started_at) = \'2025-03\' prevent use of an index on started_at?',
      options: ['strftime is not allowed in WHERE clauses', 'The function is applied to the column, so no key range can be derived', 'It always returns NULL', 'It forces a covering index'],
      answer: 1,
      why: 'Sargability requires the bare indexed column to be compared with constants; wrapping it in a function removes the range.'
    },
    {
      q: 'What is the main reason to load into a staging table and swap inside a transaction?',
      options: ['It makes the CSV smaller', 'Readers never see a partially loaded table', 'It removes the need for indexes', 'It avoids the need for a unique key'],
      answer: 1,
      why: 'The swap is atomic, so dashboards see either the old or the new complete dataset.'
    },
    {
      q: 'Which technique preserves the clinical intervals that turnaround analysis needs while de-identifying dates?',
      options: ['Truncate all dates to the first of the month', 'Delete all dates', 'Apply a consistent per-patient date offset', 'Round timestamps to the nearest hour'],
      answer: 2,
      why: 'A per-patient offset keeps intervals intact while making the absolute date non-identifying.'
    },
    {
      q: 'What problem does a metric contract primarily solve?',
      options: ['Slow queries', 'Different teams computing the same KPI differently', 'Missing indexes', 'Disk space'],
      answer: 1,
      why: 'It records numerator, denominator, exclusions, owner and version so one KPI has one definition.'
    }
  ],
  lab: {
    title: 'The Plan Clinic and the Metric Contract',
    brief: 'Take three operations queries that a director would ask for. For each: capture EXPLAIN QUERY PLAN before any change, propose one index or rewrite, capture the plan after, and record the decision. Then write a metric contract row for "scanner utilisation" including the denominator and exclusions. Finish by writing a reconciliation query that compares monthly study counts to report counts and lists every month with a gap.',
    starter: `-- Query 1: monthly volume by scanner
EXPLAIN QUERY PLAN
SELECT scanner_id, strftime('%Y-%m', started_at) AS month, COUNT(*) AS n
FROM studies
WHERE status = 'COMPLETED'
GROUP BY scanner_id, month;

-- Query 2: DWI series for one scanner in a month
EXPLAIN QUERY PLAN
SELECT se.series_id
FROM series AS se
JOIN studies AS st ON st.study_id = se.study_id
WHERE st.scanner_id = 'MR01'
  AND st.started_at >= '2025-04-01'
  AND st.started_at <  '2025-05-01'
  AND se.sequence_type = 'DWI';`,
    checks: [
      'Each plan is recorded before and after, with one sentence explaining the change.',
      'At least one query is rewritten to be sargable rather than merely indexed.',
      'The metric contract names numerator, denominator, exclusions, owner and version.',
      'The reconciliation query returns months with a nonzero gap and explains why a gap can be legitimate.'
    ]
  }
});
