window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm12',
  part: 'IV',
  number: 12,
  title: 'MRI Operations and Clinical Analytics in Practice',
  tagline: 'The questions a director asks, answered with a definition you can defend.',
  hours: 5,
  level: 'Advanced',
  outcomes: [
    'Compute scanner utilisation and capacity with an explicit denominator.',
    'Measure protocol compliance, repeat rate and abort rate without inflating or hiding them.',
    'Build turnaround-time percentiles and attribute breaches to a cause.',
    'Trend QA failures, contrast dosing and no-shows, and produce a defensible short-term forecast.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Utilisation, Capacity and the Denominator Problem',
      minutes: 35,
      body: `<p>"Our scanners are at 95% utilisation" is a sentence that has started more arguments than any other in imaging operations. The numerator is usually agreed: time the scanner spent acquiring. The denominator is where the disagreement lives, and if you cannot state it in one line you do not have a metric.</p>
<p>There are at least three defensible denominators. <strong>Calendar capacity</strong> is every weekday minute between 08:00 and 17:00. <strong>Bookable capacity</strong> is the same minus planned maintenance and known downtime. <strong>Demand-adjusted capacity</strong> further subtracts slots held for STAT or on-call work. Each answers a different question: calendar capacity asks how full the asset is, bookable capacity asks how well the schedule is filled, demand-adjusted capacity asks whether the current roster matches the work coming in. Publish the one that matches the decision, and name it in the tile subtitle.</p>
<p>Our studies carry <code>started_at</code> and <code>ended_at</code>, so used minutes are the difference. Capacity needs a calendar, because a month with five weekends has more weekday minutes than one with four. Build that calendar explicitly rather than assuming twenty-one working days:</p>
<pre><code class="language-sql">WITH RECURSIVE cal(d) AS (
  SELECT '2025-01-01'
  UNION ALL
  SELECT date(d, '+1 day') FROM cal WHERE d &lt; '2025-12-31'
),
weekdays AS (
  SELECT strftime('%Y-%m', d) AS month, COUNT(*) AS days
  FROM cal
  WHERE strftime('%w', d) NOT IN ('0', '6')
  GROUP BY month
),
used AS (
  SELECT scanner_id,
         strftime('%Y-%m', started_at) AS month,
         COUNT(*) AS studies,
         SUM((julianday(ended_at) - julianday(started_at)) * 1440.0) AS used_min
  FROM studies
  WHERE status = 'COMPLETED'
    AND started_at >= '2025-01-01' AND started_at &lt; '2026-01-01'
  GROUP BY scanner_id, month
)
SELECT u.scanner_id, u.month, u.studies,
       ROUND(u.used_min, 0) AS used_minutes,
       w.days * 9 * 60 AS calendar_minutes,
       ROUND(100.0 * u.used_min / (w.days * 9 * 60), 1) AS utilisation_pct
FROM used AS u
JOIN weekdays AS w ON w.month = u.month
ORDER BY u.scanner_id, u.month;</code></pre>
<p>Note what this metric excludes and be loud about it. <code>status = 'COMPLETED'</code> removes aborted studies, which did consume time but produced no clinical output; a second variant can include them for a "room occupancy" view. Acquisition duration excludes patient positioning and changeover, so utilisation computed this way underestimates the room's true occupancy by roughly the changeover time. If you want room occupancy, use the gap between consecutive studies as well, which is a window-function problem from Module 8.</p>
<p>A second denominator worth computing is <strong>slot fill</strong>: booked target minutes divided by calendar minutes. Comparing slot fill with utilisation separates two failure modes. High fill and low utilisation means bookings are not translating into scanner time (late starts, aborts, overruns before). Low fill and high utilisation means the schedule is over-booked and staff are absorbing the overrun. The pair is far more useful than either number alone.</p>
<pre><code class="language-sql">SELECT st.scanner_id,
       ROUND(SUM(p.target_minutes), 0) AS booked_minutes,
       ROUND(SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0), 0) AS used_minutes,
       ROUND(100.0 * SUM((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0)
             / SUM(p.target_minutes), 1) AS overrun_pct
FROM studies AS st
JOIN protocols AS p ON p.protocol_id = st.protocol_id
WHERE st.status = 'COMPLETED'
  AND st.started_at >= '2025-09-01' AND st.started_at &lt; '2025-10-01'
GROUP BY st.scanner_id;</code></pre>
<p>Present it as a monthly trend per scanner with the target band shaded, not as one number. A single percentage invites an argument about the denominator; a twelve-month trend shows whether the constraint is drifting and gives the director something to act on.</p>`,
      exercise: {
        prompt: 'Compute a bookable-capacity utilisation for Q3 2025 that subtracts recorded downtime minutes per scanner per month. Show used minutes, downtime minutes, capacity minutes and utilisation percent.',
        hint: 'Aggregate downtime in its own CTE by scanner and month, then LEFT JOIN it to the capacity calculation so missing downtime rows do not remove capacity.',
        solution: `WITH RECURSIVE cal(d) AS (
  SELECT '2025-07-01'
  UNION ALL
  SELECT date(d, '+1 day') FROM cal WHERE d < '2025-09-30'
),
weekdays AS (
  SELECT strftime('%Y-%m', d) AS month, COUNT(*) AS days
  FROM cal
  WHERE strftime('%w', d) NOT IN ('0', '6')
  GROUP BY month
),
used AS (
  SELECT scanner_id, strftime('%Y-%m', started_at) AS month,
         SUM((julianday(ended_at) - julianday(started_at)) * 1440.0) AS used_min
  FROM studies
  WHERE status = 'COMPLETED' AND started_at >= '2025-07-01'
  GROUP BY scanner_id, month
),
down AS (
  SELECT scanner_id, strftime('%Y-%m', started_at) AS month,
         SUM((julianday(ended_at) - julianday(started_at)) * 1440.0) AS down_min
  FROM scanner_downtime
  GROUP BY scanner_id, month
)
SELECT u.scanner_id, u.month,
       ROUND(u.used_min, 0) AS used_minutes,
       ROUND(COALESCE(d.down_min, 0), 0) AS downtime_minutes,
       w.days * 540 - COALESCE(d.down_min, 0) AS bookable_minutes,
       ROUND(100.0 * u.used_min / (w.days * 540 - COALESCE(d.down_min, 0)), 1) AS utilisation_pct
FROM used AS u
JOIN weekdays AS w ON w.month = u.month
LEFT JOIN down AS d ON d.scanner_id = u.scanner_id AND d.month = u.month
ORDER BY u.scanner_id, u.month;`
      }
    },
    {
      id: 'l2',
      title: 'Protocol Compliance, Repeats and Aborts',
      minutes: 35,
      body: `<p>Protocol compliance sounds like a clinical audit, and it is, but the SQL is a duration comparison and the engineering problem is the definition. A protocol has a <code>target_minutes</code> that represents the scheduled slot, including positioning and changeover. A study has an acquisition duration that includes neither. Comparing them directly makes every study look compliant, so either compare acquisition to an acquisition target, or compare room time to the slot.</p>
<p>Two honest measures follow. <strong>Acquisition compliance</strong> asks whether the scan itself fitted the clinical target, with a tolerance for the realities of patient motion and contrast timing. <strong>Slot compliance</strong> asks whether the patient left the room inside the booked slot. Report them separately and never average them into a single "efficiency" number.</p>
<pre><code class="language-sql">WITH study_min AS (
  SELECT st.study_id, st.scanner_id, st.technologist_id, st.protocol_id,
         ROUND((julianday(st.ended_at) - julianday(st.started_at)) * 1440.0, 1) AS actual_min,
         p.target_minutes, p.body_region
  FROM studies AS st
  JOIN protocols AS p ON p.protocol_id = st.protocol_id
  WHERE st.status = 'COMPLETED'
    AND st.started_at >= '2025-01-01'
)
SELECT technologist_id,
       COUNT(*) AS studies,
       ROUND(AVG(actual_min), 1) AS avg_actual_min,
       ROUND(AVG(target_minutes), 1) AS avg_target_min,
       ROUND(100.0 * SUM(CASE WHEN actual_min &lt;= target_minutes * 0.9 THEN 1 ELSE 0 END)
             / COUNT(*), 1) AS acquisition_compliance_pct
FROM study_min
GROUP BY technologist_id
HAVING COUNT(*) >= 30
ORDER BY acquisition_compliance_pct ASC;</code></pre>
<p>The <code>HAVING COUNT(*) &gt;= 30</code> is not decoration. A technologist with four studies and one overrun will look catastrophically non-compliant; the honest presentation either suppresses the row or shows it with a confidence interval. The same rule protects scanners, protocols and clinics. State the minimum in the tile footnote so the threshold is not mistaken for a hidden filter.</p>
<p>Repeats are the quality signal that most directly costs money. A repeated series doubles the acquisition time for that sequence and adds a re-read risk. Compute it per hundred series, not as a raw count, so a busy scanner is not punished for volume:</p>
<pre><code class="language-sql">SELECT st.scanner_id,
       COUNT(*) AS series_count,
       SUM(se.is_repeated) AS repeated_series,
       ROUND(100.0 * SUM(se.is_repeated) / COUNT(*), 2) AS repeat_pct,
       ROUND(SUM(CASE WHEN se.is_repeated = 1 THEN se.duration_sec ELSE 0 END) / 60.0, 0) AS repeat_minutes,
       ROUND(SUM(CASE WHEN se.is_repeated = 1 THEN se.duration_sec ELSE 0 END)
             / 60.0 / 260.0, 1) AS repeat_minutes_per_working_day
FROM series AS se
JOIN studies AS st ON st.study_id = se.study_id
WHERE st.started_at >= '2025-01-01'
GROUP BY st.scanner_id
ORDER BY repeat_pct DESC;</code></pre>
<p>Repeat minutes per working day is the number that gets attention, because it converts a percentage into lost slots. A one-percent repeat rate on a busy scanner is a clinic appointment every fortnight. Segment before you act: repeats concentrate by sequence (motion-sensitive sequences such as DWI and FLAIR), by patient group, by scanner field strength and by time of day. A scanner-level rate hides all of that.</p>
<p>Aborts deserve their own line and a different denominator. <code>status = 'ABORTED'</code> studies consumed room time and produced nothing. Report aborts per hundred scheduled orders, and cross-tabulate by priority: a STAT study aborted for claustrophobia is a clinical escalation, not a scheduling statistic.</p>
<pre><code class="language-sql">SELECT o.priority,
       COUNT(*) AS orders,
       SUM(o.status = 'CANCELLED') AS cancelled,
       ROUND(100.0 * SUM(o.status = 'CANCELLED') / COUNT(*), 1) AS cancelled_pct
FROM orders AS o
WHERE o.scheduled_for >= '2025-01-01' AND o.scheduled_for &lt; '2026-01-01'
GROUP BY o.priority
ORDER BY cancelled_pct DESC;</code></pre>
<p>Present compliance as a ranked bar with study counts printed next to each label, and repeats as a control chart with a mean line. Sort descending so the conversation starts with the largest opportunity, and always show the denominator beside the rate; a rate without its n is a rumour.</p>`,
      exercise: {
        prompt: 'Find the five protocols with the largest repeat-minute cost in 2025. Show series count, repeats, repeat percent and repeat minutes, and restrict to protocols with at least 50 series.',
        hint: 'Join series to studies and protocols, group by protocol name, use HAVING COUNT(*) >= 50, and order by the repeat minutes expression descending.',
        solution: `SELECT p.name AS protocol,
       COUNT(*) AS series_count,
       SUM(se.is_repeated) AS repeated_series,
       ROUND(100.0 * SUM(se.is_repeated) / COUNT(*), 2) AS repeat_pct,
       ROUND(SUM(CASE WHEN se.is_repeated = 1 THEN se.duration_sec ELSE 0 END) / 60.0, 0) AS repeat_minutes
FROM series AS se
JOIN studies AS st ON st.study_id = se.study_id
JOIN protocols AS p ON p.protocol_id = st.protocol_id
WHERE st.started_at >= '2025-01-01'
GROUP BY p.name
HAVING COUNT(*) >= 50
ORDER BY repeat_minutes DESC
LIMIT 5;`
      }
    },
    {
      id: 'l3',
      title: 'Turnaround Time and Critical Findings',
      minutes: 35,
      body: `<p>Turnaround time is a chain, not a number. For an MRI study the clinically meaningful clocks are: order to scheduled slot (access), acquisition end to preliminary read (radiologist availability), preliminary to final sign-off (reporting flow), and the total from acquisition end to final report, which is what the referring clinician experiences. Each has a different owner, so a single composite TAT number is a good headline and a useless management tool.</p>
<p>Our reports carry <code>preliminary_at</code> and <code>final_at</code>, and studies carry <code>ended_at</code>. The total TAT is the difference in hours, computed with <code>julianday</code>. Beware negative values: they indicate clock skew or an amended study timestamp, and they must be excluded and counted rather than left to drag an average down.</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT r.report_id, r.study_id, r.radiologist_id, r.critical_finding,
         r.addendum_at,
         (julianday(r.preliminary_at) - julianday(st.ended_at)) * 24.0 AS access_hours,
         (julianday(r.final_at) - julianday(r.preliminary_at)) * 24.0 AS signoff_hours,
         (julianday(r.final_at) - julianday(st.ended_at)) * 24.0 AS total_hours
  FROM reports AS r
  JOIN studies AS st ON st.study_id = r.study_id
  WHERE r.final_at IS NOT NULL
    AND st.started_at >= '2025-01-01'
)
SELECT COUNT(*) AS reports,
       SUM(total_hours &lt; 0) AS negative_clock_rows,
       ROUND(AVG(total_hours), 1) AS mean_hours,
       ROUND(100.0 * SUM(total_hours &lt;= 24) / COUNT(*), 1) AS within_24h_pct
FROM tat;</code></pre>
<p>Means mislead on skewed data. A handful of reports sitting over a weekend moves the mean by hours while the median barely moves. Report p50 and p90 at minimum, and treat the mean as a secondary figure. SQLite has no <code>PERCENTILE_CONT</code>, so use <code>NTILE</code> over the ordered durations, which gives an approximate percentile with one bucket per percent:</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT (julianday(r.final_at) - julianday(st.ended_at)) * 24.0 AS hours
  FROM reports AS r
  JOIN studies AS st ON st.study_id = r.study_id
  WHERE r.final_at IS NOT NULL AND st.started_at >= '2025-01-01'
),
ranked AS (
  SELECT hours, NTILE(100) OVER (ORDER BY hours) AS bucket FROM tat
)
SELECT MAX(CASE WHEN bucket = 50 THEN hours END) AS p50_hours,
       MAX(CASE WHEN bucket = 90 THEN hours END) AS p90_hours,
       MAX(CASE WHEN bucket = 95 THEN hours END) AS p95_hours
FROM ranked;</code></pre>
<p>A 24-hour target is only actionable if you attribute the breach. Break the overruns down by the hour the study finished, by day of week, by radiologist subspecialty and by site. The pattern is usually structural: studies finishing after 17:00 wait for the next day's read, weekend volume waits for Monday, and one subspecialty is the bottleneck because only two people can sign that template.</p>
<pre><code class="language-sql">WITH tat AS (
  SELECT st.study_id, st.scanner_id, r.final_at,
         CAST(strftime('%H', st.ended_at) AS INTEGER) AS end_hour,
         (julianday(r.final_at) - julianday(st.ended_at)) * 24.0 AS hours
  FROM reports AS r
  JOIN studies AS st ON st.study_id = r.study_id
  WHERE r.final_at IS NOT NULL
)
SELECT CASE
         WHEN end_hour &lt; 12 THEN 'morning (before 12)'
         WHEN end_hour &lt; 17 THEN 'afternoon (12-17)'
         ELSE 'evening (17+)'
       END AS finish_window,
       COUNT(*) AS reports,
       ROUND(AVG(hours), 1) AS mean_hours,
       ROUND(100.0 * SUM(hours &gt; 24) / COUNT(*), 1) AS breach_pct
FROM tat
GROUP BY finish_window
ORDER BY breach_pct DESC;</code></pre>
<p>Critical findings need a rate and an audit trail, not a count. Report critical findings per thousand studies, then check the process around them: was there an addendum, how long did the final report take, and is the rate stable month to month? Our schema has no column for the time a critical finding was communicated to the referrer. That is a genuine data gap and a good example of the engineer's second job: specify the missing field (recipient, method, timestamp) rather than pretending the dashboard covers it.</p>
<pre><code class="language-sql">SELECT strftime('%Y-%m', st.started_at) AS month,
       COUNT(*) AS reports,
       SUM(r.critical_finding) AS critical_findings,
       ROUND(1000.0 * SUM(r.critical_finding) / COUNT(*), 1) AS per_1000_reports,
       ROUND(100.0 * SUM(r.addendum_at IS NOT NULL) / COUNT(*), 1) AS addendum_pct
FROM reports AS r
JOIN studies AS st ON st.study_id = r.study_id
WHERE st.started_at >= '2025-01-01'
GROUP BY month
ORDER BY month;</code></pre>
<p>Present TAT as a trend of p50 and p90 against the target line, with the breach Pareto underneath. Present critical findings as a monthly rate with the small-n warning, never as a league table of radiologists: at these volumes, ranking individuals on a rare event produces noise dressed as performance.</p>`,
      exercise: {
        prompt: 'Build a TAT breach table by radiologist subspecialty for Q3 2025: reports, mean TAT hours, p90 TAT using NTILE, and percent breaching 24 hours. Exclude rows with a negative TAT and state how many you excluded.',
        hint: 'Compute TAT in a CTE, filter out negative values in the next CTE, and carry a separate count of negatives in the final aggregate using a subquery or a UNION.',
        solution: `WITH tat AS (
  SELECT r.report_id, rg.subspecialty,
         (julianday(r.final_at) - julianday(st.ended_at)) * 24.0 AS hours
  FROM reports AS r
  JOIN studies AS st ON st.study_id = r.study_id
  JOIN radiologists AS rg ON rg.radiologist_id = r.radiologist_id
  WHERE r.final_at IS NOT NULL
    AND st.started_at >= '2025-07-01' AND st.started_at < '2025-10-01'
),
clean AS (
  SELECT * FROM tat WHERE hours >= 0
),
ranked AS (
  SELECT *, NTILE(100) OVER (PARTITION BY subspecialty ORDER BY hours) AS bucket
  FROM clean
)
SELECT subspecialty,
       COUNT(*) AS reports,
       ROUND(AVG(hours), 1) AS mean_hours,
       ROUND(MAX(CASE WHEN bucket = 90 THEN hours END), 1) AS p90_hours,
       ROUND(100.0 * SUM(hours > 24) / COUNT(*), 1) AS breach_pct,
       (SELECT COUNT(*) FROM tat WHERE hours < 0) AS negative_rows_excluded
FROM ranked
GROUP BY subspecialty
ORDER BY breach_pct DESC;`
      }
    },
    {
      id: 'l4',
      title: 'Safety, Contrast and Demand: QA Trends, Dosing and Forecasting',
      minutes: 35,
      body: `<p>The safety and quality half of the dashboard answers a different kind of question from utilisation: not "are we busy" but "are we still inside tolerance". QA events record a measured value against a tolerance and a pass or fail. A failure rate is more useful than a failure count, and a trend is more useful than a snapshot, because scanners drift slowly and a single month's result is mostly noise.</p>
<pre><code class="language-sql">SELECT sc.scanner_id, q.check_type,
       COUNT(*) AS measurements,
       SUM(q.result = 'FAIL') AS failures,
       ROUND(100.0 * SUM(q.result = 'FAIL') / COUNT(*), 1) AS fail_pct,
       ROUND(AVG(q.value), 2) AS mean_value,
       ROUND(AVG(q.tolerance), 2) AS mean_tolerance
FROM qa_events AS q
JOIN scanners AS sc ON sc.scanner_id = q.scanner_id
WHERE q.event_date >= '2025-01-01'
GROUP BY sc.scanner_id, q.check_type
HAVING COUNT(*) &gt;= 5
ORDER BY fail_pct DESC;</code></pre>
<p>Only some checks are pass/fail in the same direction. SNR above tolerance is good; B1 RMS and geometry deviation above tolerance are bad. Encode that direction rather than treating all five checks as a single score, and let the tile show the worst check per scanner with its measured value, so a biomedical engineer can act on it. A scanner in <code>MAINTENANCE</code> status with a B1 RMS failure is a maintenance scheduling problem; one with a coil failure is a procurement problem.</p>
<p>Contrast needs a volume and an event rate. Report millilitres per contrast-enhanced study, the mix of agents, and reactions per thousand administrations. Then check the dose against the patient's weight, because the guideline is millilitres per kilogram, not a fixed volume:</p>
<pre><code class="language-sql">SELECT ca.agent,
       COUNT(*) AS administrations,
       ROUND(AVG(ca.volume_ml), 1) AS avg_ml,
       ROUND(1000.0 * SUM(CASE WHEN ca.reaction IS NOT NULL AND ca.reaction != 'NONE'
                               THEN 1 ELSE 0 END) / COUNT(*), 1) AS reactions_per_1000
FROM contrast_administrations AS ca
WHERE ca.volume_ml IS NOT NULL
GROUP BY ca.agent
ORDER BY administrations DESC;</code></pre>
<pre><code class="language-sql">SELECT ca.admin_id, ca.study_id, ca.volume_ml, p.weight_kg,
       ROUND(ca.volume_ml / p.weight_kg, 3) AS ml_per_kg,
       CASE
         WHEN ca.volume_ml / p.weight_kg &gt; 0.15 THEN 'review: above protocol'
         WHEN ca.volume_ml / p.weight_kg &lt; 0.05 THEN 'review: below protocol'
         ELSE 'within protocol'
       END AS dose_flag
FROM contrast_administrations AS ca
JOIN studies AS st ON st.study_id = ca.study_id
JOIN patients AS p ON p.patient_id = st.patient_id
WHERE p.weight_kg IS NOT NULL
ORDER BY ml_per_kg DESC
LIMIT 20;</code></pre>
<p>No-shows are a scheduling metric with a clinical cause. Compute the rate against scheduled orders, then break it down by referral clinic, priority and, most importantly, lead time between order and appointment. Long lead times are the operational lever: a patient booked six weeks out is a different risk from one booked tomorrow.</p>
<pre><code class="language-sql">SELECT p.referring_clinic,
       COUNT(*) AS orders,
       SUM(o.status = 'NO_SHOW') AS no_shows,
       ROUND(100.0 * SUM(o.status = 'NO_SHOW') / COUNT(*), 1) AS no_show_pct,
       ROUND(AVG(julianday(o.scheduled_for) - julianday(o.ordered_at)), 1) AS avg_lead_days
FROM orders AS o
JOIN patients AS p ON p.patient_id = o.patient_id
WHERE o.scheduled_for >= '2025-01-01' AND o.scheduled_for &lt; '2026-01-01'
GROUP BY p.referring_clinic
HAVING COUNT(*) &gt;= 20
ORDER BY no_show_pct DESC;</code></pre>
<p>Forecasting in SQL does not need a model to be useful. A trailing three-month average, a month-on-month delta and a seasonal index for month of year will carry most capacity conversations, provided you show the uncertainty and the assumption. Use window frames rather than self-joins: <code>ROWS BETWEEN 3 PRECEDING AND 1 PRECEDING</code> excludes the current month so the "forecast" does not peek at its own outcome.</p>
<pre><code class="language-sql">WITH monthly AS (
  SELECT strftime('%Y-%m', started_at) AS month, COUNT(*) AS studies
  FROM studies
  WHERE status = 'COMPLETED' AND started_at >= '2025-01-01'
  GROUP BY month
)
SELECT month, studies,
       ROUND(AVG(studies) OVER (ORDER BY month
             ROWS BETWEEN 3 PRECEDING AND 1 PRECEDING), 1) AS trailing_3m_avg,
       ROUND(AVG(studies) OVER (ORDER BY month
             ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING), 1) AS centred_avg,
       studies - LAG(studies) OVER (ORDER BY month) AS mom_delta
FROM monthly
ORDER BY month;</code></pre>
<p>Present safety metrics as small multiples by scanner with tolerance bands, never aggregated across scanners: an average of a failing and a passing scanner hides both. Present demand as a twelve-month bar with the trailing average overlaid, and footnote the assumption that next month resembles the last three. A forecast without a stated assumption is a guess with a chart around it.</p>`,
      exercise: {
        prompt: 'Build a monthly QA failure trend for 2025 with the number of measurements, failures, failure percent and a three-month trailing average of the failure count, ordered by month.',
        hint: 'Group by month first, then apply AVG(...) OVER (ORDER BY month ROWS BETWEEN 2 PRECEDING AND 1 PRECEDING) in an outer query.',
        solution: `WITH monthly AS (
  SELECT strftime('%Y-%m', event_date) AS month,
         COUNT(*) AS measurements,
         SUM(result = 'FAIL') AS failures
  FROM qa_events
  WHERE event_date >= '2025-01-01' AND event_date < '2026-01-01'
  GROUP BY month
)
SELECT month, measurements, failures,
       ROUND(100.0 * failures / measurements, 1) AS fail_pct,
       ROUND(AVG(failures) OVER (ORDER BY month
             ROWS BETWEEN 2 PRECEDING AND 1 PRECEDING), 1) AS trailing_3m_failures
FROM monthly
ORDER BY month;`
      }
    }
  ],
  quiz: [
    {
      q: 'Two datasets produce 95% and 62% utilisation for the same scanner. What most likely differs?',
      options: ['The numerator', 'The denominator definition', 'The SQL dialect', 'The scanner vendor'],
      answer: 1,
      why: 'Calendar, bookable and demand-adjusted capacity give very different denominators for the same used minutes.'
    },
    {
      q: 'Why report repeats per hundred series rather than as a raw count?',
      options: ['Raw counts are not supported in SQLite', 'It normalises for volume so busy scanners are not penalised', 'Percentages are always more accurate', 'It removes the need for a HAVING clause'],
      answer: 1,
      why: 'A rate makes scanners of different sizes comparable; the count still belongs in the tooltip.'
    },
    {
      q: 'Why are p50 and p90 preferred to the mean for turnaround time?',
      options: ['They are cheaper to compute', 'TAT is skewed, so the mean is pulled by a few long waits', 'They are required by HIPAA', 'They ignore negative values automatically'],
      answer: 1,
      why: 'A small number of weekend or escalated reports moves the mean far more than the median.'
    },
    {
      q: 'A QA check where a higher value is better (SNR) is mixed with one where a higher value is worse (B1 RMS). What is the correct treatment?',
      options: ['Average all checks into one score', 'Track direction per check and report the worst check per scanner', 'Drop the SNR check', 'Only report failures, never values'],
      answer: 1,
      why: 'Direction differs by check, so a composite score is meaningless; show the worst check with its value.'
    },
    {
      q: 'Why does the trailing-average forecast use ROWS BETWEEN 3 PRECEDING AND 1 PRECEDING?',
      options: ['To include the current month', 'To exclude the current month so the baseline does not contain the outcome', 'To make the window run faster', 'To force a temporary B-tree'],
      answer: 1,
      why: 'Including the current month leaks the value you are comparing against into its own baseline.'
    }
  ],
  lab: {
    title: 'The Monday Operations Pack',
    brief: 'Produce four numbers for the operations meeting, each with its definition written above the query: fleet utilisation for the last full quarter, median and p90 report turnaround time, series repeat rate by scanner, and no-show rate by referral clinic. Then write one sentence per metric stating the denominator, the exclusions and the decision it supports. A number without that sentence is not finished.',
    starter: `-- Metric 1: fleet utilisation, Q3 2025, calendar capacity
WITH RECURSIVE cal(d) AS (
  SELECT '2025-07-01'
  UNION ALL SELECT date(d, '+1 day') FROM cal WHERE d < '2025-09-30'
),
weekdays AS (
  SELECT COUNT(*) AS days FROM cal WHERE strftime('%w', d) NOT IN ('0','6')
)
SELECT ROUND(SUM((julianday(ended_at) - julianday(started_at)) * 1440.0), 0) AS used_minutes,
       ROUND((SELECT days FROM weekdays) * 9 * 60, 0) AS calendar_minutes_per_scanner,
       ROUND(100.0 * SUM((julianday(ended_at) - julianday(started_at)) * 1440.0)
             / ((SELECT days FROM weekdays) * 9 * 60 * 4), 1) AS fleet_utilisation_pct
FROM studies
WHERE status = 'COMPLETED'
  AND started_at >= '2025-07-01' AND started_at < '2025-10-01';`,
    checks: [
      'Each metric has a one-line definition and a named denominator.',
      'TAT is reported as p50 and p90, and negative durations are excluded and counted.',
      'Repeat rate is per hundred series and includes repeat minutes.',
      'No-show rate is filtered to clinics with enough orders to be meaningful.',
      'Each sentence names the decision the metric supports.'
    ]
  }
});
