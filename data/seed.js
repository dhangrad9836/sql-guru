/* ============================================================
   MOI seed data generator — fully deterministic.
   window.MRI_SEED.build(db) populates an empty sql.js database.
   Same seed => identical data => every course example is stable.
   ============================================================ */
(function () {
  const SEED = 20260214;

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const pad = (n, w) => String(n).padStart(w || 2, '0');
  const isoDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const isoStamp = (d) =>
    `${isoDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const addMin = (d, m) => new Date(d.getTime() + m * 60000);

  function build(db) {
    const rand = rng(SEED);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
    const chance = (p) => rand() < p;
    const round = (v, p) => Number(v.toFixed(p === undefined ? 1 : p));

    const insert = (sql, rows) => {
      const stmt = db.prepare(sql);
      for (const r of rows) stmt.run(r);
      stmt.free();
    };

    /* ---------------- sites, scanners, staff ---------------- */
    const sites = [
      ['S1', 'Northgate Imaging Centre', 'Leeds', 'North'],
      ['S2', "St. Alban's Hospital", 'Birmingham', 'Midlands'],
      ['S3', 'Riverside Medical Park', 'Bristol', 'South West'],
    ];

    const scanners = [
      ['MR01', 'S1', 'Siemens', 'MAGNETOM Vida', 3.0, '2021-04-12', 'XA31', 'ACTIVE'],
      ['MR02', 'S1', 'GE', 'SIGNA Premier', 3.0, '2019-09-03', 'SIGNA MR30', 'ACTIVE'],
      ['MR03', 'S2', 'Philips', 'Ingenia Elition', 3.0, '2022-11-20', 'R5.8', 'ACTIVE'],
      ['MR04', 'S3', 'Siemens', 'MAGNETOM Sola', 1.5, '2017-02-08', 'XA20', 'MAINTENANCE'],
    ];

    const techNames = [
      ['T01', 'A. Okafor', 'S1', '2018-03-05', 'DAY'],
      ['T02', 'M. Lindqvist', 'S1', '2020-07-13', 'EVENING'],
      ['T03', 'R. Patel', 'S1', '2016-01-19', 'DAY'],
      ['T04', 'J. Mensah', 'S2', '2021-06-01', 'DAY'],
      ['T05', 'C. Duarte', 'S2', '2019-10-28', 'EVENING'],
      ['T06', 'H. Nakamura', 'S2', '2023-02-14', 'NIGHT'],
      ['T07', 'S. Brennan', 'S3', '2015-05-11', 'DAY'],
      ['T08', 'L. Haddad', 'S3', '2022-08-22', 'EVENING'],
      ['T09', 'E. Kowalski', 'S1', '2024-01-08', 'NIGHT'],
      ['T10', 'D. Ferreira', 'S3', '2020-03-30', 'DAY'],
    ];

    const protocols = [
      ['P01', 'Brain WO Contrast', 'BRAIN', 0, 30],
      ['P02', 'Brain W Contrast', 'BRAIN', 1, 45],
      ['P03', 'Brain Stroke (DWI/ADC)', 'BRAIN', 0, 20],
      ['P04', 'Pituitary', 'BRAIN', 1, 40],
      ['P05', 'Cervical Spine', 'SPINE', 0, 35],
      ['P06', 'Lumbar Spine', 'SPINE', 0, 35],
      ['P07', 'Whole Spine', 'SPINE', 1, 60],
      ['P08', 'Knee', 'MSK', 0, 30],
      ['P09', 'Shoulder', 'MSK', 0, 30],
      ['P10', 'Liver', 'ABDOMEN', 1, 45],
      ['P11', 'MRCP', 'ABDOMEN', 0, 40],
      ['P12', 'Pelvis', 'PELVIS', 1, 45],
      ['P13', 'Breast MRI', 'BREAST', 1, 50],
      ['P14', 'Cardiac Function', 'ABDOMEN', 1, 55],
    ];

    /* sequence recipes: [type, plane, tr, te, flip, thick, slices, relativeTimeWeight] */
    const RECIPES = {
      P01: [
        ['T1', 'SAGITTAL', 500, 9, 90, 4, 24, 150], ['T2', 'AXIAL', 4000, 95, 150, 4, 30, 170],
        ['FLAIR', 'AXIAL', 9000, 120, 150, 4, 30, 210], ['DWI', 'AXIAL', 3800, 90, 90, 5, 26, 120],
        ['T1', 'AXIAL', 550, 10, 90, 4, 30, 160],
      ],
      P02: [
        ['T1', 'SAGITTAL', 500, 9, 90, 4, 24, 150], ['FLAIR', 'AXIAL', 9000, 120, 150, 4, 30, 210],
        ['T1_POST', 'AXIAL', 600, 12, 90, 4, 30, 180], ['T1_POST', 'SAGITTAL', 600, 12, 90, 4, 24, 170],
        ['DWI', 'AXIAL', 3800, 90, 90, 5, 26, 120],
      ],
      P03: [
        ['DWI', 'AXIAL', 3800, 90, 90, 5, 26, 110], ['ADC', 'AXIAL', 3800, 90, 90, 5, 26, 40],
        ['FLAIR', 'AXIAL', 9000, 120, 150, 4, 30, 210], ['T2', 'AXIAL', 4000, 95, 150, 4, 30, 170],
      ],
      P04: [
        ['T1', 'SAGITTAL', 450, 8, 90, 3, 20, 160], ['T2', 'CORONAL', 4200, 100, 150, 3, 24, 180],
        ['T1_POST', 'CORONAL', 550, 11, 90, 3, 24, 190], ['T1_POST', 'SAGITTAL', 550, 11, 90, 3, 20, 150],
      ],
      P05: [
        ['T2', 'SAGITTAL', 4500, 110, 150, 3, 22, 220], ['T1', 'SAGITTAL', 550, 10, 90, 3, 22, 170],
        ['STIR', 'SAGITTAL', 6000, 60, 150, 3, 22, 200], ['T2', 'AXIAL', 4800, 105, 150, 3, 26, 190],
      ],
      P06: [
        ['T2', 'SAGITTAL', 4600, 112, 150, 3, 20, 210], ['T1', 'SAGITTAL', 560, 10, 90, 3, 20, 165],
        ['STIR', 'SAGITTAL', 6200, 62, 150, 3, 20, 195], ['T2', 'AXIAL', 4900, 108, 150, 3, 24, 185],
      ],
      P07: [
        ['T2', 'SAGITTAL', 4700, 115, 150, 3, 32, 300], ['STIR', 'SAGITTAL', 6400, 64, 150, 3, 32, 290],
        ['T1', 'SAGITTAL', 570, 11, 90, 3, 32, 240], ['T1_POST', 'SAGITTAL', 590, 12, 90, 3, 32, 260],
      ],
      P08: [
        ['T1', 'SAGITTAL', 620, 14, 90, 3, 24, 140], ['T2', 'CORONAL', 3800, 88, 150, 3, 24, 155],
        ['STIR', 'SAGITTAL', 5000, 55, 150, 3, 24, 165], ['T2', 'AXIAL', 3900, 90, 150, 3, 26, 150],
      ],
      P09: [
        ['T1', 'CORONAL', 600, 13, 90, 3, 22, 145], ['T2', 'SAGITTAL', 3700, 86, 150, 3, 22, 160],
        ['STIR', 'CORONAL', 5100, 58, 150, 3, 22, 170],
      ],
      P10: [
        ['T2', 'AXIAL', 4200, 100, 150, 5, 30, 180], ['T1', 'AXIAL', 600, 12, 90, 5, 30, 165],
        ['T1_POST', 'AXIAL', 620, 14, 90, 5, 30, 175], ['DWI', 'AXIAL', 3900, 92, 90, 6, 26, 125],
      ],
      P11: [
        ['T2', 'CORONAL', 8000, 110, 150, 5, 28, 260], ['MRA', 'CORONAL', 3000, 70, 60, 2, 32, 190],
        ['T2', 'AXIAL', 8200, 112, 150, 5, 26, 240],
      ],
      P12: [
        ['T2', 'AXIAL', 4300, 102, 150, 4, 28, 195], ['T1', 'AXIAL', 610, 12, 90, 4, 28, 170],
        ['T1_POST', 'AXIAL', 630, 14, 90, 4, 28, 185], ['DWI', 'AXIAL', 4000, 94, 90, 5, 24, 130],
      ],
      P13: [
        ['T1', 'AXIAL', 700, 15, 90, 1.5, 60, 190], ['T2', 'AXIAL', 4400, 104, 150, 1.5, 60, 210],
        ['DWI', 'AXIAL', 4100, 96, 90, 4, 30, 140], ['T1_POST', 'AXIAL', 720, 16, 90, 1.5, 60, 230],
      ],
      P14: [
        ['EPI', 'AXIAL', 45, 2, 50, 8, 18, 200], ['T1', 'AXIAL', 650, 16, 90, 8, 18, 150],
        ['MRA', 'AXIAL', 3200, 75, 60, 2, 28, 180],
      ],
    };

    /* ---------------- patients & referrers ---------------- */
    const clinics = ['Northgate Family Practice', "St. Alban's Neurology", 'Riverside Orthopaedics',
      'City Sports Medicine', 'Hilltop Oncology', 'Lakeside Paediatrics', 'Meridian Pain Clinic'];
    const indications = ['G43.9', 'M54.4', 'M25.5', 'R51', 'I63.9', 'C71.9', 'M48.0', 'S83.2', 'N94.8', 'R10.9'];
    const providers = ['Dr. Adeyemi', 'Dr. Novak', 'Dr. Chen', 'Dr. Whitfield', 'Dr. Rahman',
      'Dr. Oyelaran', 'Dr. Bianchi', 'Dr. Hartley'];

    const PATIENT_COUNT = 900;
    const patients = [];
    const patientById = new Map();
    for (let i = 1; i <= PATIENT_COUNT; i++) {
      const pid = 'PT' + pad(i, 4);
      const age = int(19, 84);
      const birth = new Date(Date.UTC(2025 - age, int(0, 11), int(1, 28)));
      const sex = chance(0.52) ? 'F' : 'M';
      const weight = sex === 'F' ? int(50, 95) : int(62, 118);
      const height = sex === 'F' ? int(150, 178) : int(163, 195);
      const row = [
        pid, 'MRN' + pad(200000 + i, 6), isoDate(birth), sex,
        round(height, 1), round(weight, 1), pick(clinics),
        isoStamp(addMin(new Date(Date.UTC(2025, 0, 1)), -int(86400, 63072000))),
      ];
      patients.push(row);
      patientById.set(pid, row);
    }

    /* ---------------- schedule simulation ---------------- */
    const orders = [];
    const studies = [];
    const series = [];
    const reports = [];
    const contrast = [];
    const priorityMix = ['ROUTINE', 'ROUTINE', 'ROUTINE', 'ROUTINE', 'URGENT', 'STAT'];
    let orderN = 1000;
    let studyN = 1000;
    let seriesN = 100000;
    let reportN = 1000;
    let adminN = 1000;
    let patientCursor = 0;

    const scannerOf = {
      MR01: { site: 'S1', techs: ['T01', 'T03', 'T02', 'T09'] },
      MR02: { site: 'S1', techs: ['T03', 'T02', 'T01'] },
      MR03: { site: 'S2', techs: ['T04', 'T05', 'T06'] },
      MR04: { site: 'S3', techs: ['T07', 'T10', 'T08'] },
    };

    const start = new Date(Date.UTC(2025, 0, 1));
    for (let day = 0; day < 365; day++) {
      const d = new Date(start.getTime() + day * 86400000);
      const dow = d.getUTCDay();
      if (dow === 0) continue;

      for (const scannerId of Object.keys(scannerOf)) {
        // MR04 is the 1.5T backup: lighter load; weekends run a short on-call list.
        let load = scannerId === 'MR04' ? 0.5 : 0.85;
        if (dow === 6) load *= 0.22;
        if (!chance(load)) continue;

        const conf = scannerOf[scannerId];
        const slots = int(7, scannerId === 'MR04' ? 7 : 12);
        let cursor = new Date(d.getTime());
        cursor.setUTCHours(7, int(0, 30), 0, 0);

        for (let s = 0; s < slots; s++) {
          const protocol = pick(protocols);
          const useExisting = chance(0.55);
          const pid = useExisting
            ? patients[Math.floor(rand() * PATIENT_COUNT)][0]
            : patients[patientCursor++ % PATIENT_COUNT][0];
          const priority = pick(priorityMix);
          const protocolMinutes = protocol[4];
          const slack = int(-5, 18);
          const scheduled = new Date(cursor.getTime());
          const arrivedLate = chance(0.12) ? int(5, 25) : 0;
          const studyStart = addMin(scheduled, arrivedLate + slack);
          const recipe = RECIPES[protocol[0]];
          const weightSum = recipe.reduce((a, r) => a + r[7], 0);

          const orderId = 'ORD' + pad(++orderN, 5);
          const roll = rand();
          const orderStatus = roll < 0.9 ? 'COMPLETED' : roll < 0.945 ? 'NO_SHOW' : 'CANCELLED';

          orders.push([
            orderId, pid, pick(providers), pick(indications), priority,
            isoStamp(addMin(scheduled, -int(60, 20160))), isoStamp(scheduled), orderStatus,
          ]);

          if (orderStatus !== 'COMPLETED') {
            // The slot is lost: the room idles, and no study is created.
            cursor = addMin(cursor, int(12, protocolMinutes));
            continue;
          }

          const aborted = chance(0.012);
          const repeatBoost = chance(0.2) ? 1.08 : 1;
          const targetSec = protocolMinutes * 60 * (0.68 + rand() * 0.30) * repeatBoost;
          const studyId = 'STU' + pad(++studyN, 5);
          let totalSec = 0;

          const plan = aborted ? recipe.slice(0, int(1, 2)) : recipe;
          for (const r of plan) {
            const repeat = !aborted && chance(0.075);
            const dur = Math.max(25, Math.round((targetSec * r[7]) / weightSum * (0.92 + rand() * 0.16)));
            totalSec += dur * (repeat ? 2 : 1);
            series.push([
              'SER' + pad(++seriesN, 6), studyId, r[0], r[1], r[2], r[3], r[4], r[5],
              r[6], r[6] + int(0, 3), dur * (repeat ? 2 : 1), 0,
            ]);
            if (repeat) {
              series.push([
                'SER' + pad(++seriesN, 6), studyId, r[0], r[1], r[2], r[3], r[4], r[5],
                r[6] + int(0, 2), r[6] + int(0, 2), dur, 1,
              ]);
            }
          }

          const elapsedMin = Math.ceil(totalSec / 60) + int(1, 4);
          const studyEnd = addMin(studyStart, elapsedMin);
          studies.push([
            studyId, 'ACC' + pad(500000 + studyN, 6), orderId, pid, scannerId,
            protocol[0], pick(conf.techs), isoStamp(studyStart), isoStamp(studyEnd),
            aborted ? 'ABORTED' : 'COMPLETED',
          ]);

          if (protocol[3] === 1 && !aborted) {
            const weight = patientById.get(pid)[5];
            contrast.push([
              'ADM' + pad(++adminN, 5), studyId,
              pick(['Gadobutrol', 'Gadoterate', 'Gadoxetate']),
              round(weight * 0.15 * (0.88 + rand() * 0.24), 1),
              'IV', chance(0.03) ? pick(['MILD', 'MODERATE']) : 'NONE',
            ]);
          }

          // Reporting: 94% of completed studies, occasional major TAT breaches.
          if (!aborted && chance(0.94)) {
            const breach = chance(0.14);
            const prelim = addMin(studyEnd, breach ? int(721, 2600) : int(5, 720));
            const final = addMin(prelim, int(8, 240));
            const strict = protocol[2] === 'BRAIN' && chance(0.22);
            reports.push([
              'REP' + pad(++reportN, 5), studyId,
              pick(['R01', 'R02', 'R03', 'R04', 'R05', 'R06']),
              isoStamp(prelim), isoStamp(final),
              chance(0.05) ? isoStamp(addMin(final, int(120, 4000))) : null,
              chance(strict ? 0.16 : 0.06) ? 1 : 0,
              int(120, 640), protocol[2] + '_' + (protocol[3] ? 'C' : 'NC'),
            ]);
          }

          cursor = addMin(cursor, protocolMinutes + int(0, 22));
        }
      }
    }

    /* ---------------- radiologists ---------------- */
    const radiologists = [
      ['R01', 'Dr. I. Sandoval', 'NEURO', 1.0],
      ['R02', 'Dr. K. Mbeki', 'NEURO', 0.8],
      ['R03', 'Dr. L. Fontaine', 'MSK', 1.0],
      ['R04', 'Dr. P. Nyberg', 'BODY', 1.0],
      ['R05', 'Dr. S. Arora', 'BREAST', 0.6],
      ['R06', 'Dr. T. Vogel', 'PEDS', 0.5],
    ];

    /* ---------------- QA + downtime ---------------- */
    const qa = [];
    const checks = [['SNR', 120, 90], ['GEOMETRY', 1.0, 2.0], ['B1_RMS', 100, 110],
      ['COIL', 1.0, 1.5], ['TABLE_POSITION', 0.5, 1.5]];
    let qaN = 1000;
    for (const sc of scanners) {
      for (let month = 0; month < 12; month++) {
        for (const c of checks) {
          if (!chance(0.95)) continue;
          const fail = chance(0.09);
          qa.push([
            'QA' + pad(++qaN, 5), sc[0],
            isoDate(new Date(Date.UTC(2025, month, int(1, 27)))),
            c[0], fail ? 'FAIL' : 'PASS',
            round(c[1] * (fail ? 0.72 + rand() * 0.2 : 0.95 + rand() * 0.2), 2), c[2],
          ]);
        }
      }
    }

    const downtime = [];
    const reasons = ['COIL_FAILURE', 'HELIUM_LEVEL', 'SOFTWARE', 'QUENCH_TEST', 'PLANNED'];
    let dtN = 1000;
    for (let i = 0; i < 30; i++) {
      const sc = pick(scanners)[0];
      const st = new Date(Date.UTC(2025, int(0, 11), int(1, 28), int(7, 18), int(0, 59)));
      const hours = int(1, 14);
      downtime.push(['DT' + pad(++dtN, 4), sc, isoStamp(st), isoStamp(addMin(st, hours * 60)), pick(reasons)]);
    }

    /* ---------------- write ---------------- */
    db.run('BEGIN');
    insert('INSERT INTO sites VALUES (?,?,?,?)', sites);
    insert('INSERT INTO scanners VALUES (?,?,?,?,?,?,?,?)', scanners);
    insert('INSERT INTO technologists VALUES (?,?,?,?,?)', techNames);
    insert('INSERT INTO protocols VALUES (?,?,?,?,?)', protocols);
    insert('INSERT INTO patients VALUES (?,?,?,?,?,?,?,?)', patients);
    insert('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?)', orders);
    insert('INSERT INTO studies VALUES (?,?,?,?,?,?,?,?,?,?)', studies);
    insert('INSERT INTO series VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', series);
    insert('INSERT INTO radiologists VALUES (?,?,?,?)', radiologists);
    const cleanReports = reports.map((r) => r.map((v) => (v === undefined ? null : v)));
    insert('INSERT INTO reports VALUES (?,?,?,?,?,?,?,?,?)', cleanReports);
    insert('INSERT INTO contrast_administrations VALUES (?,?,?,?,?,?)', contrast);
    insert('INSERT INTO qa_events VALUES (?,?,?,?,?,?,?)', qa);
    insert('INSERT INTO scanner_downtime VALUES (?,?,?,?,?)', downtime);
    db.run('COMMIT');

    return {
      sites: sites.length, scanners: scanners.length, protocols: protocols.length,
      patients: patients.length, orders: orders.length, studies: studies.length,
      series: series.length, reports: reports.length, qa: qa.length,
    };
  }

  window.MRI_SEED = { build, SEED };
})();
