window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];
window.MRI_COURSE.modules.push({
  id: 'm06',
  part: 'II',
  number: 6,
  title: 'Subqueries and Common Table Expressions',
  tagline: 'Break a hard question into named steps. This is where SQL stops being a query language and becomes a pipeline language.',
  hours: 6,
  level: 'Core',
  outcomes: [
    'Choose between a scalar subquery, a semi-join and a plain join with a reason.',
    'Write and read correlated subqueries without losing track of the outer row.',
    'Refactor nested derived tables into a named, ordered CTE pipeline.',
    'Explain when SQLite inlines a CTE and when it materialises one.',
    'Generate date spines and follow-up chains with recursive CTEs.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Queries Inside Queries',
      minutes: 35,
      body: `
<p>A subquery is a <code>SELECT</code> used as a value, a list or a table inside another statement. It exists so you can answer a two-step question in one round trip, and it is the first tool that lets you compare a row to a summary of other rows.</p>
<h3>Scalar subqueries: one row, one column</h3>
<p>A scalar subquery returns exactly one value, which SQL then treats like a literal. Put it in the <code>SELECT</code> list to attach a benchmark to every row:</p>
<pre><code class="language-sql">SELECT sc.scanner_id,
       sc.model,
       (SELECT COUNT(*)
        FROM studies AS s
        WHERE s.scanner_id = sc.scanner_id) AS studies_on_scanner
FROM scanners AS sc
ORDER BY studies_on_scanner DESC;</code></pre>
<p>This is a correlated subquery: the inner query references <code>sc.scanner_id</code> from the current outer row, so conceptually it runs once per scanner. The database is free to rewrite it as a join, and usually does, but you should reason about it as "for each outer row".</p>
<div class="warn">A scalar subquery that returns more than one row is an error in most engines and an unpredictable pick in some. If you cannot prove it returns one value, it is not a scalar subquery -- use a join or an aggregate.</div>
<h3>Subqueries as a benchmark in WHERE</h3>
<p>The same idea filters rows against a global summary. This query finds studies that took longer than the fleet-wide average:</p>
<pre><code class="language-sql">SELECT study_id,
       scanner_id,
       ROUND((julianday(ended_at) - julianday(started_at)) * 1440) AS minutes
FROM studies
WHERE (julianday(ended_at) - julianday(started_at)) * 1440 &gt;
      (SELECT AVG((julianday(ended_at) - julianday(started_at)) * 1440)
       FROM studies)
ORDER BY minutes DESC
LIMIT 25;</code></pre>
<p>Because the subquery is uncorrelated, it can be computed once and reused. That is cheap. The correlated version -- comparing each study to the average for its own protocol -- is the one you will use in practice, and the one you must watch for cost.</p>
<h3>IN, EXISTS and JOIN are three answers to three questions</h3>
<p>Suppose you want patients who have at least one critical finding. Three formulations work:</p>
<pre><code class="language-sql">SELECT pt.patient_id, pt.mrn
FROM patients AS pt
WHERE pt.patient_id IN (
  SELECT s.patient_id
  FROM studies AS s
  JOIN reports AS r ON r.study_id = s.study_id
  WHERE r.critical_finding = 1
)
ORDER BY pt.patient_id
LIMIT 30;</code></pre>
<ul>
<li><code>IN</code> reads as set membership and returns one row per patient. It is fine when the subquery cannot produce <code>NULL</code>.</li>
<li><code>EXISTS</code> asks "is there at least one?" and stops at the first match. It is the safest semi-join and the easiest to reason about with correlated conditions.</li>
<li><code>JOIN</code> is the wrong shape here: a patient with two critical studies appears twice unless you add <code>DISTINCT</code>, and <code>DISTINCT</code> then hides any genuine duplication you might have wanted to see.</li>
</ul>
<h3>Correlated subqueries that earn their keep</h3>
<p>Some questions are naturally per-row. "How does this study compare with the other studies on the same scanner?" is one:</p>
<pre><code class="language-sql">SELECT s.study_id,
       s.scanner_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440) AS minutes,
       ROUND((SELECT AVG((julianday(x.ended_at) - julianday(x.started_at)) * 1440)
              FROM studies AS x
              WHERE x.scanner_id = s.scanner_id), 1) AS scanner_avg_minutes
FROM studies AS s
ORDER BY minutes DESC
LIMIT 25;</code></pre>
<p>Written this way the intent is transparent, which matters more than it sounds: a pipeline that a colleague cannot audit is a pipeline that will be distrusted the first time it disagrees with the PACS report. Module 7 will replace this particular query with a window function, which computes the same benchmark in one pass -- but the subquery remains the clearest way to explain what "the scanner average" means.</p>
<div class="note">Rules of thumb: use a scalar subquery for a single benchmark value, EXISTS for existence, IN for a short static list or a null-free key set, and a join when you need columns from both sides. Reach for the window function only when the subquery would have to run once per row over a large table.</div>
`,
      exercise: {
        prompt: 'List studies whose acquisition time exceeds the average acquisition time for their own protocol. Return study_id, protocol_id, the study minutes and the protocol average, both rounded to one decimal. Order by minutes descending and limit to 25 rows.',
        hint: 'Use the same minutes expression in the SELECT list and repeat it in a correlated subquery filtered by protocol_id. The correlation key is protocol_id, not scanner_id.',
        solution: `SELECT s.study_id,
       s.protocol_id,
       ROUND((julianday(s.ended_at) - julianday(s.started_at)) * 1440, 1) AS minutes,
       ROUND((SELECT AVG((julianday(x.ended_at) - julianday(x.started_at)) * 1440)
              FROM studies AS x
              WHERE x.protocol_id = s.protocol_id), 1) AS protocol_avg_minutes
FROM studies AS s
WHERE (julianday(s.ended_at) - julianday(s.started_at)) * 1440 >
      (SELECT AVG((julianday(x.ended_at) - julianday(x.started_at)) * 1440)
       FROM studies AS x
       WHERE x.protocol_id = s.protocol_id)
ORDER BY minutes DESC
LIMIT 25;`,
      },
    },
    {
      id: 'l2',
      title: 'Derived Tables and the WITH Clause',
      minutes: 30,
      body: `
<p>Every aggregation destroys detail. That is the point, and it is also the problem: the moment you group by month, you can no longer filter on individual studies. A derived table lets you aggregate first and query the aggregate afterwards.</p>
<h3>The derived table</h3>
<p>A subquery in the <code>FROM</code> clause behaves like a temporary table for the duration of the statement. It must have an alias.</p>
<pre><code class="language-sql">SELECT m.month, m.studies
FROM (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
) AS m
ORDER BY m.month;</code></pre>
<p>This is the smallest useful version: one aggregation, wrapped so the outer query can order, filter or join it. It is also where the readability problem starts. Here is the same idea pushed slightly further -- months above the yearly average:</p>
<pre><code class="language-sql">SELECT m.month, m.studies
FROM (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
) AS m
WHERE m.studies &gt; (
  SELECT AVG(x.studies)
  FROM (
    SELECT COUNT(*) AS studies
    FROM studies
    GROUP BY strftime('%Y-%m', started_at)
  ) AS x
)
ORDER BY m.studies DESC;</code></pre>
<p>The month aggregation now appears twice, once nested inside the other. The two copies must stay identical forever. When someone later changes the date filter in one and not the other, the report silently changes meaning and nobody notices for a quarter.</p>
<h3>The same query with names</h3>
<pre><code class="language-sql">WITH monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
),
summary AS (
  SELECT AVG(studies) AS avg_studies,
         SUM(studies) AS year_studies
  FROM monthly
)
SELECT m.month,
       m.studies,
       ROUND(s.avg_studies, 1) AS yearly_avg,
       ROUND(100.0 * m.studies / s.year_studies, 1) AS pct_of_year
FROM monthly AS m
CROSS JOIN summary AS s
WHERE m.studies &gt; s.avg_studies
ORDER BY m.studies DESC;</code></pre>
<p>Three improvements arrived at once. The month definition exists in exactly one place. The reader meets the steps in dependency order. And the outer query reads like the question a manager asked.</p>
<h3>How WITH is evaluated</h3>
<p>A CTE is not a stored table. It is a named subquery whose scope is the statement that follows it. Later CTEs can reference earlier ones, which is what makes chaining possible; an earlier CTE cannot reference a later one, and none of them can see the final <code>SELECT</code>.</p>
<p>SQLite treats non-recursive CTEs as inlinable. When a CTE is referenced once, the optimiser typically folds it into the outer query and you pay nothing for the naming. When it is referenced several times, it may be evaluated several times -- the name does not imply caching. Since SQLite 3.35 you can state your intent explicitly:</p>
<pre><code class="language-sql">WITH monthly AS MATERIALIZED (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
)
SELECT month, studies FROM monthly ORDER BY month;</code></pre>
<p><code>AS MATERIALIZED</code> asks the engine to compute the CTE once into a temporary result; <code>AS NOT MATERIALIZED</code> asks it to inline. Use the hint when a profiling run shows the same expensive CTE being recomputed, and not before.</p>
<h3>Naming that survives a handover</h3>
<p>Name CTEs after the grain they produce, not after the table they came from: <code>studies_per_scanner_day</code>, <code>reports_final_only</code>, <code>orders_without_study</code>. A pipeline of six CTEs with names like <code>a</code>, <code>b</code>, <code>temp1</code> is a pipeline nobody will maintain. This is a data engineering convention as much as a SQL one: the name is the documentation, and in a warehouse the CTE often becomes a model with exactly that name.</p>
`,
      exercise: {
        prompt: 'Return each month of 2025 with its number of studies, the yearly average and its percentage share of the year, rounded to one decimal. Use a CTE for the monthly aggregation and a second CTE for the total, and do not repeat the aggregation.',
        hint: 'Create monthly, then a summary CTE that selects SUM(studies) from monthly. Join them with CROSS JOIN because summary has a single row.',
        solution: `WITH monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
),
summary AS (
  SELECT SUM(studies) AS year_studies,
         AVG(studies) AS avg_studies
  FROM monthly
)
SELECT m.month,
       m.studies,
       ROUND(s.avg_studies, 1) AS yearly_avg,
       ROUND(100.0 * m.studies / s.year_studies, 1) AS pct_of_year
FROM monthly AS m
CROSS JOIN summary AS s
ORDER BY m.month;`,
      },
    },
    {
      id: 'l3',
      title: 'CTEs as Pipeline Stages',
      minutes: 35,
      body: `
<p>A production query is rarely one idea. It is a sequence: take the raw extract, remove the rows that should never have been there, attach the dimensions, aggregate to the reporting grain. Written as nested subqueries that sequence is unreadable. Written as CTEs it is a data pipeline that happens to execute in one statement.</p>
<h3>Four stages, four names</h3>
<pre><code class="language-sql">WITH raw AS (
  SELECT s.study_id,
         s.scanner_id,
         s.protocol_id,
         s.status,
         s.started_at,
         s.ended_at,
         (julianday(s.ended_at) - julianday(s.started_at)) * 1440 AS minutes
  FROM studies AS s
),
cleaned AS (
  SELECT *
  FROM raw
  WHERE status = 'COMPLETED'
    AND minutes BETWEEN 1 AND 600
),
enriched AS (
  SELECT c.study_id,
         c.scanner_id,
         c.minutes,
         p.body_region,
         p.target_minutes,
         sc.site_id
  FROM cleaned AS c
  JOIN protocols AS p ON p.protocol_id = c.protocol_id
  JOIN scanners AS sc ON sc.scanner_id = c.scanner_id
),
aggregated AS (
  SELECT site_id,
         body_region,
         COUNT(*) AS studies,
         ROUND(AVG(minutes), 1) AS avg_minutes,
         SUM(CASE WHEN minutes &gt; target_minutes THEN 1 ELSE 0 END) AS over_target
  FROM enriched
  GROUP BY site_id, body_region
)
SELECT site_id, body_region, studies, avg_minutes, over_target
FROM aggregated
ORDER BY over_target DESC, avg_minutes DESC;</code></pre>
<p>Read the stage names as a sentence: raw studies, cleaned studies, enriched with protocol and site, aggregated by site and body region. A reviewer can find the stage responsible for a wrong number without reading the whole statement.</p>
<h3>The staging layer is not decoration</h3>
<p>Two decisions happen in <code>cleaned</code> that would be dangerous to bury in a filter at the bottom of the query:</p>
<ul>
<li><code>status = 'COMPLETED'</code> removes aborted studies. An aborted study still has a start and an end timestamp, so leaving it in drags the duration averages down.</li>
<li><code>minutes BETWEEN 1 AND 600</code> removes impossible durations. A ten-hour "study" is a documentation error or an overnight gap, not an acquisition. Ten hours of MRI on one patient is not a clinical event.</li>
</ul>
<div class="note">Put a comment above every cleaning rule explaining the clinical reason, not the SQL reason. "Exclude sessions over 10 hours: table cleared without study close" tells the next engineer whether the rule can be relaxed. "Filter minutes" does not.</div>
<h3>Where pipelines go wrong</h3>
<p>Three failure modes show up again and again in real warehouses:</p>
<ol>
<li><strong>The filter is in the wrong stage.</strong> Filtering out aborted studies after an outer join changes the join's meaning. Clean first, join second, aggregate third.</li>
<li><strong>A stage quietly changes grain.</strong> If <code>enriched</code> joins a table that has two rows per study, everything downstream is doubled. State the grain of each CTE in a comment, as you would state units.</li>
<li><strong>The CTE is recomputed.</strong> A stage referenced by three later stages may execute three times. If it is expensive, materialise it, or restructure so it is referenced once.</li>
</ol>
<h3>From query to model</h3>
<p>This four-stage shape maps directly onto the warehouse layers you will build in Module 9: <code>raw</code> is the staging schema, <code>cleaned</code> is the conformed layer, <code>enriched</code> is a fact joined to dimensions, <code>aggregated</code> is a mart. Learning to see that mapping in a single query is most of the mental shift from analyst to data engineer. The database does not care whether the stages are CTEs or tables; the discipline is the same either way.</p>
<pre><code class="language-sql">WITH repeat_rate AS (
  SELECT study_id,
         COUNT(*) AS series_count,
         SUM(is_repeated) AS repeated_count
  FROM series
  GROUP BY study_id
)
SELECT p.body_region,
       COUNT(*) AS studies,
       ROUND(100.0 * SUM(r.repeated_count) / SUM(r.series_count), 2) AS repeat_pct
FROM studies AS s
JOIN repeat_rate AS r ON r.study_id = s.study_id
JOIN protocols AS p ON p.protocol_id = s.protocol_id
GROUP BY p.body_region
ORDER BY repeat_pct DESC;</code></pre>
<p>Note the structural choice: the series table was reduced to one row per study <em>before</em> the joins. That single decision is what makes the percentage correct, and it is the same decision you made in Module 5. Pipelines are mostly the discipline of keeping the grain under control, stage after stage.</p>
`,
      exercise: {
        prompt: 'Build a four-stage CTE pipeline -- raw, cleaned, enriched, aggregated -- that reports, per body region, the number of completed studies, the average duration in minutes and how many studies overran their protocol target. Clean by excluding studies shorter than one minute or longer than 600 minutes.',
        hint: 'raw computes minutes; cleaned applies status and duration rules; enriched joins protocols; aggregated groups by body_region and uses SUM(CASE WHEN ... THEN 1 ELSE 0 END) for the overrun count.',
        solution: `WITH raw AS (
  SELECT s.study_id,
         s.protocol_id,
         s.status,
         (julianday(s.ended_at) - julianday(s.started_at)) * 1440 AS minutes
  FROM studies AS s
),
cleaned AS (
  SELECT *
  FROM raw
  WHERE status = 'COMPLETED'
    AND minutes BETWEEN 1 AND 600
),
enriched AS (
  SELECT c.study_id,
         c.minutes,
         p.body_region,
         p.target_minutes
  FROM cleaned AS c
  JOIN protocols AS p ON p.protocol_id = c.protocol_id
),
aggregated AS (
  SELECT body_region,
         COUNT(*) AS studies,
         ROUND(AVG(minutes), 1) AS avg_minutes,
         SUM(CASE WHEN minutes > target_minutes THEN 1 ELSE 0 END) AS over_target
  FROM enriched
  GROUP BY body_region
)
SELECT body_region, studies, avg_minutes, over_target
FROM aggregated
ORDER BY over_target DESC;`,
      },
    },
    {
      id: 'l4',
      title: 'Recursion: Date Spines and Follow-Up Chains',
      minutes: 35,
      body: `
<p>SQL is built for sets, not loops. A recursive CTE is the one place the language admits that some sets are defined by repetition: every day in a year, every step in a follow-up chain, every level of a hierarchy.</p>
<h3>The shape of WITH RECURSIVE</h3>
<p>A recursive CTE has an anchor member that produces the starting rows, <code>UNION ALL</code>, and a recursive member that references the CTE itself. The recursion stops when the recursive member produces no rows, so the <code>WHERE</code> that limits the range is not optional housekeeping -- it is the termination condition.</p>
<pre><code class="language-sql">WITH RECURSIVE calendar(day) AS (
  SELECT date('2025-01-01')
  UNION ALL
  SELECT date(day, '+1 day')
  FROM calendar
  WHERE day &lt; '2025-12-31'
)
SELECT COUNT(*) AS days_in_spine
FROM calendar;</code></pre>
<p>Read it as: start at 1 January, repeatedly add one day while the current day is before the end of the year. Remove the <code>WHERE</code> and the query runs until SQLite's recursion limit stops it with an error.</p>
<h3>Why a date spine matters</h3>
<p>Joining a spine to the fact table is the standard cure for the missing-day problem. Group studies by day and a day with no studies simply does not appear; a line chart then draws a straight line across a week of downtime as if nothing happened. Left join from the spine and every day exists, with zero where nothing was scanned:</p>
<pre><code class="language-sql">WITH RECURSIVE calendar(day) AS (
  SELECT date('2025-01-01')
  UNION ALL
  SELECT date(day, '+1 day')
  FROM calendar
  WHERE day &lt; '2025-12-31'
),
daily AS (
  SELECT date(started_at) AS day,
         COUNT(*) AS studies
  FROM studies
  GROUP BY day
)
SELECT c.day,
       COALESCE(d.studies, 0) AS studies
FROM calendar AS c
LEFT JOIN daily AS d ON d.day = c.day
ORDER BY c.day
LIMIT 400;</code></pre>
<p>Notice the direction of the join. The spine is the driver; the fact table is optional. That is the opposite of the joins you wrote in Module 5 and it is exactly right here, because the requirement is "every day", not "every day that has data".</p>
<h3>A month spine is the version you will ship</h3>
<p>Daily spines get long. For twelve months of operational reporting, step by month and format the key so it matches the fact table:</p>
<pre><code class="language-sql">WITH RECURSIVE months(m) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(m, '+1 month')
  FROM months
  WHERE m &lt; '2025-12-01'
)
SELECT strftime('%Y-%m', m) AS month
FROM months
ORDER BY month;</code></pre>
<p>Generating the calendar in SQL rather than importing a calendar table is convenient for a course and acceptable for a small mart. In a warehouse you would normally materialise a date dimension once, with fiscal periods, working-day flags and holiday names -- Module 9 builds exactly that.</p>
<h3>Following a chain of visits</h3>
<p>Recursion also walks relationships. Given a patient's studies ordered in time, the next visit depends on the previous one, which is a loop by nature:</p>
<pre><code class="language-sql">WITH RECURSIVE visits(patient_id, study_id, started_at, visit_no) AS (
  SELECT patient_id, study_id, started_at, 1
  FROM studies
  WHERE patient_id = (
          SELECT patient_id
          FROM studies
          GROUP BY patient_id
          ORDER BY COUNT(*) DESC
          LIMIT 1
        )
    AND started_at = (
          SELECT MIN(started_at)
          FROM studies AS s2
          WHERE s2.patient_id = studies.patient_id
        )
  UNION ALL
  SELECT s.patient_id,
         s.study_id,
         s.started_at,
         v.visit_no + 1
  FROM visits AS v
  JOIN studies AS s
    ON s.patient_id = v.patient_id
   AND s.started_at = (
         SELECT MIN(s3.started_at)
         FROM studies AS s3
         WHERE s3.patient_id = v.patient_id
           AND s3.started_at &gt; v.started_at
       )
)
SELECT patient_id, visit_no, study_id, started_at
FROM visits
ORDER BY visit_no;</code></pre>
<p>The anchor picks the patient with the most studies and their earliest visit. The recursive member finds the next study after the current one. Termination happens naturally when there is no later study.</p>
<div class="warn">Recursive CTEs assume the "next" row is unique. Two studies with the same timestamp will both match, producing duplicate branches and a chain that fans out instead of advancing. Deduplicate or add a tie-breaker before you trust the output.</div>
<h3>Recursion in a pipeline</h3>
<p>In production, recursive CTEs earn their place for: date and time spines, organisational hierarchies, protocol or body-region trees, bill-of-materials style relationships, and interval merging. They are a poor fit for simple ordering problems -- <code>LAG</code> and <code>ROW_NUMBER</code> in Module 7 are cheaper and clearer when you only need the previous row. Use recursion when the depth is unknown, not when it is one.</p>
`,
      exercise: {
        prompt: 'Generate a spine of the twelve months of 2025 and left join monthly study counts to it, so that every month appears even if it has no studies. Return the month key as YYYY-MM, the study count as zero where absent, and order by month.',
        hint: 'Anchor the CTE at 2025-01-01, add one month while m < 2025-12-01. Aggregate studies by strftime("%Y-%m", started_at) in a second CTE, then left join the spine to it.',
        solution: `WITH RECURSIVE months(m) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(m, '+1 month')
  FROM months
  WHERE m < '2025-12-01'
),
monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies
  FROM studies
  GROUP BY month
)
SELECT strftime('%Y-%m', months.m) AS month,
       COALESCE(monthly.studies, 0) AS studies
FROM months
LEFT JOIN monthly ON monthly.month = strftime('%Y-%m', months.m)
ORDER BY month;`,
      },
    },
  ],
  quiz: [
    {
      q: 'Which statement about a scalar subquery is true?',
      options: [
        'It may return any number of rows as long as only one column is selected',
        'It must return exactly one row and one column to be used as a value',
        'It cannot reference the outer query',
        'It can only appear in the FROM clause',
      ],
      answer: 1,
      why: 'A scalar subquery is used where a single value is expected, so it must produce at most one row with one column. Correlated scalar subqueries are allowed and reference the outer row.',
    },
    {
      q: 'Why does a CTE improve a query that reuses the same aggregation twice?',
      options: [
        'It guarantees the aggregation is computed once',
        'It defines the aggregation in one place so both references cannot drift apart',
        'It stores the result permanently',
        'It forces an index to be used',
      ],
      answer: 1,
      why: 'The main benefit is a single definition and readable dependency order. Without an explicit MATERIALIZED hint, SQLite may inline the CTE and recompute it more than once.',
    },
    {
      q: 'In SQLite, what does AS MATERIALIZED on a CTE ask for?',
      options: [
        'That the CTE be written to disk permanently',
        'That the CTE be computed once into a temporary result rather than inlined',
        'That the CTE be indexed automatically',
        'That the query run in a transaction',
      ],
      answer: 1,
      why: 'MATERIALIZED requests a single evaluation into a temporary table for the duration of the statement. It is a hint about evaluation, not persistent storage.',
    },
    {
      q: 'Why is a date spine left joined to daily counts, rather than the counts left joined to a spine?',
      options: [
        'The two are equivalent',
        'The spine must drive the join so days without studies still appear with zero',
        'Left joining the counts would be slower',
        'Because dates are text in SQLite',
      ],
      answer: 1,
      why: 'If the aggregated facts drive the join, missing days never appear. The spine preserves the complete calendar and COALESCE fills the gaps.',
    },
    {
      q: 'What happens if the recursive member of a WITH RECURSIVE CTE has no condition that eventually stops producing rows?',
      options: [
        'SQLite returns NULL',
        'The CTE returns the anchor row only',
        'The query runs until the recursion limit is reached and then errors',
        'SQLite automatically detects the cycle and stops cleanly',
      ],
      answer: 2,
      why: 'Termination comes from the recursive member returning no rows. Without it, SQLite keeps recursing until its limit and fails the statement.',
    },
  ],
  lab: {
    title: 'Lab 6 — Build the Monthly Operations Mart',
    brief: 'You are asked for a single query that a BI tool could sit on directly: one row per month with volume, average duration, overrun count and repeat rate. Build it in stages, and be ready to defend each cleaning rule.',
    starter: `-- Stage 1: raw study durations
SELECT s.study_id, s.protocol_id, s.scanner_id, s.started_at, s.status,
       (julianday(s.ended_at) - julianday(s.started_at)) * 1440 AS minutes
FROM studies AS s
LIMIT 20;

-- Stage 2: what does the duration distribution look like?
-- Look for impossible values before you write a cleaning rule.
SELECT MIN(minutes), MAX(minutes), AVG(minutes)
FROM (
  SELECT (julianday(ended_at) - julianday(started_at)) * 1440 AS minutes
  FROM studies
);

-- Stage 3: a scaffold to complete
WITH raw AS (
  SELECT s.study_id, s.protocol_id, s.scanner_id, s.started_at, s.status,
         (julianday(s.ended_at) - julianday(s.started_at)) * 1440 AS minutes
  FROM studies AS s
)
SELECT strftime('%Y-%m', started_at) AS month,
       COUNT(*) AS studies
FROM raw
WHERE status = 'COMPLETED'
GROUP BY month
ORDER BY month;`,
    checks: [
      'The final query returns exactly one row per month of the reporting year.',
      'Aborted studies and implausible durations are excluded before aggregation, and you can justify both thresholds.',
      'The repeat rate is computed from series aggregated to one row per study, not from the raw series join.',
      'You added a date spine or verified that no month is missing from the output.',
      'You can name the grain of every CTE in your pipeline in one sentence each.',
    ],
  },
});
