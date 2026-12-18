// Add cities and years freely. Each entry: { date: 'YYYY-MM-DD', name, scope? }.
// Dates must fall in the specified year. The calendar UI will list every
// city/year pair declared here as a "Load preset" option.

/** national = fiesta estatal, regional = autonómica, local = local. */
export type HolidayScope = 'national' | 'regional' | 'local';

export interface PublicHoliday {
  date: string;
  name: string;
  scope?: HolidayScope;
}

export type PublicHolidaysByCity = Record<string, Record<string, PublicHoliday[]>>;

export const PUBLIC_HOLIDAYS: PublicHolidaysByCity = {
  Barcelona: {
    '2026': [
      { date: '2026-01-01', name: 'Año Nuevo' },
      { date: '2026-01-06', name: 'Reyes' },
      { date: '2026-04-03', name: 'Viernes Santo' },
      { date: '2026-04-06', name: 'Lunes de Pascua Florida' },
      { date: '2026-05-01', name: 'Fiesta del Trabajo' },
      { date: '2026-05-25', name: 'Lunes de Pascua Granada' },
      { date: '2026-06-24', name: 'San Juan' },
      { date: '2026-08-15', name: 'La Asunción' },
      { date: '2026-09-11', name: 'Diada Nacional de Cataluña' },
      { date: '2026-09-24', name: 'Mare de Déu de la Mercè' },
      { date: '2026-10-12', name: 'Día Nacional de España' },
      { date: '2026-12-08', name: 'La Inmaculada' },
      { date: '2026-12-25', name: 'Navidad' },
      { date: '2026-12-26', name: 'San Esteban' },
    ],
    '2027': [
      { date: '2027-01-01', name: 'Año Nuevo', scope: 'national' },
      { date: '2027-01-06', name: 'Reyes', scope: 'national' },
      { date: '2027-03-26', name: 'Viernes Santo', scope: 'national' },
      { date: '2027-03-29', name: 'Lunes de Pascua Florida', scope: 'regional' },
      { date: '2027-05-01', name: 'Fiesta del Trabajo', scope: 'national' },
      { date: '2027-05-17', name: 'Lunes de Pascua Granada', scope: 'local' },
      { date: '2027-06-24', name: 'San Juan', scope: 'regional' },
      { date: '2027-09-11', name: 'Diada Nacional de Cataluña', scope: 'regional' },
      { date: '2027-09-24', name: 'Virgen de la Merced', scope: 'local' },
      { date: '2027-10-12', name: 'Día Nacional de España', scope: 'national' },
      { date: '2027-11-01', name: 'Todos los Santos', scope: 'national' },
      { date: '2027-12-06', name: 'Día de la Constitución', scope: 'national' },
      { date: '2027-12-08', name: 'La Inmaculada', scope: 'national' },
      { date: '2027-12-25', name: 'Navidad', scope: 'national' },
    ],
  },
};

/** Name and scope of a preset holiday on that date, if any city lists one. */
export function findPresetHoliday(date: string): PublicHoliday | null {
  const year = date.slice(0, 4);
  for (const city of Object.keys(PUBLIC_HOLIDAYS)) {
    const hit = PUBLIC_HOLIDAYS[city]?.[year]?.find(h => h.date === date);
    if (hit) return hit;
  }
  return null;
}
