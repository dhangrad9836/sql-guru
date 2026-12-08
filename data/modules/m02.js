window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm02',
  part: 'I',
  number: 2,
  title: 'Precision Filtering: NULL, Patterns and Time',
  tagline: 'The three places filters quietly lie: missing values, text that looks equal but is not, and timestamps that are strings pretending to be dates.',
  hours: 4,
  level: 'Foundation',
  outcomes: [
    'Reason about NULL with three-valued logic and choose IS NULL, COALESCE or NULLIF deliberately.',
    'Use IN, BETWEEN and LIKE without falling into their boundary and wildcard traps.',
    'Bucket imaging activity by day, week and month using SQLite date functions.',
    'Segment populations with CASE and sort results so the important rows surface first.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'NULL: The Value That Is Not There',
      minutes: 30,
      body: `
<p>In an imaging extract, NULL means &quot;we do not know&quot;. A patient's height is NULL because nobody measured it, not because they are zero centimetres tall. A report's <code>addendum_at</code> is NULL because no addendum was issued, which is a reassuring fact rather than a missing one. Both are absences, and neither can be compared with <code>=</code>.</p>
<p>SQL uses three-valued logic. A comparison is true, false, or unknown. <code>NULL = NULL</code> is unknown, and <code>WHERE</code> only keeps rows where the condition is true, so unknown rows are silently dropped. This is why <code>WHERE addendum_at = NULL</code> returns nothing at all — not an error, just an empty result that looks like an answer.</p>
<h3>The correct tests</h3>
<pre><code class="language-sql">SELECT COUNT(*) AS reports_with_addendum
FROM reports
WHERE addendum_at IS NOT NULL;</code></pre>
<p>Use <code>IS NULL</code> and <code>IS NOT NULL</code>. Never <code>= NULL</code>. And check whether the absence is a fact you want to include or exclude: for a turnaround-time metric, a report with no final timestamp cannot be measured, so it must be excluded from the denominator and reported separately as &quot;unreported&quot;.</p>
<h3>COALESCE: supply a fallback</h3>
<p><code>COALESCE</code> returns the first non-NULL argument. It is how you make a display column robust without pretending the data was there.</p>
<pre><code class="language-sql">SELECT patient_id,
       COALESCE(height_cm, 0)    AS height_display,
       COALESCE(weight_kg, 70.0) AS weight_assumed_kg
FROM patients
LIMIT 10;</code></pre>
<div class="warn"><strong>Do not impute silently in a metric.</strong> Substituting a default weight is fine for a display or a rough contrast estimate, but if you use it inside a published dose metric you have manufactured data. Keep the substitution in a clearly named column, and count how many rows were filled.</div>
<h3>NULLIF: turn a sentinel into a real NULL</h3>
<p>Extracts often carry placeholders such as <code>'N/A'</code>, <code>-1</code> or an empty string. <code>NULLIF(value, sentinel)</code> converts them to NULL so the rest of your logic behaves.</p>
<pre><code class="language-sql">SELECT COUNT(*) AS rows_with_real_addendum
FROM reports
WHERE NULLIF(addendum_at, '') IS NOT NULL;</code></pre>
<h3>The NOT IN trap</h3>
<p>This one bites experienced people. If a subquery returns any NULL, <code>NOT IN</code> can evaluate to unknown for every row and return an empty set. The safe pattern is <code>NOT EXISTS</code>, which we cover properly with joins, or to exclude NULLs explicitly in the subquery.</p>
<pre><code class="language-sql">-- Fragile: returns nothing if the subquery ever yields a NULL
SELECT study_id FROM studies
WHERE study_id NOT IN (SELECT study_id FROM reports WHERE addendum_at IS NOT NULL);

-- Robust: no NULL semantics to trip over
SELECT s.study_id FROM studies AS s
WHERE NOT EXISTS (SELECT 1 FROM reports AS r WHERE r.study_id = s.study_id);</code></pre>
<h3>Aggregates ignore NULL, mostly</h3>
<p><code>COUNT(column)</code> counts non-NULL values; <code>COUNT(*)</code> counts rows. <code>AVG</code>, <code>SUM</code>, <code>MIN</code> and <code>MAX</code> skip NULLs. If every value is NULL, <code>SUM</code> returns NULL rather than zero, which is a meaningful difference in a report: no data is not the same as zero activity.</p>
<pre><code class="language-sql">SELECT COUNT(*)              AS all_studies,
       COUNT(technologist_id) AS with_technologist,
       COUNT(*) - COUNT(technologist_id) AS missing_technologist
FROM studies;</code></pre>
<p>That difference column is a data-quality metric you can publish. It turns an invisible absence into a number someone can act on.</p>
`,
      exercise: {
        prompt: 'Report the number of patients with a missing weight, the number with a missing height, and the percentage of completed studies that have no report row at all.',
        hint: 'Use SUM(CASE WHEN weight_kg IS NULL THEN 1 ELSE 0 END) for the first two. For the third, anti-join studies to reports with NOT EXISTS and divide by completed studies.',
        solution: `SELECT SUM(CASE WHEN weight_kg IS NULL THEN 1 ELSE 0 END) AS missing_weight,
       SUM(CASE WHEN height_cm IS NULL THEN 1 ELSE 0 END) AS missing_height
FROM patients;

SELECT COUNT(*) AS completed_studies,
       SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM reports r WHERE r.study_id = s.study_id)
                THEN 1 ELSE 0 END) AS without_report,
       ROUND(100.0 * SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM reports r WHERE r.study_id = s.study_id)
                THEN 1 ELSE 0 END) / COUNT(*), 1) AS pct_without_report
FROM studies AS s
WHERE s.status = 'COMPLETED';`,
      },
    },
    {
      id: 'l2',
      title: 'Sets, Ranges and Text That Looks Equal',
      minutes: 25,
      body: `
<p>Three operators do most of the filtering work in a clinical extract: <code>IN</code> for a set of discrete values, <code>BETWEEN</code> for a range, and <code>LIKE</code> for text patterns. Each has a boundary behaviour worth knowing before you rely on it in a report.</p>
<h3>IN is a readable OR</h3>
<pre><code class="language-sql">SELECT order_id, patient_id, priority, scheduled_for
FROM orders
WHERE priority IN ('URGENT', 'STAT')
  AND status = 'COMPLETED'
ORDER BY scheduled_for;</code></pre>
<p>Prefer <code>IN</code> to a chain of ORs: it is shorter, harder to mis-parenthesise, and it reads as the set membership it is. It is also easy to generate from a list in code, which is how parameterised dashboards filter by site or protocol.</p>
<h3>BETWEEN includes both ends</h3>
<p><code>BETWEEN '2025-01-01' AND '2025-03-31'</code> on a timestamp column quietly drops everything after midnight on 31 March, because the timestamp <code>2025-03-31 14:20:00</code> sorts after the string <code>2025-03-31</code>. This is not a bug in SQLite; it is a mismatch between a date and a timestamp.</p>
<pre><code class="language-sql">-- Wrong for timestamps: loses the last day after 00:00
SELECT COUNT(*) FROM studies
WHERE started_at BETWEEN '2025-03-01' AND '2025-03-31';

-- Right: half-open range on the timestamp, or truncate to a date first
SELECT COUNT(*) FROM studies
WHERE started_at >= '2025-03-01'
  AND started_at <  '2025-04-01';

SELECT COUNT(*) FROM studies
WHERE date(started_at) BETWEEN '2025-03-01' AND '2025-03-31';</code></pre>
<p>The half-open pattern <code>&gt;= start AND &lt; next_start</code> is the habit to keep. It has no boundary case, it works at every granularity, and it survives a change from monthly to daily windows.</p>
<h3>LIKE and its wildcards</h3>
<p><code>%</code> matches any number of characters, <code>_</code> exactly one. <code>LIKE</code> is case-insensitive for ASCII in SQLite.</p>
<pre><code class="language-sql">SELECT protocol_id, name
FROM protocols
WHERE name LIKE '%Spine%'
ORDER BY name;</code></pre>
<p>Leading wildcards prevent index use, which matters in Module 11 but rarely at this data size. More importantly, <code>LIKE '%brain%'</code> will also match a protocol called &quot;Whole brain and spine&quot;, so a name search is not a classification. For classification, use the coded column (<code>body_region</code>) rather than the free-text label.</p>
<div class="note"><strong>Referential labels are not keys.</strong> Protocol names get renamed, referrers get retyped with a stray space. Filter on identifiers where you can and on text only when you must, then check for near-duplicates with a grouped count before you build a metric on top of them.</div>
<h3>Text hygiene checks</h3>
<pre><code class="language-sql">SELECT referring_clinic,
       COUNT(*) AS patients,
       COUNT(DISTINCT TRIM(referring_clinic)) AS distinct_trimmed
FROM patients
GROUP BY referring_clinic
ORDER BY patients DESC;</code></pre>
<p>When <code>patients</code> and <code>distinct_trimmed</code> disagree across many rows, the extract has whitespace or case noise. <code>TRIM</code>, <code>UPPER</code> and <code>LOWER</code> are cheap defences; do them in the staging layer, not in every downstream query.</p>
<h3>Negation needs care</h3>
<p><code>&lt;&gt; 'COMPLETED'</code> excludes NULL statuses, because NULL comparisons are unknown. If you truly want &quot;everything that is not completed, including unknown&quot;, write <code>status IS NULL OR status &lt;&gt; 'COMPLETED'</code> — and then ask yourself whether unknown should really be there.</p>
`,
      exercise: {
        prompt: 'Return every completed study in July 2025 on the 3.0 T scanners only, with its duration in minutes. Use a half-open date range and join to scanners for field strength.',
        hint: 'Filter started_at >= \'2025-07-01\' AND started_at < \'2025-08-01\', join scanners on scanner_id, and filter field_strength_t = 3.0.',
        solution: `SELECT s.study_id,
       s.scanner_id,
       s.started_at,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440, 1) AS minutes
FROM studies AS s
JOIN scanners AS sc ON sc.scanner_id = s.scanner_id
WHERE s.status = 'COMPLETED'
  AND s.started_at >= '2025-07-01'
  AND s.started_at <  '2025-08-01'
  AND sc.field_strength_t = 3.0
ORDER BY s.started_at;`,
      },
    },
    {
      id: 'l3',
      title: 'Imaging Time: Buckets, Durations and the Month Trap',
      minutes: 30,
      body: `
<p>Almost every operational question has a time dimension: volume by month, turnaround by hour of day, utilisation by weekday. In SQLite, timestamps are ISO text, and the date functions are how you turn that text into groups you can count.</p>
<h3>The functions worth memorising</h3>
<ul>
<li><code>date(ts)</code> — the date part, <code>2025-03-14</code>.</li>
<li><code>time(ts)</code> — the time part.</li>
<li><code>strftime('%Y-%m', ts)</code> — a month bucket. Also <code>%Y-%W</code> for week, <code>%H</code> for hour, <code>%w</code> for weekday number.</li>
<li><code>julianday(ts)</code> — a fractional day number; subtract two to get a duration.</li>
<li><code>datetime(ts, '+7 days')</code> — date arithmetic, including modifiers like <code>'-1 month'</code> and <code>'start of month'</code>.</li>
</ul>
<pre><code class="language-sql">SELECT strftime('%Y-%m', started_at) AS month,
       COUNT(*) AS studies
FROM studies
WHERE status = 'COMPLETED'
GROUP BY month
ORDER BY month;</code></pre>
<p>That is the monthly volume spine. It is the first chart in almost every operations review, and the first place a missing month shows up as a gap in the series rather than a zero. A date spine, built in Module 6, is how you make missing months visible.</p>
<h3>Durations</h3>
<p>Durations are a subtraction, and the unit is your responsibility:</p>
<pre><code class="language-sql">SELECT ROUND(AVG((julianday(ended_at) - julianday(started_at)) * 1440), 1) AS avg_minutes,
       ROUND(MIN((julianday(ended_at) - julianday(started_at)) * 1440), 1) AS min_minutes,
       ROUND(MAX((julianday(ended_at) - julianday(started_at)) * 1440), 1) AS max_minutes
FROM studies
WHERE status = 'COMPLETED';</code></pre>
<p>Check the extremes before the average. A minimum of 0.2 minutes means two timestamps were copied from the same field; a maximum of 400 minutes means a study was left open overnight. Neither is a scanning insight; both are data-quality findings.</p>
<h3>Time of day and weekday</h3>
<pre><code class="language-sql">SELECT CAST(strftime('%H', started_at) AS INTEGER) AS hour_of_day,
       COUNT(*) AS studies
FROM studies
WHERE status = 'COMPLETED'
GROUP BY hour_of_day
ORDER BY hour_of_day;</code></pre>
<p><code>strftime('%w', ...)</code> gives 0 for Sunday through 6 for Saturday. This is how you test the claim that Monday mornings are chaos: group by weekday and hour, then compare against the rest of the week rather than eyeballing a single bad Monday.</p>
<h3>Three time traps</h3>
<p><strong>Strings sort lexically.</strong> ISO format is why that works. <code>DD/MM/YYYY</code> would sort by day of month and quietly ruin every trend chart.</p>
<p><strong>Time zones are not in the data.</strong> Our timestamps are naive local time. Two sites in different zones cannot be compared hour-for-hour without a stored offset. In a real warehouse, store UTC and convert at the presentation layer; record which zone the source used, or you will one day compare a scanner in Leeds with one in Dubai and believe the result.</p>
<p><strong>Months are not equal.</strong> February has fewer working days. A 12% drop in February volume is usually the calendar, not the service. Compare per working day, or use a rolling seven-day average, before drawing a conclusion.</p>
<div class="note"><strong>Rounding is a decision.</strong> A report turnaround of 23.9 hours is inside a 24-hour target; 24.1 is not. Round only at the presentation layer and never before a threshold test, or you will move cases across the line by accident.</div>
`,
      exercise: {
        prompt: 'Produce completed study volume per working day for each month of 2025, rounded to one decimal. Exclude Sundays, which are not scheduled in this service.',
        hint: 'Group by strftime(\'%Y-%m\', started_at), count studies, and divide by COUNT(DISTINCT date(started_at)) where strftime(\'%w\', started_at) <> \'0\'.',
        solution: `SELECT strftime('%Y-%m', started_at) AS month,
       COUNT(*) AS studies,
       COUNT(DISTINCT date(started_at)) AS active_days,
       ROUND(1.0 * COUNT(*) / COUNT(DISTINCT date(started_at)), 1) AS studies_per_active_day
FROM studies
WHERE status = 'COMPLETED'
  AND strftime('%w', started_at) <> '0'
GROUP BY month
ORDER BY month;`,
      },
    },
    {
      id: 'l4',
      title: 'CASE, Triage and Sorting With Intent',
      minutes: 30,
      body: `
<p><code>CASE</code> is SQL's if-then-else, and it is the most useful expression in analytics after the aggregate. It turns continuous measures into bands, codes into labels, and rows into columns.</p>
<h3>Searched CASE</h3>
<pre><code class="language-sql">SELECT study_id,
       started_at,
       CASE
         WHEN started_at < '2025-04-01' THEN 'Q1'
         WHEN started_at < '2025-07-01' THEN 'Q2'
         WHEN started_at < '2025-10-01' THEN 'Q3'
         ELSE 'Q4'
       END AS quarter
FROM studies
LIMIT 10;</code></pre>
<p>Conditions are evaluated top to bottom and the first match wins, so order is logic, not style. Put the most specific condition first.</p>
<h3>Banding a duration</h3>
<pre><code class="language-sql">SELECT CASE
         WHEN minutes <= 20 THEN '00-20'
         WHEN minutes <= 30 THEN '21-30'
         WHEN minutes <= 45 THEN '31-45'
         ELSE '46+'
       END AS duration_band,
       COUNT(*) AS studies
FROM (
  SELECT (julianday(ended_at) - julianday(started_at)) * 1440 AS minutes
  FROM studies
  WHERE status = 'COMPLETED'
)
GROUP BY duration_band
ORDER BY duration_band;</code></pre>
<p>The subquery is there because you cannot refer to a SELECT alias inside the same SELECT in standard SQL. The banding itself is the point: an average hides a bimodal distribution, and a histogram does not. Two departments can share an average of 30 minutes while one runs a tight list and the other swings between 15 and 60.</p>
<h3>Simple CASE for code mapping</h3>
<pre><code class="language-sql">SELECT priority,
       CASE priority
         WHEN 'STAT'   THEN 1
         WHEN 'URGENT' THEN 2
         ELSE 3
       END AS urgency_rank,
       COUNT(*) AS orders
FROM orders
GROUP BY priority
ORDER BY urgency_rank;</code></pre>
<h3>Sorting: NULLs, ties and presentation</h3>
<p>SQLite puts NULL first in ascending order. When sorting by a column that can be NULL, be explicit: <code>ORDER BY addendum_at NULLS LAST</code>. And always add a deterministic tiebreaker such as <code>study_id</code>, or pagination will eventually show the same row twice and skip another.</p>
<pre><code class="language-sql">SELECT report_id, study_id, final_at
FROM reports
ORDER BY final_at DESC, report_id
LIMIT 20 OFFSET 0;</code></pre>
<p>That <code>ORDER BY ... LIMIT ... OFFSET</code> form is how dashboards page through a drill list. It is fine for a few hundred rows and a poor plan for a million; the performance module explains why and what to do instead.</p>
<div class="note"><strong>Presentation is analysis.</strong> Sorting a breach list by hours-over-target, rather than by date, changes what a director does on Monday morning. Choose the sort that ranks by harm, not the one that is easiest to write.</div>
<h3>Nulls in CASE</h3>
<p><code>CASE WHEN weight_kg &gt; 100 THEN ...</code> sends NULL weights to the ELSE branch. That is often what you want, but say so in a comment, because a reader cannot tell deliberate handling from an oversight.</p>
`,
      exercise: {
        prompt: 'Build a triage list of completed studies whose report turnaround exceeded 24 hours. Show study id, scanner, the reporting radiologist, hours to final report and a severity band (24-36 h = amber, over 36 h = red), worst first.',
        hint: 'Join studies to reports, compute (julianday(final_at) - julianday(ended_at)) * 24, filter > 24, then band with CASE.',
        solution: `SELECT s.study_id,
       s.scanner_id,
       r.radiologist_id,
       ROUND((julianday(r.final_at) - julianday(s.ended_at)) * 24, 1) AS hours_to_final,
       CASE
         WHEN (julianday(r.final_at) - julianday(s.ended_at)) * 24 > 36 THEN 'red'
         ELSE 'amber'
       END AS severity
FROM studies AS s
JOIN reports AS r ON r.study_id = s.study_id
WHERE s.status = 'COMPLETED'
  AND (julianday(r.final_at) - julianday(s.ended_at)) * 24 > 24
ORDER BY hours_to_final DESC;`,
      },
    },
  ],
  quiz: [
    {
      q: 'Why does WHERE addendum_at = NULL return no rows?',
      options: [
        'Because no report has an addendum',
        'Because comparing with NULL yields unknown, and WHERE keeps only true',
        'Because addendum_at is a text column',
        'Because SQLite does not support NULL',
      ],
      answer: 1,
      why: 'Three-valued logic: the comparison is unknown, not true, so every row is filtered out. Use IS NULL.',
    },
    {
      q: 'A BETWEEN filter on started_at for March loses the last day. What is the fix?',
      options: [
        'Use LIKE instead',
        'Add one day to the upper bound and use a half-open range',
        'Cast the column to INTEGER',
        'Use DISTINCT',
      ],
      answer: 1,
      why: 'BETWEEN on a timestamp with a date string excludes everything after midnight. Use >= start AND < next_period_start.',
    },
    {
      q: 'COUNT(column) differs from COUNT(*) because:',
      options: [
        'COUNT(column) skips NULLs',
        'COUNT(*) skips duplicates',
        'COUNT(column) counts distinct values automatically',
        'They are always identical',
      ],
      answer: 0,
      why: 'COUNT(column) counts non-NULL values; COUNT(*) counts rows. The difference is a useful data-quality signal.',
    },
    {
      q: 'What does strftime(\'%Y-%m\', started_at) give you?',
      options: ['A month number 1-12', 'A text bucket like 2025-03', 'The day of week', 'A Julian day number'],
      answer: 1,
      why: 'It formats the timestamp into a sortable year-month string, the standard monthly bucket.',
    },
    {
      q: 'Why add a tiebreaker like study_id to ORDER BY final_at DESC?',
      options: [
        'It makes the query faster',
        'It guarantees deterministic ordering so pagination does not repeat or skip rows',
        'It converts final_at to a date',
        'It removes NULLs',
      ],
      answer: 1,
      why: 'Ties in the sort key can be returned in any order, which makes LIMIT/OFFSET pagination unstable.',
    },
  ],
  lab: {
    title: 'The Monday morning triage',
    brief: 'Produce the list you would actually want at 08:00 on a Monday: yesterday\u2019s report breaches, sorted by harm, with the scanner, radiologist and severity band. Then count how many of last month\u2019s orders never became a study at all.',
    starter: `-- Report breaches in December 2025, worst first
SELECT s.study_id, s.scanner_id, r.radiologist_id,
       ROUND((julianday(r.final_at) - julianday(s.ended_at)) * 24, 1) AS hours_to_final,
       CASE WHEN (julianday(r.final_at) - julianday(s.ended_at)) * 24 > 36
            THEN 'red' ELSE 'amber' END AS severity
FROM studies AS s
JOIN reports AS r ON r.study_id = s.study_id
WHERE s.started_at >= '2025-12-01'
  AND s.started_at <  '2026-01-01'
  AND (julianday(r.final_at) - julianday(s.ended_at)) * 24 > 24
ORDER BY hours_to_final DESC;`,
    checks: [
      'Your date filters are half-open, with no BETWEEN on timestamps.',
      'You can explain why a report with no final_at cannot appear in this list.',
      'You can count orders without studies using NOT EXISTS, not NOT IN.',
      'You can state the denominator you would use for a breach rate.',
    ],
  },
});
