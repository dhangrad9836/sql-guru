/* ============================================================
   MRI Operations Intelligence (MOI) — canonical schema
   Every lesson, lab exercise and capstone in this course queries
   this exact database. SQLite dialect.
   ============================================================ */
(function () {
  const DDL = `
CREATE TABLE sites (
  site_id      TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  city         TEXT,
  region       TEXT
);

CREATE TABLE scanners (
  scanner_id       TEXT PRIMARY KEY,
  site_id          TEXT NOT NULL REFERENCES sites(site_id),
  vendor           TEXT,
  model            TEXT,
  field_strength_t REAL,
  install_date     TEXT,
  software_version TEXT,
  status           TEXT
);

CREATE TABLE technologists (
  technologist_id TEXT PRIMARY KEY,
  name            TEXT,
  site_id         TEXT REFERENCES sites(site_id),
  hire_date       TEXT,
  shift           TEXT
);

CREATE TABLE protocols (
  protocol_id    TEXT PRIMARY KEY,
  name           TEXT,
  body_region    TEXT,
  contrast       INTEGER,
  target_minutes INTEGER
);

CREATE TABLE patients (
  patient_id       TEXT PRIMARY KEY,
  mrn              TEXT UNIQUE,
  birth_date       TEXT,
  sex              TEXT,
  height_cm        REAL,
  weight_kg        REAL,
  referring_clinic TEXT,
  created_at       TEXT
);

CREATE TABLE orders (
  order_id          TEXT PRIMARY KEY,
  patient_id        TEXT NOT NULL REFERENCES patients(patient_id),
  ordering_provider TEXT,
  indication_code   TEXT,
  priority          TEXT,
  ordered_at        TEXT,
  scheduled_for     TEXT,
  status            TEXT
);

CREATE TABLE studies (
  study_id        TEXT PRIMARY KEY,
  accession       TEXT UNIQUE,
  order_id        TEXT REFERENCES orders(order_id),
  patient_id      TEXT REFERENCES patients(patient_id),
  scanner_id      TEXT REFERENCES scanners(scanner_id),
  protocol_id     TEXT REFERENCES protocols(protocol_id),
  technologist_id TEXT REFERENCES technologists(technologist_id),
  started_at      TEXT,
  ended_at        TEXT,
  status          TEXT
);

CREATE TABLE series (
  series_id         TEXT PRIMARY KEY,
  study_id          TEXT REFERENCES studies(study_id),
  sequence_type     TEXT,
  plane             TEXT,
  tr_ms             REAL,
  te_ms             REAL,
  flip_angle_deg    REAL,
  slice_thickness_mm REAL,
  slices            INTEGER,
  images            INTEGER,
  duration_sec      INTEGER,
  is_repeated       INTEGER
);

CREATE TABLE radiologists (
  radiologist_id TEXT PRIMARY KEY,
  name           TEXT,
  subspecialty   TEXT,
  fte            REAL
);

CREATE TABLE reports (
  report_id        TEXT PRIMARY KEY,
  study_id         TEXT REFERENCES studies(study_id),
  radiologist_id   TEXT REFERENCES radiologists(radiologist_id),
  preliminary_at   TEXT,
  final_at         TEXT,
  addendum_at      TEXT,
  critical_finding INTEGER,
  word_count       INTEGER,
  template_id      TEXT
);

CREATE TABLE contrast_administrations (
  admin_id   TEXT PRIMARY KEY,
  study_id   TEXT REFERENCES studies(study_id),
  agent      TEXT,
  volume_ml  REAL,
  route      TEXT,
  reaction   TEXT
);

CREATE TABLE qa_events (
  qa_id       TEXT PRIMARY KEY,
  scanner_id  TEXT REFERENCES scanners(scanner_id),
  event_date  TEXT,
  check_type  TEXT,
  result      TEXT,
  value       REAL,
  tolerance   REAL
);

CREATE TABLE scanner_downtime (
  downtime_id TEXT PRIMARY KEY,
  scanner_id  TEXT REFERENCES scanners(scanner_id),
  started_at  TEXT,
  ended_at    TEXT,
  reason      TEXT
);

CREATE INDEX idx_studies_started  ON studies(started_at);
CREATE INDEX idx_studies_scanner  ON studies(scanner_id);
CREATE INDEX idx_studies_patient  ON studies(patient_id);
CREATE INDEX idx_series_study     ON series(study_id);
CREATE INDEX idx_reports_study    ON reports(study_id);
CREATE INDEX idx_orders_patient   ON orders(patient_id);
`;

  /* ---------------------------------------------------------
     Data dictionary — drives the Schema Browser in the lab.
     --------------------------------------------------------- */
  const TABLES = [
    {
      name: 'sites',
      grain: 'one row per imaging site',
      rows: '3',
      columns: [
        ['site_id', 'TEXT', 'Primary key. Short site code, e.g. S1.'],
        ['name', 'TEXT', 'Hospital / imaging centre name.'],
        ['city', 'TEXT', 'City.'],
        ['region', 'TEXT', 'Reporting region used for roll-ups.'],
      ],
    },
    {
      name: 'scanners',
      grain: 'one row per MRI scanner',
      rows: '4',
      columns: [
        ['scanner_id', 'TEXT', 'Primary key, e.g. MR01.'],
        ['site_id', 'TEXT', 'FK -> sites.site_id.'],
        ['vendor', 'TEXT', 'Siemens / GE / Philips.'],
        ['model', 'TEXT', 'Scanner model.'],
        ['field_strength_t', 'REAL', 'Field strength in tesla (1.5 or 3.0).'],
        ['install_date', 'TEXT', 'ISO date the scanner went live.'],
        ['software_version', 'TEXT', 'Platform software release.'],
        ['status', 'TEXT', 'ACTIVE, MAINTENANCE or RETIRED.'],
      ],
    },
    {
      name: 'technologists',
      grain: 'one row per MRI technologist',
      rows: '10',
      columns: [
        ['technologist_id', 'TEXT', 'Primary key, e.g. T03.'],
        ['name', 'TEXT', 'Display name (synthetic).'],
        ['site_id', 'TEXT', 'Home site. FK -> sites.'],
        ['hire_date', 'TEXT', 'ISO hire date.'],
        ['shift', 'TEXT', 'DAY, EVENING or NIGHT.'],
      ],
    },
    {
      name: 'protocols',
      grain: 'one row per protocol template',
      rows: '14',
      columns: [
        ['protocol_id', 'TEXT', 'Primary key, e.g. P05.'],
        ['name', 'TEXT', 'Clinical protocol name, e.g. Brain WO Contrast.'],
        ['body_region', 'TEXT', 'BRAIN, SPINE, MSK, ABDOMEN, PELVIS, BREAST.'],
        ['contrast', 'INTEGER', '1 = contrast is part of the protocol, else 0.'],
        ['target_minutes', 'INTEGER', 'Scheduled slot length in minutes.'],
      ],
    },
    {
      name: 'patients',
      grain: 'one row per patient',
      rows: '900',
      columns: [
        ['patient_id', 'TEXT', 'Primary key, e.g. PT0042.'],
        ['mrn', 'TEXT', 'Medical record number. UNIQUE.'],
        ['birth_date', 'TEXT', 'ISO date of birth.'],
        ['sex', 'TEXT', 'F / M / X.'],
        ['height_cm', 'REAL', 'Height in cm (nullable).'],
        ['weight_kg', 'REAL', 'Weight in kg (nullable).'],
        ['referring_clinic', 'TEXT', 'Referral source.'],
        ['created_at', 'TEXT', 'When the patient record was created (synthetic).'],
      ],
    },
    {
      name: 'orders',
      grain: 'one row per order placed by a referrer',
      rows: '~7,500',
      columns: [
        ['order_id', 'TEXT', 'Primary key, e.g. ORD01023.'],
        ['patient_id', 'TEXT', 'FK -> patients.'],
        ['ordering_provider', 'TEXT', 'Referrer name (synthetic).'],
        ['indication_code', 'TEXT', 'ICD-10-style indication code.'],
        ['priority', 'TEXT', 'ROUTINE, URGENT or STAT.'],
        ['ordered_at', 'TEXT', 'Timestamp the order was placed.'],
        ['scheduled_for', 'TEXT', 'Timestamp of the booked slot.'],
        ['status', 'TEXT', 'COMPLETED, CANCELLED or NO_SHOW.'],
      ],
    },
    {
      name: 'studies',
      grain: 'one row per acquired study (one scanner session)',
      rows: '~6,700',
      columns: [
        ['study_id', 'TEXT', 'Primary key, e.g. STU01234.'],
        ['accession', 'TEXT', 'RIS accession number. UNIQUE.'],
        ['order_id', 'TEXT', 'FK -> orders.'],
        ['patient_id', 'TEXT', 'FK -> patients (denormalised for query speed).'],
        ['scanner_id', 'TEXT', 'FK -> scanners.'],
        ['protocol_id', 'TEXT', 'FK -> protocols.'],
        ['technologist_id', 'TEXT', 'FK -> technologists.'],
        ['started_at', 'TEXT', 'First acquisition timestamp.'],
        ['ended_at', 'TEXT', 'Last acquisition timestamp.'],
        ['status', 'TEXT', 'COMPLETED or ABORTED.'],
      ],
    },
    {
      name: 'series',
      grain: 'one row per acquired series (one sequence run)',
      rows: '~28,000',
      columns: [
        ['series_id', 'TEXT', 'Primary key, e.g. SER000123.'],
        ['study_id', 'TEXT', 'FK -> studies.'],
        ['sequence_type', 'TEXT', 'T1, T2, FLAIR, DWI, ADC, T1_POST, STIR, SWI, EPI, MRA.'],
        ['plane', 'TEXT', 'AXIAL, SAGITTAL, CORONAL.'],
        ['tr_ms', 'REAL', 'Repetition time in ms.'],
        ['te_ms', 'REAL', 'Echo time in ms.'],
        ['flip_angle_deg', 'REAL', 'Flip angle in degrees.'],
        ['slice_thickness_mm', 'REAL', 'Slice thickness in mm.'],
        ['slices', 'INTEGER', 'Number of slices.'],
        ['images', 'INTEGER', 'Images reconstructed (slices x echoes).'],
        ['duration_sec', 'INTEGER', 'Acquisition duration in seconds.'],
        ['is_repeated', 'INTEGER', '1 when the series had to be re-run (motion, artefact).'],
      ],
    },
    {
      name: 'radiologists',
      grain: 'one row per radiologist',
      rows: '6',
      columns: [
        ['radiologist_id', 'TEXT', 'Primary key, e.g. R01.'],
        ['name', 'TEXT', 'Display name (synthetic).'],
        ['subspecialty', 'TEXT', 'NEURO, MSK, BODY, BREAST, PEDS.'],
        ['fte', 'REAL', 'Whole-time equivalent (0.5 - 1.0).'],
      ],
    },
    {
      name: 'reports',
      grain: 'one row per finalised report',
      rows: '~6,300',
      columns: [
        ['report_id', 'TEXT', 'Primary key, e.g. REP00456.'],
        ['study_id', 'TEXT', 'FK -> studies.'],
        ['radiologist_id', 'TEXT', 'FK -> radiologists.'],
        ['preliminary_at', 'TEXT', 'Timestamp of preliminary read.'],
        ['final_at', 'TEXT', 'Timestamp the report was signed.'],
        ['addendum_at', 'TEXT', 'Timestamp of a later addendum (nullable).'],
        ['critical_finding', 'INTEGER', '1 = report carried a critical finding.'],
        ['word_count', 'INTEGER', 'Length of the narrative.'],
        ['template_id', 'TEXT', 'Structured template used.'],
      ],
    },
    {
      name: 'contrast_administrations',
      grain: 'one row per contrast injection',
      rows: '~3,300',
      columns: [
        ['admin_id', 'TEXT', 'Primary key.'],
        ['study_id', 'TEXT', 'FK -> studies.'],
        ['agent', 'TEXT', 'Gadobutrol / Gadoterate / Gadoxetate.'],
        ['volume_ml', 'REAL', 'Injected volume in mL.'],
        ['route', 'TEXT', 'IV.'],
        ['reaction', 'TEXT', 'NONE, MILD, MODERATE (nullable).'],
      ],
    },
    {
      name: 'qa_events',
      grain: 'one row per scanner QA measurement',
      rows: '~225',
      columns: [
        ['qa_id', 'TEXT', 'Primary key.'],
        ['scanner_id', 'TEXT', 'FK -> scanners.'],
        ['event_date', 'TEXT', 'ISO date of the measurement.'],
        ['check_type', 'TEXT', 'SNR, GEOMETRY, B1_RMS, COIL, TABLE_POSITION.'],
        ['result', 'TEXT', 'PASS or FAIL.'],
        ['value', 'REAL', 'Measured value.'],
        ['tolerance', 'REAL', 'Acceptance threshold for that check.'],
      ],
    },
    {
      name: 'scanner_downtime',
      grain: 'one row per downtime incident',
      rows: '~30',
      columns: [
        ['downtime_id', 'TEXT', 'Primary key.'],
        ['scanner_id', 'TEXT', 'FK -> scanners.'],
        ['started_at', 'TEXT', 'Incident start timestamp.'],
        ['ended_at', 'TEXT', 'Incident end timestamp.'],
        ['reason', 'TEXT', 'COIL_FAILURE, HELIUM_LEVEL, SOFTWARE, QUENCH_TEST, PLANNED.'],
      ],
    },
  ];

  const RELATIONSHIPS = [
    ['sites.site_id', 'scanners.site_id', '1 : M'],
    ['scanners.scanner_id', 'studies.scanner_id', '1 : M'],
    ['protocols.protocol_id', 'studies.protocol_id', '1 : M'],
    ['patients.patient_id', 'orders.patient_id', '1 : M'],
    ['orders.order_id', 'studies.order_id', '1 : 1'],
    ['studies.study_id', 'series.study_id', '1 : M'],
    ['studies.study_id', 'reports.study_id', '1 : 0..1'],
    ['studies.study_id', 'contrast_administrations.study_id', '1 : 0..1'],
    ['radiologists.radiologist_id', 'reports.radiologist_id', '1 : M'],
    ['technologists.technologist_id', 'studies.technologist_id', '1 : M'],
    ['scanners.scanner_id', 'qa_events.scanner_id', '1 : M'],
    ['scanners.scanner_id', 'scanner_downtime.scanner_id', '1 : M'],
  ];

  const NOTES = {
    as_of: '2026-01-05',
    fiscal_year: '2025-01-01 .. 2025-12-31',
    dialect: 'SQLite (sql.js 1.13)',
    caveats: [
      'All data is synthetic. Patient names, MRNs and providers are generated.',
      'Timestamps are naive local ISO strings (YYYY-MM-DD HH:MM:SS), no time zone.',
      'Series durations do not include patient positioning or contrast wait time.',
    ],
  };

  window.MRI_SCHEMA = { DDL, TABLES, RELATIONSHIPS, NOTES };
})();
