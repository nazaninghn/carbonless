/**
 * Single source of truth for client-side emission-factor math.
 *
 * These factors only power *previews* (chat estimates, the dashboard's
 * pre-backend preview banner). The authoritative CO2e numbers always come
 * from the backend once an entry/report is saved — see
 * `carbonless_backend/emissions/seed_data.py` for the real `EmissionFactor`
 * rows. Before this module existed, the chat workspace, the AI status
 * report, and the dashboard preview each kept their own copy of this table
 * — with different units, coverage, AND numbers that didn't match the
 * backend's actual seeded factors — so the same answer could show three
 * different totals in three different places.
 *
 * Every value below is what the backend calculates for ONE unit of that
 * activity in a 2025 inventory of a company in Türkiye on the platform
 * catalogue (questionnaire/workspace_views.py -> resolve_factor_and_amount):
 * a catalogue source with an official source takes the official factor of the
 * inventory year. The saved amount of another inventory year, or of an
 * inventory on a factor standard (DEFRA / IPCC / GHG Protocol), can differ
 * from the preview; the saved amount is the one that counts.
 * `questionnaire/test_preview_factors.py` fails when a "saved:" line below no
 * longer equals the backend.
 *
 * Lines marked "not calculated when saved" are units the backend has no
 * factor for: the preview is a rough estimate and nothing is saved for them.
 *
 * All unit keys are lowercase; look factors up via getEmissionFactor() (or
 * normalizeUnit() for a raw key) rather than indexing the table directly, so
 * a unit like 'GJ', 'Gj', or 'gj' always resolves to the same factor.
 */

export const EMISSION_FACTORS = {
  // Scope 1 — stationary combustion
  natural_gas: {
    'm³': 2.06672, m3: 2.06672,       // saved: natural_gas m3 (DEFRA 2025)
    kwh: 0.18296,                     // saved: natural_gas kwh (DEFRA 2025)
    gj: 56.1543,                      // saved: natural_gas gj (IPCC 2006 x AR6)
    mcf: 58.5,                        // not calculated when saved: 2.06672 kg/m³ × 28.3168 m³/MCF
  },
  diesel: {
    litre: 2.655172, liter: 2.655172, l: 2.655172, // saved: diesel litre (IPCC 2006 x AR6)
    kwh: 0.24882,                      // saved: diesel kwh
    gj: 74.1,                          // not calculated when saved
    kg: 3.22, ton: 3220, tonne: 3220,  // not calculated when saved: ÷ 0.832 kg/l density
  },
  lpg: {
    litre: 1.55713, liter: 1.55713,    // saved: lpg litre (DEFRA 2025)
    kg: 2.97, ton: 2970, tonne: 2970,  // not calculated when saved: ÷ 0.51 kg/l LPG density
  },
  fuel_oil: {
    litre: 3.084414,                   // saved: fuel_oil litre (IPCC 2006 x AR6)
    kg: 3.31, ton: 3310, tonne: 3310,  // not calculated when saved: ÷ 0.96 kg/l density
  },
  coal: {
    kg: 2.45, ton: 2450, tonne: 2450,  // saved: coal kg, coal tonne
  },
  biomass: {
    // not calculated when saved (the backend has no factor for this fuel in the Workspace).
    // DEFRA wood pellets: combustion CO2 from biomass is biogenic and excluded,
    // only the non-CO2 combustion gases are counted.
    kg: 0.01553, ton: 15.53, tonne: 15.53,
  },
  // Scope 2 — purchased electricity
  electricity: { kwh: 0.469, mwh: 469 }, // saved: electricity kwh, electricity mwh (ministry form 2023, distribution)

  // Scope 3 — business travel
  flight_domestic:   { pkm: 0.22928, km: 0.22928 },   // saved: flight_domestic km (DEFRA 2025)
  flight_short_haul: { pkm: 0.14253, km: 0.14253 },   // saved: flight_short_haul km (DEFRA 2025)
  flight_long_haul:  { pkm: 0.14253, km: 0.14253 },   // saved: flight_long_haul km (DEFRA 2025)
  rail_travel:       { pkm: 0.035, km: 0.035 },       // saved: train km
  car_rental:        { km: 0.16725, vkm: 0.16725 },   // saved: car_rental km (DEFRA 2025)

  // Scope 3 — upstream transport
  road_hgv:     { tkm: 0.10163 },    // saved: truck_freight tonne-km (DEFRA 2025)
  road_lgv:     { tkm: 0.10163 },    // saved: truck_freight tonne-km (DEFRA 2025)
  sea_bulk:     { tkm: 0.01612 },    // saved: sea_freight tonne-km (DEFRA 2025)
  rail_freight: { tkm: 0.02779 },    // saved: rail_freight tonne-km (DEFRA 2025)
  air_freight:  { tkm: 0.89939 },    // saved: air_freight tonne-km (DEFRA 2025)
};

