window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm08',
  part: 'III',
  number: 8,
  title: 'Window Functions II and Analytical Patterns',
  tagline: 'Percentiles, pivots, sessions, cohorts and funnels — the analytical vocabulary of an operations report.',
  hours: 5,
  level: 'Advanced',
  outcomes: [
    'Compute medians and p90 values in SQLite without a percentile function',
    'Pivot categorical rows into columns with conditional aggregation and compute share of total',
    'Detect consecutive runs (gaps and islands) and group acquisitions into sessions',
    'Measure cohort retention, funnel conversion and top-N per group with stable denominators',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Percentiles Without a Percentile Function',
      minutes: 30,
      body: `
<p>Report turnaround time is the first operational metric every imaging department argues about, and the mean is the wrong statistic for it. A handful of reports signed the next morning drag the average upward; a handful signed in four minutes drag it downward. Neither tells you what a patient or a referrer experienced. Percentiles do: the median describes the typical case, and the ninetieth percentile describes the tail that breaches service level agreements.</p>
<p>SQLite does not ship <code>PERCENTILE_CONT</code> or <code>PERCENTILE_DISC</code>. This is not a limitation to work around with an extension; it is a reminder that a percentile is a ranking, and SQL already ranks well. There are three families of technique.</p>
<h3>The nearest-rank percentile</h3>
<p>Define p90 as the smallest value that is at least as large as ninety percent of the observations. Order the rows, number them, and pick the row at the right position:</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT r.report_id,
         (julianday(r.final_at) - julianday(r.preliminary_at)) * 24.0 AS hours
  FROM reports r
  WHERE r.final_at IS NOT NULL
),
ranked AS (
  SELECT hours,
         ROW_NUMBER() OVER (ORDER BY hours) AS rn,
         COUNT(*)     OVER ()               AS n
  FROM tat
)
SELECT ROUND(MIN(hours), 2) AS p90_hours
FROM ranked
WHERE rn >= 0.9 * n;</code></pre>
<p>The window functions are evaluated before the <code>WHERE</code> clause of the outer query, so <code>rn</code> and <code>n</code> are available as ordinary columns. Taking <code>MIN</code> over the qualifying rows returns the boundary observation rather than an average of it, which is the nearest-rank definition. If you prefer interpolation, take the value at <code>CAST(0.9 * n AS INTEGER)</code> and the next one and blend them; state the definition you chose in the metric catalogue.</p>
<h3>The median</h3>
<p>The median is the fiftieth percentile with a small twist: for an even number of rows, average the two central values. The classic trick uses integer division to select one row when the count is odd and two when it is even:</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT (julianday(final_at) - julianday(preliminary_at)) * 24.0 AS hours
  FROM reports
  WHERE final_at IS NOT NULL AND preliminary_at IS NOT NULL
),
ranked AS (
  SELECT hours,
         ROW_NUMBER() OVER (ORDER BY hours) AS rn,
         COUNT(*)     OVER ()               AS n
  FROM tat
)
SELECT ROUND(AVG(hours), 2) AS median_hours
FROM ranked
WHERE rn IN ((n + 1) / 2, (n + 2) / 2);</code></pre>
<p>Because both operands are integers, <code>(n + 1) / 2</code> performs integer division in SQLite. With an odd count the two expressions collapse to the same row; with an even count they select the two middle rows and <code>AVG</code> interpolates. Wrapping the condition inside <code>AVG(CASE WHEN ... THEN hours END)</code> is the version you want when you need several percentiles in one pass, because it lets one scan of the ranked set produce mean, median and p90 together.</p>
<h3>Tiles as a coarse distribution</h3>
<pre><code class="language-sql">WITH tat AS (
  SELECT (julianday(final_at) - julianday(preliminary_at)) * 24.0 AS hours
  FROM reports WHERE final_at IS NOT NULL
)
SELECT NTILE(10) OVER (ORDER BY hours) AS decile,
       COUNT(*)  AS reports,
       ROUND(MIN(hours), 1) AS decile_min,
       ROUND(MAX(hours), 1) AS decile_max
FROM tat
GROUP BY 1
ORDER BY 1;</code></pre>
<p><code>NTILE(10)</code> divides the ordered set into ten buckets of nearly equal size, so the boundary between decile nine and ten is a serviceable p90 and the whole table is a distribution you can show a department head. Do not use <code>NTILE</code> when the count is not divisible by the number of tiles and you need exact boundaries: bucket sizes differ by one row, so the printed edge moves with the row count. Rank arithmetic is exact; tiles are a presentation aid.</p>
<div class="note">A percentile without a documented population is a rumour. Write down the filter (final reports only, preliminary timestamp present, fiscal year 2025) next to the number, because the same 90th percentile computed over all reports and over reports with both timestamps can differ materially.</div>
<div class="warn">Do not compute <code>AVG(hours)</code> and call it typical. In the MOI data, turnaround has a long right tail from overnight and weekend reads. The mean sits above the median, and the gap between them is itself a useful signal about batching behaviour.</div>
`,
      exercise: {
        prompt: 'Produce one row per scanner for reports finalised in the first half of 2025, with the report count, the mean turnaround in hours, and the median turnaround in hours. Order by median descending so the slowest scanner appears first.',
        hint: 'Build a CTE at report grain with the hours expression, then a ranked CTE that partitions the row numbers and counts by scanner. The median condition uses integer division.',
        solution: `WITH tat AS (
  SELECT s.scanner_id,
         (julianday(r.final_at) - julianday(r.preliminary_at)) * 24.0 AS hours
  FROM reports r
  JOIN studies s ON s.study_id = r.study_id
  WHERE r.final_at IS NOT NULL
    AND r.preliminary_at IS NOT NULL
    AND r.final_at >= '2025-01-01'
    AND r.final_at <  '2025-07-01'
),
ranked AS (
  SELECT scanner_id,
         hours,
         ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY hours) AS rn,
         COUNT(*)     OVER (PARTITION BY scanner_id)               AS n
  FROM tat
)
SELECT scanner_id,
       COUNT(*) AS reports,
       ROUND(AVG(hours), 2) AS mean_hours,
       ROUND(AVG(CASE WHEN rn IN ((n + 1) / 2, (n + 2) / 2) THEN hours END), 2) AS median_hours
FROM ranked
GROUP BY scanner_id
ORDER BY median_hours DESC;`,
      },
    },
    {
      id: 'l2',
      title: 'Pivots, Shares and Month-over-Month Change',
      minutes: 30,
      body: `
<p>Every operations dashboard eventually shows a table with months down the side and categories across the top. SQL has no portable <code>PIVOT</code> keyword, and SQLite has none at all, so the transformation is done with conditional aggregation: one <code>CASE</code> expression per output column, wrapped in an aggregate, with a single <code>GROUP BY</code> as the row key.</p>
<pre><code class="language-sql">SELECT strftime('%Y-%m', s.started_at) AS month,
       COUNT(*) AS studies,
       SUM(CASE WHEN o.priority = 'STAT'    THEN 1 ELSE 0 END) AS stat_studies,
       SUM(CASE WHEN o.priority = 'URGENT'  THEN 1 ELSE 0 END) AS urgent_studies,
       SUM(CASE WHEN o.priority = 'ROUTINE' THEN 1 ELSE 0 END) AS routine_studies
FROM studies s
JOIN orders o ON o.order_id = s.order_id
WHERE s.status = 'COMPLETED'
  AND s.started_at >= '2025-01-01'
  AND s.started_at <  '2026-01-01'
GROUP BY 1
ORDER BY 1;</code></pre>
<p>Three properties make this reliable. First, <code>SUM(CASE ... THEN 1 ELSE 0 END)</code> counts rows that satisfy a predicate without filtering the other categories out. Second, the <code>ELSE 0</code> matters: without it, non-matching rows produce <code>NULL</code> and the sum is still correct but the column reads as nullable downstream. Third, the number of columns is fixed by the query text, so adding a category means editing the SQL. That is the honest trade: static columns for a report, long-format rows for exploration.</p>
<h3>Share of total without a self-join</h3>
<p>A window function can sit directly on top of an aggregate. <code>SUM(COUNT(*)) OVER ()</code> is the grand total of the grouped rows, which means the denominator arrives in the same pass as the numerator:</p>
<pre><code class="language-sql">SELECT p.body_region,
       COUNT(*) AS studies,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS pct_of_total
FROM studies s
JOIN protocols p ON p.protocol_id = s.protocol_id
WHERE s.status = 'COMPLETED'
GROUP BY p.body_region
ORDER BY studies DESC;</code></pre>
<p>Multiplying by <code>100.0</code> before dividing forces floating-point arithmetic. With <code>100 * COUNT(*) / SUM(...)</code> SQLite would still produce a real result because the divisor is a sum of integers and the division of two integers is integer division only when both are integers — but the habit of writing an explicit decimal is worth keeping, because the day you compute a ratio of two counts you will otherwise get zero.</p>
<h3>Month-over-month change</h3>
<p>Percentages of total are cross-sectional. Change over time needs the previous period's value in the same row, which is <code>LAG</code> applied after aggregation, never before:</p>
<pre><code class="language-sql">WITH monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  WHERE status = 'COMPLETED'
  GROUP BY 1
)
SELECT month,
       studies,
       LAG(studies) OVER (ORDER BY month) AS prev_month,
       studies - LAG(studies) OVER (ORDER BY month) AS change,
       ROUND(100.0 * (studies - LAG(studies) OVER (ORDER BY month))
             / LAG(studies) OVER (ORDER BY month), 1) AS pct_change
FROM monthly
ORDER BY month;</code></pre>
<p>Applying <code>LAG</code> to raw study rows would give the previous study, not the previous month. The CTE collapses the data to one row per period first; the window then operates on periods. This ordering discipline is the single most common source of errors in analytical SQL.</p>
<div class="note">For a year-over-year comparison you would write <code>LAG(studies, 12) OVER (ORDER BY month)</code>. MOI holds a single fiscal year, so the first twelve values come back null and the column teaches the syntax without producing a number you might misread. Lagging by an offset assumes a gap-free series; if a month has no studies at all, the row is missing and the offset points at the wrong month. Left-join a date spine whenever absence is possible.</div>
`,
      exercise: {
        prompt: 'For each site and each month of 2025, return completed study volume, the percentage of those studies that were STAT priority, and the change in volume against the previous month for that site.',
        hint: 'Aggregate first at month and site grain, computing STAT counts with a conditional aggregate. Wrap that in a second query and use LAG partitioned by site.',
        solution: `WITH monthly AS (
  SELECT strftime('%Y-%m', s.started_at) AS month,
         sc.site_id,
         COUNT(*) AS studies,
         SUM(CASE WHEN o.priority = 'STAT' THEN 1 ELSE 0 END) AS stat_studies
  FROM studies s
  JOIN orders  o  ON o.order_id   = s.order_id
  JOIN scanners sc ON sc.scanner_id = s.scanner_id
  WHERE s.status = 'COMPLETED'
    AND s.started_at >= '2025-01-01'
    AND s.started_at <  '2026-01-01'
  GROUP BY 1, 2
)
SELECT month,
       site_id,
       studies,
       ROUND(100.0 * stat_studies / studies, 1) AS stat_pct,
       studies - LAG(studies) OVER (PARTITION BY site_id ORDER BY month) AS mom_change
FROM monthly
ORDER BY site_id, month;`,
      },
    },
    {
      id: 'l3',
      title: 'Gaps and Islands, and Sessionising Scanner Activity',
      minutes: 35,
      body: `
<p>Two patterns underpin most operational event analysis. The first is finding consecutive runs in a sequence of dates or numbers. The second is grouping bursts of activity into sessions. Both are window-function problems, and both are routinely solved badly with cursors or application code.</p>
<h3>Consecutive days: the gaps-and-islands trick</h3>
<p>Suppose you want to know whether scanner downtime clusters into multi-day incidents or arrives as isolated nuisance calls. You have one row per incident with a start and end timestamp, and you want consecutive calendar days of downtime per scanner.</p>
<pre><code class="language-sql">WITH days AS (
  SELECT DISTINCT scanner_id, date(started_at) AS d
  FROM scanner_downtime
),
marked AS (
  SELECT scanner_id,
         d,
         CAST(julianday(d) AS INTEGER)
           - ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY d) AS grp
  FROM days
)
SELECT scanner_id,
       MIN(d)   AS island_start,
       MAX(d)   AS island_end,
       COUNT(*) AS consecutive_days
FROM marked
GROUP BY scanner_id, grp
HAVING COUNT(*) >= 2
ORDER BY consecutive_days DESC;</code></pre>
<p>The insight is arithmetic rather than syntax. For a run of consecutive dates, the day number increases by exactly one per row while <code>ROW_NUMBER</code> also increases by one, so their difference is constant within the run and changes at every gap. That constant becomes the grouping key. Any monotonic date axis works: Julian day, Unix epoch seconds divided by 86400, or a dense sequence of integers. The <code>DISTINCT</code> is essential; two incidents starting on the same day would otherwise contribute two rows for one day and break the arithmetic.</p>
<p>Change <code>date(started_at)</code> to <code>strftime('%Y-%W', ...)</code> and the same query finds consecutive weeks of downtime instead of days. Change it to the study date and it finds consecutive days on which a patient was scanned.</p>
<h3>Sessions: an inactivity threshold</h3>
<p>Scanner activity arrives as individual studies, but capacity is consumed in blocks: a list is running, then there is a gap for a difficult transfer or a coil change, then another list begins. A session is a maximal run of studies where no two consecutive acquisitions are more than thirty minutes apart.</p>
<pre><code class="language-sql">WITH ordered AS (
  SELECT scanner_id,
         study_id,
         started_at,
         julianday(started_at) * 1440.0 AS minute_axis,
         LAG(julianday(started_at) * 1440.0)
           OVER (PARTITION BY scanner_id ORDER BY started_at) AS prev_axis
  FROM studies
),
flagged AS (
  SELECT scanner_id, study_id, started_at,
         CASE WHEN prev_axis IS NULL
                OR minute_axis - prev_axis > 30 THEN 1 ELSE 0 END AS starts_session
  FROM ordered
),
sessions AS (
  SELECT scanner_id, study_id, started_at,
         SUM(starts_session) OVER (
           PARTITION BY scanner_id
           ORDER BY started_at
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS session_no
  FROM flagged
)
SELECT scanner_id, session_no,
       COUNT(*)        AS studies,
       MIN(started_at) AS first_start,
       MAX(started_at) AS last_start
FROM sessions
GROUP BY scanner_id, session_no
ORDER BY scanner_id, session_no;</code></pre>
<p>The flag marks the first row of every session. A running sum of that flag produces a session number that increments only at a boundary, which is the same idea as the island key but expressed as a cumulative counter. Every row between boundaries inherits the current counter value, so grouping by it recovers the session.</p>
<p>The threshold is a modelling decision, not a fact about the world. Thirty minutes suits a busy outpatient list where a delay beyond half an hour genuinely breaks the workflow. A trauma centre might use ten minutes; a research scanner running long functional sequences might use sixty. Record the number you chose, because changing it changes every downstream session metric and destroys comparability with last quarter's report.</p>
<div class="note">Both patterns depend on a total ordering. If two acquisitions share the same <code>started_at</code>, the window order is ambiguous and the flag can be computed in either direction. Add a deterministic tiebreaker such as <code>study_id</code> to the <code>ORDER BY</code> inside the window.</div>
`,
      exercise: {
        prompt: 'For acquisitions in the fourth quarter of 2025, group each scanner\'s studies into sessions using a thirty-minute inactivity threshold. Return one row per scanner with the number of sessions and the average number of studies per session, busiest scanner first.',
        hint: 'Compute a minute axis from julianday, lag it per scanner, flag session starts, then take a cumulative sum as the session number. Aggregate twice: first per session, then per scanner.',
        solution: `WITH ordered AS (
  SELECT scanner_id,
         study_id,
         started_at,
         julianday(started_at) * 1440.0 AS minute_axis
  FROM studies
  WHERE started_at >= '2025-10-01'
    AND started_at <  '2026-01-01'
),
flagged AS (
  SELECT scanner_id, started_at,
         CASE WHEN minute_axis - LAG(minute_axis) OVER (
                       PARTITION BY scanner_id ORDER BY started_at, study_id) > 30
                OR LAG(minute_axis) OVER (
                       PARTITION BY scanner_id ORDER BY started_at, study_id) IS NULL
              THEN 1 ELSE 0 END AS starts_session
  FROM ordered
),
numbered AS (
  SELECT scanner_id, started_at,
         SUM(starts_session) OVER (
           PARTITION BY scanner_id
           ORDER BY started_at
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS session_no
  FROM flagged
)
SELECT scanner_id,
       COUNT(DISTINCT session_no) AS sessions,
       ROUND(1.0 * COUNT(*) / COUNT(DISTINCT session_no), 1) AS studies_per_session
FROM numbered
GROUP BY scanner_id
ORDER BY sessions DESC;`,
      },
    },
    {
      id: 'l4',
      title: 'Cohorts, Funnels and Top-N per Group',
      minutes: 35,
      body: `
<p>The analytical patterns in this lesson answer questions about populations rather than rows: of the patients who first came to us in March, how many returned within ninety days? Where in the referral pathway do orders leak away? Which three protocols dominate each scanner's workload? Each pattern has a denominator that must be defined deliberately.</p>
<h3>Cohort retention</h3>
<p>A cohort is a group of entities defined by a shared first event. Here the cohort is patients grouped by the month of their first completed study, and the outcome is a return visit within ninety days.</p>
<pre><code class="language-sql">WITH first_visit AS (
  SELECT patient_id, MIN(date(started_at)) AS first_day
  FROM studies
  WHERE status = 'COMPLETED'
  GROUP BY patient_id
),
returns AS (
  SELECT f.patient_id,
         strftime('%Y-%m', f.first_day) AS cohort_month,
         MAX(CASE WHEN julianday(s.started_at) - julianday(f.first_day)
                       BETWEEN 1 AND 90
                  THEN 1 ELSE 0 END) AS returned_90d
  FROM first_visit f
  JOIN studies s
    ON s.patient_id = f.patient_id
   AND s.status = 'COMPLETED'
  GROUP BY f.patient_id, cohort_month
)
SELECT cohort_month,
       COUNT(*)                        AS patients,
       SUM(returned_90d)               AS returned,
       ROUND(100.0 * SUM(returned_90d) / COUNT(*), 1) AS retention_pct
FROM returns
GROUP BY cohort_month
ORDER BY cohort_month;</code></pre>
<p>Three decisions are embedded in that query. The lower bound of one day excludes the first study itself, which would otherwise count every patient as retained. The ninety-day window is measured in days between timestamps, not in calendar months, so a return in early April still counts for a March cohort. And the denominator is patients in the cohort, not studies, so a patient scanned four times contributes one row to the numerator. Change any of those and the retention number moves; that is why cohort definitions belong in a written metric definition rather than in a query someone inherits.</p>
<h3>Funnel conversion</h3>
<p>A funnel counts how many entities reach each stage of a process. With one row per order, the stages can be counted with conditional aggregates over the same table, or with correlated scalar subqueries when the stages live in different tables:</p>
<pre><code class="language-sql">SELECT
  (SELECT COUNT(*) FROM orders) AS ordered,
  (SELECT COUNT(*) FROM orders WHERE scheduled_for IS NOT NULL) AS scheduled,
  (SELECT COUNT(*) FROM orders o
    WHERE EXISTS (SELECT 1 FROM studies s WHERE s.order_id = o.order_id)) AS attended,
  (SELECT COUNT(DISTINCT r.study_id) FROM reports r) AS reported;</code></pre>
<p>Read it as a sequence of filters, each narrowing the population. Presenting it as a single row is convenient for a dashboard, and it makes the drop between stages explicit. If you need the drop as a percentage, wrap the whole statement in a CTE and divide adjacent columns; do not recompute the counts.</p>
<h3>Top-N per group</h3>
<p>Ranking inside a partition, then filtering on the rank, is the standard way to answer a per-group top-N question without a correlated subquery per group:</p>
<pre><code class="language-sql">WITH counted AS (
  SELECT s.scanner_id,
         p.name AS protocol,
         COUNT(*) AS studies
  FROM studies s
  JOIN protocols p ON p.protocol_id = s.protocol_id
  WHERE s.status = 'COMPLETED'
  GROUP BY s.scanner_id, p.name
),
ranked AS (
  SELECT scanner_id, protocol, studies,
         ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY studies DESC, protocol) AS rn,
         SUM(studies)  OVER (PARTITION BY scanner_id) AS scanner_total
  FROM counted
)
SELECT scanner_id, protocol, studies,
       ROUND(100.0 * studies / scanner_total, 1) AS pct_of_scanner
FROM ranked
WHERE rn <= 3
ORDER BY scanner_id, rn;</code></pre>
<p>The tiebreaker <code>protocol</code> inside the window makes the result reproducible when two protocols have the same count; without it, a rerun can swap rows three and four. <code>SUM(studies) OVER (PARTITION BY scanner_id)</code> is the scanner's total across all protocols, computed before the rank filter, so the percentage is a true share rather than a share of the top three.</p>
<div class="warn">Do not filter on a window alias in the same <code>SELECT</code> that defines it. <code>WHERE rn <= 3</code> works only because <code>rn</code> was materialised in a CTE. In SQLite the <code>WHERE</code> clause is evaluated before window functions, so the alias would not exist yet.</div>
`,
      exercise: {
        prompt: 'For each scanner, return its three highest-volume protocols with study counts and each protocol\'s percentage of that scanner\'s total completed studies.',
        hint: 'Count at scanner and protocol grain, add ROW_NUMBER and SUM window functions partitioned by scanner, then filter on the rank in an outer query.',
        solution: `WITH counted AS (
  SELECT s.scanner_id,
         p.name AS protocol,
         COUNT(*) AS studies
  FROM studies s
  JOIN protocols p ON p.protocol_id = s.protocol_id
  WHERE s.status = 'COMPLETED'
  GROUP BY s.scanner_id, p.name
),
ranked AS (
  SELECT scanner_id,
         protocol,
         studies,
         ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY studies DESC, protocol) AS rn,
         SUM(studies)  OVER (PARTITION BY scanner_id) AS scanner_total
  FROM counted
)
SELECT scanner_id,
       protocol,
       studies,
       ROUND(100.0 * studies / scanner_total, 1) AS pct_of_scanner
FROM ranked
WHERE rn <= 3
ORDER BY scanner_id, rn;`,
      },
    },
  ],
  quiz: [
    {
      q: 'SQLite has no PERCENTILE_CONT. Which approach gives a nearest-rank p90?',
      options: [
        'AVG of the top ten percent of values',
        'Order the values, number the rows, and take the minimum value whose row number is at least 0.9 times the row count',
        'NTILE(90) followed by a MAX',
        'Multiply the mean by 0.9',
      ],
      answer: 1,
      why: 'Nearest-rank percentiles are positional: rank the rows and read the boundary observation. Averaging the top decile is a different statistic entirely.',
    },
    {
      q: 'Why is the median preferred to the mean for report turnaround time?',
      options: [
        'The median is easier to compute in SQL',
        'The median always equals the SLA threshold',
        'Turnaround has a long right tail, so the mean is pulled up by a small number of very late reports',
        'The mean ignores nulls and the median does not',
      ],
      answer: 2,
      why: 'A skewed distribution is better summarised by a positional statistic. The mean describes total workload divided by count, not the typical experience.',
    },
    {
      q: 'In the gaps-and-islands pattern, why does subtracting ROW_NUMBER from the day number produce a constant per consecutive run?',
      options: [
        'Because both increase by exactly one per row inside a run, so their difference cannot change until a date is missing',
        'Because ROW_NUMBER resets at every gap',
        'Because SQLite stores dates as integers',
        'Because the difference is always the same for every scanner',
      ],
      answer: 0,
      why: 'The row number is dense by definition; the date axis is dense only inside a run. Their difference therefore changes exactly where the sequence breaks.',
    },
    {
      q: 'When computing a three-month cohort retention rate, which denominator is correct?',
      options: [
        'All studies performed in the three months',
        'All patients who had any study ever',
        'Patients whose first completed study fell in the cohort month',
        'The number of reports signed in the cohort month',
      ],
      answer: 2,
      why: 'A cohort is defined by the first event. Using all patients, or all studies, mixes prevalent and incident populations and inflates or deflates the rate.',
    },
    {
      q: 'What does SUM(COUNT(*)) OVER () compute in a grouped query?',
      options: [
        'The count of distinct groups',
        'The total of the grouped counts across all groups, available on every output row',
        'A running total in group order',
        'The count of rows in the largest group',
      ],
      answer: 1,
      why: 'The aggregate collapses rows first; the window then sums those aggregated values over the whole result, giving a share-of-total denominator without a self-join.',
    },
  ],
  lab: {
    title: 'Lab 8 — The Service-Level Percentile Pack',
    brief: 'Build the turnaround section of the intelligence report: per scanner and month, the report count, median, p90, and the month-over-month change in p90. Filter to finalised reports with both timestamps, exclude addenda from the timing, and order so the worst p90 appears first. Then extend it with a decile distribution for the slowest scanner.',
    starter: `WITH tat AS (
  SELECT s.scanner_id,
         strftime('%Y-%m', r.final_at) AS month,
         (julianday(r.final_at) - julianday(r.preliminary_at)) * 24.0 AS hours
  FROM reports r
  JOIN studies s ON s.study_id = r.study_id
  WHERE r.final_at IS NOT NULL
    AND r.preliminary_at IS NOT NULL
    AND r.final_at >= '2025-01-01'
    AND r.final_at <  '2026-01-01'
),
ranked AS (
  SELECT scanner_id, month, hours,
         ROW_NUMBER() OVER (PARTITION BY scanner_id, month ORDER BY hours) AS rn,
         COUNT(*)     OVER (PARTITION BY scanner_id, month)               AS n
  FROM tat
)
SELECT scanner_id,
       month,
       COUNT(*) AS reports,
       ROUND(AVG(hours), 2) AS mean_hours,
       ROUND(AVG(CASE WHEN rn IN ((n + 1) / 2, (n + 2) / 2) THEN hours END), 2) AS median_hours,
       ROUND(MIN(CASE WHEN rn >= 0.9 * n THEN hours END), 2) AS p90_hours
FROM ranked
GROUP BY scanner_id, month
ORDER BY p90_hours DESC;`,
    checks: [
      'One row per scanner per month with at least one finalised report',
      'Median is never greater than p90 for the same group',
      'Report counts summed across months equal the filtered report total',
      'A second query returns ten deciles for the slowest scanner with non-overlapping ranges',
    ],
  },
});
