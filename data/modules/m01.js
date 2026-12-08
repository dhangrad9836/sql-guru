window.MRI_COURSE = window.MRI_COURSE || {};
window.MRI_COURSE.modules = window.MRI_COURSE.modules || [];

window.MRI_COURSE.modules.push({
  id: 'm01',
  part: 'I',
  number: 1,
  title: 'The Scanner Room Is a Database',
  tagline: 'Before syntax: why an MRI department already thinks in rows, keys and timestamps, and what SQL adds to that instinct.',
  hours: 4,
  level: 'Foundation',
  outcomes: [
    'Describe where SQL sits between the RIS, the modality and the PACS.',
    'Read a relational table as a set of facts about one thing, at one grain.',
    'Write SELECT, FROM, WHERE and ORDER BY queries that return a defensible answer.',
    'Explore an unfamiliar schema and know what a result grid is telling you.',
  ],
  lessons: [
    {
      id: 'l1',
      title: 'Where SQL Lives in an Imaging Department',
      minutes: 25,
      body: `
<p>You already work inside a database. When you open the worklist, the modality asks the RIS for the patients booked into your room this morning; when the study finishes, images go to the PACS and a record of what was acquired is written somewhere else again. Nobody calls this a database at 07:30 with a patient on the table, but every one of those screens is a query with a nice font.</p>
<h3>Three systems, three jobs</h3>
<p>The <strong>RIS</strong> (radiology information system) holds the order: who is coming, what was requested, who referred them, when the slot is. The <strong>modality</strong> produces images and the DICOM header that describes them: sequence, TR, TE, slice thickness, accession number. The <strong>PACS</strong> stores the images and keeps an index so they can be found again. Analytics lives on top of all three, and it is usually stitched together from exports, message queues and a warehouse.</p>
<p>SQL is the language you use to ask questions of that stitched-together record. It is declarative: you describe the shape of the answer and the database decides how to find it. That is why a technologist has an advantage here. You know that a &quot;study&quot; is one patient in one scanner session, that a study contains several series, and that a series is one sequence run. Those are exactly the distinctions that decide whether a report is right or wrong.</p>
<h3>The relational idea, in one paragraph</h3>
<p>A relational database stores facts in tables. Each table has a fixed set of columns and any number of rows, and every row describes one instance of one thing. A <strong>primary key</strong> identifies a row; a <strong>foreign key</strong> points at a row in another table. The database does not know that <code>studies.patient_id</code> refers to <code>patients.patient_id</code> for your benefit; it is a checkable constraint that stops the department from acquiring a study for a patient who does not exist.</p>
<h3>The database you will use all course</h3>
<p>Every example, exercise and capstone runs against the MRI Operations Intelligence database, a synthetic twelve-month extract of a four-scanner service. It is small enough to hold in this browser tab and rich enough to answer real questions: 900 patients, roughly seven thousand studies, the series acquired inside each one, the reports signed afterwards, contrast doses, QA measurements and downtime incidents.</p>
<table>
<thead><tr><th>Table</th><th>One row is</th><th>Why you care</th></tr></thead>
<tbody>
<tr><td><code>patients</code></td><td>a patient</td><td>age, weight, referral source</td></tr>
<tr><td><code>orders</code></td><td>a request for imaging</td><td>priority, booking lead time, no-shows</td></tr>
<tr><td><code>studies</code></td><td>one acquisition session</td><td>scanner, protocol, start and end time</td></tr>
<tr><td><code>series</code></td><td>one sequence run</td><td>TR, TE, repeats, slices</td></tr>
<tr><td><code>reports</code></td><td>a signed report</td><td>turnaround time, critical findings</td></tr>
</tbody>
</table>
<p>Because it is synthetic, you can do something you should never do in production: change it, break it, drop a table and rebuild it. The database is a scratch copy that lives in your browser. Press reset in the lab and it returns to its original state.</p>
<div class="note"><strong>Why this matters for a data engineer.</strong> The most common analytics bug in imaging is not bad SQL; it is the wrong grain. A query that accidentally counts series instead of studies can inflate volume by a factor of four and nobody notices until a capacity business case is built on it. Understanding the DICOM hierarchy is the defence, and you already have that.</div>
<h3>What you will be able to do</h3>
<p>By the end of the course you will move from single-table questions (&quot;how many studies did MR03 do in March?&quot;) through joins, CTEs and window functions, to dimensional models, incremental pipelines and data quality tests. The final deliverable is a working intelligence report: a dashboard that scores a department against its own baseline and names what needs attention. That is the artefact a data engineer is actually paid to produce.</p>
`,
      exercise: {
        prompt: 'In your own words, name the grain of <code>studies</code>, <code>series</code> and <code>orders</code>, and give one question that would be answered at each grain. Then predict: if you joined studies to series, would the number of rows go up or down, and by roughly how much in a real brain study?',
        hint: 'Think about what one row represents before and after the join. A routine brain protocol has several sequences; each becomes one series row.',
        solution: '-- studies: one patient, one scanner session, one protocol.\n--   Question: how many studies did each scanner complete in March?\n-- series: one acquired sequence inside a study.\n--   Question: what is the repeat rate for FLAIR?\n-- orders: one request for imaging, which may never be scanned.\n--   Question: what share of orders end as a no-show?\n\n-- Joining studies to series multiplies rows: one study becomes one row\n-- per series (typically 4-8), so a study count computed after the join\n-- would overstate volume unless you COUNT(DISTINCT study_id).',
      },
    },
    {
      id: 'l2',
      title: 'Your First Query and the Result Grid',
      minutes: 30,
      body: `
<p>A query has a shape you can learn in an afternoon and spend a career refining. The minimum viable query names the columns you want and the table they come from.</p>
<pre><code class="language-sql">SELECT patient_id, sex, birth_date
FROM patients
LIMIT 10;</code></pre>
<p>Read it out loud as a sentence: &quot;select patient id, sex and birth date from patients, ten of them.&quot; SQL does not care about capitalisation or line breaks, but the people who read your pipeline do. The convention used in this course is keywords in upper case, one clause per line, and table aliases when more than one table is involved.</p>
<h3>The clauses you will use every day</h3>
<p>SQLite evaluates a simple query in a fixed conceptual order, even though you write it in a different one. <code>FROM</code> decides which rows exist; <code>WHERE</code> filters them; <code>SELECT</code> computes the output columns; <code>ORDER BY</code> sorts the result; <code>LIMIT</code> cuts it down. Understanding that order explains most beginner surprises. You cannot use a column alias from SELECT in WHERE, because WHERE runs first.</p>
<pre><code class="language-sql">SELECT study_id, scanner_id, started_at
FROM studies
WHERE status = 'COMPLETED'
ORDER BY started_at DESC
LIMIT 15;</code></pre>
<p>The result is the fifteen most recent completed studies. Change <code>DESC</code> to <code>ASC</code> and you see the first studies of the year, which is a useful way to check whether an extract covers the period you think it does.</p>
<h3>Distinct values are a question in themselves</h3>
<p>Before you aggregate anything, look at the values. What statuses exist? Which protocols are actually in use? <code>DISTINCT</code> answers that, and it is the cheapest data-quality check there is.</p>
<pre><code class="language-sql">SELECT DISTINCT status
FROM studies
ORDER BY status;</code></pre>
<p>If you expected two statuses and find five, stop and ask why. That habit — enumerate the domain before you count it — will save you more embarrassment than any advanced technique in this course.</p>
<h3>Aliases, comments and readable SQL</h3>
<p>An alias renames an output column or a table for the duration of the query. Use them to make results presentable and to shorten repetitive join conditions. Comments use <code>--</code> to the end of the line, or <code>/* ... */</code> for a block.</p>
<pre><code class="language-sql">SELECT scanner_id,
       COUNT(*) AS completed_studies
FROM studies
WHERE status = 'COMPLETED'
GROUP BY scanner_id
ORDER BY completed_studies DESC;</code></pre>
<p>This is your first aggregate, and it is the template for half the metrics in the course: filter to the population you care about, group by the entity you are judging, count, sort. The alias <code>completed_studies</code> is not decoration. <code>COUNT(*)</code> on its own invites the reader to assume the wrong denominator.</p>
<div class="warn"><strong>LIMIT is not a filter.</strong> <code>LIMIT 10</code> returns ten arbitrary rows unless you also sort. It is a display convenience, not a sampling method, and it must never appear in a metric that someone will make a decision from.</div>
`,
      exercise: {
        prompt: 'Write a query that lists the four scanners with their field strength and software version, strongest field first. Then write a second query that shows every distinct body region in the protocols table, alphabetically.',
        hint: 'The first query needs FROM scanners plus ORDER BY field_strength_t DESC. The second uses SELECT DISTINCT body_region FROM protocols ORDER BY body_region.',
        solution: `SELECT scanner_id, field_strength_t, software_version
FROM scanners
ORDER BY field_strength_t DESC, scanner_id;

SELECT DISTINCT body_region
FROM protocols
ORDER BY body_region;`,
      },
    },
    {
      id: 'l3',
      title: 'Columns, Types and the Truth About Dates',
      minutes: 25,
      body: `
<p>SQLite is unusual: it will happily store the text <code>'banana'</code> in a column you declared as INTEGER. Types are advisory, not enforced, which makes discipline a design decision rather than something the database does for you. That freedom is useful in a teaching sandbox and dangerous in a pipeline, so learn what the declared types mean and then check what is actually stored.</p>
<h3>The five storage classes</h3>
<ul>
<li><strong>INTEGER</strong> — whole numbers: slices, images, word counts, flags like <code>critical_finding</code>.</li>
<li><strong>REAL</strong> — floating point: TR in milliseconds, slice thickness, weight in kilograms.</li>
<li><strong>TEXT</strong> — strings: identifiers, names, ISO timestamps.</li>
<li><strong>BLOB</strong> — raw bytes, which you will not use in this course.</li>
<li><strong>NULL</strong> — the absence of a value, which is not zero and not an empty string.</li>
</ul>
<p>You can ask SQLite what it actually stored with <code>typeof()</code>. Do that once on a real extract and you will understand why so many pipelines carry a validation layer.</p>
<pre><code class="language-sql">SELECT study_id,
       typeof(started_at)  AS started_type,
       typeof(ended_at)    AS ended_type,
       typeof(status)      AS status_type
FROM studies
LIMIT 5;</code></pre>
<h3>Why timestamps are text here</h3>
<p>Our timestamps are ISO 8601 strings: <code>2025-03-14 09:22:00</code>. This is a deliberate, common choice. ISO text sorts correctly as text, it is unambiguous, and it survives every export format you will meet. SQLite's date functions accept exactly this format, so you can still do arithmetic:</p>
<pre><code class="language-sql">SELECT study_id,
       started_at,
       ROUND((julianday(ended_at) - julianday(started_at)) * 1440, 1) AS minutes_on_table
FROM studies
WHERE status = 'COMPLETED'
ORDER BY minutes_on_table DESC
LIMIT 10;</code></pre>
<p><code>julianday()</code> converts a timestamp to a fractional day number, which makes subtraction meaningful: the difference is in days, so multiply by 1440 for minutes or 24 for hours. Getting this wrong by a factor of sixty is a rite of passage; check the magnitude of your first few results before you trust them.</p>
<h3>Casting with intent</h3>
<p><code>CAST</code> converts a value explicitly. Use it when you are changing the meaning of a value, not to paper over a broken column.</p>
<pre><code class="language-sql">SELECT CAST(word_count AS REAL) / 100 AS hundreds_of_words,
       ROUND(CAST(slices AS REAL) / 10, 1) AS slices_per_ten
FROM reports
JOIN series ON series.study_id = reports.study_id
LIMIT 5;</code></pre>
<div class="note"><strong>The integer-division trap.</strong> In SQLite, dividing an integer by an integer produces an integer. <code>1 / 2</code> is <code>0</code>, not <code>0.5</code>. Cast one side to REAL before dividing, or multiply by <code>1.0</code>. This single rule explains a large share of percentages that come out as zero.</div>
<h3>NULL is not a value</h3>
<p>A missing height is not zero centimetres. NULL means &quot;unknown&quot;, and any comparison with NULL yields NULL rather than true or false. That is why <code>height_cm = NULL</code> never matches anything; you must write <code>IS NULL</code>. We will spend a full lesson on this in the next module, because it is where careful analysts and careless ones diverge.</p>
`,
      exercise: {
        prompt: 'Return each study with its duration in minutes, rounded to one decimal, for studies that ran longer than 45 minutes. Show the study id, scanner, start time and duration, longest first.',
        hint: 'Use julianday(ended_at) - julianday(started_at) multiplied by 1440. You can filter on the computed expression in SQLite, or repeat it in WHERE.',
        solution: `SELECT study_id,
       scanner_id,
       started_at,
       ROUND((julianday(ended_at) - julianday(started_at)) * 1440, 1) AS minutes
FROM studies
WHERE status = 'COMPLETED'
  AND (julianday(ended_at) - julianday(started_at)) * 1440 > 45
ORDER BY minutes DESC;`,
      },
    },
    {
      id: 'l4',
      title: 'Filtering Rows Without Fooling Yourself',
      minutes: 30,
      body: `
<p>Filtering looks trivial and is where most analytical errors start. The population you include defines the answer, so every filter is a claim that needs defending. &quot;How many studies did we do?&quot; has at least four defensible answers depending on whether you include aborted acquisitions, cancelled orders, studies without a report, and the 1.5T backup scanner.</p>
<h3>Comparison operators</h3>
<p>The familiar set applies: <code>=</code>, <code>!=</code> (or <code>&lt;&gt;</code>), <code>&lt;</code>, <code>&lt;=</code>, <code>&gt;</code>, <code>&gt;=</code>. Note that SQL uses a single <code>=</code> for equality; <code>==</code> also works in SQLite but is not portable.</p>
<pre><code class="language-sql">SELECT study_id, scanner_id, started_at
FROM studies
WHERE scanner_id = 'MR03'
  AND status = 'COMPLETED'
ORDER BY started_at
LIMIT 20;</code></pre>
<h3>AND binds tighter than OR</h3>
<p>This is the single most expensive punctuation mistake in SQL. <code>WHERE a = 1 OR b = 2 AND c = 3</code> is read as <code>a = 1 OR (b = 2 AND c = 3)</code>. Parenthesise any mixed condition, every time, even when you are sure.</p>
<pre><code class="language-sql">SELECT COUNT(*) AS urgent_or_stat
FROM orders
WHERE (priority = 'URGENT' OR priority = 'STAT')
  AND status = 'COMPLETED';</code></pre>
<p>Without the parentheses this query would count every completed order plus every urgent order regardless of status, and the number would look plausible. That is the dangerous part.</p>
<h3>Counting a filtered population</h3>
<p>Once rows are correct, counting is easy. Compare the population sizes explicitly before you compute a rate:</p>
<pre><code class="language-sql">SELECT COUNT(*) AS all_orders,
       SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN status = 'NO_SHOW'   THEN 1 ELSE 0 END) AS no_shows,
       SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled
FROM orders;</code></pre>
<p>This pattern — conditional sums in a single row — is called conditional aggregation, and it is how most executive scorecards are built. It gives you numerator and denominator side by side, which is exactly what a rate needs.</p>
<h3>Case sensitivity and text comparison</h3>
<p><code>=</code> on text is case-sensitive in SQLite unless the column is declared with a case-insensitive collation. <code>LIKE</code> is case-insensitive for ASCII by default. When a filter returns fewer rows than expected, check case and trailing spaces before you doubt the data.</p>
<pre><code class="language-sql">SELECT protocol_id, name
FROM protocols
WHERE body_region = 'BRAIN'
ORDER BY name;</code></pre>
<div class="note"><strong>Denominator discipline.</strong> A no-show rate over all orders and a no-show rate over scheduled orders are different numbers, and both are honest if you name them. Write the denominator into the column alias: <code>no_show_pct_of_all_orders</code>. Your future reader will thank you, and so will the director who has to explain it.</div>
<h3>The habit to build</h3>
<p>Before trusting any filtered count, run the same filter with <code>SELECT *</code> and <code>LIMIT 20</code>. Look at the rows. Are they the ones you meant? A query that returns a number is not yet correct; it is only finished.</p>
`,
      exercise: {
        prompt: 'Count completed studies by scanner for studies that started in the first quarter of 2025 (January to March). Return scanner id and count, busiest first.',
        hint: 'Filter with started_at >= \'2025-01-01\' AND started_at < \'2025-04-01\'. Using a half-open range avoids the end-of-month trap.',
        solution: `SELECT scanner_id, COUNT(*) AS completed_studies
FROM studies
WHERE status = 'COMPLETED'
  AND started_at >= '2025-01-01'
  AND started_at <  '2025-04-01'
GROUP BY scanner_id
ORDER BY completed_studies DESC;`,
      },
    },
    {
      id: 'l5',
      title: 'Reading an Unfamiliar Schema (and Your Errors)',
      minutes: 25,
      body: `
<p>Nobody hands you a data dictionary on day one. The first hour in a new warehouse is spent asking the database what it contains, and SQLite makes that easy because its catalogue is itself a table.</p>
<h3>Ask what tables exist</h3>
<pre><code class="language-sql">SELECT name, type
FROM sqlite_master
WHERE type IN ('table', 'view')
ORDER BY name;</code></pre>
<p>Then inspect one table's shape. <code>PRAGMA table_info</code> returns column names, declared types and nullability:</p>
<pre><code class="language-sql">PRAGMA table_info(studies);</code></pre>
<p>Two more probes earn their place in your muscle memory. <code>SELECT * FROM studies LIMIT 5</code> shows you real values, which is how you discover that <code>status</code> is upper case, that timestamps are text, and that the accession looks like a padded number. And a quick count tells you the scale you are working at:</p>
<pre><code class="language-sql">SELECT COUNT(*) AS rows FROM series;</code></pre>
<h3>Errors are information</h3>
<p>SQLite's messages are terse but accurate. Three you will meet this week:</p>
<ul>
<li><code>no such table: study</code> — a typo or a missing schema prefix. Check <code>sqlite_master</code>.</li>
<li><code>no such column: scanner</code> — you named a column that does not exist, or forgot to qualify an ambiguous column in a join.</li>
<li><code>near &quot;FROM&quot;: syntax error</code> — almost always a missing comma, a trailing comma, or an unclosed quote on the previous line.</li>
</ul>
<p>Debugging method matters more than talent. Comment out half the query (using <code>--</code>), run it, and see whether the error survives. Halve again. Most syntax errors are found in under a minute this way, and the technique works identically in a warehouse console at 02:00.</p>
<h3>Formatting for the next reader</h3>
<p>Align the clauses, one per line, and put each selected column on its own line when there are more than three. Qualify columns with table aliases as soon as a second table appears. Use lower_snake_case for aliases. None of this is enforced by the database, and all of it is enforced by code review.</p>
<pre><code class="language-sql">-- Busiest protocol by completed study volume, with its share of the total.
SELECT p.name,
       COUNT(*) AS studies,
       ROUND(100.0 * COUNT(*) / (SELECT COUNT(*) FROM studies WHERE status = 'COMPLETED'), 1) AS pct_of_total
FROM studies AS s
JOIN protocols AS p ON p.protocol_id = s.protocol_id
WHERE s.status = 'COMPLETED'
GROUP BY p.name
ORDER BY studies DESC
LIMIT 5;</code></pre>
<p>That query contains a scalar subquery in the SELECT list, which you will formalise in Module 6. For now, read it as &quot;the total number of completed studies&quot;, computed once and used as a denominator. Notice how much more useful the percentage is than the raw count: 400 studies means something different at a site that did 1,000 than at one that did 8,000.</p>
<div class="note"><strong>Build the habit now.</strong> Every query in this course can be run in the lab. When a lesson shows SQL, press Open in lab, change one number, and see what happens. Reading SQL teaches recognition; editing it teaches understanding.</div>
`,
      exercise: {
        prompt: 'Explore the schema: list every table, then show the columns of the series table, then return three example rows from reports. Finally, write one sentence describing what one row of reports represents.',
        hint: 'Use sqlite_master, PRAGMA table_info(series), and SELECT * FROM reports LIMIT 3.',
        solution: `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;

PRAGMA table_info(series);

SELECT * FROM reports LIMIT 3;

-- One row of reports = one signed report for one completed study,
-- including preliminary and final timestamps, the reporting radiologist,
-- a critical-finding flag and the narrative word count.`,
      },
    },
  ],
  quiz: [
    {
      q: 'A PACS export gives you one row per image. You need studies per scanner. What is the correct first move?',
      options: [
        'Count rows and divide by the average images per study',
        'Identify the grain of the source table, then aggregate to one row per study before counting',
        'Use DISTINCT on every column',
        'Filter out rows with fewer than ten images',
      ],
      answer: 1,
      why: 'Fan-out is a grain problem. Aggregate the child table to the study grain first (or count DISTINCT study_id), otherwise volume is inflated by images per study.',
    },
    {
      q: 'Which clause runs before SELECT and therefore cannot use a column alias defined in SELECT?',
      options: ['ORDER BY', 'GROUP BY', 'WHERE', 'LIMIT'],
      answer: 2,
      why: 'WHERE filters rows before the SELECT list is evaluated, so aliases defined there are not yet available (SQLite allows them in GROUP BY and ORDER BY in many cases).',
    },
    {
      q: 'In SQLite, what does SELECT 3 / 2 return?',
      options: ['1.5', '1', '2', 'NULL'],
      answer: 1,
      why: 'Integer division truncates. Cast one operand to REAL or multiply by 1.0 to get 1.5.',
    },
    {
      q: 'A no-show rate falls from 8% to 4% after a scheduling change. What must you check before celebrating?',
      options: [
        'Whether the font in the dashboard changed',
        'Whether the denominator or the definition of no-show changed over the same period',
        'Whether the scanners were busier',
        'Whether the report was signed',
      ],
      answer: 1,
      why: 'Rates move when numerators move and when denominators move. A definition or population change can produce a better-looking rate with no operational improvement at all.',
    },
    {
      q: 'What does IS NULL test that = NULL cannot?',
      options: [
        'Whether the value is zero',
        'Whether the value is an empty string',
        'Whether the value is unknown, because comparisons with NULL evaluate to NULL rather than true',
        'Whether the column exists',
      ],
      answer: 2,
      why: 'NULL is unknown, so = NULL yields NULL (not true). IS NULL is the only reliable test for absence.',
    },
  ],
  lab: {
    title: 'First shift in the data room',
    brief: 'Orient yourself in the MOI database without any help from the lessons. List the tables, find the grain of studies and series, count completed studies per scanner for Q1 2025, and finish with the three protocols with the longest target duration.',
    starter: `-- 1. What tables exist?
SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;

-- 2. How many studies and series are there?
SELECT (SELECT COUNT(*) FROM studies) AS studies,
       (SELECT COUNT(*) FROM series)  AS series;

-- 3. Completed studies per scanner in Q1 2025
SELECT scanner_id, COUNT(*) AS n
FROM studies
WHERE status = 'COMPLETED'
  AND started_at >= '2025-01-01'
  AND started_at <  '2025-04-01'
GROUP BY scanner_id
ORDER BY n DESC;`,
    checks: [
      'You can state the grain of studies and series without looking at the schema.',
      'Your Q1 filter uses a half-open date range, not BETWEEN.',
      'You can explain why counting series would overstate study volume.',
      'You found the three longest protocols (JOIN studies to protocols or query protocols directly).',
    ],
  },
});
