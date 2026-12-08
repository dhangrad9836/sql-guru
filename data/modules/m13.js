window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm13',
  part: 'IV',
  number: 13,
  title: 'Designing the Intelligence Report Dashboard',
  tagline: 'From a director\'s question to a severity-ranked intelligence product.',
  hours: 5,
  level: 'Advanced',
  outcomes: [
    'Turn a stakeholder interview into a metric tree with one north star.',
    'Write metric specifications that survive scrutiny of numerator, denominator and exclusions.',
    'Set severity tiers and detect anomalies with z-scores over a rolling baseline.',
    'Define the SQL contract behind every dashboard tile and lay out an accessible report.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'From Question to Metric Tree',
      minutes: 30,
      body: `<p>A dashboard is an argument, not a wall of charts. Before writing a line of SQL, run a requirements interview and write down what decision the reader will make with each number. The MRI director does not want "utilisation"; they want to know whether to open a Saturday list, whether to move a scanner's maintenance window, and whether the reporting backlog is a staffing problem or a scheduling one. Those are three different questions with three different metrics.</p>
<p>Structure the answers as a <strong>metric tree</strong>. At the root sits one north star that reflects the service promise, for example:</p>
<p><em>Completed-and-reported-within-target rate</em> = studies that finished inside the protocol target <strong>and</strong> had a final report within 24 hours, divided by scheduled slots.</p>
<p>That single number is deliberately demanding, because it fails if any part of the chain fails. Beneath it sit drivers, each owned by someone: capacity (utilisation, slot fill), flow (turnover, overrun), quality (repeat rate, aborts), reporting (TAT p50, breach rate) and safety (QA failures, contrast reactions). Beneath the drivers sit diagnostics: the cuts you reach for when a driver goes red, such as repeats by sequence and scanner, or breaches by hour of day.</p>
<p>The tree does three jobs. It prevents duplicate metrics that measure the same thing with different names. It gives every tile a parent, so nothing is on the dashboard "because it was interesting". And it makes the dashboard explainable in one sentence per branch: if the north star falls and utilisation is flat, the cause is downstream in flow or reporting.</p>
<p>Write acceptance criteria with the stakeholder in the room. A good criterion is testable: "the utilisation tile shows fleet and per-scanner values for the selected month, with the denominator named in the subtitle, and marks any scanner below 65% amber". A bad one is "show utilisation". The difference is whether you will still be arguing about it in three weeks.</p>
<p>Then decide the grain and the time window for each tile before the SQL. Grain means what one row represents: a study, a scanner-day, a month. Most disputes about totals are really disputes about grain. If a tile says "scanner-days" and the reader assumes "studies", every average is wrong by a factor of the day's volume.</p>
<p>Finally, separate the <strong>scorecard</strong> from the <strong>drill list</strong>. The scorecard is six or eight numbers someone can read in fifteen seconds. The drill list is the ranked set of entities that need attention today, with the metric, the value and the threshold it breached. A dashboard without a drill list tells you the department is unwell but not who to call.</p>
<p>Give every driver a named owner before the dashboard is built. Capacity belongs to the operations manager, repeats to the lead technologist, turnaround to the radiology clinical lead, QA to the physicist. A tile whose owner is "the department" will be discussed and never changed. When a driver goes amber, the report should be able to name the person who can move it, which is also the fastest test of whether the metric tree is honest or decorative.</p>
<p>Then cut. A first draft usually has twenty tiles because every question seemed reasonable. Keep the six that change a decision this quarter, move the rest to a drill-down page, and record the ones you removed with the reason. The discipline of deletion is what separates a report that is read daily from a dashboard that is admired once.</p>`,
      exercise: {
        prompt: 'The director says: "I think our no-show problem is worse on Monday mornings." Write a metric tree fragment for that claim: the north-star link, two drivers, three diagnostics, and the acceptance criterion for one tile that would test the claim.',
        hint: 'The driver is no-show rate; a second driver should be a plausible cause such as lead time. Diagnostics are cuts: day of week, hour of slot, referral clinic. The acceptance criterion must name grain, time window and threshold.',
        solution: `-- North star: completed-and-reported-within-target rate
--   Driver: access -> no-show rate per scheduled order
--   Driver: schedule fit -> median lead time (days from order to slot)
--   Diagnostic: no-show rate by day of week
--   Diagnostic: no-show rate by slot hour (morning vs afternoon)
--   Diagnostic: no-show rate by referral clinic, minimum 20 orders
--
-- Tile acceptance criterion:
-- "Show no-show percent by day of week for the selected quarter, one row per
-- weekday, with order counts printed beside each rate. Mark Monday amber when
-- its rate exceeds the quarter mean by 5 percentage points or more, and label
-- the tile with the denominator: scheduled orders with a slot in the quarter."`
      }
    },
    {
      id: 'l2',
      title: 'Definitions That Survive Scrutiny',
      minutes: 35,
      body: `<p>Every metric needs a specification with six fields: numerator, denominator, exclusions, grain, time window and owner. Write them down, version them, and cite the version in the dashboard footer. The specification is the difference between a number and an argument.</p>
<p>Exclusions are where specifications earn their keep. A utilisation metric excludes aborted studies; a TAT metric excludes reports with no final timestamp and counts negative durations separately; a repeat metric includes only completed studies, because an aborted study has no meaningful sequence list. Each exclusion changes the answer, so each must be visible and justified clinically, not chosen because it made the number look better.</p>
<p>Consider the same underlying data producing two defensible utilisation figures. The first counts acquisition minutes over calendar capacity. The second counts room-occupied minutes, meaning acquisition plus the gap to the next study, over calendar capacity. The first measures the magnet; the second measures the room and the staff. Publishing both, labelled clearly, is better than picking one and being accused of hiding the other.</p>
<pre><code class="language-sql">WITH bounds AS (
  SELECT '2025-07-01' AS d0, '2025-10-01' AS d1
),
per_scanner AS (
  SELECT st.scanner_id,
         SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0) AS acquired_min,
         COUNT(*) AS studies
  FROM studies AS st, bounds AS b
  WHERE st.status = 'COMPLETED'
    AND st.started_at >= b.d0 AND st.started_at &lt; b.d1
  GROUP BY st.scanner_id
),
capacity AS (
  SELECT 66 * 9 * 60 AS calendar_min  -- 66 weekdays in Q3 2025
)
SELECT p.scanner_id, p.studies,
       ROUND(p.acquired_min, 0) AS acquired_minutes,
       ROUND(c.calendar_min, 0) AS calendar_minutes,
       ROUND(100.0 * p.acquired_min / c.calendar_min, 1) AS magnet_utilisation_pct
FROM per_scanner AS p CROSS JOIN capacity AS c
ORDER BY magnet_utilisation_pct DESC;</code></pre>
<p>Peer comparison needs normalisation, or it is just a size contest. Compare per thousand studies, per available hour, per whole-time equivalent, never raw counts across scanners or clinics of different sizes. And suppress small cells: a rate built on fewer than eleven events is not a rate, it is a coincidence, and in a clinical setting it can be a disclosure risk if the cell identifies a patient. Put the suppression rule in the tile footnote.</p>
<p>Late-arriving data is the specification's quietest trap. A report signed today for a study from six weeks ago changes last month's TAT. If the dashboard says "as of 05 January 2026" and includes a completeness note, the reader can interpret the last month's dip correctly. If it does not, they will conclude the department improved, when in fact the data simply has not arrived.</p>
<p>Rounding and units belong in the spec too. Percentages to one decimal, minutes to whole numbers, rates per thousand rather than per hundred when the event is rare, currency to the unit you budget in. Mixed precision across tiles looks like carelessness and undermines trust in numbers that are actually correct.</p>
<p>One more discipline: define the numerator and denominator from the same population. A common error is counting distinct studies in the numerator and all rows in a joined table in the denominator, which inflates or deflates by the fan-out of the join. If a study has six series, a denominator of <code>COUNT(*)</code> over the join is a series count, not a study count.</p>`,
      exercise: {
        prompt: 'Write a full metric specification for "protocol compliance" including numerator, denominator, exclusions, grain, time window and owner. Then implement it as a query showing compliance percent by body region for 2025, with study counts.',
        hint: 'Decide the tolerance explicitly (for example, actual duration at or below 95% of target). Use completed studies only, one row per study, and group by body_region.',
        solution: `-- Specification: protocol_compliance_pct v1.0
-- Numerator: completed studies whose actual room time is at or below 95% of
--            the protocol target_minutes
-- Denominator: completed studies with a non-null ended_at in the period
-- Exclusions: aborted studies; studies with missing timestamps; research scans
-- Grain: one row per study, aggregated to body region
-- Window: calendar year 2025
-- Owner: MRI Operations Lead

SELECT p.body_region,
       COUNT(*) AS studies,
       ROUND(100.0 * SUM(
         CASE WHEN (julianday(st.ended_at) - julianday(st.started_at)) * 1440.0
                   <= p.target_minutes * 0.95 THEN 1 ELSE 0 END
       ) / COUNT(*), 1) AS compliance_pct
FROM studies AS st
JOIN protocols AS p ON p.protocol_id = st.protocol_id
WHERE st.status = 'COMPLETED'
  AND st.ended_at IS NOT NULL
  AND st.started_at >= '2025-01-01' AND st.started_at < '2026-01-01'
GROUP BY p.body_region
ORDER BY compliance_pct ASC;`
      }
    },
    {
      id: 'l3',
      title: 'Thresholds, Severity and Anomaly Detection',
      minutes: 35,
      body: `<p>A dashboard that only reports values forces the reader to do the judgement. An intelligence report does the judgement for them, states its thresholds and shows its working. Severity tiers are the simplest form: green inside band, amber approaching the limit, red beyond it. The hard part is choosing the bands, and the defensible way is to derive them from history and from the service target, not from opinion.</p>
<p>Use two kinds of threshold together. <strong>Static</strong> thresholds encode commitments: a final report within 24 hours, utilisation at or above 70% of bookable capacity, QA pass within tolerance. <strong>Dynamic</strong> thresholds encode what normal looks like for this scanner in this season, which is where z-scores help. A month with 180 studies might be alarming for a scanner that usually does 320 and unremarkable for one that does 150.</p>
<p>Compute a rolling baseline that excludes the current period. The window function below uses the prior six months, and computes the standard deviation from the mean of squares to avoid a self-join. Note that SQLite has no built-in <code>STDDEV</code>; the identity <code>sqrt(avg(x*x) - avg(x)^2)</code> is exact up to floating point.</p>
<pre><code class="language-sql">WITH monthly AS (
  SELECT scanner_id, strftime('%Y-%m', started_at) AS month, COUNT(*) AS studies
  FROM studies
  WHERE status = 'COMPLETED' AND started_at >= '2025-01-01'
  GROUP BY scanner_id, month
),
base AS (
  SELECT scanner_id, month, studies,
         COUNT(*) OVER w AS base_n,
         AVG(studies) OVER w AS base_mean,
         AVG(studies * studies) OVER w AS base_sq
  FROM monthly
  WINDOW w AS (PARTITION BY scanner_id ORDER BY month
               ROWS BETWEEN 6 PRECEDING AND 1 PRECEDING)
)
SELECT scanner_id, month, studies, base_n,
       ROUND(base_mean, 1) AS baseline_mean,
       ROUND(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 1) AS baseline_sd,
       ROUND((studies - base_mean) / NULLIF(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 0), 2) AS z_score,
       CASE
         WHEN base_n &lt; 4 THEN 'insufficient history'
         WHEN ABS((studies - base_mean) / NULLIF(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 0)) &gt;= 2
              THEN 'review'
         ELSE 'normal'
       END AS flag
FROM base
ORDER BY scanner_id, month;</code></pre>
<p>Three guards keep this from producing noise. First, require enough history: fewer than four baseline points and the standard deviation is meaningless, so the row is labelled rather than flagged. Second, require a minimum volume; a z-score on a count of five is a statistical curiosity. Third, prefer a robust baseline when outliers contaminate history: the median absolute deviation resists a single extreme month, whereas the mean and standard deviation absorb it and then fail to flag the next one. If you need a simpler robust rule, compare the current value with the median of the prior six months and flag deviations beyond 25%.</p>
<p>Seasonality is the third guard. MRI demand dips in late December and rises in January; a December z-score will always look like a crisis. Either compare month to the same month last year, or deseasonalise with a monthly index before computing the score. State which you did, because the two produce different alert lists.</p>
<p>Finally, make the output a ranked list, not a scatter plot. The reader wants the top five things that changed and by how much, each with the direction and a driver hint. Sort by absolute severity, show the metric, the observed value, the baseline and the z-score, and cap the list at ten. An anomaly detector that returns two hundred rows has moved the judgement back to the reader, which is where it started.</p>`,
      exercise: {
        prompt: 'Write a query that flags months where the series repeat rate for a scanner is a statistical outlier against its own prior six months. Return scanner, month, repeat percent, baseline mean and z-score, and require at least four baseline months.',
        hint: 'Build monthly repeat rates per scanner, then use a window frame of six preceding rows partitioned by scanner. Repeat percent is a proportion, so its variance is smaller than a count; compute the standard deviation on the percentage value.',
        solution: `WITH monthly AS (
  SELECT st.scanner_id, strftime('%Y-%m', st.started_at) AS month,
         100.0 * SUM(se.is_repeated) / COUNT(*) AS repeat_pct
  FROM series AS se
  JOIN studies AS st ON st.study_id = se.study_id
  GROUP BY st.scanner_id, month
),
base AS (
  SELECT scanner_id, month, repeat_pct,
         COUNT(*) OVER w AS base_n,
         AVG(repeat_pct) OVER w AS base_mean,
         AVG(repeat_pct * repeat_pct) OVER w AS base_sq
  FROM monthly
  WINDOW w AS (PARTITION BY scanner_id ORDER BY month
               ROWS BETWEEN 6 PRECEDING AND 1 PRECEDING)
)
SELECT scanner_id, month, ROUND(repeat_pct, 2) AS repeat_pct,
       base_n, ROUND(base_mean, 2) AS baseline_mean,
       ROUND((repeat_pct - base_mean)
             / NULLIF(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 0), 2) AS z_score
FROM base
WHERE base_n >= 4
  AND ABS((repeat_pct - base_mean)
          / NULLIF(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 0)) >= 2
ORDER BY ABS((repeat_pct - base_mean)
             / NULLIF(SQRT(MAX(base_sq - base_mean * base_mean, 0)), 0)) DESC;`
      }
    },
    {
      id: 'l4',
      title: 'The Dashboard Contract: Tiles, Layout, Narrative and Access',
      minutes: 35,
      body: `<p>A tile is a promise: it answers one question, at one grain, with one definition. Write the contract as a table before you build. The table below is the specification that the course dashboard implements; every row corresponds to a query you have already written in this course.</p>
<table>
<thead><tr><th>Tile</th><th>Question</th><th>Grain and window</th><th>Definition and threshold</th></tr></thead>
<tbody>
<tr><td>Fleet utilisation</td><td>How full are the magnets?</td><td>Scanner-month, last 12 months</td><td>Acquired minutes / bookable minutes; amber below 70%, red below 55%</td></tr>
<tr><td>Report turnaround</td><td>How long until the report exists?</td><td>Report, selected quarter</td><td>Median and p90 hours from acquisition end to final signature; red if p90 above 48h</td></tr>
<tr><td>Protocol compliance</td><td>Do studies fit their slots?</td><td>Study, selected quarter</td><td>Actual room time at or below 95% of target; amber below 80%</td></tr>
<tr><td>Series repeat rate</td><td>How often do we re-run sequences?</td><td>Scanner-month</td><td>Repeated series per hundred series; amber above 8%</td></tr>
<tr><td>Critical findings</td><td>How often, and are they documented?</td><td>Report-month</td><td>Critical findings per thousand reports, addendum rate beside it</td></tr>
<tr><td>No-show rate</td><td>Are booked patients arriving?</td><td>Order-month</td><td>No-shows / scheduled orders; amber above 8%</td></tr>
<tr><td>QA failures</td><td>Is the fleet inside tolerance?</td><td>Scanner-check, last 12 months</td><td>Failures / measurements; red if any scanner-check above 15%</td></tr>
<tr><td>Anomaly list</td><td>What changed unexpectedly?</td><td>Scanner-month</td><td>Absolute z-score at or above 2 against six prior months, minimum four points</td></tr>
</tbody>
</table>
<p>Layout follows the argument. A header states the report title, the period and an as-of timestamp with a freshness badge. A scorecard row of six KPI cards comes first, each with a value, a delta against the previous period and a severity colour. Then a trend panel for the north star, a breakdown panel by scanner or site, and finally the ranked anomaly list with drill links. Nothing should require scrolling to answer the headline question.</p>
<p>The narrative line is what makes it an intelligence report rather than a chart dump. Generate it in SQL with concatenation and CASE, so the text can never drift from the number:</p>
<pre><code class="language-sql">SELECT 'Fleet utilisation ' || ROUND(util_pct, 1) || '% (' ||
       CASE
         WHEN util_pct &gt;= 70 THEN 'inside plan'
         WHEN util_pct &gt;= 55 THEN 'below plan, review scheduling'
         ELSE 'critical, capacity review required'
       END || '). ' ||
       'Worst scanner: ' || worst_scanner || ' at ' || ROUND(worst_util, 1) || '%.'
FROM (
  SELECT 100.0 * SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0)
              / (COUNT(DISTINCT st.scanner_id) * 66 * 9 * 60) AS util_pct,
         MAX(st.scanner_id) AS worst_scanner,
         100.0 * MAX((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0) AS worst_util
  FROM studies AS st
  WHERE st.status = 'COMPLETED'
    AND st.started_at >= '2025-09-01' AND st.started_at &lt; '2025-10-01'
);</code></pre>
<p>Accessibility is not decoration. Use a colour-blind-safe palette such as Okabe-Ito (blue #0072B2, vermilion #D55E00, bluish green #009E73, orange #E69F00, sky #56B4E9, reddish purple #CC79A7), and never encode severity by hue alone: add a label, an icon or a pattern. Keep text contrast high, use tabular numerals so columns of figures line up, label axes with units, and make every table sortable and keyboard reachable. A chart without a title, units and a source note is not finished.</p>
<p>Performance is part of the contract. Dashboards read marts, not raw event tables: aggregate once into a scanner-month table, index the keys the tiles filter on, and bound every query by date. If a tile takes more than two seconds, the reader stops trusting it, whatever the number says.</p>`,
      exercise: {
        prompt: 'Write the metric contract rows (definition, numerator, denominator, exclusions, threshold) for two tiles of your choosing, then a narrative query that produces one sentence per scanner describing utilisation and flagging the worst performer.',
        hint: 'Reuse the utilisation CTE from Module 12 and concatenate with CASE. For the contract rows, keep each field to one clause and name the threshold direction.',
        solution: `-- Contract rows:
-- 1. series_repeat_rate_pct
--    Numerator: series rows with is_repeated = 1
--    Denominator: all series on completed studies in the month
--    Exclusions: aborted studies, series with null duration
--    Threshold: amber above 8%, red above 12%
--
-- 2. report_tat_p90_hours
--    Numerator: not applicable (distribution metric)
--    Denominator: reports with a final timestamp, by study end month
--    Exclusions: negative durations (counted separately), reports without final_at
--    Threshold: red when p90 above 48 hours

SELECT st.scanner_id || ': utilisation '
       || ROUND(100.0 * SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0)
                / (66 * 9 * 60), 1) || '% - '
       || CASE
            WHEN 100.0 * SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0)
                 / (66 * 9 * 60) >= 70 THEN 'inside plan'
            WHEN 100.0 * SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0)
                 / (66 * 9 * 60) >= 55 THEN 'below plan'
            ELSE 'critical'
          END AS narrative
FROM studies AS st
WHERE st.status = 'COMPLETED'
  AND st.started_at >= '2025-09-01' AND st.started_at < '2025-10-01'
GROUP BY st.scanner_id
ORDER BY 1;`
      }
    }
  ],
  quiz: [
    {
      q: 'What is the primary purpose of a metric tree?',
      options: ['To make charts look organised', 'To connect every tile to a driver and one north star, preventing orphan metrics', 'To reduce the number of tables', 'To replace the data dictionary'],
      answer: 1,
      why: 'The tree gives each metric a parent and a decision, so nothing is on the dashboard merely because it was available.'
    },
    {
      q: 'A denominator of COUNT(*) over a studies-to-series join measures what?',
      options: ['Studies', 'Series, because of join fan-out', 'Scanners', 'Patients'],
      answer: 1,
      why: 'Each study repeats once per series, so COUNT(*) counts series rows; use COUNT(DISTINCT study_id) for studies.'
    },
    {
      q: 'Why exclude the current month from the rolling baseline in a z-score?',
      options: ['It is always incomplete', 'Including it lets the value influence the baseline it is compared against', 'SQLite cannot window over the current row', 'It halves the runtime'],
      answer: 1,
      why: 'The baseline must be independent of the observation; otherwise extreme values shrink their own z-score.'
    },
    {
      q: 'Which is the correct way to show severity accessibly?',
      options: ['Red and green dots only', 'Colour plus a text label or icon', 'A single hue with varying opacity', 'Animated pulsing'],
      answer: 1,
      why: 'Colour alone excludes colour-blind readers; a label or icon carries the same information redundantly.'
    },
    {
      q: 'What does an as-of timestamp with a freshness badge communicate?',
      options: ['The dashboard is fast', 'How complete the data is, so a dip in the latest period is not misread', 'The query cost', 'The number of rows scanned'],
      answer: 1,
      why: 'Late-arriving reports and loads make the most recent period incomplete; the badge states that explicitly.'
    }
  ],
  lab: {
    title: 'Write the Dashboard Contract',
    brief: 'Produce the contract table for a five-tile intelligence report aimed at an MRI director, then implement three of the tiles as queries and generate one narrative sentence. Each row must name the question, grain, window, numerator, denominator, exclusions and threshold. Finish with a one-paragraph design note explaining the layout order and the colour decisions.',
    starter: `-- Tile 1 candidate: no-show rate, last quarter, by referral clinic
SELECT p.referring_clinic,
       COUNT(*) AS orders,
       SUM(o.status = 'NO_SHOW') AS no_shows,
       ROUND(100.0 * SUM(o.status = 'NO_SHOW') / COUNT(*), 1) AS no_show_pct
FROM orders AS o
JOIN patients AS p ON p.patient_id = o.patient_id
WHERE o.scheduled_for >= '2025-10-01' AND o.scheduled_for < '2026-01-01'
GROUP BY p.referring_clinic
HAVING COUNT(*) >= 20
ORDER BY no_show_pct DESC;`,
    checks: [
      'Five tiles, each with a question, grain, window, definition, exclusions and threshold.',
      'Three tiles are implemented and run successfully against the MOI database.',
      'One narrative sentence is generated in SQL, not written by hand.',
      'The design note justifies layout order and names the accessible palette.',
      'At least one tile states a small-n suppression rule.'
    ]
  }
});
