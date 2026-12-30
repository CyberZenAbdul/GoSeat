import type { BerthCell, BerthStatus, BerthTypeCode, TravelClassCode } from './types';

export const BERTH_TYPE_LABELS: Record<BerthTypeCode, string> = {
  LB: 'Lower Berth',
  MB: 'Middle Berth',
  UB: 'Upper Berth',
  SL: 'Side Lower',
  SU: 'Side Upper',
  WS: 'Window Seat',
  MS: 'Middle Seat',
  AS: 'Aisle Seat',
  NO_PREF: 'No Preference',
};

export const CLASS_METADATA: Record<
  TravelClassCode,
  {
    name: string;
    shortName: string;
    berthsPerCoach: number;
    layoutDescription: string;
    isChairCar: boolean;
    ac: boolean;
  }
> = {
  '1A': {
    name: 'First AC',
    shortName: '1A',
    berthsPerCoach: 24,
    layoutDescription: 'Private lockable 4-berth Cabins (A, B, D, E, G) and 2-berth Coupes (C, F) along a single side corridor.',
    isChairCar: false,
    ac: true,
  },
  '2A': {
    name: 'AC 2-Tier',
    shortName: '2A',
    berthsPerCoach: 48,
    layoutDescription: '8 bays of 6 berths (Lower, Upper facing + Side Lower, Side Upper). No middle berths; privacy curtains.',
    isChairCar: false,
    ac: true,
  },
  '3A': {
    name: 'AC 3-Tier',
    shortName: '3A',
    berthsPerCoach: 64,
    layoutDescription: '8 LHB air-conditioned bays of 8 berths (Lower, Middle, Upper facing + Side Lower, Side Upper).',
    isChairCar: false,
    ac: true,
  },
  '3E': {
    name: 'AC 3-Tier Economy',
    shortName: '3E',
    berthsPerCoach: 80,
    layoutDescription: '10 high-capacity LHB economy AC bays of 8 berths with individual AC vents, reading lights, and bottle holders.',
    isChairCar: false,
    ac: true,
  },
  SL: {
    name: 'Sleeper Class',
    shortName: 'SL',
    berthsPerCoach: 72,
    layoutDescription: '9 bays of 8 berths (Lower, Middle, Upper facing + Side Lower, Side Upper) with wide ventilated windows.',
    isChairCar: false,
    ac: false,
  },
  CC: {
    name: 'AC Chair Car',
    shortName: 'CC',
    berthsPerCoach: 75,
    layoutDescription: '15 air-conditioned rows in a 3+2 reclining seat layout (Window, Middle, Aisle | Aisle, Window).',
    isChairCar: true,
    ac: true,
  },
  EC: {
    name: 'Executive Chair Car',
    shortName: 'EC',
    berthsPerCoach: 56,
    layoutDescription: '14 wide-legroom rows in a 2+2 plush reclining / rotatable seating configuration.',
    isChairCar: true,
    ac: true,
  },
  '2S': {
    name: 'Second Sitting',
    shortName: '2S',
    berthsPerCoach: 108,
    layoutDescription: '18 rows in a 3+3 reserved bench seating arrangement with overhead luggage racks.',
    isChairCar: true,
    ac: false,
  },
};

