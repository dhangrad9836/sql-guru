window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm05',
  part: 'II',
  number: 5,
  title: 'Joins: Reassembling the Clinical Record',
  tagline: 'A study only becomes a clinical event when it is joined to its patient, protocol and scanner. Learn to do that without inflating the numbers.',
  hours: 6,
  level: 'Core',
  outcomes: [
    'Choose INNER, LEFT, semi and anti joins deliberately rather than by habit.',
    'Predict and verify join cardinality before trusting a metric.',
    'Pre-aggregate child tables to stop fan-out from double counting.',
    'Join five or more clinical tables into a single defensible record.',
    'Use self-joins to compare a patient or scanner against its own history.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'A Join Multiplies: Keys, Grain and Row-Count Discipline',
      minutes: 35,
      body: `
<p>Normalisation gives us small, honest tables. Analysis needs one wide, answerable table. The join is the bridge between those two worlds, and it is also where most operational reporting quietly goes wrong.</p>
<h3>What a join actually does</h3>
<p>A join takes two row sets and produces every combination of rows whose key values satisfy the condition. That is the whole mechanism. Everything else -- the join type, the key, the index -- exists to control which combinations survive and how many of them there are.</p>
<p>In MRI operations we almost always join along foreign keys that already exist in the schema:</p>
<ul>
<li><code>studies.protocol_id</code> to <code>protocols.protocol_id</code> -- many studies share one protocol.</li>
<li><code>studies.scanner_id</code> to <code>scanners.scanner_id</code> -- many studies share one scanner.</li>
<li><code>studies.study_id</code> to <code>series.study_id</code> -- one study owns many series.</li>
</ul>
<p>The first two are many-to-one from the study's point of view. The third is one-to-many. That difference is the entire subject of this lesson.</p>
<h3>Start with the grain, then join</h3>
<p>Before you write <code>JOIN</code>, say out loud what one row of the result represents. "One row per study" is a valid grain. "One row per series" is a valid grain. "One row per study, enriched with a protocol name" is valid because the protocol join cannot multiply rows. "One row per study with its series" is not one row per study any more.</p>
<pre><code class="language-sql">SELECT s.study_id,
       s.started_at,
       p.name AS protocol_name,
       p.body_region,
       sc.scanner_id,
       sc.field_strength_t
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
JOIN scanners AS sc ON sc.scanner_id = s.scanner_id
ORDER BY s.started_at
LIMIT 25;</code></pre>
<p>Both joins are many-to-one. Each study matches exactly one protocol row and exactly one scanner row, so the result has the same row count as <code>studies</code> (minus any study with a dangling key, which is why the count check matters).</p>
<h3>The fan-out that flatters your numbers</h3>
<p>Now add series. Every study has several series, so the study row repeats once per series:</p>
<pre><code class="language-sql">SELECT COUNT(*) AS joined_rows
FROM studies AS s
JOIN series AS se ON se.study_id = s.study_id;</code></pre>
<p>Compare that to the number of studies. The difference is not an error -- it is the grain changing. The error is aggregating a study-level quantity after the fan-out. Count the studies in the joined set and you count series, not patients. Sum the protocol's <code>target_minutes</code> and you multiply the booked slot by the number of series.</p>
<div class="warn">If a metric moves when you add a join that should be irrelevant to it, you have found fan-out. The symptom is duplication, not failure.</div>
<h3>The pre-aggregate pattern</h3>
<p>The fix is to reduce the child table to the grain you need <em>before</em> joining. Aggregate series to one row per study, then join that one row to the study. Now nothing can multiply.</p>
<pre><code class="language-sql">WITH per_study AS (
  SELECT study_id,
         COUNT(*) AS series_count,
         SUM(duration_sec) / 60.0 AS acquisition_minutes,
         SUM(is_repeated) AS repeated_series
  FROM series
  GROUP BY study_id
)
SELECT s.study_id,
       s.protocol_id,
       per_study.series_count,
       ROUND(per_study.acquisition_minutes, 1) AS acquisition_minutes,
       per_study.repeated_series
FROM studies AS s
JOIN per_study ON per_study.study_id = s.study_id
ORDER BY per_study.series_count DESC
LIMIT 20;</code></pre>
<p>This shape -- child table aggregated in a CTE, joined back to the parent -- is the backbone of almost every fact table you will build later in the course. Data engineers call it conforming to a grain. You can call it not lying.</p>
<h3>A habit worth keeping</h3>
<p>Run three counts whenever a join is new to you: the left table, the right table, and the result grouped by the intended grain. If the last one has a row with a count above one, the join is not the grain you thought. Two queries and thirty seconds save an hour of explaining a dashboard nobody believes.</p>
<div class="note">SQLite accepts <code>ON</code> always, and <code>USING (column)</code> when both sides use the same column name. Prefer explicit <code>ON</code> in production pipelines: it survives column renames and reads unambiguously.</div>
`,
      exercise: {
        prompt: 'For each body region, report the number of studies, total acquisition minutes and the average number of series per study. The study count must not be inflated by the series join.',
        hint: 'Aggregate series to one row per study first, then join protocols and group by body_region. COUNT(*) after the pre-aggregate counts studies.',
        solution: `WITH per_study AS (
  SELECT study_id,
         COUNT(*) AS n_series,
         SUM(duration_sec) / 60.0 AS minutes
  FROM series
  GROUP BY study_id
)
SELECT pr.body_region,
       COUNT(*) AS studies,
       ROUND(SUM(per_study.minutes), 0) AS acquisition_minutes,
       ROUND(AVG(per_study.n_series), 2) AS avg_series_per_study
FROM studies AS s
JOIN per_study ON per_study.study_id = s.study_id
JOIN protocols AS pr ON pr.protocol_id = s.protocol_id
GROUP BY pr.body_region
ORDER BY acquisition_minutes DESC;`,
      },
    },
    {
      id: 'l2',
      title: 'Keeping the Left Side Whole: LEFT, Semi and Anti Joins',
      minutes: 30,
      body: `
<p>Inner joins answer questions about things that exist on both sides. Operational work is mostly about the gaps: the order that was never scanned, the study with no report, the scanner with no QA record. Those questions need outer and anti joins.</p>
<h3>LEFT JOIN keeps the unmatched row</h3>
<p>A left join returns every row from the left table, plus matching right rows. When nothing matches, the right columns come back as <code>NULL</code>. That <code>NULL</code> is not missing data -- it is evidence of absence, and it is usually the finding you were looking for.</p>
<pre><code class="language-sql">SELECT o.order_id,
       o.priority,
       o.status,
       o.scheduled_for,
       s.study_id
FROM orders AS o
LEFT JOIN studies AS s
  ON s.order_id = o.order_id
 AND s.status = 'COMPLETED'
WHERE s.study_id IS NULL
ORDER BY o.scheduled_for
LIMIT 30;</code></pre>
<p>This is the anti-join: every order that never produced a completed study. The status condition sits in the <code>ON</code> clause deliberately. Move it to <code>WHERE</code> and the left join quietly becomes an inner join, because an unmatched row has a <code>NULL</code> status, <code>NULL = 'COMPLETED'</code> is never true, and the cancelled orders vanish from the very report that was meant to find them.</p>
<p>In this extract every order is tied to a study, completed or aborted, so the gap only appears once you define what counts as a match. That is normal: an anti-join is only as precise as the definition of a match, and choosing that definition is the analytical decision, not the syntax.</p>
<div class="warn">Never put a filter on the right table in the <code>WHERE</code> clause of a left join unless you intend to discard the unmatched rows. <code>WHERE s.status = 'COMPLETED'</code> silently turns your left join back into an inner join. Put such conditions in the <code>ON</code> clause instead.</div>
<h3>The same answer, three spellings</h3>
<p>The anti-join has a twin. <code>NOT EXISTS</code> states the intent directly and does not care whether the right table has duplicate matches:</p>
<pre><code class="language-sql">SELECT o.order_id, o.status
FROM orders AS o
WHERE NOT EXISTS (
  SELECT 1
  FROM studies AS s
  WHERE s.order_id = o.order_id
)
ORDER BY o.order_id
LIMIT 30;</code></pre>
<p>A third spelling uses <code>NOT IN</code>. It works, but only if the subquery cannot return <code>NULL</code>. One <code>NULL</code> in the list makes every comparison unknown and the whole predicate returns no rows. That is why experienced analysts reach for <code>NOT EXISTS</code>: it is immune to the trap and it reads like the question.</p>
<h3>Semi-joins: existence without duplicate rows</h3>
<p>A semi-join keeps left rows that have at least one match but does not bring the match along, so it cannot fan out. <code>EXISTS</code> is the clearest way to write it:</p>
<pre><code class="language-sql">SELECT pt.patient_id, pt.mrn, pt.referring_clinic
FROM patients AS pt
WHERE EXISTS (
  SELECT 1
  FROM studies AS s
  JOIN reports AS r ON r.study_id = s.study_id
  WHERE s.patient_id = pt.patient_id
    AND r.critical_finding = 1
)
ORDER BY pt.patient_id
LIMIT 30;</code></pre>
<p>Try the equivalent with <code>JOIN</code> and you get one row per matching study, so a patient with two critical reports appears twice. If the deliverable is a call list, deduplication by eye is not a control. Use the semi-join and the grain is guaranteed.</p>
<h3>Patterns to internalise</h3>
<table>
<thead><tr><th>Question</th><th>Pattern</th></tr></thead>
<tbody>
<tr><td>Rows with a match</td><td>INNER JOIN</td></tr>
<tr><td>All left rows, enriched where possible</td><td>LEFT JOIN</td></tr>
<tr><td>Left rows with no match</td><td>LEFT JOIN ... WHERE right.key IS NULL, or NOT EXISTS</td></tr>
<tr><td>Left rows with at least one match, one row each</td><td>WHERE EXISTS</td></tr>
<tr><td>Counts of matches per left row, including zero</td><td>LEFT JOIN then COUNT(right.key)</td></tr>
</tbody>
</table>
<p>That last row is worth memorising: <code>COUNT(*)</code> after a left join counts the preserved row even when there is no match, so a scanner with no studies reports one instead of zero. <code>COUNT(s.study_id)</code> counts only real matches and returns zero, which is what an operations report means by zero.</p>
`,
      exercise: {
        prompt: 'List every study that has no report row, showing study_id, protocol name, scanner_id and started_at. Order by started_at descending and limit to 25.',
        hint: 'LEFT JOIN reports to studies and keep rows where reports.study_id IS NULL; join protocols for the name. A NOT EXISTS formulation is equally correct.',
        solution: `SELECT s.study_id,
       p.name AS protocol_name,
       s.scanner_id,
       s.started_at
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
LEFT JOIN reports AS r ON r.study_id = s.study_id
WHERE r.study_id IS NULL
ORDER BY s.started_at DESC
LIMIT 25;`,
      },
    },
    {
      id: 'l3',
      title: 'The Clinical Chain: Five Tables, One Defensible Record',
      minutes: 35,
      body: `
<p>A radiologist does not think in tables. They think in a case: this patient, this indication, this protocol, this scanner, this report. Reconstructing that case is the most common join in imaging analytics, and doing it correctly is mostly about cardinality and about not losing rows you meant to keep.</p>
<h3>Walking the chain</h3>
<p>The chain runs from the order to the study to the report, with the patient, protocol, scanner and site hanging off it:</p>
<pre><code class="language-sql">SELECT st.accession,
       pt.mrn,
       pt.referring_clinic,
       o.priority,
       pr.name AS protocol_name,
       sc.scanner_id,
       si.name AS site_name,
       st.started_at,
       r.final_at
FROM studies AS st
JOIN orders AS o ON o.order_id = st.order_id
JOIN patients AS pt ON pt.patient_id = st.patient_id
JOIN protocols AS pr ON pr.protocol_id = st.protocol_id
JOIN scanners AS sc ON sc.scanner_id = st.scanner_id
JOIN sites AS si ON si.site_id = sc.site_id
LEFT JOIN reports AS r ON r.study_id = st.study_id
WHERE o.priority = 'STAT'
ORDER BY st.started_at DESC
LIMIT 25;</code></pre>
<p>Five inner joins are safe here because each is many-to-one from the study: an order has one patient, a study has one protocol, a scanner belongs to one site. The report join is a left join because a study can legitimately have no report yet. Nothing else in the query can multiply a study row, so the grain survives at one row per study.</p>
<h3>Say it in the join, not in the WHERE</h3>
<p>Notice that the priority filter sits in the <code>WHERE</code> clause because it filters the left-side driver table. If the requirement were "show all studies, but only include the report when it is final", the right-side condition belongs in <code>ON</code>:</p>
<pre><code class="language-sql">LEFT JOIN reports AS r
  ON r.study_id = st.study_id
 AND r.final_at IS NOT NULL</code></pre>
<p>Same words, different semantics, and only one of them is correct for that requirement. This distinction is a favourite interview question because it separates people who understand outer joins from people who have memorised syntax.</p>
<h3>Joining on a range instead of an equality</h3>
<p>Not every join key is an identifier. To check whether any study was acquired while its scanner was down, join on an interval:</p>
<pre><code class="language-sql">SELECT st.study_id,
       st.scanner_id,
       st.started_at,
       d.reason,
       d.started_at AS downtime_start,
       d.ended_at AS downtime_end
FROM studies AS st
JOIN scanner_downtime AS d
  ON d.scanner_id = st.scanner_id
 AND st.started_at BETWEEN d.started_at AND d.ended_at
ORDER BY st.started_at
LIMIT 30;</code></pre>
<p>This is a non-equi join, and it has a different cost profile: the database cannot look up a single index value, so it scans candidate pairs. On a large table you would first narrow the studies to a date range, or build an interval table in the warehouse.</p>
<div class="note">On this extract the query returns a small number of overlaps, and each one is a scheduling defect worth chasing. A clean quarter should return none. When an exception query does return rows, resist the urge to tighten the join until it agrees with your expectations -- the rows are the finding.</div>
<h3>Checking the cardinality you promised</h3>
<p>After building a chain like this, group by the driver key and look for counts above one:</p>
<pre><code class="language-sql">SELECT st.study_id, COUNT(*) AS rows_for_study
FROM studies AS st
LEFT JOIN reports AS r ON r.study_id = st.study_id
GROUP BY st.study_id
HAVING COUNT(*) &gt; 1
LIMIT 10;</code></pre>
<p>In this schema a study should have one report. If that query returns rows, the reporting interface has sent duplicates and every downstream average is now weighted by them. This is precisely the check you will automate as a data quality test in Module 10.</p>
`,
      exercise: {
        prompt: 'For each body region, compare the scheduled slot length with the real acquisition length. Return body_region, the number of completed studies, the average target_minutes and the average actual minutes, rounded to one decimal. Order by the average overrun descending.',
        hint: 'Join studies to protocols, keep completed studies, compute minutes as (julianday(ended_at) - julianday(started_at)) * 1440, then group by body_region. One row per study means no fan-out.',
        solution: `SELECT pr.body_region,
       COUNT(*) AS completed_studies,
       ROUND(AVG(pr.target_minutes), 1) AS avg_target_min,
       ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440), 1) AS avg_actual_min
FROM studies AS s
JOIN protocols AS pr ON pr.protocol_id = s.protocol_id
WHERE s.status = 'COMPLETED'
GROUP BY pr.body_region
ORDER BY (AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440) - AVG(pr.target_minutes)) DESC;`,
      },
    },
    {
      id: 'l4',
      title: 'Self-Joins: A Patient Compared With Their Own History',
      minutes: 30,
      body: `
<p>Some of the most valuable clinical questions compare a row to another row in the same table. Did this patient's repeat scan follow the first within the expected interval? Did the scanner's signal-to-noise ratio drift since the last QA? Did this accession duplicate an earlier booking? All three are self-joins.</p>
<h3>The mechanics</h3>
<p>You give the table two aliases and join it to itself on a condition that pairs different rows. The alias is not decoration: without it, the database cannot tell which copy of the row you mean.</p>
<pre><code class="language-sql">SELECT cur.patient_id,
       cur.study_id AS current_study,
       cur.started_at AS current_at,
       prev.study_id AS previous_study,
       prev.started_at AS previous_at,
       ROUND(julianday(cur.started_at) - julianday(prev.started_at), 1) AS days_between
FROM studies AS cur
JOIN studies AS prev
  ON prev.patient_id = cur.patient_id
 AND prev.started_at &lt; cur.started_at
ORDER BY cur.patient_id, cur.started_at
LIMIT 30;</code></pre>
<p>The inequality does two jobs: it excludes the row pairing with itself, and it orients the pair so that <code>prev</code> is always earlier. Without it you get each pair twice, once in each direction, plus every row matched to itself with a gap of zero.</p>
<div class="warn">This query returns <em>every</em> earlier study, not just the immediately preceding one. A patient with five visits produces ten ordered pairs. If the clinical question is "how long since the last scan", you must restrict to the most recent previous row.</div>
<h3>Most recent previous row</h3>
<p>Filter the previous side with a correlated subquery that picks the maximum earlier timestamp:</p>
<pre><code class="language-sql">SELECT cur.patient_id,
       cur.study_id,
       cur.started_at,
       prev.study_id AS previous_study,
       prev.started_at AS previous_at,
       ROUND(julianday(cur.started_at) - julianday(prev.started_at), 1) AS days_between
FROM studies AS cur
JOIN studies AS prev
  ON prev.patient_id = cur.patient_id
 AND prev.started_at = (
       SELECT MAX(p2.started_at)
       FROM studies AS p2
       WHERE p2.patient_id = cur.patient_id
         AND p2.started_at &lt; cur.started_at
     )
ORDER BY cur.patient_id, cur.started_at
LIMIT 30;</code></pre>
<p>This works, and it is worth being able to write it. Module 7 will show the shorter, faster formulation with <code>LAG</code>. Knowing the self-join version first is what makes the window function legible instead of magical.</p>
<h3>Comparing peers, not history</h3>
<p>A second family of self-joins compares rows that are peers in time. Same patient, same day, two studies is usually a duplicate booking rather than a clinical decision:</p>
<pre><code class="language-sql">SELECT a.patient_id,
       date(a.started_at) AS study_date,
       a.study_id AS study_a,
       b.study_id AS study_b
FROM studies AS a
JOIN studies AS b
  ON b.patient_id = a.patient_id
 AND date(b.started_at) = date(a.started_at)
 AND a.study_id &lt; b.study_id
ORDER BY study_date
LIMIT 30;</code></pre>
<p>The <code>a.study_id &lt; b.study_id</code> condition is the standard trick for reporting each unordered pair once. Swap it for a timestamp comparison and the same pattern finds overlapping scanner sessions, which should never exist on one machine.</p>
<h3>Cost and caution</h3>
<p>A self-join is a join, so the row count is bounded by how many rows match the pairing condition. If you pair on a low-selectivity condition -- same site, same scanner, same month -- the intermediate result can be enormous. Always pair on something selective: a patient identifier, an accession, a date, or a precise timestamp. When you cannot, aggregate to a smaller grain first and self-join the aggregate.</p>
`,
      exercise: {
        prompt: 'Find patients who had two or more studies on the same calendar day, returning one row per unordered pair. Exclude pairs where both studies are the same study_id. Order by the study date.',
        hint: 'Self-join studies on patient_id and date(started_at), then add a.study_id < b.study_id so each pair appears once.',
        solution: `SELECT a.patient_id,
       date(a.started_at) AS study_date,
       a.study_id AS study_a,
       b.study_id AS study_b,
       a.protocol_id AS protocol_a,
       b.protocol_id AS protocol_b
FROM studies AS a
JOIN studies AS b
  ON b.patient_id = a.patient_id
 AND date(b.started_at) = date(a.started_at)
 AND a.study_id < b.study_id
ORDER BY study_date, a.patient_id;`,
      },
    },
  ],
  quiz: [
    {
      q: 'You join studies to series and then compute COUNT(DISTINCT patient_id) / COUNT(*). What has gone wrong?',
      options: [
        'Nothing; the division corrects for the fan-out',
        'The denominator counts series, not studies, so the ratio is meaningless',
        'COUNT(*) is not allowed after a join',
        'The join should have been a LEFT JOIN',
      ],
      answer: 1,
      why: 'The series join changes the grain to one row per series. Any study-level denominator must be computed before the join or from a pre-aggregated CTE.',
    },
    {
      q: 'Which query returns scanners that have never acquired a study?',
      options: [
        'SELECT * FROM scanners WHERE study_id IS NULL',
        'SELECT sc.* FROM scanners sc LEFT JOIN studies s ON s.scanner_id = sc.scanner_id WHERE s.scanner_id IS NULL',
        'SELECT * FROM scanners JOIN studies USING (scanner_id)',
        'SELECT * FROM scanners WHERE NOT IN (SELECT scanner_id FROM studies)',
      ],
      answer: 1,
      why: 'The left join preserves every scanner; the IS NULL predicate keeps only those with no match. Scanners has no study_id column, and "NOT IN" without parentheses is not valid here.',
    },
    {
      q: 'Why is NOT EXISTS usually preferred over NOT IN for an anti-join?',
      options: [
        'NOT EXISTS is faster on every database',
        'A single NULL returned by the NOT IN subquery makes the predicate never true',
        'NOT IN cannot reference another table',
        'They are identical in all cases',
      ],
      answer: 1,
      why: 'NULL comparisons evaluate to unknown, so NOT IN silently returns no rows when the list contains NULL. NOT EXISTS is null-safe.',
    },
    {
      q: 'You move the predicate r.final_at IS NOT NULL from WHERE to the ON clause of a LEFT JOIN to reports. What changes?',
      options: [
        'Nothing at all',
        'Studies without a final report are now kept with NULL report columns instead of being dropped',
        'Studies without a final report are now duplicated',
        'The query becomes an anti-join',
      ],
      answer: 1,
      why: 'A right-side filter in WHERE removes the unmatched rows produced by the left join. In ON, the join simply fails to match and those studies survive with NULL report columns.',
    },
    {
      q: 'In a self-join that pairs each patient study with the immediately previous one, what is the role of prev.started_at = (SELECT MAX(...))?',
      options: [
        'It removes duplicate patients',
        'It restricts the previous side to the most recent earlier study rather than every earlier study',
        'It converts the join into an outer join',
        'It sorts the result',
      ],
      answer: 1,
      why: 'Without the correlated MAX filter the inequality matches all earlier studies, producing every ordered pair.',
    },
  ],
  lab: {
    title: 'Lab 5 — The Missing Study Hunt',
    brief: 'Three operational questions, each one a different join shape. Work in the lab against the MOI database, save each answer, and check the row counts as you go. Do not move on until you can explain the grain of every result.',
    starter: `-- Step 1: how many orders never produced a completed study, by priority?
SELECT o.priority, COUNT(*) AS orders_without_completed_study
FROM orders AS o
LEFT JOIN studies AS s
  ON s.order_id = o.order_id
 AND s.status = 'COMPLETED'
WHERE s.study_id IS NULL
GROUP BY o.priority
ORDER BY orders_without_completed_study DESC;

-- Step 2: which completed studies still have no report, by body region?
SELECT pr.body_region, COUNT(*) AS studies_without_report
FROM studies AS st
JOIN protocols AS pr ON pr.protocol_id = st.protocol_id
LEFT JOIN reports AS r ON r.study_id = st.study_id
WHERE st.status = 'COMPLETED'
  AND r.study_id IS NULL
GROUP BY pr.body_region
ORDER BY studies_without_report DESC;

-- Step 3: build the clinical chain for one week and inspect the grain.
SELECT st.study_id, pt.mrn, pr.name AS protocol_name,
       sc.scanner_id, r.final_at
FROM studies AS st
JOIN patients AS pt ON pt.patient_id = st.patient_id
JOIN protocols AS pr ON pr.protocol_id = st.protocol_id
JOIN scanners AS sc ON sc.scanner_id = st.scanner_id
LEFT JOIN reports AS r ON r.study_id = st.study_id
WHERE st.started_at >= '2025-06-02'
  AND st.started_at < '2025-06-09'
ORDER BY st.started_at
LIMIT 50;`,
    checks: [
      'You can state the grain of each of the three queries in one sentence.',
      'The count of studies in the week matches the count from studies alone for the same period.',
      'You used NOT EXISTS at least once and can explain why it is null-safe.',
      'You found at least one priority or body region with an unexpected gap and wrote down the likely operational cause.',
      'Your final query returns no duplicate study_id values.',
    ],
  },
});
