import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { INITIAL_ANNOUNCEMENTS, INITIAL_TRAINS, STATIONS } from '../src/shared/railwayData';
import type {
  Announcement,
  AuditLogEntry,
  BookingPassenger,
  BookingRecord,
  CoachItem,
  ClassFareConfig,
  FavouriteRoute,
  PaymentGatewayPublicConfig,
  PaymentMethodId,
  SavedPassenger,
  Station,
  SupportTicket,
  Train,
  TrainStop,
  UserProfile,
} from '../src/shared/types';
import { hashPassword } from './security';

const dataDir = path.resolve(process.cwd(), '.data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'goseat.sqlite');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      mobile TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'passenger',
      irctc_linked INTEGER NOT NULL DEFAULT 0,
      irctc_user_id TEXT,
      irctc_linked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trains (
      train_number TEXT PRIMARY KEY,
      train_name TEXT NOT NULL,
      category TEXT NOT NULL,
      zone TEXT NOT NULL,
      running_days_json TEXT NOT NULL,
      pantry_available INTEGER NOT NULL DEFAULT 1,
      avg_speed_kmph INTEGER NOT NULL DEFAULT 65,
      coach_composition_json TEXT NOT NULL,
      stops_json TEXT NOT NULL,
      classes_json TEXT NOT NULL,
      image_key TEXT NOT NULL DEFAULT 'rajdhani',
      popular INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      booking_ref TEXT NOT NULL UNIQUE,
      pnr TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      irctc_user_id TEXT,
      train_number TEXT NOT NULL,
      train_name TEXT NOT NULL,
      from_code TEXT NOT NULL,
      from_name TEXT NOT NULL,
      to_code TEXT NOT NULL,
      to_name TEXT NOT NULL,
      departure_time TEXT NOT NULL,
      arrival_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      journey_date TEXT NOT NULL,
      return_date TEXT,
      class_code TEXT NOT NULL,
      quota TEXT NOT NULL,
      coach_code TEXT NOT NULL,
      status TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      payment_order_id TEXT NOT NULL,
      payment_id TEXT,
      provider_mode TEXT NOT NULL DEFAULT 'sandbox',
      provider_reference TEXT NOT NULL,
      base_fare_total INTEGER NOT NULL,
      taxes_and_charges INTEGER NOT NULL,
      convenience_fee INTEGER NOT NULL,
      total_fare INTEGER NOT NULL,
      refund_amount INTEGER NOT NULL DEFAULT 0,
      refund_status TEXT,
      contact_mobile TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      passengers_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS booked_berths (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id TEXT NOT NULL,
      train_number TEXT NOT NULL,
      journey_date TEXT NOT NULL,
      coach_code TEXT NOT NULL,
      berth_number INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_booked_berths_lookup
      ON booked_berths (train_number, journey_date, coach_code, active);

    CREATE TABLE IF NOT EXISTS saved_passengers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      berth_preference TEXT NOT NULL,
      nationality TEXT NOT NULL DEFAULT 'India',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favourite_routes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      from_code TEXT NOT NULL,
      from_name TEXT NOT NULL,
      to_code TEXT NOT NULL,
      to_name TEXT NOT NULL,
      preferred_class TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL UNIQUE,
      user_id TEXT,
      user_email TEXT NOT NULL,
      pnr TEXT,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      admin_response TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      published_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_email TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      ip_address TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stations (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      zone TEXT NOT NULL,
      platforms INTEGER NOT NULL DEFAULT 2,
      category TEXT NOT NULL DEFAULT 'IR',
      facilities_json TEXT NOT NULL,
      latitude REAL NOT NULL DEFAULT 0,
      longitude REAL NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_stations_name ON stations (name);
    CREATE INDEX IF NOT EXISTS idx_stations_city ON stations (city);
    CREATE INDEX IF NOT EXISTS idx_stations_state ON stations (state);
    CREATE INDEX IF NOT EXISTS idx_stations_featured ON stations (is_featured);

    CREATE TABLE IF NOT EXISTS train_stops (
      train_number TEXT NOT NULL,
      stop_number INTEGER NOT NULL,
      station_code TEXT NOT NULL,
      PRIMARY KEY (train_number, stop_number)
    );

    CREATE INDEX IF NOT EXISTS idx_train_stops_station ON train_stops (station_code, train_number, stop_number);
  `);

  // Safe migration: add train_count column to stations table if missing
  const stCols = db.prepare('PRAGMA table_info(stations)').all() as Array<{ name: string }>;
  if (!stCols.some((c) => c.name === 'train_count')) {
    db.exec('ALTER TABLE stations ADD COLUMN train_count INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS idx_stations_train_count ON stations (train_count DESC)');
  }

  // Safe migration: add payment_method column to bookings table if missing
  const bkCols = db.prepare('PRAGMA table_info(bookings)').all() as Array<{ name: string }>;
  if (!bkCols.some((c) => c.name === 'payment_method')) {
    db.exec('ALTER TABLE bookings ADD COLUMN payment_method TEXT');
  }

  // Idempotency store for external payment gateway webhook deliveries (e.g. YouPI-PG X-Gateway-Delivery-Id)
  db.exec(`
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      delivery_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      event_type TEXT NOT NULL,
      order_id TEXT,
      received_at TEXT NOT NULL
    );
  `);

  seedInitialData();
  seedAllIndiaStations();
  seedAllIndiaTrains();
}

function buildCoachesFromClasses(classes: string[], category: string): CoachItem[] {
  const spec: Array<[string, CoachItem['classCode'], string, number]> = [
    ['ENG', 'ENG', 'Electric Locomotive', 0],
  ];
  const has = (c: string) => classes.includes(c);

  if (!['Rajdhani', 'Shatabdi', 'Duronto'].includes(category)) {
    spec.push(['GEN', 'GEN', 'General Unreserved', 0]);
  }
  if (has('1A')) spec.push(['H1', '1A', 'First AC', 24]);
  if (has('2A')) {
    spec.push(['A1', '2A', 'AC 2-Tier', 48], ['A2', '2A', 'AC 2-Tier', 48]);
  }
  if (has('3A')) {
    spec.push(
      ['B1', '3A', 'AC 3-Tier', 64],
      ['B2', '3A', 'AC 3-Tier', 64],
      ['B3', '3A', 'AC 3-Tier', 64]
    );
  }
  if (has('EC')) spec.push(['E1', 'EC', 'Executive Chair Car', 56]);
  if (has('CC')) {
    spec.push(['C1', 'CC', 'AC Chair Car', 75], ['C2', 'CC', 'AC Chair Car', 75], ['C3', 'CC', 'AC Chair Car', 75]);
  }
  if (has('SL')) {
    spec.push(
      ['PC', 'PC', 'Pantry Car', 0],
      ['S1', 'SL', 'Sleeper Class', 72],
      ['S2', 'SL', 'Sleeper Class', 72],
      ['S3', 'SL', 'Sleeper Class', 72],
      ['S4', 'SL', 'Sleeper Class', 72]
    );
  }
  if (has('2S')) {
    spec.push(['D1', '2S', 'Second Sitting', 108], ['D2', '2S', 'Second Sitting', 108]);
  }
  spec.push(['SLR', 'SLR', 'Guard / Luggage', 0]);

  return spec.map(([code, classCode, label, totalBerths], idx) => ({
    code,
    classCode,
    label,
    position: idx + 1,
    bookable: !['ENG', 'GEN', 'PC', 'EOG', 'SLR'].includes(classCode),
    totalBerths,
  }));
}

function buildClassFares(classes: string[], distanceKm: number, category: string): ClassFareConfig[] {
  const isPremium = category === 'Rajdhani' || category === 'Shatabdi' || category === 'Duronto';
  const isSf = category === 'Superfast' || isPremium;
  const dist = Math.max(80, distanceKm);

  const rates: Record<string, { perKm: number; min: number; res: number; sf: number; cat: number; gst: number; avail: number }> = {
    '1A': { perKm: 3.15, min: 1200, res: 60, sf: isSf ? 75 : 0, cat: isPremium ? 380 : 0, gst: 5, avail: 8 },
    '2A': { perKm: 1.85, min: 710, res: 50, sf: isSf ? 45 : 0, cat: isPremium ? 320 : 0, gst: 5, avail: 24 },
    '3A': { perKm: 1.28, min: 505, res: 40, sf: isSf ? 45 : 0, cat: isPremium ? 290 : 0, gst: 5, avail: 52 },
    '3E': { perKm: 1.16, min: 460, res: 40, sf: isSf ? 45 : 0, cat: 0, gst: 5, avail: 36 },
    SL: { perKm: 0.44, min: 145, res: 20, sf: isSf ? 30 : 0, cat: 0, gst: 0, avail: 84 },
    CC: { perKm: 1.48, min: 320, res: 40, sf: isSf ? 45 : 0, cat: isPremium ? 220 : 0, gst: 5, avail: 68 },
    EC: { perKm: 2.85, min: 690, res: 60, sf: isSf ? 75 : 0, cat: isPremium ? 290 : 0, gst: 5, avail: 18 },
    '2S': { perKm: 0.28, min: 75, res: 15, sf: isSf ? 15 : 0, cat: 0, gst: 0, avail: 120 },
  };

  return classes
    .filter((c) => c in rates)
    .map((c) => {
      const r = rates[c];
      const baseFare = Math.max(r.min, Math.round(dist * r.perKm));
      return {
        classCode: c as ClassFareConfig['classCode'],
        baseFare,
        reservationCharge: r.res,
        superfastCharge: r.sf,
        cateringCharge: r.cat,
        gstPercent: r.gst,
        dynamicPricing: isPremium && (c === '2A' || c === '3A'),
        availabilityLabel: `AVL ${r.avail}`,
        availableCount: r.avail,
        bookingProbability: 94,
      };
    });
}

function seedAllIndiaTrains(): void {
  const trainCountRow = db.prepare('SELECT COUNT(*) as cnt FROM trains').get() as { cnt: number };
  const stopCountRow = db.prepare('SELECT COUNT(*) as cnt FROM train_stops').get() as { cnt: number };
  if (trainCountRow.cnt >= 500 && stopCountRow.cnt >= 10000) return;

  const jsonPath = path.resolve(process.cwd(), 'server', 'data', 'india_trains_compact.json');
  if (!fs.existsSync(jsonPath)) return;

  type CompactStop = [string, string, string, number];
  type CompactTrain = [string, string, string, string, number, string, CompactStop[]];

  let dataset: CompactTrain[] = [];
  try {
    dataset = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as CompactTrain[];
  } catch {
    return;
  }

  // Load station names map for clean stop display names
  const stationNames = new Map<string, string>();
  const stRows = db.prepare('SELECT code, name FROM stations').all() as Array<{ code: string; name: string }>;
  for (const r of stRows) stationNames.set(r.code, r.name);

  const insertTrain = db.prepare(`
    INSERT OR IGNORE INTO trains (
      train_number, train_name, category, zone, running_days_json,
      pantry_available, avg_speed_kmph, coach_composition_json,
      stops_json, classes_json, image_key, popular, active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
  `);
  const insertStop = db.prepare(`
    INSERT OR REPLACE INTO train_stops (train_number, stop_number, station_code)
    VALUES (?, ?, ?)
  `);

  const allDaysJson = JSON.stringify(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

  const tx = db.transaction(() => {
    // 1. Ensure existing curated flagship trains are indexed in train_stops
    const existingRows = db.prepare('SELECT train_number, stops_json FROM trains').all() as Array<{
      train_number: string;
      stops_json: string;
    }>;
    for (const er of existingRows) {
      const sts = JSON.parse(er.stops_json) as TrainStop[];
      sts.forEach((s, idx) => {
        insertStop.run(er.train_number, idx + 1, s.stationCode);
      });
    }

    // 2. Bulk-load all 2,457 real Indian Railways trains & 77,640 commercial halts
    for (const [tn, name, category, zone, distKm, classesCsv, rawStops] of dataset) {
      if (!rawStops || rawStops.length < 2) continue;
      const classesList = classesCsv.split(',').filter(Boolean);
      const numStops = rawStops.length;

      const stops: TrainStop[] = rawStops.map(([code, arr, dep, day], idx) => {
        const stopDistance = Math.round((distKm * idx) / Math.max(1, numStops - 1));
        let haltMins = 0;
        if (arr !== 'SOURCE' && dep !== 'DEST') {
          const [ah, am] = arr.split(':').map(Number);
          const [dh, dm] = dep.split(':').map(Number);
          const diff = dh * 60 + dm - (ah * 60 + am);
          haltMins = diff >= 0 ? Math.min(35, diff) : Math.max(2, diff + 1440);
        }
        return {
          stopNumber: idx + 1,
          stationCode: code,
          stationName: stationNames.get(code) || code,
          arrivalTime: arr,
          departureTime: dep,
          haltMinutes: haltMins,
          day: Math.max(1, day || 1),
          distanceKm: stopDistance,
          platform: String(((idx + Number(tn)) % 6) + 1),
        };
      });

      const coaches = buildCoachesFromClasses(classesList, category);
      const classFares = buildClassFares(classesList, distKm, category);
      const imageKey =
        category === 'Rajdhani' || category === 'Duronto'
          ? 'rajdhani'
          : category === 'Shatabdi'
            ? 'vande_bharat'
            : distKm > 900
              ? 'konkan'
              : 'rajdhani';
      const avgSpeed = category === 'Rajdhani' || category === 'Shatabdi' ? 82 : category === 'Superfast' ? 64 : 55;

      const info = insertTrain.run(
        tn,
        name,
        category,
        zone,
        allDaysJson,
        distKm >= 450 ? 1 : 0,
        avgSpeed,
        JSON.stringify(coaches),
        JSON.stringify(stops),
        JSON.stringify(classFares),
        imageKey
      );

      if (info.changes > 0) {
        stops.forEach((s, idx) => {
          insertStop.run(tn, idx + 1, s.stationCode);
        });
      }
    }

    // 3. Recompute direct train count per station so dropdown ranks active hubs cleanly
    db.exec(`
      UPDATE stations
      SET train_count = COALESCE(
        (SELECT COUNT(DISTINCT ts.train_number) FROM train_stops ts WHERE ts.station_code = stations.code),
        0
      )
    `);
  });

  tx();
}

function seedAllIndiaStations(): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM stations').get() as { cnt: number };
  if (countRow.cnt >= 1000) return;

  const insertStation = db.prepare(`
    INSERT OR REPLACE INTO stations (
      code, name, city, state, zone, platforms, category, facilities_json, latitude, longitude, is_featured
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const featuredMap = new Map<string, Station>(STATIONS.map((s) => [s.code, s]));
  const jsonPath = path.resolve(process.cwd(), 'server', 'data', 'india_stations.json');

  type RawStationTuple = [string, string, string, string, string, string, string];
  let tuples: RawStationTuple[] = [];
  if (fs.existsSync(jsonPath)) {
    try {
      tuples = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as RawStationTuple[];
    } catch {
      tuples = [];
    }
  }

  const tx = db.transaction(() => {
    const defaultFacilities = JSON.stringify(['Waiting Area', 'Ticketing Counter', 'Drinking Water']);
    for (const [code, name, city, state, zone, latStr, lngStr] of tuples) {
      const feat = featuredMap.get(code);
      if (feat) {
        insertStation.run(
          feat.code,
          feat.name,
          feat.city,
          feat.state,
          feat.zone,
          feat.platforms,
          feat.category,
          JSON.stringify(feat.facilities),
          feat.latitude,
          feat.longitude,
          1
        );
        featuredMap.delete(code);
      } else {
        insertStation.run(
          code,
          name,
          city || name,
          state || '',
          zone || 'Indian Railways',
          2,
          'IR',
          defaultFacilities,
          Number(latStr) || 0,
          Number(lngStr) || 0,
          0
        );
      }
    }

    // Ensure all remaining featured stations are always present
    for (const feat of featuredMap.values()) {
      insertStation.run(
        feat.code,
        feat.name,
        feat.city,
        feat.state,
        feat.zone,
        feat.platforms,
        feat.category,
        JSON.stringify(feat.facilities),
        feat.latitude,
        feat.longitude,
        1
      );
    }
  });

  tx();
}

function seedInitialData(): void {
  const trainCountRow = db.prepare('SELECT COUNT(*) as cnt FROM trains').get() as { cnt: number };
  if (trainCountRow.cnt === 0) {
    const insertTrain = db.prepare(`
      INSERT INTO trains (
        train_number, train_name, category, zone, running_days_json,
        pantry_available, avg_speed_kmph, coach_composition_json,
        stops_json, classes_json, image_key, popular, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const tx = db.transaction((trains: Train[]) => {
      for (const t of trains) {
        insertTrain.run(
          t.trainNumber,
          t.trainName,
          t.category,
          t.zone,
          JSON.stringify(t.runningDays),
          t.pantryAvailable ? 1 : 0,
          t.avgSpeedKmph,
          JSON.stringify(t.coachComposition),
          JSON.stringify(t.stops),
          JSON.stringify(t.classes),
          t.imageKey,
          t.popular ? 1 : 0
        );
      }
    });
    tx(INITIAL_TRAINS);
  }

  const annCount = db.prepare('SELECT COUNT(*) as cnt FROM announcements').get() as { cnt: number };
  if (annCount.cnt === 0) {
    const insertAnn = db.prepare(
      'INSERT INTO announcements (id, title, category, summary, published_at) VALUES (?, ?, ?, ?, ?)'
    );
    for (const a of INITIAL_ANNOUNCEMENTS) {
      insertAnn.run(a.id, a.title, a.category, a.summary, a.publishedAt);
    }
  }

  const demoEmail = 'arjun.mehta@goseat.in';
  const existingDemo = db.prepare('SELECT id FROM users WHERE email = ?').get(demoEmail) as
    | { id: string }
    | undefined;

  if (!existingDemo) {
    const demoUserId = 'usr_demo_passenger';
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (
        id, full_name, email, mobile, password_hash, role,
        irctc_linked, irctc_user_id, irctc_linked_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 'passenger', 1, ?, ?, ?)
    `).run(
      demoUserId,
      'Arjun Mehta',
      demoEmail,
      '9820145678',
      hashPassword('GoSeat@Demo2026'),
      'ARJUN_IRCTC88',
      now,
      now
    );

    // Seed saved passengers
    const insertSaved = db.prepare(`
      INSERT INTO saved_passengers (id, user_id, full_name, age, gender, berth_preference, nationality)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertSaved.run('sp_1', demoUserId, 'Arjun Mehta', 34, 'Male', 'LB', 'India');
    insertSaved.run('sp_2', demoUserId, 'Priya Mehta', 31, 'Female', 'SL', 'India');
    insertSaved.run('sp_3', demoUserId, 'Ramesh Mehta', 64, 'Male', 'LB', 'India');

    // Seed favourite routes
    const insertFav = db.prepare(`
      INSERT INTO favourite_routes (id, user_id, from_code, from_name, to_code, to_name, preferred_class, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertFav.run('fav_1', demoUserId, 'NDLS', 'New Delhi', 'MMCT', 'Mumbai Central', '2A', now);
    insertFav.run('fav_2', demoUserId, 'CSMT', 'Mumbai CSMT', 'PUNE', 'Pune Junction', 'CC', now);

    // Seed realistic upcoming, previous, and cancelled bookings for PNR lookup & dashboard
    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const pastDate = new Date(Date.now() - 18 * 86400000).toISOString().slice(0, 10);
    const cancelledDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    const insertBooking = db.prepare(`
      INSERT INTO bookings (
        id, booking_ref, pnr, user_id, irctc_user_id, train_number, train_name,
        from_code, from_name, to_code, to_name, departure_time, arrival_time,
        duration_minutes, journey_date, return_date, class_code, quota, coach_code,
        status, payment_status, payment_order_id, payment_id, provider_mode,
        provider_reference, base_fare_total, taxes_and_charges, convenience_fee,
        total_fare, refund_amount, refund_status, contact_mobile, contact_email,
        passengers_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const upcomingPassengers: BookingPassenger[] = [
      {
        id: 'p1',
        fullName: 'Arjun Mehta',
        age: 34,
        gender: 'Male',
        berthPreference: 'LB',
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: 'A1',
        selectedBerthNumber: 13,
        selectedBerthType: 'LB',
        bookingStatus: 'CNF/A1/13/LB',
        currentStatus: 'CNF/A1/13/LB',
        coach: 'A1',
        berthNumber: 13,
        berthType: 'LB',
      },
      {
        id: 'p2',
        fullName: 'Priya Mehta',
        age: 31,
        gender: 'Female',
        berthPreference: 'SL',
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: 'A1',
        selectedBerthNumber: 17,
        selectedBerthType: 'SL',
        bookingStatus: 'CNF/A1/17/SL',
        currentStatus: 'CNF/A1/17/SL',
        coach: 'A1',
        berthNumber: 17,
        berthType: 'SL',
      },
    ];

    insertBooking.run(
      'bkg_seed_1',
      'GS-2026-84192',
      '4521893041',
      demoUserId,
      'ARJUN_IRCTC88',
      '12952',
      'Mumbai Tejas Rajdhani Express',
      'NDLS',
      'New Delhi',
      'MMCT',
      'Mumbai Central',
      '16:55',
      '08:35',
      940,
      futureDate,
      null,
      '2A',
      'GN',
      'A1',
      'CONFIRMED',
      'VERIFIED',
      'order_GS8419201',
      'pay_GS8419201',
      'sandbox',
      'CRIS-SBX-4521893041',
      5080,
      1220,
      70,
      6370,
      0,
      null,
      '9820145678',
      demoEmail,
      JSON.stringify(upcomingPassengers),
      now,
      now
    );

    db.prepare(
      'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
    ).run('bkg_seed_1', '12952', futureDate, 'A1', 13);
    db.prepare(
      'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
    ).run('bkg_seed_1', '12952', futureDate, 'A1', 17);

    const pastPassengers: BookingPassenger[] = [
      {
        id: 'p3',
        fullName: 'Arjun Mehta',
        age: 34,
        gender: 'Male',
        berthPreference: 'WS',
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: 'C2',
        selectedBerthNumber: 11,
        selectedBerthType: 'WS',
        bookingStatus: 'CNF/C2/11/WS',
        currentStatus: 'CNF/C2/11/WS',
        coach: 'C2',
        berthNumber: 11,
        berthType: 'WS',
      },
    ];

    insertBooking.run(
      'bkg_seed_2',
      'GS-2026-61047',
      '8190442715',
      demoUserId,
      'ARJUN_IRCTC88',
      '12123',
      'Deccan Queen Superfast Express',
      'CSMT',
      'Mumbai CSMT',
      'PUNE',
      'Pune Junction',
      '17:10',
      '20:25',
      195,
      pastDate,
      null,
      'CC',
      'GN',
      'C2',
      'CONFIRMED',
      'VERIFIED',
      'order_GS6104701',
      'pay_GS6104701',
      'sandbox',
      'CRIS-SBX-8190442715',
      375,
      108,
      35,
      518,
      0,
      null,
      '9820145678',
      demoEmail,
      JSON.stringify(pastPassengers),
      now,
      now
    );

    const cancelledPassengers: BookingPassenger[] = [
      {
        id: 'p4',
        fullName: 'Ramesh Mehta',
        age: 64,
        gender: 'Male',
        berthPreference: 'LB',
        nationality: 'India',
        seniorCitizenEligible: true,
        selectedCoach: 'S2',
        selectedBerthNumber: 9,
        selectedBerthType: 'LB',
        bookingStatus: 'CNF/S2/9/LB',
        currentStatus: 'CAN/MOD',
        coach: 'S2',
        berthNumber: 9,
        berthType: 'LB',
        cancelled: true,
      },
    ];

    insertBooking.run(
      'bkg_seed_3',
      'GS-2026-79311',
      '2641980332',
      demoUserId,
      'ARJUN_IRCTC88',
      '12904',
      'Golden Temple Mail',
      'NDLS',
      'New Delhi',
      'MMCT',
      'Mumbai Central',
      '04:00',
      '23:35',
      1175,
      cancelledDate,
      null,
      'SL',
      'SS',
      'S2',
      'CANCELLED',
      'REFUNDED',
      'order_GS7931101',
      'pay_GS7931101',
      'sandbox',
      'CRIS-SBX-2641980332',
      585,
      50,
      18,
      653,
      515,
      'REFUND_PROCESSED_TO_ORIGINAL_SOURCE',
      '9820145678',
      demoEmail,
      JSON.stringify(cancelledPassengers),
      now,
      now
    );

    db.prepare(`
      INSERT INTO support_tickets (
        id, ticket_number, user_id, user_email, pnr, category, subject, message, status, admin_response, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'tkt_seed_1',
      'GS-SUP-4091',
      demoUserId,
      demoEmail,
      '2641980332',
      'Refund & Cancellation',
      'Confirm refund UTR for cancelled Sleeper ticket',
      'I cancelled PNR 2641980332 four days ago and wanted to verify the refund settlement timeline.',
      'RESOLVED',
      'Refund of Rs. 515 (after Rs. 120 standard Sleeper cancellation charge + non-refundable convenience fee) has been settled to your original UPI account.',
      now,
      now
    );

    recordAuditLog({
      actorId: null,
      actorEmail: 'system',
      action: 'DATABASE_SEEDED',
      targetType: 'system',
      targetId: 'goseat_init',
      ipAddress: '127.0.0.1',
      details: 'Initialized GoSeat Indian Railway catalog, demo passenger workspace, and sample PNR records.',
    });
  }
}

export function mapTrainRow(row: Record<string, unknown>): Train {
  return {
    trainNumber: String(row.train_number),
    trainName: String(row.train_name),
    category: row.category as Train['category'],
    zone: String(row.zone),
    runningDays: JSON.parse(String(row.running_days_json)) as string[],
    pantryAvailable: Boolean(row.pantry_available),
    avgSpeedKmph: Number(row.avg_speed_kmph),
    coachComposition: JSON.parse(String(row.coach_composition_json)) as CoachItem[],
    stops: JSON.parse(String(row.stops_json)) as TrainStop[],
    classes: JSON.parse(String(row.classes_json)) as ClassFareConfig[],
    imageKey: (row.image_key as Train['imageKey']) || 'rajdhani',
    popular: Boolean(row.popular),
  };
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: String(row.email),
    mobile: String(row.mobile),
    role: row.role === 'admin' ? 'admin' : 'passenger',
    irctcLinked: Boolean(row.irctc_linked),
    irctcUserId: row.irctc_user_id ? String(row.irctc_user_id) : null,
    irctcLinkedAt: row.irctc_linked_at ? String(row.irctc_linked_at) : null,
    createdAt: String(row.created_at),
  };
}

export function mapBookingRow(row: Record<string, unknown>): BookingRecord {
  return {
    id: String(row.id),
    bookingRef: String(row.booking_ref),
    pnr: String(row.pnr),
    userId: String(row.user_id),
    irctcUserId: row.irctc_user_id ? String(row.irctc_user_id) : null,
    trainNumber: String(row.train_number),
    trainName: String(row.train_name),
    fromCode: String(row.from_code),
    fromName: String(row.from_name),
    toCode: String(row.to_code),
    toName: String(row.to_name),
    departureTime: String(row.departure_time),
    arrivalTime: String(row.arrival_time),
    durationMinutes: Number(row.duration_minutes),
    journeyDate: String(row.journey_date),
    returnDate: row.return_date ? String(row.return_date) : null,
    classCode: row.class_code as BookingRecord['classCode'],
    quota: row.quota as BookingRecord['quota'],
    coachCode: String(row.coach_code),
    status: row.status as BookingRecord['status'],
    paymentStatus: row.payment_status as BookingRecord['paymentStatus'],
    paymentOrderId: String(row.payment_order_id),
    paymentId: row.payment_id ? String(row.payment_id) : null,
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    providerMode: row.provider_mode === 'authorized' ? 'authorized' : 'sandbox',
    providerReference: String(row.provider_reference),
    baseFareTotal: Number(row.base_fare_total),
    taxesAndCharges: Number(row.taxes_and_charges),
    convenienceFee: Number(row.convenience_fee),
    totalFare: Number(row.total_fare),
    refundAmount: Number(row.refund_amount || 0),
    refundStatus: row.refund_status ? String(row.refund_status) : null,
    contactMobile: String(row.contact_mobile),
    contactEmail: String(row.contact_email),
    passengers: JSON.parse(String(row.passengers_json)) as BookingPassenger[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapSavedPassengerRow(row: Record<string, unknown>): SavedPassenger {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    age: Number(row.age),
    gender: row.gender as SavedPassenger['gender'],
    berthPreference: row.berth_preference as SavedPassenger['berthPreference'],
    nationality: String(row.nationality),
  };
}

export function mapFavouriteRouteRow(row: Record<string, unknown>): FavouriteRoute {
  return {
    id: String(row.id),
    fromCode: String(row.from_code),
    fromName: String(row.from_name),
    toCode: String(row.to_code),
    toName: String(row.to_name),
    preferredClass: row.preferred_class as FavouriteRoute['preferredClass'],
    createdAt: String(row.created_at),
  };
}

export function mapSupportTicketRow(row: Record<string, unknown>): SupportTicket {
  return {
    id: String(row.id),
    ticketNumber: String(row.ticket_number),
    userId: row.user_id ? String(row.user_id) : null,
    userEmail: String(row.user_email),
    pnr: row.pnr ? String(row.pnr) : null,
    category: String(row.category),
    subject: String(row.subject),
    message: String(row.message),
    status: row.status as SupportTicket['status'],
    adminResponse: row.admin_response ? String(row.admin_response) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapAnnouncementRow(row: Record<string, unknown>): Announcement {
  return {
    id: String(row.id),
    title: String(row.title),
    category: row.category as Announcement['category'],
    summary: String(row.summary),
    publishedAt: String(row.published_at),
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    actorId: row.actor_id ? String(row.actor_id) : null,
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    action: String(row.action),
    targetType: String(row.target_type),
    targetId: row.target_id ? String(row.target_id) : null,
    ipAddress: String(row.ip_address),
    details: String(row.details),
    createdAt: String(row.created_at),
  };
}

export function recordAuditLog(params: {
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  ipAddress: string;
  details: string;
}): void {
  const id = `aud_${crypto.randomBytes(8).toString('hex')}`;
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, ip_address, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.actorId,
    params.actorEmail,
    params.action,
    params.targetType,
    params.targetId,
    params.ipAddress,
    params.details,
    new Date().toISOString()
  );
}

export function mapStationRow(row: Record<string, unknown>): Station {
  return {
    code: String(row.code),
    name: String(row.name),
    city: String(row.city),
    state: String(row.state),
    zone: String(row.zone),
    platforms: Number(row.platforms),
    category: String(row.category),
    facilities: JSON.parse(String(row.facilities_json || '[]')) as string[],
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    trainCount: Number(row.train_count || 0),
  };
}

export function getStationByCode(code: string): Station | null {
  const row = db
    .prepare('SELECT * FROM stations WHERE code = ?')
    .get(code.trim().toUpperCase()) as Record<string, unknown> | undefined;
  return row ? mapStationRow(row) : null;
}

export function searchStationsInDb(params: {
  query: string;
  excludeCode?: string;
  letter?: string;
  onlyWithTrains?: boolean;
  limit: number;
  offset: number;
}): { stations: Station[]; total: number; totalDirectory: number; hasMore: boolean } {
  const q = params.query.trim().toLowerCase();
  const exclude = (params.excludeCode || '').trim().toUpperCase();
  const letter = (params.letter || '').trim().toUpperCase().slice(0, 1);
  const validLetter = /^[A-Z]$/.test(letter) ? letter : '';
  const onlyWithTrains = Boolean(params.onlyWithTrains);
  const limit = Math.max(1, Math.min(200, Math.floor(params.limit || 40)));
  const offset = Math.max(0, Math.floor(params.offset || 0));

  const dirRow = db.prepare('SELECT COUNT(*) as cnt FROM stations').get() as { cnt: number };
  const totalDirectory = dirRow.cnt;

  const whereClauses: string[] = [];
  const whereArgs: unknown[] = [];

  if (exclude) {
    whereClauses.push('code != ?');
    whereArgs.push(exclude);
  }
  if (validLetter) {
    whereClauses.push('UPPER(SUBSTR(name, 1, 1)) = ?');
    whereArgs.push(validLetter);
  }
  if (onlyWithTrains) {
    whereClauses.push('train_count > 0');
  }

  if (!q) {
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const totalRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM stations ${whereSql}`)
      .get(...whereArgs) as { cnt: number };
    const orderBy = validLetter
      ? 'ORDER BY train_count DESC, name ASC'
      : 'ORDER BY is_featured DESC, train_count DESC, name ASC';
    const rows = db
      .prepare(`SELECT * FROM stations ${whereSql} ${orderBy} LIMIT ? OFFSET ?`)
      .all(...whereArgs, limit, offset) as Record<string, unknown>[];

    return {
      stations: rows.map(mapStationRow),
      total: totalRow.cnt,
      totalDirectory,
      hasMore: offset + rows.length < totalRow.cnt,
    };
  }

  const exactCode = q.toUpperCase();
  const prefixCode = `${exactCode}%`;
  const prefixName = `${q}%`;
  const contains = `%${q}%`;

  whereClauses.push(
    '(LOWER(code) LIKE ? OR LOWER(name) LIKE ? OR LOWER(city) LIKE ? OR LOWER(state) LIKE ?)'
  );
  const searchArgs = [...whereArgs, contains, contains, contains, contains];
  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM stations ${whereSql}`)
    .get(...searchArgs) as { cnt: number };

  const rows = db
    .prepare(
      `SELECT * FROM stations ${whereSql}
       ORDER BY
         CASE
           WHEN code = ? THEN 0
           WHEN code LIKE ? THEN 1
           WHEN is_featured = 1 THEN 2
           WHEN LOWER(name) LIKE ? AND train_count > 0 THEN 3
           WHEN train_count > 0 THEN 4
           WHEN LOWER(name) LIKE ? THEN 5
           ELSE 6
         END,
         train_count DESC,
         name ASC
       LIMIT ? OFFSET ?`
    )
    .all(
      ...searchArgs,
      exactCode,
      prefixCode,
      prefixName,
      prefixName,
      limit,
      offset
    ) as Record<string, unknown>[];

  return {
    stations: rows.map(mapStationRow),
    total: totalRow.cnt,
    totalDirectory,
    hasMore: offset + rows.length < totalRow.cnt,
  };
}

export const ALL_PAYMENT_METHODS: PaymentMethodId[] = [
  'UPI_QR',
  'UPI_ID',
  'PHONEPE',
  'GPAY',
  'PAYTM',
  'BHIM',
  'MOBIKWIK',
  'FAMPAY',
  'AMAZONPAY',
  'AIRTELPAY',
  'RAZORPAY',
  'YOUPI_PG',
  'CUSTOM_GATEWAY',
  'CARD',
  'NETBANKING',
];

const PAYMENT_CONFIG_KEY = 'public_payment_gateway_config';

export function getPublicPaymentConfig(): PaymentGatewayPublicConfig {
  const row = db
    .prepare('SELECT value FROM system_config WHERE key = ?')
    .get(PAYMENT_CONFIG_KEY) as { value: string } | undefined;

  let stored: Partial<PaymentGatewayPublicConfig> = {};
  if (row) {
    try {
      stored = JSON.parse(row.value) as Partial<PaymentGatewayPublicConfig>;
    } catch {
      stored = {};
    }
  }

  const envVpa = process.env.MERCHANT_UPI_VPA?.trim() || '';
  const envUpiName = process.env.MERCHANT_UPI_NAME?.trim() || '';
  const envYoupiUrl = process.env.YOUPI_API_URL?.trim() || '';
  const envYoupiMerchantId = process.env.YOUPI_MERCHANT_ID?.trim() || '';
  const envCustomName = process.env.CUSTOM_PG_NAME?.trim() || '';
  const envCustomUrl = process.env.CUSTOM_PG_CHECKOUT_URL?.trim() || '';

  const merchantUpiVpa = envVpa || stored.merchantUpiVpa || 'goseat@upi';
  const merchantUpiName = envUpiName || stored.merchantUpiName || 'GoSeat Railways';
  const upiLiveConfigured = Boolean(envVpa || (stored.merchantUpiVpa && stored.merchantUpiVpa !== 'goseat@upi'));
  const youpiApiUrl = (envYoupiUrl || stored.youpiApiUrl || '').replace(/\/+$/, '');
  const youpiMerchantId = envYoupiMerchantId || stored.youpiMerchantId || '';
  const youpiConfigured = Boolean(youpiApiUrl && youpiMerchantId);
  const customGatewayName = envCustomName || stored.customGatewayName || 'My Own Payment Gateway';
  const customGatewayCheckoutUrl = envCustomUrl || stored.customGatewayCheckoutUrl || '';
  const customGatewayConfigured = Boolean(
    customGatewayCheckoutUrl &&
      process.env.CUSTOM_PG_API_KEY?.trim() &&
      process.env.CUSTOM_PG_SECRET_KEY?.trim()
  );
  const razorpayConfigured = Boolean(
    process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
  );

  let enabledMethods =
    Array.isArray(stored.enabledMethods) && stored.enabledMethods.length > 0
      ? stored.enabledMethods.filter((m): m is PaymentMethodId =>
          ALL_PAYMENT_METHODS.includes(m as PaymentMethodId)
        )
      : [...ALL_PAYMENT_METHODS];

  // Auto-surface newly added YOUPI_PG if stored config predates it
  if (
    Array.isArray(stored.enabledMethods) &&
    stored.enabledMethods.length > 0 &&
    !stored.enabledMethods.includes('YOUPI_PG') &&
    stored.enabledMethods.includes('RAZORPAY')
  ) {
    enabledMethods = [...enabledMethods, 'YOUPI_PG'];
  }

  return {
    merchantUpiVpa,
    merchantUpiName,
    upiLiveConfigured,
    razorpayConfigured,
    youpiApiUrl,
    youpiMerchantId,
    youpiConfigured,
    customGatewayName,
    customGatewayCheckoutUrl,
    customGatewayConfigured,
    enabledMethods: enabledMethods.length > 0 ? enabledMethods : [...ALL_PAYMENT_METHODS],
    customGatewayNote:
      stored.customGatewayNote ||
      'Redirects securely to your merchant checkout or verifies server-signed webhooks via HMAC-SHA256.',
  };
}

export function savePublicPaymentConfig(patch: {
  merchantUpiVpa?: string;
  merchantUpiName?: string;
  youpiApiUrl?: string;
  youpiMerchantId?: string;
  customGatewayName?: string;
  customGatewayCheckoutUrl?: string;
  customGatewayNote?: string;
  enabledMethods?: PaymentMethodId[];
}): PaymentGatewayPublicConfig {
  const current = getPublicPaymentConfig();
  const next = {
    merchantUpiVpa: patch.merchantUpiVpa ?? current.merchantUpiVpa,
    merchantUpiName: patch.merchantUpiName ?? current.merchantUpiName,
    youpiApiUrl: patch.youpiApiUrl !== undefined ? patch.youpiApiUrl.replace(/\/+$/, '') : current.youpiApiUrl,
    youpiMerchantId: patch.youpiMerchantId ?? current.youpiMerchantId,
    customGatewayName: patch.customGatewayName ?? current.customGatewayName,
    customGatewayCheckoutUrl: patch.customGatewayCheckoutUrl ?? current.customGatewayCheckoutUrl,
    customGatewayNote: patch.customGatewayNote ?? current.customGatewayNote,
    enabledMethods: patch.enabledMethods ?? current.enabledMethods,
  };
  db.prepare(
    `INSERT INTO system_config (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(PAYMENT_CONFIG_KEY, JSON.stringify(next), new Date().toISOString());
  return getPublicPaymentConfig();
}

const STATION_CODE_ALIASES: Record<string, string> = {
  BCT: 'MMCT',
  CSTM: 'CSMT',
  ALD: 'PRYJ',
  MGS: 'DDU',
  JHS: 'VGLJ',
  HBJ: 'RKMP',
  MUV: 'BSBS',
};

export function resolveStationCodeAlias(code: string): string {
  const up = code.trim().toUpperCase();
  return STATION_CODE_ALIASES[up] || up;
}

export function getTrainsBetweenStationsFromDb(fromCode: string, toCode: string): Train[] {
  const from = resolveStationCodeAlias(fromCode);
  const to = resolveStationCodeAlias(toCode);
  const rows = db
    .prepare(
      `SELECT DISTINCT t.*
       FROM trains t
       JOIN train_stops fs ON fs.train_number = t.train_number AND fs.station_code = ?
       JOIN train_stops ts ON ts.train_number = t.train_number AND ts.station_code = ?
       WHERE t.active = 1 AND fs.stop_number < ts.stop_number
       ORDER BY t.popular DESC, t.train_number ASC
       LIMIT 80`
    )
    .all(from, to) as Record<string, unknown>[];
  return rows.map(mapTrainRow);
}