function deterministicHash(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Generates an authentic Indian Railways class-specific berth/seat map
 * with deterministic sandbox occupancy merged with real booked seats from DB.
 */
export function buildCoachBerthLayout(
  classCode: TravelClassCode,
  trainNumber: string,
  coachCode: string,
  journeyDate: string,
  quota: string,
  dbBookedBerths: Set<number>
): BerthCell[] {
  const cells: BerthCell[] = [];

  const resolveStatus = (berthNumber: number, berthType: BerthTypeCode): BerthStatus => {
    if (dbBookedBerths.has(berthNumber)) {
      return 'occupied';
    }
    const h = deterministicHash(`${trainNumber}:${coachCode}:${journeyDate}:${quota}:${berthNumber}`);
    const bucket = h % 100;
    // Reserve certain quota/crew/emergency berths as unavailable (grey)
    if (
      (classCode === 'SL' && (berthNumber === 7 || berthNumber === 71 || berthNumber === 72)) ||
      (classCode === '2A' && (berthNumber === 5 || berthNumber === 47)) ||
      (classCode === '3A' && (berthNumber === 7 || berthNumber === 63)) ||
      (classCode === '1A' && berthNumber === 24) ||
      bucket < 6
    ) {
      return 'unavailable';
    }
    // Lower berths & window seats fill slightly faster in realistic bookings
    const occupancyThreshold =
      berthType === 'LB' || berthType === 'SL' || berthType === 'WS' ? 56 : 42;
    return bucket < occupancyThreshold ? 'occupied' : 'available';
  };

  const pushCell = (
    berthNumber: number,
    berthType: BerthTypeCode,
    bayNumber: number,
    section: BerthCell['section'],
    compartmentLabel?: string,
    deckNote?: string
  ) => {
    cells.push({
      berthNumber,
      berthType,
      berthTypeLabel: BERTH_TYPE_LABELS[berthType],
      bayNumber,
      compartmentLabel,
      section,
      status: resolveStatus(berthNumber, berthType),
      deckNote,
    });
  };

  if (classCode === 'SL' || classCode === '3A' || classCode === '3E') {
    const bays = classCode === 'SL' ? 9 : classCode === '3A' ? 8 : 10;
    const deckNote =
      classCode === '3E'
        ? 'Individual AC vent & reading lamp'
        : classCode === '3A'
          ? 'AC 3-Tier LHB berth'
          : 'Non-AC Sleeper berth';

    for (let bay = 1; bay <= bays; bay++) {
      const start = (bay - 1) * 8 + 1;
      // Main Bay Left (facing forward)
      pushCell(start, 'LB', bay, 'main_left', `Bay ${bay}`, deckNote);
      pushCell(start + 1, 'MB', bay, 'main_left', `Bay ${bay}`, deckNote);
      pushCell(start + 2, 'UB', bay, 'main_left', `Bay ${bay}`, deckNote);
      // Main Bay Right (facing backward)
      pushCell(start + 3, 'LB', bay, 'main_right', `Bay ${bay}`, deckNote);
      pushCell(start + 4, 'MB', bay, 'main_right', `Bay ${bay}`, deckNote);
      pushCell(start + 5, 'UB', bay, 'main_right', `Bay ${bay}`, deckNote);
      // Side Section across corridor
      pushCell(start + 6, 'SL', bay, 'side', `Bay ${bay}`, `${deckNote} · Window`);
      pushCell(start + 7, 'SU', bay, 'side', `Bay ${bay}`, deckNote);
    }
    return cells;
  }

  if (classCode === '2A') {
    const bays = 8;
    for (let bay = 1; bay <= bays; bay++) {
      const start = (bay - 1) * 6 + 1;
      // Main Bay Left: Lower & Upper only (NO Middle Berth)
      pushCell(start, 'LB', bay, 'main_left', `Bay ${bay}`, 'Curtained AC 2-Tier · Extra headroom');
      pushCell(start + 1, 'UB', bay, 'main_left', `Bay ${bay}`, 'Curtained AC 2-Tier');
      // Main Bay Right
      pushCell(start + 2, 'LB', bay, 'main_right', `Bay ${bay}`, 'Curtained AC 2-Tier · Extra headroom');
      pushCell(start + 3, 'UB', bay, 'main_right', `Bay ${bay}`, 'Curtained AC 2-Tier');
      // Side Section
      pushCell(start + 4, 'SL', bay, 'side', `Bay ${bay}`, 'Curtained Side Lower · Window');
      pushCell(start + 5, 'SU', bay, 'side', `Bay ${bay}`, 'Curtained Side Upper');
    }
    return cells;
  }

  if (classCode === '1A') {
    const compartments: Array<{ label: string; type: 'Cabin' | 'Coupe'; berths: number }> = [
      { label: 'Cabin A', type: 'Cabin', berths: 4 },
      { label: 'Cabin B', type: 'Cabin', berths: 4 },
      { label: 'Coupe C', type: 'Coupe', berths: 2 },
      { label: 'Cabin D', type: 'Cabin', berths: 4 },
      { label: 'Cabin E', type: 'Cabin', berths: 4 },
      { label: 'Coupe F', type: 'Coupe', berths: 2 },
      { label: 'Cabin G', type: 'Cabin', berths: 4 },
    ];
    let num = 1;
    compartments.forEach((comp, idx) => {
      const bay = idx + 1;
      const note =
        comp.type === 'Coupe'
          ? 'Lockable 2-berth private Coupe · Steward bell'
          : 'Lockable 4-berth private Cabin · Steward bell';
      for (let i = 0; i < comp.berths; i++) {
        const bType: BerthTypeCode = i % 2 === 0 ? 'LB' : 'UB';
        pushCell(num, bType, bay, 'cabin', comp.label, note);
        num++;
      }
    });
    return cells;
  }

  if (classCode === 'CC') {
    const rows = 15;
    let num = 1;
    for (let row = 1; row <= rows; row++) {
      // 3 seats left: Window, Middle, Aisle
      pushCell(num++, 'WS', row, 'row_left', `Row ${row}`, 'AC Chair Car · Panoramic window');
      pushCell(num++, 'MS', row, 'row_left', `Row ${row}`, 'AC Chair Car · Reclining tray');
      pushCell(num++, 'AS', row, 'row_left', `Row ${row}`, 'AC Chair Car · Aisle access');
      // 2 seats right: Aisle, Window
      pushCell(num++, 'AS', row, 'row_right', `Row ${row}`, 'AC Chair Car · Aisle access');
      pushCell(num++, 'WS', row, 'row_right', `Row ${row}`, 'AC Chair Car · Panoramic window');
    }
    return cells;
  }

  if (classCode === 'EC') {
    const rows = 14;
    let num = 1;
    for (let row = 1; row <= rows; row++) {
      // 2+2 wide executive layout
      pushCell(num++, 'WS', row, 'row_left', `Row ${row}`, 'Executive 180° rotating seat · Window');
      pushCell(num++, 'AS', row, 'row_left', `Row ${row}`, 'Executive wide legroom · Aisle');
      pushCell(num++, 'AS', row, 'row_right', `Row ${row}`, 'Executive wide legroom · Aisle');
      pushCell(num++, 'WS', row, 'row_right', `Row ${row}`, 'Executive 180° rotating seat · Window');
    }
    return cells;
  }

  // 2S: Second Sitting (18 rows × 3+3 = 108 seats)
  const rows = 18;
  let num = 1;
  for (let row = 1; row <= rows; row++) {
    pushCell(num++, 'WS', row, 'row_left', `Row ${row}`, 'Second Sitting · Window');
    pushCell(num++, 'MS', row, 'row_left', `Row ${row}`, 'Second Sitting · Center');
    pushCell(num++, 'AS', row, 'row_left', `Row ${row}`, 'Second Sitting · Aisle');
    pushCell(num++, 'AS', row, 'row_right', `Row ${row}`, 'Second Sitting · Aisle');
    pushCell(num++, 'MS', row, 'row_right', `Row ${row}`, 'Second Sitting · Center');
    pushCell(num++, 'WS', row, 'row_right', `Row ${row}`, 'Second Sitting · Window');
  }
  return cells;
}

export function getAllowedBerthPreferences(classCode: TravelClassCode): BerthTypeCode[] {
  if (classCode === '1A' || classCode === '2A') {
    return ['NO_PREF', 'LB', 'UB', ...(classCode === '2A' ? (['SL', 'SU'] as BerthTypeCode[]) : [])];
  }
  if (classCode === '3A' || classCode === '3E' || classCode === 'SL') {
    return ['NO_PREF', 'LB', 'MB', 'UB', 'SL', 'SU'];
  }
  if (classCode === 'EC') {
    return ['NO_PREF', 'WS', 'AS'];
  }
  return ['NO_PREF', 'WS', 'MS', 'AS'];
}
