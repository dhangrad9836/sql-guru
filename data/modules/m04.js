window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm04', part: 'I', number: 4,
  title: 'Designing the Database: Normalisation, Keys and the ERD',
  tagline: 'Before you can ask good questions, the facts must be stored at the right grain with keys that cannot lie.',
  hours: 4, level: 'Foundation',
  outcomes: [
    'Identify the grain of a table and choose between natural and surrogate keys with stated trade-offs',
    'Apply 1NF, 2NF and 3NF to imaging data and explain why series rows live apart from study rows',
    'Read and produce an entity-relationship diagram with cardinality and optionality annotations',
    'Write DDL with primary, foreign and unique constraints, and detect orphaned or duplicated records with SQL',
  ],
  lessons: [
    {
      id: 'l1', title: 'Entities, Grain and the Keys That Identify Them', minutes: 32,
      body: `
<p>A database design begins with a sentence, not a diagram. "One row of this table represents one ..." finishes the sentence, and everything else follows: which columns belong, which keys are possible, and which questions the table can answer. That sentence describes the table's <em>grain</em>.</p>

<p>In the MOI database the grain statements are: one row of <code>studies</code> is one acquisition session on one scanner; one row of <code>series</code> is one sequence run within that session; one row of <code>orders</code> is one request from a referrer. Read those three sentences and you already know why a query that sums <code>series.duration_sec</code> and a query that sums study durations will disagree: they count at different grains.</p>

<h3>Natural keys</h3>
<p>A natural key is an attribute from the real world that uniquely identifies a row: an accession number, an MRN, an NHS or insurance identifier, a DICOM Study Instance UID. Natural keys are meaningful and traceable, which is exactly why clinical systems use them at their boundaries.</p>

<pre><code class="language-sql">SELECT accession, COUNT(*) AS rows
FROM studies
GROUP BY accession
HAVING COUNT(*) > 1;</code></pre>

<p>This query should return nothing, and in our schema it cannot return anything, because <code>accession</code> carries a UNIQUE constraint. That is the point: an accession number identifies one study in the RIS, and if the database ever allowed two, downstream reconciliation between RIS and PACS would break in a way that is very hard to unpick.</p>

<h3>Surrogate keys</h3>
<p>A surrogate key is a meaningless identifier minted by the database: an auto-increment integer, a UUID, or a short code like <code>STU01234</code>. It is stable, compact, and independent of business rules that may change. The trade-off is that it carries no information — you cannot look at <code>STU01234</code> and know which patient it belongs to, which is a feature when identifiers must not leak between environments.</p>

<pre><code class="language-sql">-- Reference copy of the live DDL: natural key at the boundary,
-- surrogate key inside the warehouse. IF NOT EXISTS makes it safe to re-run.
CREATE TABLE IF NOT EXISTS studies (
  study_id        TEXT PRIMARY KEY,          -- surrogate, warehouse-owned
  accession       TEXT UNIQUE,               -- natural, RIS-owned
  order_id        TEXT REFERENCES orders(order_id),
  patient_id      TEXT REFERENCES patients(patient_id),
  scanner_id      TEXT REFERENCES scanners(scanner_id),
  protocol_id     TEXT REFERENCES protocols(protocol_id),
  technologist_id TEXT REFERENCES technologists(technologist_id),
  started_at      TEXT,
  ended_at        TEXT,
  status          TEXT
);</code></pre>

<p>Carrying both is not redundancy for its own sake. The surrogate protects you when the source system reissues or corrects a natural key; the natural key preserves traceability back to the RIS when a clinician disputes a number. Warehouses that drop the natural key tend to spend their incident reviews guessing which row is which.</p>

<h3>Primary, foreign, unique, not null</h3>
<ul>
<li><strong>PRIMARY KEY</strong> — unique and non-NULL by definition, one per table, and the target of foreign keys.</li>
<li><strong>FOREIGN KEY</strong> — declares that a column's values must exist in another table's key. SQLite enforces this only when <code>PRAGMA foreign_keys = ON</code> is set for the connection, a detail that has embarrassed many teams.</li>
<li><strong>UNIQUE</strong> — allows many rows, forbids duplicate values, and in SQLite permits multiple NULLs.</li>
<li><strong>NOT NULL</strong> — the cheapest data-quality rule ever written, and the most frequently forgotten.</li>
</ul>

<pre><code class="language-sql">PRAGMA foreign_keys = ON;

-- Sketch: the coils reference table arrives in the exercise below.
CREATE TABLE IF NOT EXISTS coil_qa_sketch (
  qa_id        TEXT PRIMARY KEY,
  coil_id      TEXT NOT NULL REFERENCES coils(coil_id),
  scanner_id   TEXT NOT NULL REFERENCES scanners(scanner_id),
  event_date   TEXT NOT NULL,
  check_type   TEXT NOT NULL CHECK (check_type IN ('SNR','UNIFORMITY','ARTEFACT')),
  value        REAL NOT NULL,
  tolerance    REAL NOT NULL,
  result       TEXT GENERATED ALWAYS AS
               (CASE WHEN value >= tolerance THEN 'PASS' ELSE 'FAIL' END) VIRTUAL
);</code></pre>

<p>Notice the generated column: the pass/fail verdict is derived, so it cannot contradict the measurement. Any rule that can be computed should be computed once, in the database, rather than reimplemented in three dashboards with three different thresholds.</p>

<div class="note">Data-engineering reason: keys are the contract between systems. The RIS owns the accession, the PACS owns the Study Instance UID, and your warehouse owns the surrogate. Deciding which system is authoritative for which identifier prevents the most expensive class of pipeline bug: two rows that represent one patient.</div>

<h3>A key must be unique at the stated grain</h3>
<p>Test your own design by asking what a duplicate would mean. Two rows for the same <code>study_id</code> imply two acquisition sessions; two rows for the same <code>accession</code> imply a registration error or a replay in the feed. The first is normal, the second is a defect. Design the constraints so that the defect is impossible rather than merely unlikely — because pipelines replay, and idempotency starts with the database refusing to store the same fact twice.</p>
`,
      exercise: {
        prompt: 'Write the DDL for a table called technologist_competencies that records which protocols each technologist is signed off to perform. It needs a surrogate primary key, a foreign key to technologists, a foreign key to protocols, the date of sign-off, and a rule preventing the same technologist being signed off twice for the same protocol.',
        hint: 'A composite UNIQUE constraint across (technologist_id, protocol_id) expresses the business rule. Use NOT NULL on the foreign keys and a CHECK or NOT NULL on the date.',
        solution: `CREATE TABLE technologist_competencies (
  competency_id    TEXT PRIMARY KEY,
  technologist_id  TEXT NOT NULL REFERENCES technologists(technologist_id),
  protocol_id      TEXT NOT NULL REFERENCES protocols(protocol_id),
  signed_off_on    TEXT NOT NULL,
  signed_off_by    TEXT,
  UNIQUE (technologist_id, protocol_id)
);`
      }
    },
    {
      id: 'l2', title: 'Normalisation from the Scanner Room: 1NF to 3NF', minutes: 34,
      body: `
<p>Normalisation is usually taught with abstract tables of suppliers and parts. It lands better with a scanner. Imagine a spreadsheet kept by a busy site: one row per patient visit, with a column listing every sequence performed, comma-separated. That spreadsheet is the problem normalisation solves.</p>

<h3>First normal form: atomic values, no repeating groups</h3>
<p>A column holding <code>T1, T2, FLAIR, DWI</code> violates 1NF because the value is not atomic. You cannot filter it reliably (<code>LIKE '%T1%'</code> also matches <code>T1_POST</code>), you cannot count sequences without string parsing, and you cannot attach a duration to any one of them. The fix is exactly what the MOI schema does: one row per sequence, in <code>series</code>.</p>

<pre><code class="language-sql">-- Violates 1NF: a repeating group inside one cell
CREATE TABLE study_wide (
  study_id   TEXT PRIMARY KEY,
  sequences  TEXT,      -- 'T1, T2, FLAIR'
  durations  TEXT       -- '150, 170, 210'
);

-- 1NF: one row per acquired sequence, with its own attributes
SELECT study_id, sequence_type, duration_sec
FROM series
WHERE study_id = (
  SELECT study_id FROM series GROUP BY study_id ORDER BY COUNT(*) DESC LIMIT 1
);</code></pre>

<p>That subquery is only possible because the data is atomic. Almost every "our reports are inconsistent" complaint traces back to a 1NF violation somewhere upstream, often in a vendor export nobody owns.</p>

<h3>Second normal form: no partial dependencies</h3>
<p>2NF applies to tables with a composite key: every non-key column must depend on the <em>whole</em> key, not part of it. Suppose series rows were keyed by <code>(study_id, sequence_type)</code> and also carried <code>patient_id</code> and <code>scanner_id</code>. Those attributes depend only on <code>study_id</code>, not on the sequence type. They are partially dependent, and they will duplicate across every series of the study — inviting contradictions when one row says MR01 and another says MR02 for the same session.</p>

<pre><code class="language-sql">-- How much duplication does a partial dependency create?
SELECT
  COUNT(*)                              AS series_rows,
  COUNT(DISTINCT study_id)              AS studies,
  ROUND(1.0 * COUNT(*) / COUNT(DISTINCT study_id), 1) AS rows_per_study
FROM series;</code></pre>

<p>The ratio tells you how many times a study-level attribute would be repeated. That is the storage cost of a partial dependency, and the inconsistency risk is the real cost.</p>

<h3>Third normal form: no transitive dependencies</h3>
<p>3NF says non-key columns must depend on the key and nothing else. Put <code>scanner_vendor</code> and <code>scanner_field_strength</code> on <code>studies</code> and you have a transitive dependency: they depend on <code>scanner_id</code>, which depends on the study. Change a scanner's software version and you must update thousands of historical rows — and the historical ones should not change at all, because that study happened under the old version.</p>

<pre><code class="language-sql">SELECT
  s.scanner_id,
  sc.vendor,
  sc.field_strength_t,
  COUNT(*) AS studies
FROM studies AS s
JOIN scanners AS sc ON sc.scanner_id = s.scanner_id
GROUP BY s.scanner_id, sc.vendor, sc.field_strength_t
ORDER BY studies DESC;</code></pre>

<p>One row per scanner. The attributes are stored once, in <code>scanners</code>, and joined when needed. Normalisation is not tidiness for its own sake; it is the difference between one fact and many copies of a fact that can drift apart.</p>

<h3>The DICOM hierarchy is a normalised design</h3>
<p>DICOM organises imaging as Patient &gt; Study &gt; Series &gt; Instance (image). Our schema mirrors that hierarchy with <code>patients</code>, <code>studies</code>, <code>series</code> and an implicit instance count stored as <code>images</code>. This is not an accident of vendor design: the hierarchy exists because each level has its own attributes, its own lifecycle and its own cardinality. A study has one protocol and one scanner; a series has one sequence type and one slice thickness; an image has a position. Collapsing levels forces every upper-level attribute to repeat at the lowest grain.</p>

<pre><code class="language-sql">SELECT
  st.study_id,
  COUNT(sr.series_id)   AS series_count,
  SUM(sr.images)        AS image_count,
  SUM(sr.slices)        AS slice_count
FROM studies AS st
JOIN series AS sr ON sr.study_id = st.study_id
GROUP BY st.study_id
ORDER BY image_count DESC
LIMIT 10;</code></pre>

<div class="warn">A common modelling error is to treat <code>images</code> as a count you can add across series without checking for repeats. A repeated series re-acquires images, so image counts inflate. Normalisation gives you the separate <code>is_repeated</code> flag; interpreting it is your job.</div>

<p>3NF is the default target for transactional systems. Analytical systems deliberately depart from it — star schemas in Module 9 denormalise dimensions on purpose — but they do so after the normalised model has established what a fact is. You cannot sensibly denormalise what you never normalised.</p>
`,
      exercise: {
        prompt: 'The QA team sends you a spreadsheet with one row per scanner per month and three columns: snr_result, geometry_result, b1_result, each containing PASS or FAIL. Explain in SQL terms why this violates 1NF, then write a query over the existing qa_events table that produces the same three measures as columns per scanner-month using conditional aggregation.',
        hint: 'The spreadsheets columns encode the same attribute (check result) three times, which is a repeating group. In the normalised table, check_type is a value in a column, and CASE can pivot it back for presentation.',
        solution: `SELECT
  scanner_id,
  strftime('%Y-%m', event_date) AS month,
  SUM(CASE WHEN check_type = 'SNR'      AND result = 'FAIL' THEN 1 ELSE 0 END) AS snr_fails,
  SUM(CASE WHEN check_type = 'GEOMETRY' AND result = 'FAIL' THEN 1 ELSE 0 END) AS geometry_fails,
  SUM(CASE WHEN check_type = 'B1_RMS'   AND result = 'FAIL' THEN 1 ELSE 0 END) AS b1_fails
FROM qa_events
GROUP BY scanner_id, month
ORDER BY scanner_id, month;`
      }
    },
    {
      id: 'l3', title: 'Relationships, Cardinality and Referential Integrity', minutes: 32,
      body: `
<p>Tables rarely stand alone. The interesting questions in imaging operations are all about how facts relate: this patient had three studies, this study has nine series, this report belongs to one study and one radiologist. Cardinality is the formal name for "how many of each", and it determines where foreign keys live.</p>

<h3>One-to-many and where the key goes</h3>
<p>One patient has many orders. One order becomes one study. One study has many series. The foreign key always sits on the <em>many</em> side, pointing at the <em>one</em> side. That is why <code>studies.patient_id</code> exists and why there is no <code>study_id</code> column on <code>patients</code>: a column can hold one value, not a list.</p>

<pre><code class="language-sql">SELECT
  p.patient_id,
  COUNT(DISTINCT s.study_id) AS studies,
  COUNT(DISTINCT s.protocol_id) AS distinct_protocols,
  MIN(s.started_at) AS first_scan,
  MAX(s.started_at) AS last_scan
FROM patients AS p
LEFT JOIN studies AS s ON s.patient_id = p.patient_id
GROUP BY p.patient_id
ORDER BY studies DESC
LIMIT 10;</code></pre>

<p>The <code>LEFT JOIN</code> is deliberate: patients with no studies must still appear, with a count of zero, because "how many of our registered patients have never been scanned" is a legitimate question. An inner join answers a different question and hides the answer.</p>

<h3>One-to-one and optionality</h3>
<p>One study has at most one final report, and not every study has one. That is a one-to-zero-or-one relationship, implemented by putting <code>study_id</code> on <code>reports</code> with a UNIQUE constraint. Cardinality notation matters here: 1:1 and 1:0..1 lead to different join types and different denominators.</p>

<pre><code class="language-sql">SELECT
  COUNT(*) AS completed_studies,
  SUM(CASE WHEN r.report_id IS NULL THEN 1 ELSE 0 END) AS without_report
FROM studies AS s
LEFT JOIN reports AS r ON r.study_id = s.study_id
WHERE s.status = 'COMPLETED';</code></pre>

<p>Reading that number is an operational task in its own right. A study without a report at the end of the day is an unfinished episode of care, not a null-handling curiosity.</p>

<h3>Many-to-many needs a bridge</h3>
<p>A radiologist reads many studies; a study may be reviewed by more than one radiologist in a double-read or trainee-attending workflow. Neither table can hold the other's key in a single column. The resolution is a bridge table whose grain is "one row per review", with foreign keys to both sides and its own attributes such as role and timestamp.</p>

<pre><code class="language-sql">CREATE TABLE report_reviews (
  review_id       TEXT PRIMARY KEY,
  report_id       TEXT NOT NULL REFERENCES reports(report_id),
  radiologist_id  TEXT NOT NULL REFERENCES radiologists(radiologist_id),
  role            TEXT NOT NULL CHECK (role IN ('PRIMARY','SECOND_READ','TRAINEE')),
  reviewed_at     TEXT NOT NULL,
  UNIQUE (report_id, radiologist_id, role)
);</code></pre>

<p>Note the composite UNIQUE: the same radiologist cannot hold the same role twice on one report, but may hold two different roles. Bridge tables are where grain discipline earns its keep; most double-counting bugs in healthcare analytics are fan-out across a bridge nobody declared.</p>

<h3>Referential integrity is a promise, not a suggestion</h3>
<p>The <code>REFERENCES</code> clauses in our DDL declare intent. SQLite enforces them only when foreign keys are switched on for the connection. This is worth testing rather than assuming, because a pipeline that loads a child row before its parent will fail loudly with the pragma on and silently with it off.</p>

<pre><code class="language-sql">PRAGMA foreign_keys = ON;

-- Orphan hunt: series whose parent study is missing
SELECT COUNT(*) AS orphan_series
FROM series AS sr
LEFT JOIN studies AS st ON st.study_id = sr.study_id
WHERE st.study_id IS NULL;</code></pre>

<p>The anti-join pattern — LEFT JOIN then filter where the right side is NULL — is the standard way to find broken relationships. <code>NOT EXISTS</code> does the same job and often reads better; both belong in your vocabulary. Run them after every load, not only when something looks wrong.</p>

<div class="note">Data-engineering reason: referential integrity tests are the cheapest possible pipeline guard. A single orphan query at the end of a load catches mis-ordered ingestion, dropped parents and truncated feeds before they reach a clinician-facing report.</div>
`,
      exercise: {
        prompt: 'Find any studies whose order_id does not exist in orders, and any studies whose patient_id does not exist in patients. Return one row per problem type with a label and a count, using UNION ALL.',
        hint: 'Write two anti-joins, each returning a constant label via SELECT and COUNT(*). Both branches must have the same two columns. Filter the right-hand key IS NULL.',
        solution: `SELECT 'missing_order' AS problem, COUNT(*) AS n
FROM studies AS s
LEFT JOIN orders AS o ON o.order_id = s.order_id
WHERE s.order_id IS NOT NULL AND o.order_id IS NULL
UNION ALL
SELECT 'missing_patient' AS problem, COUNT(*) AS n
FROM studies AS s
LEFT JOIN patients AS p ON p.patient_id = s.patient_id
WHERE s.patient_id IS NOT NULL AND p.patient_id IS NULL;`
      }
    },
    {
      id: 'l4', title: 'The ERD, the Data Dictionary, and When to Denormalise', minutes: 32,
      body: `
<p>An entity-relationship diagram is a communication device, not decoration. It answers four questions at a glance: what things exist, how they are identified, how they relate, and which relationships are optional. A good ERD fits on one page and is annotated with cardinality; a bad one is a screenshot of a modelling tool nobody can read.</p>

<h3>Reading cardinality notation</h3>
<p>The MOI relationships, written plainly:</p>

<table>
<thead><tr><th>Parent</th><th>Child</th><th>Cardinality</th><th>Meaning</th></tr></thead>
<tbody>
<tr><td>sites</td><td>scanners</td><td>1 : M</td><td>A site has many scanners; a scanner belongs to one site.</td></tr>
<tr><td>patients</td><td>orders</td><td>1 : M</td><td>A patient may have many orders; an order has one patient.</td></tr>
<tr><td>orders</td><td>studies</td><td>1 : 0..1</td><td>An order becomes at most one study; cancellations and no-shows never do.</td></tr>
<tr><td>studies</td><td>series</td><td>1 : M</td><td>A study has one or more series.</td></tr>
<tr><td>studies</td><td>reports</td><td>1 : 0..1</td><td>A study may be reported once; not every study is reported.</td></tr>
</tbody>
</table>

<p>The optionality is where the analytics live. Because <code>orders</code> does not always become a <code>study</code>, a funnel from order to scan needs a <code>LEFT JOIN</code> from orders, not from studies. Start from the wrong side and the conversion rate silently becomes 100 percent.</p>

<pre><code class="language-sql">SELECT
  o.status,
  COUNT(*) AS orders,
  COUNT(s.study_id) AS converted_to_study,
  ROUND(100.0 * COUNT(s.study_id) / COUNT(*), 1) AS conversion_pct
FROM orders AS o
LEFT JOIN studies AS s ON s.order_id = o.order_id
GROUP BY o.status
ORDER BY orders DESC;</code></pre>

<p><code>COUNT(s.study_id)</code> counts non-NULL matches, which is exactly why the LEFT JOIN works here. <code>COUNT(*)</code> would count every order regardless of conversion and report a flat 100 percent.</p>

<h3>The data dictionary is part of the schema</h3>
<p>Column names are only half the documentation. The other half is: what the column means, its unit, its allowed values, its nullability, and who is authoritative for it. "duration_sec" invites the question — acquisition only, or including positioning? "value" in <code>qa_events</code> is meaningless without the unit implied by <code>check_type</code>. A data dictionary that answers those questions once saves a hundred Slack threads.</p>

<ul>
<li><strong>Name</strong> — including units where they matter (<code>volume_ml</code>, <code>tr_ms</code>).</li>
<li><strong>Definition</strong> — the operational sentence, not a synonym for the name.</li>
<li><strong>Type and nullability</strong> — and why a column is nullable if it is.</li>
<li><strong>Domain</strong> — the closed set of values, and the query that counts any offenders.</li>
<li><strong>Owner</strong> — which system or team is authoritative.</li>
</ul>

<pre><code class="language-sql">-- Turn the dictionary into a test: domain violations in orders.priority
SELECT priority, COUNT(*) AS n
FROM orders
GROUP BY priority
ORDER BY n DESC;</code></pre>

<p>If an unexpected value appears, the chart that groups by priority has just grown a new bar and nobody decided it should. Domain tests belong in the pipeline, and the list of legal values belongs in the documentation and, where possible, in a CHECK constraint.</p>

<h3>When denormalisation is the right answer</h3>
<p>Our <code>studies</code> table stores <code>patient_id</code> even though the patient is reachable through <code>orders</code>. That is deliberate denormalisation for query speed and clarity: nearly every operational query needs the patient, and the extra join adds cost and cognitive load. The risk is drift — if an order were ever reassigned to another patient, the study copy could disagree.</p>

<pre><code class="language-sql">SELECT COUNT(*) AS inconsistent_studies
FROM studies AS s
JOIN orders AS o ON o.order_id = s.order_id
WHERE s.patient_id != o.patient_id;</code></pre>

<p>Denormalise only when you can name the invariant and test it. In analytical modelling this principle becomes the star schema: dimensions are deliberately denormalised for readability, facts store keys and measures, and reconciliation tests keep the two honest. That is the subject of Module 9, and it will feel like a controlled version of the decision you have just made.</p>

<div class="warn">Never denormalise as a first move. Reach for a join, measure the cost, and only then copy a value — with a test that proves the copy still matches its source. Undocumented denormalisation is just a second source of truth with better marketing.</div>
`,
      exercise: {
        prompt: 'Design a normalised pair of tables for coil QA. A site has several coils; each coil belongs to one scanner; QA is performed on a coil repeatedly, at a date, with a check type, a measured value and a tolerance. Write the DDL with correct keys, a domain check on check_type, and a uniqueness rule that prevents two identical checks on the same coil and date.',
        hint: 'Two tables: coils (coil_id primary key, scanner_id foreign key, label, element count) and coil_qa_events (own primary key, coil_id foreign key, event_date, check_type, value, tolerance). Put UNIQUE(coil_id, event_date, check_type) on the events table.',
        solution: `CREATE TABLE coils (
  coil_id       TEXT PRIMARY KEY,
  scanner_id    TEXT NOT NULL REFERENCES scanners(scanner_id),
  label         TEXT NOT NULL,
  element_count INTEGER
);

CREATE TABLE coil_qa_events (
  coil_qa_id  TEXT PRIMARY KEY,
  coil_id     TEXT NOT NULL REFERENCES coils(coil_id),
  event_date  TEXT NOT NULL,
  check_type  TEXT NOT NULL CHECK (check_type IN ('SNR','UNIFORMITY','ARTEFACT')),
  value       REAL NOT NULL,
  tolerance   REAL NOT NULL,
  UNIQUE (coil_id, event_date, check_type)
);`
      }
    }
  ],
  quiz: [
    { q: 'What does the grain of a table describe?', options: ['The number of rows it contains', 'What one row represents', 'Its primary key data type', 'The indexes attached to it'], answer: 1, why: 'Grain is the business meaning of one row, and it determines which columns and keys belong in the table.' },
    { q: 'A column contains the value "T1, T2, FLAIR, DWI". Which normal form does this violate?', options: ['1NF, because values are not atomic', '2NF, because of a partial dependency', '3NF, because of a transitive dependency', 'None; it is a valid list'], answer: 0, why: 'Repeating groups inside a single column violate first normal form; the sequences should be separate rows.' },
    { q: 'Where does the foreign key belong in a one-to-many relationship?', options: ['On the one side, as a list', 'On the many side, pointing to the one side', 'In a separate bridge table always', 'On both sides'], answer: 1, why: 'The many side holds the single-valued foreign key; the one side cannot hold a list of children.' },
    { q: 'Why does the MOI schema store both study_id and accession on studies?', options: ['To waste storage', 'Surrogate key for warehouse stability plus natural key for traceability', 'Because accession is a foreign key', 'Because study_id is nullable'], answer: 1, why: 'The surrogate is warehouse-owned and stable; the accession preserves the RIS identity for reconciliation.' },
    { q: 'You denormalise patient_id onto studies. What must accompany that decision?', options: ['An index on every column', 'A reconciliation test proving the copied value matches its source', 'A second copy in another table', 'Nothing; denormalisation is always safe'], answer: 1, why: 'Copied values drift. The invariant must be stated and tested, or the copy becomes a competing source of truth.' }
  ],
  lab: {
    title: 'Lab 4 — Audit the Schema You Inherited',
    brief: 'You have inherited the MOI warehouse and must produce a one-page schema audit before adding anything. For each of the six core relationships, verify cardinality and optionality empirically: count parents, count children, count parents with zero children, and count orphans. Then write a short design note proposing one new table for coil QA and one denormalisation you would refuse.',
    starter: `SELECT 'studies -> series' AS relationship,
  (SELECT COUNT(*) FROM studies) AS parents,
  (SELECT COUNT(*) FROM series)  AS children,
  (SELECT COUNT(*) FROM studies st
    WHERE NOT EXISTS (SELECT 1 FROM series sr WHERE sr.study_id = st.study_id)) AS parents_without_children;`,
    checks: [
      'Six relationship rows, each with parent count, child count and parents lacking children',
      'Orphan checks for series, reports and contrast_administrations all return zero',
      'The order-to-study funnel is queried starting from orders, not from studies',
      'Your written note names the invariant behind any denormalisation you accept, and the test that enforces it',
    ]
  }
});
