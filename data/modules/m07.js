window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm07',
  part: 'III',
  number: 7,
  title: 'Window Functions I: Ranking, Running Totals and Frames',
  tagline: 'Keep every row and still compute the comparison. Window functions are what make detailed operational data analysable without collapsing it.',
  hours: 7,
  level: 'Core',
  outcomes: [
    'Explain the difference between a GROUP BY aggregate and a window aggregate.',
    'Partition a metric by scanner, site, radiologist or patient correctly.',
    'Choose between ROW_NUMBER, RANK and DENSE_RANK for a given reporting question.',
    'Compute running totals, moving averages and period-to-date figures with explicit frames.',
    'Deduplicate a table to one row per key using ROW_NUMBER.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'A Window Is Not a Group',
      minutes: 35,
      body: `
<p><code>GROUP BY</code> answers "what is the total per scanner?" and in doing so throws away the individual studies. But most operational questions are comparative: this study against the scanner's average, this month against the running total, this report against every report by the same radiologist. You need the detail row and the summary at the same time. That is what a window function provides.</p>
<h3>The mechanics of OVER</h3>
<p>A window function is an aggregate followed by <code>OVER (...)</code>. The parentheses define the window: which rows the function can see for the current row. The result is attached to every row rather than collapsing them.</p>
<pre><code class="language-sql">SELECT s.study_id,
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440, 1) AS minutes,
       ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440)
             OVER (PARTITION BY s.scanner_id), 1) AS scanner_avg_minutes
FROM studies AS s
ORDER BY s.scanner_id, minutes DESC
LIMIT 40;</code></pre>
<p>Count the rows: the query returns the same number of studies you selected. The average did not consume them; it annotated them. Compare that with the <code>GROUP BY</code> version, which returns one row per scanner. Both are correct SQL; only one answers the question you were asked.</p>
<h3>PARTITION BY defines the peer group</h3>
<p><code>PARTITION BY</code> is to a window what <code>GROUP BY</code> is to an aggregate: it restarts the calculation for each group. Omit it and the window is the whole result set. Choose it badly and you will compute a correct number for the wrong peer group -- a 3 Tesla scanner's timing compared against a 1.5 Tesla backup is not a fair comparison.</p>
<pre><code class="language-sql">WITH per_scanner AS (
  SELECT scanner_id,
         COUNT(*) AS studies
  FROM studies
  GROUP BY scanner_id
)
SELECT scanner_id,
       studies,
       SUM(studies) OVER () AS fleet_studies,
       ROUND(100.0 * studies / SUM(studies) OVER (), 1) AS pct_of_fleet
FROM per_scanner
ORDER BY studies DESC;</code></pre>
<p>Here the window is empty, so <code>SUM(studies) OVER ()</code> is the fleet total repeated on each row. This is the cleanest way to compute a share of total without a second query or a self-join.</p>
<h3>Windows run after grouping</h3>
<p>This is the detail that confuses people most. <code>WHERE</code> filters rows, <code>GROUP BY</code> collapses them, and window functions evaluate over the grouped result. That ordering is why you can put a window around an aggregate:</p>
<pre><code class="language-sql">SELECT strftime('%Y-%m', started_at) AS month,
       COUNT(*) AS studies,
       SUM(COUNT(*)) OVER (ORDER BY strftime('%Y-%m', started_at)) AS running_total
FROM studies
GROUP BY month
ORDER BY month;</code></pre>
<p><code>COUNT(*)</code> produces one number per month. <code>SUM(...) OVER (ORDER BY ...)</code> then adds those monthly numbers cumulatively. An <code>ORDER BY</code> inside <code>OVER</code> implies a default frame of "everything from the start of the partition up to and including the current row", which is exactly the running total you wanted.</p>
<div class="note">If a query errors with "misuse of aggregate", check the evaluation order. Window functions cannot appear in <code>WHERE</code> or <code>HAVING</code>, because those run before the window exists. Wrap the query in a CTE and filter outside it.</div>
<h3>A window is evaluated last</h3>
<p>Practical consequences worth memorising:</p>
<ul>
<li>You cannot filter on a window alias in the same <code>WHERE</code> clause. Use a CTE, then filter.</li>
<li><code>ORDER BY</code> inside <code>OVER</code> sorts the window, not the output. The result is unordered unless you also add an outer <code>ORDER BY</code>.</li>
<li>Window functions are not allowed in <code>GROUP BY</code> or <code>ON</code>, for the same reason.</li>
<li>Several windows in one query are fine, and they may differ in partitioning. <code>PARTITION BY scanner_id</code> and <code>PARTITION BY site_id</code> can coexist.</li>
</ul>
<h3>Why this matters beyond the query</h3>
<p>Window functions are the main reason analytics works on fact tables at the detail grain. A fact table keeps one row per study because every other metric can be derived from it with a window; if you pre-aggregate to scanner-day, you cannot get study-level comparisons back. The pattern "store at the finest grain, compute comparisons at query time" is a data engineering principle, not a SQL trick.</p>
`,
      exercise: {
        prompt: 'For every study, show study_id, scanner_id, its duration in minutes and the average duration on that scanner, both to one decimal. Also show the study duration as a percentage of the scanner total, rounded to one decimal. Keep one row per study.',
        hint: 'Use two window expressions partitioned by scanner_id: AVG for the benchmark and SUM for the denominator of the percentage. Do not group.',
        solution: `SELECT s.study_id,
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440, 1) AS minutes,
       ROUND(AVG((julianday(s.ended_at) - julianday(s.started_at)) * 1440)
             OVER (PARTITION BY s.scanner_id), 1) AS scanner_avg_minutes,
       ROUND(100.0 * (julianday(s.ended_at) - julianday(s.started_at)) * 1440
             / SUM((julianday(s.ended_at) - julianday(s.started_at)) * 1440)
               OVER (PARTITION BY s.scanner_id), 1) AS pct_of_scanner_minutes
FROM studies AS s
ORDER BY s.scanner_id, minutes DESC;`,
      },
    },
    {
      id: 'l2',
      title: 'Ranking: ROW_NUMBER, RANK, DENSE_RANK and NTILE',
      minutes: 35,
      body: `
<p>Ranking answers the question every operational review starts with: who is first, who is last, and who is nearly tied. SQL gives three ranking functions that differ only in how they treat ties, and choosing the wrong one changes the answer.</p>
<h3>The three functions</h3>
<table>
<thead><tr><th>Function</th><th>Ties</th><th>Next value after tie</th></tr></thead>
<tbody>
<tr><td>ROW_NUMBER()</td><td>Arbitrary but stable within the ORDER BY</td><td>Continues 1, 2, 3, 4</td></tr>
<tr><td>RANK()</td><td>Same rank for tied rows</td><td>Skips: 1, 2, 2, 4</td></tr>
<tr><td>DENSE_RANK()</td><td>Same rank for tied rows</td><td>Does not skip: 1, 2, 2, 3</td></tr>
</tbody>
</table>
<p>Here is the difference on real data, ranking report turnaround time within each radiologist:</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT report_id,
         radiologist_id,
         ROUND((julianday(final_at) - julianday(preliminary_at)) * 1440) AS tat_min
  FROM reports
)
SELECT radiologist_id,
       report_id,
       tat_min,
       ROW_NUMBER() OVER (PARTITION BY radiologist_id ORDER BY tat_min DESC) AS rn,
       RANK()       OVER (PARTITION BY radiologist_id ORDER BY tat_min DESC) AS rnk,
       DENSE_RANK() OVER (PARTITION BY radiologist_id ORDER BY tat_min DESC) AS dense_rnk
FROM tat
ORDER BY radiologist_id, rn
LIMIT 30;</code></pre>
<p>Where turnaround times are identical to the minute, <code>RANK</code> will show the gap and <code>DENSE_RANK</code> will not. Neither is wrong. "How many distinct turnaround durations are better than this one?" is a dense-rank question. "How many reports are ahead of this one in the queue?" is a row-number question.</p>
<h3>ROW_NUMBER is the deduplication tool</h3>
<p>The most important use of <code>ROW_NUMBER</code> has nothing to do with league tables. It is how you keep one row per key when an interface has sent duplicates. Number the rows within each study, newest first, and keep number one:</p>
<pre><code class="language-sql">WITH ranked AS (
  SELECT r.*,
         ROW_NUMBER() OVER (
           PARTITION BY r.study_id
           ORDER BY r.final_at DESC, r.report_id DESC
         ) AS rn
  FROM reports AS r
)
SELECT study_id, report_id, radiologist_id, final_at, word_count
FROM ranked
WHERE rn = 1
ORDER BY study_id
LIMIT 30;</code></pre>
<p>The schema intends one report per study, and in a clean extract you may never see a duplicate. Write the pattern anyway. Real interfaces resend messages, nightly loads overlap, and the difference between a correct report and a plausible one is often a <code>rn = 1</code> filter. Note the tie-breaker on <code>report_id</code>: without it, two reports with the same <code>final_at</code> are ordered arbitrarily and the kept row can change between runs. Determinism is a feature.</p>
<div class="warn">ROW_NUMBER without a deterministic ORDER BY is not stable. If two rows tie and you keep the first, a re-run on the same data can legitimately produce a different answer. Add a unique tie-breaker column.</div>
<h3>Top-N per group</h3>
<p>Ranking plus a filter is the standard top-N pattern. You cannot filter the rank in the same <code>WHERE</code>, so the CTE is mandatory:</p>
<pre><code class="language-sql">WITH protocol_volume AS (
  SELECT scanner_id,
         protocol_id,
         COUNT(*) AS studies
  FROM studies
  GROUP BY scanner_id, protocol_id
),
ranked AS (
  SELECT scanner_id,
         protocol_id,
         studies,
         ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY studies DESC, protocol_id) AS rn
  FROM protocol_volume
)
SELECT scanner_id, protocol_id, studies, rn
FROM ranked
WHERE rn &lt;= 3
ORDER BY scanner_id, rn;</code></pre>
<p>This is "the three busiest protocols on each scanner". Change <code>rn &lt;= 3</code> to <code>rn &lt;= 1</code> and you have each scanner's busiest protocol, ready to join back to the protocol name.</p>
<h3>NTILE: equal-sized buckets</h3>
<p><code>NTILE(n)</code> splits the ordered rows into <code>n</code> roughly equal groups. Use it for quartiles, deciles and any "top decile of days" style threshold:</p>
<pre><code class="language-sql">WITH scanner_day AS (
  SELECT scanner_id,
         date(started_at) AS day,
         COUNT(*) AS studies
  FROM studies
  GROUP BY scanner_id, day
)
SELECT scanner_id,
       day,
       studies,
       NTILE(4) OVER (ORDER BY studies DESC) AS volume_quartile
FROM scanner_day
ORDER BY studies DESC
LIMIT 30;</code></pre>
<p>Quartile 1 contains the busiest quarter of scanner-days. Unlike the ranking functions, <code>NTILE</code> divides rather than compares, so ties are split across bucket boundaries. That is acceptable for a capacity review and unacceptable for anything that must be auditable down to the row.</p>
<div class="note">For percentile values rather than buckets, use <code>PERCENT_RANK()</code> or <code>CUME_DIST()</code>, or compute a percentile with <code>NTILE</code> plus a per-bucket aggregate. Module 8 covers the distribution functions in depth.</div>
`,
      exercise: {
        prompt: 'For each radiologist, rank their reports by turnaround time (final_at minus preliminary_at, in minutes) from slowest to fastest and return only the three slowest per radiologist, with the ROW_NUMBER and DENSE_RANK values so ties are visible.',
        hint: 'Compute turnaround in a CTE, add ROW_NUMBER and DENSE_RANK partitioned by radiologist_id ordered by tat_min DESC, then filter on the row number in an outer query.',
        solution: `WITH tat AS (
  SELECT report_id,
         radiologist_id,
         ROUND((julianday(final_at) - julianday(preliminary_at)) * 1440) AS tat_min
  FROM reports
),
ranked AS (
  SELECT radiologist_id,
         report_id,
         tat_min,
         ROW_NUMBER() OVER (PARTITION BY radiologist_id ORDER BY tat_min DESC, report_id) AS rn,
         DENSE_RANK() OVER (PARTITION BY radiologist_id ORDER BY tat_min DESC) AS dense_rnk
  FROM tat
)
SELECT radiologist_id, report_id, tat_min, rn, dense_rnk
FROM ranked
WHERE rn <= 3
ORDER BY radiologist_id, rn;`,
      },
    },
    {
      id: 'l3',
      title: 'Looking Sideways: LAG, LEAD and First/Last Value',
      minutes: 30,
      body: `
<p>Self-joins can compare a row to its neighbours, but they are clumsy and expensive. <code>LAG</code> and <code>LEAD</code> reach directly to the previous or next row in an ordered window, which makes them the right tool for anything that changes over time.</p>
<h3>LAG and LEAD</h3>
<p><code>LAG(column, offset, default)</code> reads backwards; <code>LEAD</code> reads forwards. Both require an <code>ORDER BY</code> inside <code>OVER</code>, because "previous" is meaningless without an ordering.</p>
<pre><code class="language-sql">WITH visits AS (
  SELECT patient_id,
         study_id,
         started_at,
         LAG(started_at)  OVER (PARTITION BY patient_id ORDER BY started_at) AS prev_at,
         LEAD(started_at) OVER (PARTITION BY patient_id ORDER BY started_at) AS next_at
  FROM studies
)
SELECT patient_id,
       study_id,
       started_at,
       prev_at,
       next_at,
       ROUND(julianday(started_at) - julianday(prev_at), 1) AS days_since_prev,
       ROUND(julianday(next_at) - julianday(started_at), 1) AS days_to_next
FROM visits
WHERE prev_at IS NOT NULL
ORDER BY days_since_prev DESC
LIMIT 30;</code></pre>
<p>Every patient's first study has a <code>NULL</code> previous timestamp, and every last study has a <code>NULL</code> next one. That is expected, not missing data. Filtering <code>WHERE prev_at IS NOT NULL</code> restricts the output to genuine follow-up intervals.</p>
<div class="note">In SQLite, subtracting two ISO timestamps directly is not arithmetic -- they are text. <code>julianday()</code> converts each to a fractional day number, and the difference multiplied by 1440 gives minutes. Always state the unit in the alias.</div>
<h3>Detecting change, not just distance</h3>
<p>Comparing a row with the one before it turns a table of values into a table of changes. That is how you separate a steady process from one that stepped sideways:</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT radiologist_id,
         study_id,
         final_at,
         ROUND((julianday(final_at) - julianday(preliminary_at)) * 1440) AS tat_min
  FROM reports
),
with_prev AS (
  SELECT radiologist_id,
         study_id,
         final_at,
         tat_min,
         LAG(tat_min) OVER (PARTITION BY radiologist_id ORDER BY final_at) AS prev_tat
  FROM tat
)
SELECT radiologist_id,
       study_id,
       tat_min,
       prev_tat,
       tat_min - prev_tat AS delta_minutes
FROM with_prev
WHERE prev_tat IS NOT NULL
ORDER BY ABS(tat_min - prev_tat) DESC
LIMIT 25;</code></pre>
<p>Sorting by the absolute delta finds the biggest swings in either direction. Sorting by the signed delta finds deterioration. For an intelligence report, both views matter: the absolute one finds instability, the signed one finds drift.</p>
<h3>FIRST_VALUE and LAST_VALUE need a frame</h3>
<p>These functions return a value from the first or last row in the window. The default frame ends at the current row, so <code>LAST_VALUE</code> without an explicit frame returns the current row's value -- a classic mistake:</p>
<pre><code class="language-sql">SELECT patient_id,
       study_id,
       started_at,
       FIRST_VALUE(started_at) OVER (
         PARTITION BY patient_id ORDER BY started_at
       ) AS first_visit,
       LAST_VALUE(started_at) OVER (
         PARTITION BY patient_id
         ORDER BY started_at
         ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
       ) AS last_visit
FROM studies
ORDER BY patient_id, started_at
LIMIT 30;</code></pre>
<p>The <code>ROWS BETWEEN ... AND UNBOUNDED FOLLOWING</code> clause is what makes <code>LAST_VALUE</code> see the end of the partition. Without it, the value equals <code>started_at</code> for every row and the column looks suspiciously perfect.</p>
<h3>Practical rules</h3>
<ul>
<li>Always partition by the entity whose history you mean: patient, scanner, radiologist.</li>
<li>Always order by a column that is unique within the partition, or add a tie-breaker.</li>
<li>Name the unit in the output: <code>days_since_prev</code>, not <code>diff</code>.</li>
<li><code>LAG</code> cannot be used in <code>WHERE</code> directly; wrap it in a CTE.</li>
<li>Do not use <code>LAG</code> to find the maximum; that is what <code>MAX() OVER ()</code> is for.</li>
</ul>
<p>In the warehouse, these functions are how change data capture is reconciled and how slowly changing dimensions are versioned -- you compare the incoming row to the stored one and decide whether to insert a new version. Module 9 builds that pattern on top of exactly these primitives.</p>
`,
      exercise: {
        prompt: 'For each scanner, compute the gap in days between consecutive studies (ordered by started_at) and return the five largest gaps, showing scanner_id, study_id, started_at, the previous start and the gap in days rounded to one decimal.',
        hint: 'Use a CTE with LAG(started_at) OVER (PARTITION BY scanner_id ORDER BY started_at), then filter out NULL previous values and order by the gap descending.',
        solution: `WITH gaps AS (
  SELECT scanner_id,
         study_id,
         started_at,
         LAG(started_at) OVER (PARTITION BY scanner_id ORDER BY started_at) AS prev_started_at
  FROM studies
)
SELECT scanner_id,
       study_id,
       started_at,
       prev_started_at,
       ROUND(julianday(started_at) - julianday(prev_started_at), 1) AS gap_days
FROM gaps
WHERE prev_started_at IS NOT NULL
ORDER BY gap_days DESC
LIMIT 5;`,
      },
    },
    {
      id: 'l4',
      title: 'Frames: Moving Averages and Cumulative Windows',
      minutes: 35,
      body: `
<p>Daily MRI volume is noisy: Monday is busy, Saturday is quiet, a scanner outage creates a hole. A single day tells you almost nothing. A moving average tells you the level, and the frame clause is what defines "moving".</p>
<h3>The frame is the window inside the window</h3>
<p><code>PARTITION BY</code> says which rows belong to the window. The frame says which of those rows the function can see <em>for the current row</em>. Written explicitly:</p>
<pre><code class="language-sql">WITH daily AS (
  SELECT date(started_at) AS day,
         COUNT(*) AS studies
  FROM studies
  GROUP BY day
)
SELECT day,
       studies,
       ROUND(AVG(studies) OVER (
         ORDER BY day
         ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
       ), 1) AS ma_7day,
       SUM(studies) OVER (
         ORDER BY day
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS cumulative_studies
FROM daily
ORDER BY day
LIMIT 60;</code></pre>
<p><code>ROWS BETWEEN 6 PRECEDING AND CURRENT ROW</code> means "the current row plus the six before it" -- seven days. <code>UNBOUNDED PRECEDING</code> means "from the start of the partition". Because there is no <code>PARTITION BY</code>, the partition is the whole year and the cumulative figure runs across all of it.</p>
<div class="warn">The default frame when you write ORDER BY without a frame is <code>RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW</code>, which includes all rows that tie on the ordering column. For a running total over dates that is usually what you want. For a moving average it is not: use <code>ROWS</code> so you average a fixed number of rows regardless of ties and gaps.</div>
<h3>ROWS versus RANGE</h3>
<ul>
<li><code>ROWS</code> counts physical rows: six rows back, whatever their values.</li>
<li><code>RANGE</code> counts by value: all rows whose ordering value falls within a range. With dates, <code>RANGE BETWEEN INTERVAL '6 days' PRECEDING</code> would average calendar days rather than observations.</li>
</ul>
<p>That difference matters when days are missing. A spine plus <code>ROWS</code> gives a seven-observation average; a spine plus <code>RANGE</code> on the date gives a seven-calendar-day average. If you did not generate a date spine, seven rows may span three weeks and your "weekly" average is quietly a three-week average. This is why Module 6 came first.</p>
<h3>Period-to-date with partitions</h3>
<p>Frames combine with partitions to produce month-to-date and year-to-date figures in one pass:</p>
<pre><code class="language-sql">WITH daily AS (
  SELECT date(started_at) AS day,
         COUNT(*) AS studies
  FROM studies
  GROUP BY day
)
SELECT strftime('%Y-%m', day) AS month,
       day,
       studies,
       SUM(studies) OVER (
         PARTITION BY strftime('%Y-%m', day)
         ORDER BY day
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS month_to_date
FROM daily
ORDER BY day
LIMIT 60;</code></pre>
<p>The partition restarts the cumulative sum on the first day of each month. No self-join, no correlated subquery, one pass over the aggregate.</p>
<h3>Reading the first and last rows honestly</h3>
<p>A seven-day moving average cannot be fully computed for the first six days; it averages fewer rows. That is mathematically fine and operationally misleading if you present it as a level. Two options: accept that the series is warm-up for six days, or start the chart after the warm-up period. Do not pad the early values with zero -- that produces a fake dip at the start of every chart you ever ship.</p>
<h3>When a frame is the whole answer</h3>
<pre><code class="language-sql">WITH daily AS (
  SELECT date(final_at) AS day,
         COUNT(*) AS reports
  FROM reports
  GROUP BY day
)
SELECT day,
       reports,
       ROUND(AVG(reports) OVER (
         ORDER BY day
         ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
       ), 1) AS ma_7day,
       ROUND(AVG(reports) OVER (), 1) AS overall_daily_avg
FROM daily
ORDER BY day
LIMIT 60;</code></pre>
<p>Two windows with different frames in one query: a rolling one and a global one. Comparing the rolling average to the global average is how anomaly detection begins -- and it is exactly what the capstone dashboard does to flag unusual reporting days. Module 13 turns this into a scored exception list rather than a chart.</p>
`,
      exercise: {
        prompt: 'Compute a 7-day moving average of daily report finalisations and flag any day where the moving average is more than 25 percent above the overall daily average. Return day, reports, ma_7day, overall_daily_avg and a flag column with ABOVE or NORMAL.',
        hint: 'Aggregate reports per date, add two windows: AVG with ROWS BETWEEN 6 PRECEDING AND CURRENT ROW and AVG with an empty OVER (). Wrap in a CTE so the flag can reference both.',
        solution: `WITH daily AS (
  SELECT date(final_at) AS day,
         COUNT(*) AS reports
  FROM reports
  GROUP BY day
),
smoothed AS (
  SELECT day,
         reports,
         AVG(reports) OVER (
           ORDER BY day
           ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
         ) AS ma_7day,
         AVG(reports) OVER () AS overall_daily_avg
  FROM daily
)
SELECT day,
       reports,
       ROUND(ma_7day, 1) AS ma_7day,
       ROUND(overall_daily_avg, 1) AS overall_daily_avg,
       CASE WHEN ma_7day > 1.25 * overall_daily_avg THEN 'ABOVE' ELSE 'NORMAL' END AS flag
FROM smoothed
ORDER BY day;`,
      },
    },
  ],
  quiz: [
    {
      q: 'What does a window function do that GROUP BY cannot?',
      options: [
        'It can aggregate without a table',
        'It returns a value for each underlying row while still computing across a group of rows',
        'It runs faster in every case',
        'It removes duplicate rows automatically',
      ],
      answer: 1,
      why: 'GROUP BY collapses rows to one per group. A window function keeps every row and attaches the group-level calculation to each of them.',
    },
    {
      q: 'Two reports are faster than a group of three reports that all share the same turnaround time. Which function gives all three the rank 3 and then gives the next report the rank 6?',
      options: [
        'ROW_NUMBER, because it always continues sequentially',
        'RANK, because it assigns the same rank to ties and skips the following positions',
        'DENSE_RANK, because it never skips a position',
        'NTILE, because it creates buckets',
      ],
      answer: 1,
      why: 'With two faster reports, the tied group occupies position three. RANK gives all three the value 3 and the next row becomes 6. DENSE_RANK would give 3 and then 4; ROW_NUMBER would give 3, 4, 5.',
    },
    {
      q: 'You want the last chronological row in each patient partition. Why does LAST_VALUE often return the current row instead?',
      options: [
        'Because LAST_VALUE ignores ORDER BY',
        'Because the default frame ends at the current row, so the last visible row is the current one',
        'Because the partition is wrong',
        'Because the column contains NULLs',
      ],
      answer: 1,
      why: 'The default frame is UNBOUNDED PRECEDING to CURRENT ROW. Add ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING to let the function see the end of the partition.',
    },
    {
      q: 'Why is ROWS BETWEEN 6 PRECEDING AND CURRENT ROW safer than the default frame for a 7-day moving average over a date spine?',
      options: [
        'ROWS is always faster',
        'RANGE includes peer rows that tie on the ordering value, so the number of averaged rows can grow unpredictably',
        'ROWS excludes the current row',
        'The default frame is invalid syntax in SQLite',
      ],
      answer: 1,
      why: 'RANGE windows on values and include ties, changing the effective sample size. ROWS fixes the count of rows averaged, which is what a rolling window should mean.',
    },
    {
      q: 'What is the standard pattern for keeping the newest report per study when duplicates exist?',
      options: [
        'SELECT DISTINCT study_id',
        'ROW_NUMBER() OVER (PARTITION BY study_id ORDER BY final_at DESC) and filter to rn = 1',
        'GROUP BY study_id with MAX(report_id)',
        'ORDER BY final_at DESC LIMIT 1',
      ],
      answer: 1,
      why: 'Numbering within each study and keeping the first gives deterministic deduplication, provided the ORDER BY has a unique tie-breaker.',
    },
  ],
  lab: {
    title: 'Lab 7 — Rank, Compare, Smooth',
    brief: 'Build the three core analytical moves on the MOI data: rank scanners against their peers, compare each study with the one before it on the same scanner, and smooth daily volume into something a manager can read. Keep one row per entity at every stage and say out loud what the grain is.',
    starter: `-- 1. Rank protocols by volume within each scanner.
WITH protocol_volume AS (
  SELECT scanner_id, protocol_id, COUNT(*) AS studies
  FROM studies
  GROUP BY scanner_id, protocol_id
)
SELECT scanner_id, protocol_id, studies,
       ROW_NUMBER() OVER (PARTITION BY scanner_id ORDER BY studies DESC) AS rn
FROM protocol_volume
ORDER BY scanner_id, rn
LIMIT 30;

-- 2. Compare each study with the previous one on the same scanner.
SELECT scanner_id, study_id, started_at,
       LAG(started_at) OVER (PARTITION BY scanner_id ORDER BY started_at) AS prev_start,
       ROUND(julianday(started_at)
             - julianday(LAG(started_at) OVER (PARTITION BY scanner_id ORDER BY started_at)), 1) AS gap_days
FROM studies
ORDER BY scanner_id, started_at
LIMIT 40;

-- 3. Smooth daily volume.
WITH daily AS (
  SELECT date(started_at) AS day, COUNT(*) AS studies
  FROM studies
  GROUP BY day
)
SELECT day, studies,
       ROUND(AVG(studies) OVER (ORDER BY day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW), 1) AS ma_7day
FROM daily
ORDER BY day
LIMIT 60;`,
    checks: [
      'Your ranking query returns at most one row per scanner per rank position and you can say which ranking function you chose and why.',
      'The LAG query handles the first study per scanner without pretending it has a previous row.',
      'The moving average uses an explicit ROWS frame and you can explain what changes if you switch to RANGE.',
      'Every query has a deterministic ORDER BY inside every OVER clause.',
      'You produced one combined query that returns daily volume, its 7-day moving average and the fleet daily average on the same row.',
    ],
  },
});
