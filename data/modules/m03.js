window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm03', part: 'I', number: 3,
  title: 'Expressions, Aggregates and the Shape of a Report',
  tagline: 'Turn raw scanner timestamps into the one-page operational summary your manager actually reads.',
  hours: 4, level: 'Foundation',
  outcomes: [
    'Write computed columns with correct types, aliases and rounding, avoiding integer-division traps',
    'Derive durations, month buckets and weekday labels from ISO timestamps using julianday and strftime',
    'Summarise a table with COUNT, COUNT(DISTINCT), SUM, AVG and HAVING, explaining how NULLs behave in each',
    'Build a single-row KPI card and a first conditional-aggregation pivot from the MOI database',
  ],
  lessons: [
    {
      id: 'l1', title: 'Computed Columns: The Arithmetic of a Scanner Slot', minutes: 30,
      body: `
<p>A relational table stores facts, not conclusions. The moment you need a duration, a body-mass index or a repeat rate, you are writing an <em>expression</em>: a calculation the database performs per row at query time. Expressions are where SQL stops being a filing cabinet and becomes an instrument.</p>

<h3>Anatomy of a SELECT expression</h3>
<p>Every expression has three parts worth naming: the operands (columns and literals), the operator (arithmetic, concatenation, comparison) and the alias that names the result. The alias is not cosmetic. Downstream tools — the dashboard, the CSV export, the next analyst — bind to column names, so treat the alias as part of the contract.</p>

<pre><code class="language-sql">SELECT
  study_id,
  ROUND((julianday(ended_at) - julianday(started_at)) * 24 * 60, 1) AS slot_minutes,
  ROUND((julianday(ended_at) - julianday(started_at)) * 24 * 60
        - p.target_minutes, 1) AS minutes_vs_target
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
WHERE s.status = 'COMPLETED'
ORDER BY minutes_vs_target DESC
LIMIT 20;</code></pre>

<p>This is the first question any MRI operations lead asks: which studies overran their booked slot, and by how much? The booked slot lives on the protocol (<code>target_minutes</code>), the reality lives on the study (<code>started_at</code>, <code>ended_at</code>). One subtraction and a join produce a management metric.</p>

<h3>Integer division will quietly lie to you</h3>
<p>SQLite applies type affinity loosely, but division follows the operands. Divide two integers and you get an integer, truncated toward zero. This matters when you convert seconds to minutes or compute an average slice count:</p>

<pre><code class="language-sql">SELECT
  3600 / 60              AS integer_division,   -- 60
  3650 / 60              AS still_integer,      -- 60, not 60.83
  3650 / 60.0            AS real_division,      -- 60.833333
  CAST(3650 AS REAL)/60  AS cast_then_divide,   -- 60.833333
  CAST(3650 / 60 AS REAL) AS too_late           -- 60.0, precision already lost
FROM series
LIMIT 1;</code></pre>

<p>Note the fourth line: casting <em>after</em> the division cannot recover the fraction. Cast an operand, never the result. Professional habit: if a ratio matters, put a <code>.0</code> on the literal or cast the numerator, and never round with <code>ROUND</code> before you have done all the arithmetic.</p>

<h3>Rounding is a reporting decision, not a storage decision</h3>
<p><code>ROUND(value, 1)</code> is presentation. Keep full precision in intermediate CTEs and round only in the outermost SELECT that feeds a human or a chart axis. Rounding early loses information that later steps — comparisons, z-scores, joins on tolerance — depend on.</p>

<pre><code class="language-sql">SELECT
  sequence_type,
  ROUND(AVG(duration_sec) / 60.0, 2)          AS mean_minutes,
  ROUND(MAX(duration_sec) / 60.0, 1)          AS longest_minutes,
  ROUND(100.0 * SUM(is_repeated) / COUNT(*), 1) AS repeat_pct
FROM series
GROUP BY sequence_type
ORDER BY repeat_pct DESC;</code></pre>

<p>The <code>100.0</code> is deliberate. Written as <code>100</code>, the multiplication of an integer by the ratio of two integer sums can truncate the answer, and a repeat rate of 0.7 percent becomes 0. That single character is the difference between a metric and a fabrication.</p>

<div class="note">Data-engineering reason: every dbt model, view and BI metric is a named expression. When a metric is defined once, with an explicit type and a documented alias, the number stops changing depending on who wrote the query. The alias is the metric's API.</div>

<p>Strings behave like values too. <code>accession</code> is text, but it is also a join key and a barcode. Concatenation with <code>||</code> lets you build a display label without shipping a second table:</p>

<pre><code class="language-sql">SELECT
  s.accession,
  p.name AS protocol_name,
  p.body_region || ' / ' || p.name AS protocol_label,
  CASE WHEN p.contrast = 1 THEN 'contrast' ELSE 'non-contrast' END AS technique
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
LIMIT 5;</code></pre>

<p>Two traps live in that snippet. The column <code>name</code> exists on several tables, so it must be qualified as <code>p.name</code>; unqualified it is ambiguous and the query fails. And <code>||</code> with a NULL operand returns NULL, not a partial string — which is correct, and worth remembering before you concatenate a nullable <code>addendum_at</code> into a label.</p>
`,
      exercise: {
        prompt: 'For every completed study, calculate patient BMI at the time of the study (weight_kg divided by height in metres squared) and the minutes the scanner was occupied. Return patient_id, bmi rounded to one decimal, occupied_minutes rounded to one decimal. Only include patients who have a height and weight recorded.',
        hint: 'Join patients to studies. Height is stored in centimetres, so divide by 100.0 first; multiply by 1.0 or use 10000.0 to avoid integer division. Filter with WHERE p.height_cm IS NOT NULL AND p.weight_kg IS NOT NULL.',
        solution: `SELECT
  p.patient_id,
  ROUND(p.weight_kg / ((p.height_cm / 100.0) * (p.height_cm / 100.0)), 1) AS bmi,
  ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 24 * 60, 1) AS occupied_minutes
FROM studies AS s
JOIN patients AS p ON p.patient_id = s.patient_id
WHERE s.status = 'COMPLETED'
  AND p.height_cm IS NOT NULL
  AND p.weight_kg IS NOT NULL
ORDER BY bmi DESC;`
      }
    },
    {
      id: 'l2', title: 'Time Is Not a Number: Durations and Month Buckets', minutes: 32,
      body: `
<p>Imaging is a time business. Arrival to first sequence, first sequence to last, last sequence to signed report — each interval is a KPI with a contractual threshold attached. SQLite stores our timestamps as text in <code>YYYY-MM-DD HH:MM:SS</code> form, which sorts correctly as text and converts cleanly to a Julian day number for arithmetic.</p>

<h3>Why julianday</h3>
<p>Subtracting two timestamp strings is meaningless. <code>julianday()</code> converts each to a floating-point day count, so a difference becomes a number of days that you multiply into whatever unit the operational definition requires. Hours is <code>* 24</code>, minutes is <code>* 24 * 60</code>, seconds is <code>* 86400</code>.</p>

<pre><code class="language-sql">SELECT
  s.study_id,
  s.started_at,
  s.ended_at,
  ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 24 * 60, 1) AS minutes_on_table
FROM studies AS s
WHERE s.started_at >= '2025-06-01'
ORDER BY minutes_on_table DESC
LIMIT 10;</code></pre>

<p>Naming the interval matters more than computing it. "Scan time" could mean table occupancy, acquisition time excluding positioning, or the booked slot. Write the definition into the alias and into the metric documentation, because two analysts with the same data and different definitions will produce two numbers, and the meeting will be about the numbers rather than the patients.</p>

<h3>Bucketing with strftime</h3>
<p>Operational reporting happens in months, weeks and weekdays. <code>strftime()</code> extracts those components without string surgery:</p>

<pre><code class="language-sql">SELECT
  strftime('%Y-%m', started_at)  AS month,
  strftime('%w', started_at)     AS weekday_index,
  COUNT(*)                       AS studies
FROM studies
WHERE status = 'COMPLETED'
GROUP BY month
ORDER BY month;</code></pre>

<p><code>%w</code> returns 0 for Sunday through 6 for Saturday. A raw numeric weekday is unreadable in a report, so pair it with a <code>CASE</code> expression, or filter to <code>%w BETWEEN 1 AND 5</code> when you want weekday-only denominators. Beware of deriving a weekday from a date you have already truncated to a month; the two must be computed from the same timestamp.</p>

<h3>Report turnaround: the interval that gets audited</h3>
<p>The clinically meaningful report interval starts when the last image is acquired, not when the patient arrives. That means the interval spans two tables and requires a join before the arithmetic:</p>

<pre><code class="language-sql">SELECT
  p.body_region,
  COUNT(*) AS finalised_reports,
  ROUND(AVG((julianday(r.final_at) - julianday(s.ended_at)) * 24), 1) AS mean_hours_to_final,
  ROUND(MAX((julianday(r.final_at) - julianday(s.ended_at)) * 24), 1) AS worst_hours_to_final
FROM reports AS r
JOIN studies AS s ON s.study_id = r.study_id
JOIN protocols AS p ON p.protocol_id = s.protocol_id
GROUP BY p.body_region
ORDER BY mean_hours_to_final DESC;</code></pre>

<p>Two subtleties. First, the join is inner: a report without a study disappears from the denominator, which is defensible for this question but must be stated. Second, <code>AVG</code> ignores NULLs, so a report with a partial timestamp is silently dropped from the mean rather than counted as zero — usually the right behaviour, never an accident you should leave undocumented.</p>

<h3>Additive time buckets and the month spine</h3>
<p>Grouping by month is easy; showing a month with zero studies is not, because <code>GROUP BY</code> only returns months that exist. That gap is a recurring interview question and a real dashboard defect: a flat line that should be zero looks like missing data. The date-spine technique, built with a recursive CTE, arrives in Module 6. For now, notice the problem and write it down.</p>

<pre><code class="language-sql">SELECT
  strftime('%Y-%m', started_at) AS month,
  COUNT(*) AS completed_studies,
  SUM(CASE WHEN status = 'ABORTED' THEN 1 ELSE 0 END) AS aborted,
  ROUND(100.0 * SUM(CASE WHEN status = 'ABORTED' THEN 1 ELSE 0 END) / COUNT(*), 2) AS abort_pct
FROM studies
GROUP BY month
ORDER BY month;</code></pre>

<div class="warn">Timestamps in this database are naive local strings with no time zone. Real PACS and RIS feeds frequently emit UTC offsets or shift between them at daylight saving boundaries, which silently moves studies across a midnight or month boundary. When you build on production data, convert to a single zone before bucketing, and test the two nights a year when the clocks change.</div>

<p>Time arithmetic is where SQL meets operations research. The same three functions — <code>julianday</code>, <code>strftime</code>, and a careful <code>CASE</code> — will carry you through utilisation, backlog and capacity modelling in Module 12.</p>
`,
      exercise: {
        prompt: 'For each calendar month of 2025, report the number of completed studies and the mean table-occupancy minutes per study, rounded to one decimal. Exclude aborted studies and order chronologically.',
        hint: 'Filter status and the date range in WHERE, bucket with strftime, and multiply the julianday difference by 24 * 60. AVG can take the arithmetic expression directly.',
        solution: `SELECT
  strftime('%Y-%m', started_at) AS month,
  COUNT(*) AS completed_studies,
  ROUND(AVG((julianday(ended_at) - julianday(started_at)) * 24 * 60), 1) AS mean_minutes
FROM studies
WHERE status = 'COMPLETED'
  AND started_at >= '2025-01-01'
  AND started_at < '2026-01-01'
GROUP BY month
ORDER BY month;`
      }
    },
    {
      id: 'l3', title: 'CASE, COALESCE and the First Pivot', minutes: 32,
      body: `
<p>Clinical data is full of categories that must become columns. Priority levels, contrast flags, pass/fail results, reaction grades. <code>CASE</code> is how SQL expresses a conditional value, and combined with an aggregate it becomes the workhorse of every operations dashboard: the conditional pivot.</p>

<h3>Two forms, one idea</h3>
<p>The simple form compares one expression to a list of values. The searched form evaluates arbitrary boolean conditions in order and returns the first match. Prefer the searched form when the conditions are ranges or compound, and always include an <code>ELSE</code> — without it, unmatched rows return NULL, which quietly changes a count into a smaller count.</p>

<pre><code class="language-sql">SELECT
  study_id,
  protocol_id,
  CASE
    WHEN protocol_id IN ('P07', 'P14') THEN 'long slot'
    WHEN protocol_id IN ('P03', 'P08', 'P09') THEN 'short slot'
    ELSE 'standard slot'
  END AS slot_class
FROM studies
LIMIT 10;</code></pre>

<p>Order matters. <code>CASE</code> stops at the first true branch, so a broad condition placed above a narrow one shadows it. This is the same logic as triage: the STAT rule must be evaluated before the routine rule, or every STAT patient is filed as routine.</p>

<h3>NULL is not a category</h3>
<p><code>COALESCE</code> returns the first non-NULL argument; <code>NULLIF</code> turns a value into NULL when it matches. Together they handle two chronic problems: absent optional data and division by zero.</p>

<pre><code class="language-sql">SELECT
  p.name AS protocol_name,
  COUNT(*) AS studies,
  ROUND(AVG(sr.duration_sec) / 60.0, 1) AS mean_series_minutes,
  COALESCE(NULLIF(SUM(sr.duration_sec), 0), NULL) AS total_seconds
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
JOIN series AS sr ON sr.study_id = s.study_id
GROUP BY p.name
LIMIT 8;</code></pre>

<p>In a real summary you would use <code>SUM(x) / NULLIF(COUNT(*), 0)</code> to guard a mean, and <code>COALESCE(t.addendum_at, 'no addendum')</code> to make a nullable column printable. Guarding denominators is not defensive padding: a single zero-row group can otherwise abort an entire nightly model run.</p>

<h3>Conditional aggregation: categories into columns</h3>
<p>This is the pattern to memorise. Each output column is an aggregate over a filtered subset, expressed as <code>SUM(CASE WHEN condition THEN 1 ELSE 0 END)</code> for counts, or <code>SUM(CASE WHEN condition THEN value ELSE 0 END)</code> for quantities.</p>

<pre><code class="language-sql">SELECT
  p.body_region,
  COUNT(*) AS total_studies,
  SUM(CASE WHEN o.priority = 'STAT'    THEN 1 ELSE 0 END) AS stat_studies,
  SUM(CASE WHEN o.priority = 'URGENT'  THEN 1 ELSE 0 END) AS urgent_studies,
  SUM(CASE WHEN o.priority = 'ROUTINE' THEN 1 ELSE 0 END) AS routine_studies,
  ROUND(100.0 * SUM(CASE WHEN o.priority = 'STAT' THEN 1 ELSE 0 END) / COUNT(*), 1) AS stat_pct
FROM studies AS s
JOIN orders AS o    ON o.order_id = s.order_id
JOIN protocols AS p ON p.protocol_id = s.protocol_id
GROUP BY p.body_region
ORDER BY stat_pct DESC;</code></pre>

<p>Note the denominator: <code>COUNT(*)</code> counts every row in the group, and the numerators partition the same rows, so the percentages are guaranteed to sum to 100 across the priority categories — provided no row has a NULL priority. If priority were nullable, the three numerators would not cover every row and the percentages would sum to less than 100. That discrepancy is a data-quality signal, not a rounding error.</p>

<div class="note">Data-engineering reason: pivoting in SQL keeps the transformation declarative, version-controlled and testable. Pivoting in a spreadsheet keeps it in one person's head. When the definition of "STAT" changes, you want one diff in one model, not eleven workbooks.</div>

<h3>Avoiding the CASE-monster</h3>
<p>Conditional aggregation is elegant up to about a dozen columns. Beyond that, prefer grouping by the category and letting the presentation layer pivot it. A 40-column query with repeated <code>CASE</code> blocks is a maintenance liability: a renamed priority value breaks it in 40 places and tests none of them.</p>

<p>One more pattern earns its place: bucketing a continuous measure with <code>CASE</code> and then aggregating the buckets. Turn report turnaround hours into service-level bands — within four hours, within a day, within three days, beyond — and you have an SLA table rather than an average that hides the tail.</p>
`,
      exercise: {
        prompt: 'Produce one row per scanner showing total completed studies, the number with a critical finding in the report, and the critical-finding rate as a percentage rounded to one decimal. Use conditional aggregation and an inner join to reports.',
        hint: 'Join studies to reports on study_id, group by scanner_id, count rows for the total, and sum a CASE on r.critical_finding = 1. Multiply by 100.0 before dividing.',
        solution: `SELECT
  s.scanner_id,
  COUNT(*) AS studies_with_reports,
  SUM(CASE WHEN r.critical_finding = 1 THEN 1 ELSE 0 END) AS critical_reports,
  ROUND(100.0 * SUM(CASE WHEN r.critical_finding = 1 THEN 1 ELSE 0 END) / COUNT(*), 1) AS critical_pct
FROM studies AS s
JOIN reports AS r ON r.study_id = s.study_id
GROUP BY s.scanner_id
ORDER BY critical_pct DESC;`
      }
    },
    {
      id: 'l4', title: 'GROUP BY, HAVING and the One-Row KPI Card', minutes: 34,
      body: `
<p>Aggregation collapses many rows into fewer. The mental model that prevents most errors is: <code>WHERE</code> filters rows <em>before</em> grouping, <code>GROUP BY</code> defines the groups, and <code>HAVING</code> filters groups <em>after</em> aggregation. Every column in the SELECT list must either be a grouping key or an aggregate — SQLite is permissive about this and will happily give you an arbitrary row's value, which is a bug you cannot see until a clinician spots it.</p>

<h3>Counting has three different answers</h3>
<p>Choose deliberately, because the choice changes the denominator of every rate you publish.</p>

<pre><code class="language-sql">SELECT
  COUNT(*)                          AS all_rows,
  COUNT(height_cm)                  AS rows_with_height,
  COUNT(DISTINCT sex)               AS distinct_sex_values,
  COUNT(DISTINCT patient_id)        AS distinct_patients,
  COUNT(*) - COUNT(height_cm)       AS missing_heights
FROM patients;</code></pre>

<p><code>COUNT(*)</code> counts rows. <code>COUNT(column)</code> counts non-NULL values, so it silently answers a different question. <code>COUNT(DISTINCT column)</code> counts distinct non-NULL values. The last expression is a compact completeness check you can put in a data-quality test: how many records are missing a field that the protocol requires.</p>

<pre><code class="language-sql">SELECT
  COUNT(*)                                    AS series_rows,
  COUNT(DISTINCT study_id)                    AS studies,
  ROUND(1.0 * COUNT(*) / COUNT(DISTINCT study_id), 1) AS series_per_study
FROM series;</code></pre>

<p>That ratio is a cardinality check disguised as a metric. If it suddenly doubles, you have either changed clinical practice or introduced duplicate series rows in the pipeline.</p>

<h3>HAVING: filtering the aggregate, not the rows</h3>
<p>You cannot test an aggregate in <code>WHERE</code>, because the aggregate does not exist yet. <code>HAVING</code> is evaluated after grouping. A useful rule: if the condition mentions an aggregate function or an alias defined as one, it belongs in <code>HAVING</code>.</p>

<pre><code class="language-sql">SELECT
  sr.sequence_type,
  COUNT(*) AS series_runs,
  SUM(sr.is_repeated) AS repeats,
  ROUND(100.0 * SUM(sr.is_repeated) / COUNT(*), 1) AS repeat_pct
FROM series AS sr
JOIN studies AS s ON s.study_id = sr.study_id
WHERE s.status = 'COMPLETED'
GROUP BY sr.sequence_type
HAVING COUNT(*) >= 100
   AND 100.0 * SUM(sr.is_repeated) / COUNT(*) > 6
ORDER BY repeat_pct DESC;</code></pre>

<p>The row filter (<code>status</code>) belongs in <code>WHERE</code>; the volume floor and the rate threshold belong in <code>HAVING</code>. Putting <code>status</code> in <code>HAVING</code> would still work in SQLite but forces the engine to group rows that will be discarded, and it obscures intent for the next reader.</p>

<h3>The one-row KPI card</h3>
<p>Executive dashboards begin with a single row of headline numbers. Written as a query with no GROUP BY, all aggregates collapse to one row — and every count needs the same filter discipline.</p>

<pre><code class="language-sql">SELECT
  COUNT(*)                                                   AS completed_studies,
  COUNT(DISTINCT patient_id)                                 AS patients_imaged,
  ROUND(AVG((julianday(ended_at) - julianday(started_at)) * 60), 1) AS mean_minutes,
  ROUND(100.0 * SUM(CASE WHEN status = 'ABORTED' THEN 1 ELSE 0 END) / COUNT(*), 2) AS abort_pct
FROM studies
WHERE started_at >= '2025-01-01' AND started_at < '2026-01-01';</code></pre>

<div class="warn">This card is internally inconsistent as written: the completed_studies count includes aborted rows while the alias claims otherwise, and the abort percentage needs them. That is exactly the kind of quiet mismatch a reviewer catches and a dashboard never does. Either filter in a CTE and compute the percentage against a separate unfiltered count, or name the column for what it actually counts.</div>

<p>The fix is a two-CTE pattern: one CTE aggregates the whole period (the denominator), another aggregates the completed subset (the numerator), and the final SELECT joins them on a constant. You will see that pattern again in the capstone, where every KPI has to survive an auditor asking "what exactly is the denominator?"</p>

<h3>Aggregates and NULL, definitively</h3>
<ul>
<li><code>SUM</code>, <code>AVG</code>, <code>MIN</code>, <code>MAX</code> ignore NULL inputs.</li>
<li><code>SUM</code> over zero non-NULL rows returns NULL, not 0. Use <code>COALESCE(SUM(x), 0)</code> when a report needs a zero.</li>
<li><code>COUNT(*)</code> counts rows including all-NULL ones; <code>COUNT(col)</code> does not.</li>
<li>Grouping treats all NULLs as one group, so NULL behaves like a category in <code>GROUP BY</code> even though it is not one in comparisons.</li>
</ul>

<p>These rules explain most "the dashboard says zero but the data says otherwise" incidents. Write them on a sticky note; they will outlast the framework you are using this year.</p>
`,
      exercise: {
        prompt: 'For each technologist, return the number of completed studies, the mean study duration in minutes rounded to one decimal, and the number of distinct patients. Include only technologists with at least 20 completed studies, ordered by mean duration descending.',
        hint: 'Group by technologist_id, count rows, average the julianday difference times 60, and use COUNT(DISTINCT patient_id). The volume threshold goes in HAVING.',
        solution: `SELECT
  technologist_id,
  COUNT(*) AS completed_studies,
  ROUND(AVG((julianday(ended_at) - julianday(started_at)) * 24 * 60), 1) AS mean_minutes,
  COUNT(DISTINCT patient_id) AS distinct_patients
FROM studies
WHERE status = 'COMPLETED'
GROUP BY technologist_id
HAVING COUNT(*) >= 20
ORDER BY mean_minutes DESC;`
      }
    }
  ],
  quiz: [
    { q: 'In SQLite, what does SELECT 3650 / 60 return?', options: ['60.833333', '60', '61', 'NULL'], answer: 1, why: 'Both operands are integers, so SQLite performs integer division and truncates the fractional part. Divide by 60.0 or cast an operand first.' },
    { q: 'Which expression gives the minutes between two ISO timestamp columns?', options: ['ended_at - started_at', '(julianday(ended_at) - julianday(started_at)) * 24 * 60', 'strftime("%M", ended_at) - strftime("%M", started_at)', 'DATEDIFF(minute, started_at, ended_at)'], answer: 1, why: 'Timestamps are text; julianday converts them to fractional days, and multiplying by 24 * 60 gives minutes. DATEDIFF is not a SQLite function.' },
    { q: 'You want the number of studies per protocol, counting only protocols with more than 50 studies. Where does the 50 filter go?', options: ['WHERE COUNT(*) > 50', 'HAVING COUNT(*) > 50', 'WHERE studies > 50 after aliasing', 'In an outer query only'], answer: 1, why: 'Aggregate conditions are evaluated after grouping, so they belong in HAVING. WHERE cannot see aggregate results.' },
    { q: 'What does COUNT(height_cm) return compared with COUNT(*)?', options: ['The same number always', 'The number of rows where height_cm is not NULL', 'The number of distinct heights', 'An error'], answer: 1, why: 'COUNT(column) skips NULLs. COUNT(DISTINCT height_cm) would count distinct non-NULL values.' },
    { q: 'A rate is computed as 100 * SUM(is_repeated) / COUNT(*). Why might it show 0 when repeats clearly exist?', options: ['SUM ignores NULLs', 'Integer division truncates the result below 1 percent', 'COUNT(*) excludes repeated series', 'is_repeated is stored as text'], answer: 1, why: 'With integer operands the ratio truncates. Write 100.0 or cast the numerator to REAL.' }
  ],
  lab: {
    title: 'Lab 3 — The Monthly Operations Card',
    brief: 'Build the one-page monthly operations card that the imaging manager reviews. For each month of 2025 produce: completed studies, distinct patients, mean table-occupancy minutes, aborted studies, and the share of studies ordered STAT. Round all rates to one decimal. Order chronologically, then verify your denominators by cross-checking completed plus aborted against the raw study count.',
    starter: `SELECT
  strftime('%Y-%m', s.started_at) AS month,
  COUNT(*) AS studies,
  COUNT(DISTINCT s.patient_id) AS patients,
  ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 24 * 60), 1) AS mean_minutes
FROM studies AS s
WHERE s.started_at >= '2025-01-01' AND s.started_at < '2026-01-01'
GROUP BY month
ORDER BY month;`,
    checks: [
      'Every month in 2025 appears and the counts are plausible for a four-scanner network',
      'STAT share is computed with 100.0 and a CASE expression, not with a separate query',
      'The completed + aborted counts reconcile with the total study count for at least one month',
      'You can state the exact denominator used for the STAT percentage in one sentence',
    ]
  }
});
