window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm14',
  part: 'IV',
  number: 14,
  title: 'Capstone Studio and Career',
  tagline: 'Four projects, one defence, and the interview that follows.',
  hours: 6,
  level: 'Advanced',
  outcomes: [
    'Scope and deliver one of four capstone projects end to end.',
    'Review SQL for grain, fan-out, NULL and boundary defects before a reviewer does.',
    'Defend an analysis with definitions, assumptions and a sensitivity check.',
    'Publish a portfolio and answer data-engineering interview questions with concrete experience.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Capstone Briefs C1 and C2: Capacity and Reporting',
      minutes: 40,
      body: `<p>The capstones are deliberately underspecified in the way real work is underspecified. Each brief gives a business question, a scope, the techniques it expects and a definition of done. Your job is to choose definitions, state assumptions and produce something a director could take into a meeting.</p>
<h3>C1 — Scanner Capacity War Room</h3>
<p><strong>Business question.</strong> The trust expects referral volume to grow by fifteen percent next year. Can the current scanner fleet absorb it, and if not, which lever buys the most capacity: a Saturday list, extended weekday hours, or reducing repeat rate?</p>
<p><strong>Scope.</strong> <code>studies</code>, <code>series</code>, <code>scanners</code>, <code>protocols</code>, <code>scanner_downtime</code> for FY2025. Treat each scanner's operating calendar as weekdays 08:00–17:00 unless you document a different assumption.</p>
<p><strong>Required techniques.</strong> A recursive date spine for the operating calendar, conditional aggregation for utilisation variants, a window function to measure gaps between consecutive studies on the same scanner (changeover), and a scenario table built from a CTE of levers.</p>
<p><strong>Deliverables.</strong> A capacity baseline by scanner and month with at least two utilisation definitions compared. A changeover-gap distribution showing where the day actually goes. A scenario table with the added capacity of each lever in studies per year, stated with its assumption. A one-page memo whose first sentence is the recommendation.</p>
<p><strong>Stretch.</strong> Add a seasonal index from month of year and forecast next year's monthly demand; then compute how many months would exceed the bookable capacity under each lever.</p>
<p><strong>Definition of done.</strong> Someone else can change one assumption (operating hours, growth rate, repeat target) in a single place and re-run the report to get a new answer.</p>
<h3>C2 — Report Turnaround and Critical Findings Audit</h3>
<p><strong>Business question.</strong> Are reports reaching referrers within 24 hours, where do the breaches come from, and is the critical-finding process auditable?</p>
<p><strong>Scope.</strong> <code>reports</code>, <code>studies</code>, <code>radiologists</code>, <code>protocols</code>, <code>orders</code> for FY2025.</p>
<p><strong>Required techniques.</strong> Two clock definitions (acquisition to preliminary, preliminary to final, plus total), percentile estimation with <code>NTILE</code>, a Pareto of breach causes by hour and day, and a monthly rate with a rolling baseline.</p>
<p><strong>Deliverables.</strong> A TAT distribution with p50, p90 and the proportion inside 24 hours, split by site and subspecialty. A breach attribution table showing the contribution of after-hours finishes, weekends and one bottleneck subspecialty. A critical-finding rate per thousand reports with addendum rate beside it.</p>
<p><strong>Stretch.</strong> Propose the schema change needed to audit critical-finding communication properly (recipient, method, timestamp) and write the migration plus the query that would use it.</p>
<p><strong>Definition of done.</strong> Every exclusion and every negative duration is counted and explained, and the memo states what the data cannot tell you.</p>
<p>Both projects share a trap worth naming early: the difference between "when the study finished" and "when the report was signed" spans nights and weekends. Averages across that boundary are dominated by calendar structure, not by performance. Always segment by when the clock started.</p>`,
      exercise: {
        prompt: 'For C1, write the changeover-gap query: for each scanner, the gap in minutes between the end of one completed study and the start of the next on the same day, with the median gap and the share of gaps over 15 minutes.',
        hint: 'Use LAG(ended_at) OVER (PARTITION BY scanner_id, date ORDER BY started_at) to get the previous end, compute the gap with julianday, then aggregate with a percentage of gaps above the threshold.',
        solution: `WITH gaps AS (
  SELECT st.scanner_id,
         date(st.started_at) AS day,
         st.started_at,
         ((julianday(st.started_at)
           - julianday(LAG(st.ended_at) OVER (
               PARTITION BY st.scanner_id, date(st.started_at)
               ORDER BY st.started_at))) * 1440.0) AS gap_min
  FROM studies AS st
  WHERE st.status = 'COMPLETED' AND st.started_at >= '2025-01-01'
)
SELECT scanner_id,
       COUNT(gap_min) AS measured_gaps,
       ROUND(AVG(gap_min), 1) AS mean_gap_min,
       ROUND(100.0 * SUM(CASE WHEN gap_min > 15 THEN 1 ELSE 0 END)
             / COUNT(gap_min), 1) AS gaps_over_15_pct
FROM gaps
WHERE gap_min IS NOT NULL AND gap_min >= 0
GROUP BY scanner_id
ORDER BY mean_gap_min DESC;`
      }
    },
    {
      id: 'l2',
      title: 'Capstone Briefs C3 and C4: Quality and Cohorts',
      minutes: 40,
      body: `<h3>C3 — Protocol Compliance and Sequence Repeat Lab</h3>
<p><strong>Business question.</strong> Which protocols and which parts of the workflow are costing the most scanner time through overruns and repeats, and what would fixing the top three be worth in slots per year?</p>
<p><strong>Scope.</strong> <code>series</code>, <code>studies</code>, <code>protocols</code>, <code>technologists</code>, <code>scanners</code> for FY2025.</p>
<p><strong>Required techniques.</strong> Conditional aggregation for compliance and repeat rates, joins across four tables without fan-out errors, a ranked breakdown with a minimum-volume filter, and a conversion from repeat minutes to lost slots.</p>
<p><strong>Deliverables.</strong> Compliance by protocol and body region with study counts. A repeat Pareto by sequence type with repeat minutes per hundred series. A comparison of repeats by scanner field strength and by shift. An action table naming the top three interventions with the slots-per-year saving and the assumption behind the conversion.</p>
<p><strong>Stretch.</strong> Build a control chart of weekly repeat rate with a mean and upper control limit, and mark the weeks that breach it.</p>
<p><strong>Definition of done.</strong> No rate is published without its denominator, and every technologist-level comparison is either suppressed or shown with its count.</p>
<h3>C4 — Patient Cohort and Follow-Up Intelligence</h3>
<p><strong>Business question.</strong> Which patients return for repeat imaging, at what interval, and are there cohorts whose follow-up looks incomplete?</p>
<p><strong>Scope.</strong> <code>patients</code>, <code>orders</code>, <code>studies</code>, <code>protocols</code>, <code>reports</code> for FY2025, with no direct identifiers in any output.</p>
<p><strong>Required techniques.</strong> Self-join or <code>LAG</code> to measure the interval between a patient's studies, cohort definition by first-study month, conditional aggregation for a retention matrix, and a gap-and-islands pattern to find patients whose next study never arrived.</p>
<p><strong>Deliverables.</strong> A cohort retention matrix by first-study month and months since first study. A distribution of follow-up intervals by body region and by whether the first report carried a critical finding. A list of patients with a protocol that normally implies follow-up but no subsequent study within the expected window, de-identified and aggregated by clinic. A short note on the missing field that would make follow-up analysis reliable: the schema has no recommendation or recall column, which is a genuine gap to specify.</p>
<p><strong>Stretch.</strong> Add a simple risk tier using number of prior studies and critical-finding history, and show how many patients each tier contains.</p>
<p><strong>Definition of done.</strong> Cohort denominators are stable (fixed at first-study month, not recomputed each period), and every output can be exported without PHI.</p>
<p>Both briefs test the same maturity: can you resist reporting a percentage of eleven patients, and can you tell the difference between a clinical signal and a scheduling artefact? A patient who did not return may have moved, been discharged, or been scanned elsewhere. Write that limitation before someone else writes it for you.</p>
<p>Fix the cohort definition at the first study date and document it in the metric contract, because the alternative, recomputing membership each period, makes retention rise as sicker or more mobile patients drop out of the base. Export the cohort query as a view so the retention tile and the follow-up list cannot drift apart, and add a test that the sum of the retention cells equals the cohort size in the first period. Those two habits, one stable definition and one reconciliation test, are what turn a course exercise into something a clinical governance meeting would accept.</p>`,
      exercise: {
        prompt: 'For C4, write a cohort retention query: cohort by the month of a patient\'s first completed study, then count how many patients had another completed study within 90 days. Output cohort month, cohort size and the 90-day retention percent.',
        hint: 'Use a CTE for each patient\'s first study date, join later studies on the same patient with a positive interval, and use COUNT(DISTINCT patient_id) with a condition on the interval.',
        solution: `WITH first_study AS (
  SELECT patient_id, MIN(started_at) AS first_at
  FROM studies
  WHERE status = 'COMPLETED' AND started_at >= '2025-01-01'
  GROUP BY patient_id
),
cohort AS (
  SELECT patient_id, strftime('%Y-%m', first_at) AS cohort_month, first_at
  FROM first_study
),
retained AS (
  SELECT c.cohort_month, c.patient_id,
         MAX(CASE WHEN s.started_at > c.first_at
                   AND julianday(s.started_at) - julianday(c.first_at) <= 90
                  THEN 1 ELSE 0 END) AS returned_90d
  FROM cohort AS c
  LEFT JOIN studies AS s
    ON s.patient_id = c.patient_id AND s.status = 'COMPLETED'
  GROUP BY c.cohort_month, c.patient_id
)
SELECT cohort_month,
       COUNT(*) AS cohort_size,
       SUM(returned_90d) AS returned_within_90d,
       ROUND(100.0 * SUM(returned_90d) / COUNT(*), 1) AS retention_90d_pct
FROM retained
GROUP BY cohort_month
ORDER BY cohort_month;`
      }
    },
    {
      id: 'l3',
      title: 'Defending the Analysis and Reviewing the SQL',
      minutes: 35,
      body: `<p>An analysis is finished when someone else can reproduce it and defend it without you in the room. That requires three artefacts: the SQL, the assumptions log and the decision the work supports. Present in that order, bottom line first.</p>
<p><strong>Lead with the answer.</strong> "We can absorb eleven percent growth; a Saturday list on MR03 buys the remaining four." Then the evidence. A director who has to read three charts to find the conclusion will not read the third chart. One message per chart, each chart titled with its message rather than its axes.</p>
<p><strong>Pre-empt the three questions.</strong> What is the denominator? What did you exclude? What would change your mind? Prepare a sensitivity row: recompute the headline under the plausible alternative definition, and show whether the ranking of levers changes. If it does, say so; the recommendation is then conditional on the definition, which is honest and still useful.</p>
<p><strong>Write the assumptions log</strong> as a table with assumption, value, source and impact if wrong. Operating hours, the growth rate, the grace period on protocol targets, the changeover allowance and the exclusion of aborted studies all belong there. An assumption that is written down is a professional judgement; an assumption that is hidden is a defect waiting to be found in the meeting.</p>
<p>Before any of that, review the SQL. The checklist below catches almost every defect that reaches a reviewer in this course.</p>
<table>
<thead><tr><th>Check</th><th>Failure it prevents</th></tr></thead>
<tbody>
<tr><td>State the grain of each CTE in a comment</td><td>Silent duplication and wrong averages</td></tr>
<tr><td>Confirm joins do not fan out (<code>COUNT(*)</code> versus <code>COUNT(DISTINCT id)</code>)</td><td>Inflated counts and rates</td></tr>
<tr><td>Use <code>NOT EXISTS</code> instead of <code>NOT IN</code> against nullable columns</td><td>Entire result sets vanishing</td></tr>
<tr><td>Half-open date ranges (<code>&gt;= start AND &lt; next</code>)</td><td>Rows lost on the last day or double counted</td></tr>
<tr><td>Cast before dividing integers</td><td>Percentages that are always zero</td></tr>
<tr><td>Handle NULL explicitly in comparisons and averages</td><td>Rates computed over a different population than stated</td></tr>
<tr><td>Make window frames explicit</td><td>Running totals that change meaning with row order</td></tr>
<tr><td>Give every windowed query a deterministic ORDER BY</td><td>Different results on different runs</td></tr>
<tr><td>Avoid <code>SELECT *</code> in views and tiles</td><td>PHI leakage and fragile schema coupling</td></tr>
<tr><td>Filter early, on indexed and sargable columns</td><td>Slow tiles and full scans</td></tr>
<tr><td>Name business rules (tolerance, target) once, in one place</td><td>Two definitions of the same KPI</td></tr>
<tr><td>Count and report excluded rows</td><td>Hidden data loss presented as improvement</td></tr>
<tr><td>Reconcile totals against a source count</td><td>A join quietly dropping studies without reports</td></tr>
<tr><td>Wrap multi-statement changes in a transaction</td><td>Half-loaded months</td></tr>
<tr><td>Cite the metric contract version</td><td>Arguments about definitions after publication</td></tr>
</tbody>
</table>
<p>Here is a query with three defects that reviewers see constantly. It counts studies per clinic, but joins series and reports, which multiplies each study row by its series count; it uses <code>NOT IN</code> against a nullable column, which returns no rows at all if any value is NULL; and it has no upper date bound, so it silently includes the next year.</p>
<pre><code class="language-sql">SELECT p.referring_clinic, COUNT(*) AS studies, AVG(r.word_count) AS avg_words
FROM patients AS p
JOIN studies AS st ON st.patient_id = p.patient_id
JOIN series AS se ON se.study_id = st.study_id
JOIN reports AS r ON r.study_id = st.study_id
WHERE p.patient_id NOT IN (SELECT patient_id FROM orders WHERE status = 'NO_SHOW')
  AND st.started_at >= '2025-01-01'
GROUP BY p.referring_clinic;</code></pre>
<p>The corrected version counts distinct studies, uses a semi-join that is NULL-safe, bounds the range and states the grain. That rewrite is the exercise below, and it is the single most useful review habit in the course.</p>`,
      exercise: {
        prompt: 'Rewrite the flawed clinic query so that it counts studies once each, excludes patients with any no-show safely, bounds the year, and reports the average report word count per study rather than per series row.',
        hint: 'Use COUNT(DISTINCT st.study_id), NOT EXISTS for the exclusion, a half-open date range, and move the series join out entirely because it is not needed for the metric.',
        solution: `SELECT p.referring_clinic,
       COUNT(DISTINCT st.study_id) AS studies,
       ROUND(AVG(r.word_count), 1) AS avg_words_per_study
FROM patients AS p
JOIN studies AS st
  ON st.patient_id = p.patient_id
 AND st.started_at >= '2025-01-01'
 AND st.started_at <  '2026-01-01'
LEFT JOIN reports AS r ON r.study_id = st.study_id
WHERE NOT EXISTS (
  SELECT 1 FROM orders AS o
  WHERE o.patient_id = p.patient_id AND o.status = 'NO_SHOW'
)
GROUP BY p.referring_clinic
ORDER BY studies DESC;`
      }
    },
    {
      id: 'l4',
      title: 'Portfolio, Interview Bank and the Twelve-Week Plan',
      minutes: 40,
      body: `<p>A portfolio is three projects with a question, a definition and a result, not twelve notebooks. Publish it as a static site, exactly like this course, and make each project a page with the same sections: the question, the data and its limits, the metric definitions, the SQL, the result, and what you would do next. Put the SQL in the page, not only in a repository: a reviewer should not have to clone anything to judge your work.</p>
<p>Never publish PHI, even synthetic-looking extracts. State that the data is synthetic, name the schema, and link the seed script so the reviewer can reproduce the numbers. A project whose numbers cannot be reproduced is a story, not an analysis.</p>
<p>A README per project is enough: one paragraph of context, the metric contract table, a screenshot or two, the queries, and a limitations section. The limitations section is where hiring managers look for maturity. "Patients who moved away are indistinguishable from patients lost to follow-up" is worth more than another chart.</p>
<h3>Interview question bank</h3>
<p>Thirty questions that span the course, with the sketch of a strong answer. Answer with experience, not definitions: name the query, the defect it prevented and the number it changed.</p>
<table>
<thead><tr><th>Question</th><th>Answer sketch</th></tr></thead>
<tbody>
<tr><td>Explain the difference between WHERE and HAVING.</td><td>WHERE filters rows before grouping; HAVING filters groups after aggregation and can use aggregates.</td></tr>
<tr><td>What is a candidate key?</td><td>A minimal set of columns that uniquely identifies a row; chose accession as the natural key for studies.</td></tr>
<tr><td>Why normalise to third normal form?</td><td>To remove update anomalies; I split radiologist names out of reports and joined on the id.</td></tr>
<tr><td>When would you denormalise?</td><td>Read-heavy analytics: I kept patient_id on studies so tiles avoid an extra join, and documented the duplication.</td></tr>
<tr><td>INNER versus LEFT JOIN, and when does LEFT become INNER?</td><td>LEFT preserves unmatched left rows; a WHERE predicate on the right table drops them, effectively making it inner.</td></tr>
<tr><td>How do you find rows in A with no match in B?</td><td>LEFT JOIN with a NULL check or NOT EXISTS; I use NOT EXISTS for NULL safety.</td></tr>
<tr><td>What is join fan-out and how do you detect it?</td><td>One row multiplying by a one-to-many join; compare COUNT(*) with COUNT(DISTINCT key) before and after.</td></tr>
<tr><td>Why is NOT IN dangerous with NULLs?</td><td>If the subquery returns NULL, the predicate is never true and the result is empty; use NOT EXISTS.</td></tr>
<tr><td>Difference between UNION and UNION ALL.</td><td>UNION deduplicates at a sort cost; UNION ALL concatenates and is the right default.</td></tr>
<tr><td>What does GROUP BY grain mean?</td><td>What one output row represents; stating it prevents averaging at the wrong level.</td></tr>
<tr><td>How do you compute a median in SQLite?</td><td>NTILE over the ordered values and take the middle bucket, or ORDER BY with LIMIT/OFFSET for an exact value.</td></tr>
<tr><td>What is a CTE for beyond readability?</td><td>Isolating a grain, breaking a pipeline into steps, and enabling recursion for calendars and hierarchies.</td></tr>
<tr><td>Write a recursive CTE use case.</td><td>Generating the operating calendar so utilisation has an explicit weekday denominator.</td></tr>
<tr><td>ROW_NUMBER versus RANK versus DENSE_RANK.</td><td>ROW_NUMBER is unique, RANK skips after ties, DENSE_RANK does not; I use ROW_NUMBER for dedup.</td></tr>
<tr><td>How do you deduplicate keeping the latest row?</td><td>ROW_NUMBER OVER (PARTITION BY key ORDER BY timestamp DESC) and filter to 1.</td></tr>
<tr><td>Explain a window frame.</td><td>The rows a window function sees; ROWS BETWEEN 6 PRECEDING AND 1 PRECEDING gives a trailing baseline excluding the current row.</td></tr>
<tr><td>Running total versus moving average.</td><td>Running total uses an unbounded preceding frame; a moving average uses a bounded trailing frame.</td></tr>
<tr><td>What is a gaps-and-islands problem?</td><td>Finding consecutive runs, such as scanner busy periods, by comparing row numbers with date differences.</td></tr>
<tr><td>How do you pivot without a PIVOT keyword?</td><td>Conditional aggregation: SUM(CASE WHEN ... THEN 1 ELSE 0 END) per output column.</td></tr>
<tr><td>Star schema versus normalised model.</td><td>Star trades redundancy for simple analytical joins; facts at a declared grain, dimensions describing them.</td></tr>
<tr><td>What is a slowly changing dimension?</td><td>A dimension whose attributes change over time; type 2 keeps versions with validity dates.</td></tr>
<tr><td>How do you make a load idempotent?</td><td>A natural unique key plus ON CONFLICT DO NOTHING or an upsert, inside a transaction.</td></tr>
<tr><td>How do you load incrementally?</td><td>A watermark on an indexed timestamp, a half-open range, and a recorded high-water mark per run.</td></tr>
<tr><td>What data-quality tests would you automate?</td><td>Row counts versus source, referential integrity, uniqueness of accession, freshness, accepted value ranges.</td></tr>
<tr><td>How do you reconcile RIS and PACS?</td><td>Monthly counts by status and a LEFT JOIN to list studies without reports, with each gap explained.</td></tr>
<tr><td>Why is a function on a column bad for performance?</td><td>It removes sargability; rewrite as a range on the raw column.</td></tr>
<tr><td>What is a covering index?</td><td>An index containing every column the query needs, so the table is never read.</td></tr>
<tr><td>How do you handle PHI in analytics?</td><td>Minimise at the view, hash or shift identifiers, suppress small cells, restrict grants, audit writes.</td></tr>
<tr><td>How do you detect an anomaly fairly?</td><td>A rolling baseline excluding the current period, a minimum history and volume, seasonality adjustment, and a ranked list.</td></tr>
<tr><td>Tell me about a metric you defined.</td><td>Scanner utilisation: acquired minutes over bookable minutes minus downtime, aborted studies excluded, versioned in a contract.</td></tr>
</tbody>
</table>
<h3>Twelve weeks after the course</h3>
<table>
<thead><tr><th>Weeks</th><th>Focus</th><th>Output</th></tr></thead>
<tbody>
<tr><td>1–2</td><td>Re-derive every Module 1–3 query from a blank editor</td><td>A personal cheat sheet of ten patterns</td></tr>
<tr><td>3</td><td>Redesign the MOI schema with a star schema</td><td>An ERD and the DDL</td></tr>
<tr><td>4</td><td>Joins and anti-joins on a new public dataset</td><td>Three reconciliation queries</td></tr>
<tr><td>5</td><td>CTEs and recursive calendars</td><td>A capacity model with an adjustable calendar</td></tr>
<tr><td>6–7</td><td>Window functions: dedup, ranking, gaps, cohorts</td><td>One notebook per pattern</td></tr>
<tr><td>8</td><td>Dimensional modelling and SCD type 2</td><td>A dimension with validity dates and a fact table</td></tr>
<tr><td>9</td><td>ELT, idempotency and data-quality tests</td><td>A repeatable load script with checks</td></tr>
<tr><td>10</td><td>Performance and governance</td><td>Before-and-after plans, a metric contract</td></tr>
<tr><td>11</td><td>Capstone polish</td><td>One project published and reviewed</td></tr>
<tr><td>12</td><td>Portfolio and interviews</td><td>Three project pages and ten rehearsed answers</td></tr>
</tbody>
</table>
<p>Then repeat with a different domain. The SQL transfers; the definitions are what you learn each time, and being able to learn them quickly is the actual job.</p>`,
      exercise: {
        prompt: 'Draft the README outline for your strongest capstone and write the two-sentence answer you would give to "tell me about a metric you defined", naming the denominator and the exclusion.',
        hint: 'Use the six sections from the lesson, then compress the metric answer into what it measures, how it is computed, and the defect the definition prevented.',
        solution: `-- README outline
-- 1. Question and decision supported
-- 2. Data: MOI schema, FY2025 scope, synthetic-data statement
-- 3. Metric contract: numerator, denominator, exclusions, grain, owner, version
-- 4. Method: the SQL, with the grain of each CTE commented
-- 5. Result: headline number, trend, ranked drill list
-- 6. Limitations and next step
--
-- Interview answer
-- "I defined scanner utilisation as acquired minutes divided by bookable weekday
-- minutes minus recorded downtime, excluding aborted studies and out-of-hours
-- work. That definition stopped us comparing a 24/7 on-call scanner with a
-- weekday-only one, and publishing the denominator ended the capacity argument
-- in one meeting."`
      }
    }
  ],
  quiz: [
    {
      q: 'What belongs first in a capstone memo?',
      options: ['The methodology', 'The recommendation or headline finding', 'The schema diagram', 'The limitations'],
      answer: 1,
      why: 'Bottom line up front: the reader needs the answer before the evidence.'
    },
    {
      q: 'Which defect does COUNT(*) hide in a one-to-many join?',
      options: ['Missing indexes', 'Fan-out, because each parent row repeats per child', 'Time zone errors', 'NULL averages'],
      answer: 1,
      why: 'COUNT(*) counts joined rows, not entities; COUNT(DISTINCT key) measures the parent population.'
    },
    {
      q: 'Why should the assumptions log be published with the analysis?',
      options: ['It makes the report longer', 'It converts hidden judgement into reviewable decisions and supports sensitivity checks', 'It is required by SQLite', 'It replaces the SQL'],
      answer: 1,
      why: 'Written assumptions can be challenged and varied; hidden ones surface as surprises in the meeting.'
    },
    {
      q: 'In a cohort retention matrix, why must the cohort denominator stay fixed?',
      options: ['To save memory', 'So later periods are not re-based on a shrinking population', 'Because SQLite requires it', 'To avoid window functions'],
      answer: 1,
      why: 'Recomputing the denominator each period makes retention look better as patients drop out of the base.'
    },
    {
      q: 'What is the strongest portfolio evidence of maturity?',
      options: ['Many charts', 'A limitations section that names what the data cannot answer', 'A large repository', 'A complex query with many CTEs'],
      answer: 1,
      why: 'Stating the limits of the data shows judgement about evidence, which is what senior reviewers look for.'
    }
  ],
  lab: {
    title: 'Capstone Defence',
    brief: 'Pick one capstone, produce its headline number with a written metric contract, run a sensitivity check under one alternative definition, and write the two-minute defence: recommendation, evidence, exclusion count, limitation. Then submit the SQL to the review checklist in Lesson 3 and record every defect you found in your own work.',
    starter: `-- C1 headline: fleet utilisation vs bookable capacity, FY2025
WITH RECURSIVE cal(d) AS (
  SELECT '2025-01-01'
  UNION ALL SELECT date(d, '+1 day') FROM cal WHERE d < '2025-12-31'
),
weekdays AS (
  SELECT COUNT(*) AS n FROM cal WHERE strftime('%w', d) NOT IN ('0','6')
),
used AS (
  SELECT SUM((julianday(ended_at) - julianday(started_at)) * 1440.0) AS mins
  FROM studies
  WHERE status = 'COMPLETED' AND started_at >= '2025-01-01' AND started_at < '2026-01-01'
)
SELECT ROUND(u.mins, 0) AS acquired_minutes,
       (SELECT n FROM weekdays) * 9 * 60 * 4 AS bookable_minutes,
       ROUND(100.0 * u.mins / ((SELECT n FROM weekdays) * 9 * 60 * 4), 1) AS utilisation_pct
FROM used AS u;`,
    checks: [
      'Headline number is reproducible from the committed SQL and the seed.',
      'Metric contract states numerator, denominator, exclusions, grain and owner.',
      'One sensitivity check shows whether the conclusion changes under an alternative definition.',
      'The review checklist was applied to your own SQL and defects are listed.',
      'The defence names at least one thing the data cannot answer.'
    ]
  }
});