export const EF_SOURCE = {
  natural_gas: 'DEFRA 2025', diesel: 'IPCC 2006', lpg: 'DEFRA 2025',
  fuel_oil: 'IPCC 2006', coal: 'IPCC 2006', biomass: 'DEFRA 2024',
  electricity: 'ETKB 2023',
  flight_domestic: 'DEFRA 2025', flight_short_haul: 'DEFRA 2025',
  flight_long_haul: 'DEFRA 2025', rail_travel: 'TCDD',
  car_rental: 'DEFRA 2025',
  road_hgv: 'DEFRA 2025', road_lgv: 'DEFRA 2025',
  sea_bulk: 'DEFRA 2025',
  rail_freight: 'DEFRA 2025', air_freight: 'DEFRA 2025',
};

export const EF_ELECTRICITY = EMISSION_FACTORS.electricity.kwh;

/** Canonicalizes any unit spelling/case ('GJ', 'Gj', 'KWH', 'm^3'...) to a lowercase lookup key. */
export function normalizeUnit(unit) {
  if (!unit) return '';
  return String(unit).trim().toLowerCase().replace(/^m\^3$/, 'm³');
}

/** Looks up the factor for a fuel/mode + unit, falling back to the first known unit for that type. */
export function getEmissionFactor(type, unit) {
  const table = EMISSION_FACTORS[type];
  if (!table) return 0;
  const key = normalizeUnit(unit);
  if (table[key] != null) return table[key];
  const firstKey = Object.keys(table)[0];
  return table[firstKey] ?? 0;
}

export function calcScope1Kg(fields) {
  const fuel = fields['rf.3a.fuel_type'];
  const amt = parseFloat(fields['rf.3a.consumption']);
  if (!fuel || isNaN(amt) || amt <= 0) return 0;
  return Math.round(amt * getEmissionFactor(fuel, fields['rf.3a.unit']));
}

export function calcScope2Kg(fields) {
  const kwh = parseFloat(fields['rf.4a.consumption_kwh']);
  if (isNaN(kwh) || kwh <= 0) return 0;
  const ef = parseFloat(fields['rf.4a.emission_factor']) || EF_ELECTRICITY;
  const renewable = parseFloat(fields['rf.4a.renewable_on_site']) || 0;
  return Math.round(Math.max(kwh - renewable, 0) * ef);
}

export function calcK4Kg(fields) {
  return parseFloat(fields['rf.k4.total_emission_kgco2e']) || 0;
}

// Business travel (K5) distance fields, used to derive a total when the
// rolled-up 'rf.k5.total_emission_kgco2e' field hasn't been computed yet.
const K5_DISTANCE_FIELDS = [
  ['rf.k5.air_domestic_pkm', 'flight_domestic'],
  ['rf.k5.air_short_haul_pkm', 'flight_short_haul'],
  ['rf.k5.air_long_haul_pkm', 'flight_long_haul'],
  ['rf.k5.rail_pkm', 'rail_travel'],
  ['rf.k5.car_km', 'car_rental'],
];

export function calcK5Kg(fields) {
  const total = parseFloat(fields['rf.k5.total_emission_kgco2e']);
  if (!isNaN(total) && total > 0) return total;
  let sum = 0;
  for (const [field, type] of K5_DISTANCE_FIELDS) {
    const v = parseFloat(fields[field]);
    if (!isNaN(v) && v > 0) sum += v * getEmissionFactor(type, 'pkm');
  }
  return sum;
}

export function calcScope3Kg(fields) {
  return calcK4Kg(fields) + calcK5Kg(fields);
}

/** Builds the same shape as a backend summary, from raw chatbot field values. */
export function computeLocalSummaryFromFields(fields) {
  const s1Kg = calcScope1Kg(fields);
  const s2Kg = calcScope2Kg(fields);
  const s3Kg = calcScope3Kg(fields);
  const totalKg = s1Kg + s2Kg + s3Kg;
  if (totalKg <= 0) return null;
  return {
    total_tonne:  totalKg / 1000,
    scope1_tonne: s1Kg / 1000,
    scope2_tonne: s2Kg / 1000,
    scope3_tonne: s3Kg / 1000,
    monthly: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, total_kg: 0 })),
    _isLocalPreview: true,
  };
}
