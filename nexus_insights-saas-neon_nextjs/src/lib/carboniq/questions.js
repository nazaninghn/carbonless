import { COUNTRIES } from '@/lib/data/countries';
import { parseLocalizedNumber, isAmbiguousNumber, ambiguousNumberMessage } from '@/lib/utils/numbers';
import { phoneOk, websiteOk, phoneMessage, websiteMessage, phoneExample } from '@/lib/companyFields';

// A4's year-select options and current-year assumption/warning triggers were
// previously hardcoded to a fixed 2020-2026 list with 2026 hardcoded as "the
// current year" — meaning from January 2027 onward, a user would have had no
// way to select the actual current year at all, and the "data may be
// incomplete" warning would have stayed permanently stuck on 2026. Computed
// once at module load so the question always offers the real current year.
const CURRENT_YEAR = new Date().getFullYear();

// Shared option list for every compound field that needs a real country
// selector (2A-2, 2A-4, ...). Previously these captured "name — country" as
// one free-text string, which meant the country could never be read back out
// programmatically — breaking two things downstream: (1) the per-site/
// subsidiary electricity grid EF lookup (Question Map: 2A-2-country ->
// triggers_field site_ef_country), and (2) the advisor-approval check for an
// overseas site being added while C2 (has_international_ops) = No (Advisor
// Trigger rule #28). A flag emoji is intentionally omitted from the option
// label — it renders as a missing-glyph box in some chat fonts.
const COUNTRY_SELECT_OPTIONS = COUNTRIES.map(c => ({
  value: c.code,
  label: { tr: c.tr, en: c.en },
}));

// TM Kataloğu — GLEC v3 / ISO 14083 transport modes, shared by K3C4 (upstream)
// and K3C9 (downstream) — the Question Map explicitly reuses the same catalog
// code for both ("K3C9-mode ... TM katalog kodu (K3C4 ile aynı)").
const TM_OPTIONS = [
  { value: 'TM-01', label: { tr: 'TM-01 — Karayolu, HTC 40t tam dolu', en: 'TM-01 — Road, HGV 40t full load' } },
  { value: 'TM-02', label: { tr: 'TM-02 — Karayolu, HTC 40t %50 dolu', en: 'TM-02 — Road, HGV 40t 50% load' } },
  { value: 'TM-03', label: { tr: 'TM-03 — Karayolu, hafif ticari (≤3.5t)', en: 'TM-03 — Road, light commercial (≤3.5t)' } },
  { value: 'TM-04', label: { tr: 'TM-04 — Denizyolu, büyük konteyner (>10.000 TEU)', en: 'TM-04 — Sea, large container (>10,000 TEU)' } },
  { value: 'TM-05', label: { tr: 'TM-05 — Denizyolu, orta konteyner (3.000–8.000 TEU)', en: 'TM-05 — Sea, medium container (3,000–8,000 TEU)' } },
  { value: 'TM-06', label: { tr: 'TM-06 — Denizyolu, dökme yük', en: 'TM-06 — Sea, bulk cargo' } },
  { value: 'TM-07', label: { tr: 'TM-07 — Havayolu, kargo (uzun mesafe)', en: 'TM-07 — Air, cargo (long haul)' } },
  { value: 'TM-08', label: { tr: 'TM-08 — Demiryolu (elektrikli)', en: 'TM-08 — Rail (electric)' } },
  { value: 'TM-99', label: { tr: 'TM-99 — Diğer (listede yok)', en: 'TM-99 — Other (not in list)' } },
];

// WT Kataloğu — DEFRA 2023 waste types, K3C5.
const WT_OPTIONS = [
  { value: 'WT-01', label: { tr: 'WT-01 — Kağıt / Karton', en: 'WT-01 — Paper / Cardboard' } },
  { value: 'WT-02', label: { tr: 'WT-02 — Plastik', en: 'WT-02 — Plastic' } },
  { value: 'WT-03', label: { tr: 'WT-03 — Metal — Çelik', en: 'WT-03 — Metal — Steel' } },
  { value: 'WT-04', label: { tr: 'WT-04 — Metal — Alüminyum', en: 'WT-04 — Metal — Aluminium' } },
  { value: 'WT-05', label: { tr: 'WT-05 — Cam', en: 'WT-05 — Glass' } },
  { value: 'WT-06', label: { tr: 'WT-06 — Organik / Gıda', en: 'WT-06 — Organic / Food' } },
  { value: 'WT-07', label: { tr: 'WT-07 — Elektronik (WEEE)', en: 'WT-07 — Electronic (WEEE)' } },
  { value: 'WT-08', label: { tr: 'WT-08 — Tehlikeli atık', en: 'WT-08 — Hazardous waste' } },
  { value: 'WT-09', label: { tr: 'WT-09 — Tekstil', en: 'WT-09 — Textile' } },
  { value: 'WT-10', label: { tr: 'WT-10 — Karma belediye atığı', en: 'WT-10 — Mixed municipal waste' } },
  { value: 'WT-11', label: { tr: 'WT-11 — İnşaat / Yıkım', en: 'WT-11 — Construction / Demolition' } },
  { value: 'WT-12', label: { tr: 'WT-12 — Tıbbi atık', en: 'WT-12 — Medical waste' } },
  { value: 'WT-99', label: { tr: 'WT-99 — Diğer (listede yok)', en: 'WT-99 — Other (not in list)' } },
];

// BT Kataloğu — DEFRA 2023 + ICAO business travel modes, K3C6.
const BT_OPTIONS = [
  { value: 'BT-01', label: { tr: 'BT-01 — Uçak, yurt içi', en: 'BT-01 — Flight, domestic' } },
  { value: 'BT-02', label: { tr: 'BT-02 — Uçak, kısa mesafe uluslararası (<3 saat)', en: 'BT-02 — Flight, short-haul international (<3h)' } },
  { value: 'BT-03', label: { tr: 'BT-03 — Uçak, uzun mesafe uluslararası (>6 saat)', en: 'BT-03 — Flight, long-haul international (>6h)' } },
  { value: 'BT-04', label: { tr: 'BT-04 — Tren, elektrikli intercity', en: 'BT-04 — Train, electric intercity' } },
  { value: 'BT-05', label: { tr: 'BT-05 — Tren, dizelli bölgesel', en: 'BT-05 — Train, diesel regional' } },
  { value: 'BT-06', label: { tr: 'BT-06 — Otobüs, şehirlerarası', en: 'BT-06 — Bus, intercity' } },
  { value: 'BT-07', label: { tr: 'BT-07 — Kiralık araç', en: 'BT-07 — Rental car' } },
  { value: 'BT-08', label: { tr: 'BT-08 — Taksi / Araç paylaşımı', en: 'BT-08 — Taxi / Ride-share' } },
  { value: 'BT-09', label: { tr: 'BT-09 — Feribot / Gemi', en: 'BT-09 — Ferry / Ship' } },
  // The gap between BT-02 (<3 h) and BT-03 (>6 h). No factor registered for it yet.
  { value: 'BT-11', label: { tr: 'BT-11 — Uçak, orta mesafe uluslararası (3–6 saat)', en: 'BT-11 — Flight, medium-haul international (3–6 hours)' } },
  { value: 'BT-10', label: { tr: 'BT-10 — Otel konaklaması', en: 'BT-10 — Hotel stay' } },
  { value: 'BT-99', label: { tr: 'BT-99 — Diğer (listede yok)', en: 'BT-99 — Other (not in list)' } },
];
// Declared kWh of a leased asset: the factor depends on the energy.
const ENERGY_CARRIER_OPTIONS = [
  { value: 'electricity', label: { tr: 'Elektrik', en: 'Electricity' } },
  { value: 'natural_gas', label: { tr: 'Doğalgaz', en: 'Natural gas' } },
];

const BT_FLIGHT_MODES = ['BT-01', 'BT-02', 'BT-03', 'BT-11'];
const CABIN_CLASS_OPTIONS = [
  { value: 'economy', label: { tr: 'Ekonomi (1x)', en: 'Economy (1x)' } },
  { value: 'business', label: { tr: 'Business (2.9x)', en: 'Business (2.9x)' } },
  { value: 'first', label: { tr: 'Birinci Sınıf (4.0x)', en: 'First Class (4.0x)' } },
];
const RENTAL_FUEL_OPTIONS = [
  { value: 'diesel', label: { tr: 'Motorin', en: 'Diesel' } },
  { value: 'petrol', label: { tr: 'Benzin', en: 'Petrol' } },
  { value: 'electric', label: { tr: 'Elektrik', en: 'Electric' } },
];
const HOTEL_CLASS_OPTIONS = [
  { value: 'standard', label: { tr: 'Standart', en: 'Standard' } },
  { value: 'luxury', label: { tr: 'Lüks (5 yıldız)', en: 'Luxury (5-star)' } },
];

const WASTE_DISPOSAL_OPTIONS = [
  { value: 'landfill', label: { tr: 'Depolama (düzenli/düzensiz)', en: 'Landfill' } },
  { value: 'recycling', label: { tr: 'Geri dönüşüm', en: 'Recycling' } },
  { value: 'incineration', label: { tr: 'Yakma', en: 'Incineration' } },
  { value: 'composting', label: { tr: 'Kompost', en: 'Composting' } },
  { value: 'anaerobic_digestion', label: { tr: 'Anaerobik çürütme', en: 'Anaerobic digestion' } },
  { value: 'licensed_contractor', label: { tr: 'Lisanslı bertaraf firması', en: 'Licensed disposal contractor' } },
];

export const CARBONIQ_STAGES = [
  {
    id: 1,
    title: { tr: 'Şirketi Tanıma', en: 'Company Profile' },
    blocks: ['A', 'B', 'C', 'D'],
  },
  {
    id: 2,
    title: { tr: 'Organizasyon Sınırı', en: 'Organizational Boundary' },
    blocks: ['2A', '2B', '2C'],
  },
  {
    id: 3,
    title: { tr: 'Kapsam 1', en: 'Scope 1' },
    blocks: ['3A', '3B', '3C', '3D'],
  },
  {
    id: 4,
    title: { tr: 'Kapsam 2', en: 'Scope 2' },
    blocks: ['4A', '4B', '4C'],
  },
  {
    id: 5,
    title: { tr: 'Kapsam 3', en: 'Scope 3' },
    blocks: ['5A', '5B', '5C', '5D', '5E', '5F', '5G', '5H', '5I', '5J', '5K', '5L', '5M', '5N', '5O', '5P'],
  },
  {
    id: 6,
    title: { tr: 'Hariç Tutmalar ve Kabuller', en: 'Exclusions and Assumptions' },
    blocks: ['6-GİRİŞ', '6A', '6B', '6C', '6D', '6E', '6F'],
  },
  {
    id: 7,
    title: { tr: 'Rapor Üretimi', en: 'Report Generation' },
    blocks: ['7-GİRİŞ', '7A', '7B', '7C'],
  },
];

// 3D-2 / 3D-4: the gases each fugitive source can leak.
const REFRIGERANT_GASES = ['R410A', 'R32', 'R22', 'R134a', 'R404A', 'R1234yf', 'unknown'];
const GAS_OPTIONS_BY_EQUIPMENT = {
  'EQ-3D-01': REFRIGERANT_GASES, 'EQ-3D-02': REFRIGERANT_GASES, 'EQ-3D-03': REFRIGERANT_GASES,
  'EQ-3D-04': REFRIGERANT_GASES, 'EQ-3D-05': REFRIGERANT_GASES, 'EQ-3D-06': REFRIGERANT_GASES,
  'EQ-3D-07': REFRIGERANT_GASES, 'EQ-3D-13': REFRIGERANT_GASES,
  'EQ-3D-08': ['CH4', 'unknown'], 'EQ-3D-09': ['CH4', 'unknown'], 'EQ-3D-10': ['CH4', 'unknown'],
  'EQ-3D-11': ['SF6', 'unknown'], 'EQ-3D-12': ['SF6', 'unknown'],
  'EQ-3D-14': ['NF3', 'unknown'],
};

// 3B-1 vehicle classes. Euro emission standards and engine / tonnage bands
// exist only for road vehicles; ships, aircraft, locomotives and rail
// vehicles were offered "Euro 3" and "Car — small".
export const ROAD_VEHICLES = ['EQ-3B-01', 'EQ-3B-02', 'EQ-3B-03', 'EQ-3B-04', 'EQ-3B-05',
  'EQ-3B-06', 'EQ-3B-07', 'EQ-3B-08', 'EQ-3B-09', 'EQ-3B-10'];
const NON_ROAD_VEHICLES = ['EQ-3B-11', 'EQ-3B-12', 'EQ-3B-13', 'EQ-3B-14', 'EQ-3B-15', 'EQ-3B-16',
  'EQ-3B-17', 'EQ-3B-18', 'EQ-3B-19', 'EQ-3B-20', 'EQ-3B-21', 'EQ-3B-22', 'EQ-3B-23', 'EQ-3B-99'];

// Answers that are recorded and shown in the report but not yet added to the
// totals (no approved emission factor). Said before the user answers — the
// "Not calculated" note after the save came too late to decide on.
// questionnaire/tests.py checks these against step_entries.py.
const NOT_CALCULATED_SUFFIX = {
  tr: ' — kaydedilir, henüz hesaplanmaz',
  en: ' — recorded, not calculated yet',
};
function notCalculated(option) {
  return {
    ...option,
    notCalculated: true,
    label: { tr: option.label.tr + NOT_CALCULATED_SUFFIX.tr, en: option.label.en + NOT_CALCULATED_SUFFIX.en },
  };
}

export const CARBONIQ_QUESTIONS = [
  // The factor standard is asked first: every calculation of the inventory
  // depends on it (questionnaire/step_entries.py :: inventory_standard).
  {
    id: 'D1',
    number: 1,
    stage: 1,
    block: 'D',
    isoRef: 'ISO 14064-1 §6.1',
    type: 'single_select',
    subtype: 'searchable',
    required: true,
    reportField: 'report.ef_database',
    text: {
      tr: 'Envanteriniz hangi emisyon faktörü standardına göre hesaplansın?',
      en: 'Which emission factor standard should your inventory be calculated on?',
    },
    placeholder: {
      tr: 'Standart seçin',
      en: 'Select a standard',
    },
    helper: {
      tr: 'Seçtiğiniz standardın faktörleri bu envanterdeki tüm hesaplamalarda kullanılır. "Karma" seçerseniz, hesaplama yapılan her soruda o soru için standardı ayrıca seçersiniz. Seçiminiz raporunuzda belgelenir.',
      en: 'The factors of the standard you choose are used in every calculation of this inventory. With "Mix", you choose the standard separately on each question that is calculated. Your choice is documented in the report.',
    },
    options: [
      { value: 'std_ghg', label: { tr: 'GHG Protokolü', en: 'GHG Protocol' } },
      { value: 'std_ipcc', label: { tr: 'IPCC', en: 'IPCC' } },
      { value: 'std_defra', label: { tr: 'DEFRA (Birleşik Krallık dönüşüm faktörleri)', en: 'DEFRA (UK government conversion factors)' } },
      { value: 'std_mix', label: { tr: 'Karma (her soruda ayrı standart seçilir)', en: 'Mix (a standard is chosen on each question)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir emisyon faktörü standardı seçin.', en: 'Please select an emission factor standard.' },
    },
    systemMessages: {
      std_defra: {
        tr: 'Hesaplamalar, envanter yılınıza ait DEFRA baskısının faktörleriyle yapılır (o yılın baskısı yoksa bir önceki baskı). Şebeke elektriği, tesisin bulunduğu ülkenin ulusal faktörüyle hesaplanır. DEFRA\'nın yayımlamadığı kaynaklar ve Birleşik Krallık dışındaki bir tesis için DEFRA değeri uygun olmayan kaynaklar (yurt içi uçuşlar, tren ve metro, kömür, bölgesel ısıtma ve buhar, şebeke kayıpları) "hesaplanmadı" olarak gösterilir.',
        en: 'Calculations use the factors of the DEFRA edition of your inventory year (the previous edition when that year has none). Grid electricity is calculated with the national factor of the facility\'s country. Sources DEFRA does not publish, and sources for which the DEFRA value does not fit a site outside the UK (domestic flights, rail and metro, coal, district heat and steam, grid losses), are shown as "not calculated".',
      },
      std_ipcc: {
        tr: 'Hesaplamalar IPCC 2006 varsayılan emisyon faktörleri ve AR5 küresel ısınma potansiyelleri ile yapılır. IPCC yakıt yanması (sabit ve hareketli) ile soğutucu ve diğer kaçak gazlar için faktör yayımlar; şebeke elektriği ülkenin ulusal faktörüyle hesaplanır. Kapsam 3 kategorileri için IPCC faktörü yoktur: bunlar "hesaplanmadı" olarak gösterilir. Litre veya m³ olarak girilen yakıt miktarları da, onaylı bir yoğunluk değeri bulunana kadar hesaplanmaz; GJ veya kg olarak girilen miktarlar hesaplanır.',
        en: 'Calculations use the IPCC 2006 default emission factors with the AR5 global warming potentials. IPCC publishes factors for fuel combustion (stationary and mobile) and for refrigerants and other fugitive gases; grid electricity is calculated with the country\'s national factor. There are no IPCC factors for the Scope 3 categories: they are shown as "not calculated". Fuel amounts entered in litres or m³ are also not calculated until an approved density exists; amounts in GJ or kg are calculated.',
      },
      std_ghg: {
        tr: 'Hesaplamalar IPCC 2006 varsayılan emisyon faktörleri ve GHG Protokolü\'nün önerdiği AR6 küresel ısınma potansiyelleri ile yapılır. Yakıt yanması (sabit ve hareketli) ile soğutucu ve diğer kaçak gazlar hesaplanır; şebeke elektriği ülkenin ulusal faktörüyle hesaplanır. Kapsam 3 kategorileri için bu standartta faktör yoktur: bunlar "hesaplanmadı" olarak gösterilir. Litre veya m³ olarak girilen yakıt miktarları da, onaylı bir yoğunluk değeri bulunana kadar hesaplanmaz; GJ veya kg olarak girilen miktarlar hesaplanır.',
        en: 'Calculations use the IPCC 2006 default emission factors with the AR6 global warming potentials the GHG Protocol recommends. Fuel combustion (stationary and mobile) and refrigerants and other fugitive gases are calculated; grid electricity is calculated with the country\'s national factor. This standard has no factors for the Scope 3 categories: they are shown as "not calculated". Fuel amounts entered in litres or m³ are also not calculated until an approved density exists; amounts in GJ or kg are calculated.',
      },
      std_mix: {
        tr: 'Hesaplama yapılan her soruda o soru için standardı seçmeniz istenecek. Standardı seçilmemiş bir soru hesaplanmaz.',
        en: 'On each question that is calculated you will be asked for its standard. A question whose standard is not chosen is not calculated.',
      },
    },
    next: 'A1',
  },
  {
    id: 'A1',
    number: 2,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'text',
    subtype: 'single_line',
    required: true,
    maxLength: 200,
    reportField: 'tenant.company_name',
    text: {
      tr: 'Şirketinizin tam ticari unvanı nedir?',
      en: 'What is the full legal name of your company?',
    },
    placeholder: {
      tr: 'Örn: ABC Teknoloji Danışmanlık A.Ş.',
      en: 'Example: ABC Technology Consulting Inc.',
    },
    helper: {
      tr: 'Ticaret sicilinde kayıtlı tam unvanınızı girin. Rapor kapağında ve resmi belgelerde bu unvan kullanılacak.',
      en: 'Enter the full legal name registered in the trade registry. This name will be used on the report cover and in official documents.',
    },
    validate: {
      requiredMessage: {
        tr: 'Şirket adı zorunludur. Lütfen ticaret sicilinde kayıtlı tam unvanı girin.',
        en: 'Company name is required. Please enter the full legal name registered in the trade registry.',
      },
      maxLengthMessage: {
        tr: 'Şirket adı en fazla 200 karakter olabilir.',
        en: 'Company name can be at most 200 characters.',
      },
    },
    next: 'A2',
  },
  {
    id: 'A2',
    number: 3,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'text',
    subtype: 'numeric',
    required: true,
    // VKN (companies) is 10 digits, TCKN (sole proprietors) is 11.
    allowedLengths: [10, 11],
    maxLength: 11,
    numericOnly: true,
    reportField: 'tenant.vkn',
    text: {
      tr: 'Vergi kimlik numaranız nedir?',
      en: 'What is your tax identification number?',
    },
    placeholder: {
      tr: '0000000000',
      en: '0000000000',
    },
    helper: {
      tr: '10 haneli VKN veya şahıs şirketleri için 11 haneli TCKN. Sistem içi kimlik doğrulama için kullanılır, üçüncü taraflarla paylaşılmaz.',
      en: '10-digit tax ID (VKN), or the 11-digit TCKN for sole proprietors. It is used for internal identity verification and is not shared with third parties.',
    },
    validate: {
      requiredMessage: {
        tr: 'Vergi kimlik numarası zorunludur.',
        en: 'Tax identification number is required.',
      },
      formatMessage: {
        tr: 'Lütfen 10 haneli VKN veya 11 haneli TCKN girin (yalnızca rakam).',
        en: 'Please enter a 10-digit VKN or an 11-digit TCKN, using digits only.',
      },
    },
    next: 'A3',
  },
  {
    id: 'A3',
    number: 4,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'country_city',
    required: true,
    reportField: 'tenant.registered_location',
    text: {
      tr: 'Şirketinizin kayıtlı olduğu ülke ve şehir nedir?',
      en: 'In which country and city is your company registered?',
    },
    placeholder: {
      tr: 'Ülke: Türkiye seçin | Şehir: İstanbul',
      en: 'Country: Select Turkey | City: Istanbul',
    },
    helper: {
      tr: 'Şirketin ticaret sicilinde kayıtlı olduğu ülke ve şehri seçin. Birden fazla ülkede tesis varsa ana merkezi yazın — diğerleri Aşama 2\'de eklenecek.',
      en: 'Select the country and city where the company is legally registered. If you have facilities in multiple countries, enter the headquarters here — others will be added in Stage 2.',
    },
    options: [
      { value: 'TR', label: { tr: 'Türkiye', en: 'Turkey' }, efSuggestion: 'DEFRA_TUIK' },
      { value: 'GB', label: { tr: 'İngiltere', en: 'United Kingdom' }, efSuggestion: 'DEFRA' },
      { value: 'DE', label: { tr: 'Almanya', en: 'Germany' }, efSuggestion: 'DEFRA' },
      { value: 'US', label: { tr: 'ABD', en: 'United States' }, efSuggestion: 'EPA' },
      { value: 'OTHER', label: { tr: 'Diğer', en: 'Other' }, efSuggestion: 'IPCC_AR6' },
    ],
    validate: {
      requiredMessage: {
        tr: 'Lütfen şirketinizin kayıtlı olduğu ülkeyi ve şehri girin.',
        en: 'Please enter the country and city where your company is registered.',
      },
    },
    systemMessages: {
      // Key matches the 'OTHER' option value — fires only when user selects a country
      // outside TR/GB/DE/US, where the IPCC_AR6 fallback may be less familiar.
      OTHER: {
        tr: 'Bilgi: Emisyon faktörü veritabanı önerimiz seçtiğiniz ülkeye göre belirlendi. İsterseniz D1 adımında değiştirebilirsiniz.',
        en: 'Info: Our emission factor database suggestion was selected based on your country. You can change it later in D1.',
      },
    },
    next: 'A4',
  },
  {
    id: 'A4',
    number: 5,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'year_select',
    required: true,
    reportField: 'reporting_year',
    text: {
      tr: 'Hangi yıla ait rapor hazırlıyoruz?',
      en: 'Which reporting year are we preparing this report for?',
    },
    placeholder: {
      tr: 'Yıl seçin',
      en: 'Select year',
    },
    helper: {
      tr: 'Tüm veri girişleriniz bu yıl için geçerli olacak. Cari yılı seçerseniz bazı verilerin tahmini olacağını unutmayın.',
      en: 'All data entries will apply to this year. If you select the current year, some data may need to be estimated.',
    },
    options: Array.from({ length: 7 }, (_, i) => CURRENT_YEAR - 6 + i).map((year) => ({
      value: String(year),
      label: {
        tr: year === CURRENT_YEAR ? `${year} (cari yıl — veri eksik olabilir)` : String(year),
        en: year === CURRENT_YEAR ? `${year} (current year — data may be incomplete)` : String(year),
      },
    })),
    validate: {
      requiredMessage: {
        tr: 'Lütfen raporlama yılını seçin.',
        en: 'Please select the reporting year.',
      },
    },
    assumptions: [
      {
        when: { equals: String(CURRENT_YEAR) },
        type: 'A',
        trigger: 'current_year_selected',
        text: {
          tr: 'Cari yıl seçildiği için bazı veriler tahmini olabilir.',
          en: 'Because the current year was selected, some data may be estimated.',
        },
        impact: 'May affect completeness of annual data.',
      },
    ],
    warning: {
      when: { equals: String(CURRENT_YEAR) },
      text: {
        tr: `${CURRENT_YEAR} henüz tamamlanmadı. Yıl sonu verileriniz eksik olabilir — bazı kalemlerde tahmini veri kullanmak gerekebilir. Bu durum raporunuzda belgelenecek.`,
        en: `${CURRENT_YEAR} is not complete yet. Year-end data may be incomplete — some items may require estimated data. This will be documented in your report.`,
      },
    },
    next: 'A5',
  },
  {
    id: 'A5',
    number: 6,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'text',
    subtype: 'single_line',
    required: true,
    maxLength: 100,
    reportField: 'report.prepared_by',
    text: {
      tr: 'Raporu hazırlayan kişi veya birimin adı nedir?',
      en: 'Who is preparing this report? (name and/or department)',
    },
    placeholder: {
      tr: 'Örn: Ahmet Yılmaz — Sürdürülebilirlik Birimi',
      en: 'Example: Alex Smith — Sustainability Department',
    },
    helper: {
      tr: 'Raporda "Hazırlayan" alanında görünecek. Ad ve birim birlikte yazılabilir.',
      en: 'This will appear in the "Prepared by" field of the report. You may enter both name and department.',
    },
    validate: {
      requiredMessage: {
        tr: 'Hazırlayan kişi / birim adı zorunludur.',
        en: 'Prepared by name / department is required.',
      },
      maxLengthMessage: {
        tr: 'Bu alan en fazla 100 karakter olabilir.',
        en: 'This field can be at most 100 characters.',
      },
    },
    next: 'A6',
  },
  {
    id: 'A6',
    number: 7,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'multi_select',
    required: false,
    reportField: 'report.intended_use',
    text: {
      tr: 'Bu raporun kullanım amacı nedir?',
      en: 'What is the intended use of this report?',
    },
    helper: {
      tr: 'Birden fazla seçebilirsiniz. Rapor kapağında ve doğrulama beyanında yer alacak. Atlamak isterseniz devam edebilirsiniz.',
      en: 'You may select more than one. This will appear on the report cover and verification statement. You may skip if you prefer.',
    },
    options: [
      { value: 'internal_strategy', label: { tr: 'İç yönetim ve strateji', en: 'Internal management and strategy' } },
      { value: 'legal_obligation', label: { tr: 'Yasal zorunluluk (mevzuat uyumu)', en: 'Legal obligation / regulatory compliance' }, infoKey: 'legalInfo' },
      { value: 'voluntary_disclosure', label: { tr: 'Gönüllü açıklama (CDP, GRI, TCFD vb.)', en: 'Voluntary disclosure (CDP, GRI, TCFD etc.)' }, infoKey: 'voluntaryInfo' },
      { value: 'customer_request', label: { tr: 'Müşteri / tedarik zinciri talebi', en: 'Customer / supply chain request' } },
      { value: 'skip', exclusive: true, label: { tr: 'Atlamak istiyorum', en: 'I want to skip' } },
    ],
    systemMessages: {
      legalInfo: {
        tr: 'Yasal zorunluluk seçtiniz. Hangi mevzuat veya düzenleme kapsamında raporlama yapıyorsunuz? Örn: CSRD, Borsa İstanbul Sürdürülebilirlik Endeksi, TCFD zorunluluğu vb.',
        en: 'You selected legal obligation. Which regulation or framework are you reporting under? Example: CSRD, stock exchange sustainability index, TCFD requirement etc.',
      },
      voluntaryInfo: {
        tr: 'Gönüllü açıklama için hangi çerçeveyi kullanıyorsunuz? CDP, GRI, TCFD veya diğer çerçeveleri belirtirseniz rapor bu çerçeveyle uyumlu notlar içerecek.',
        en: 'For voluntary disclosure, which framework are you using? If you specify CDP, GRI, TCFD or other frameworks, the report will include relevant notes.',
      },
    },
    next: 'A7',
  },
  {
    id: 'A7',
    number: 8,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'single_select',
    required: false,
    reportField: 'baseline_exists',
    text: {
      tr: 'Daha önce karbon raporu hazırladınız mı?',
      en: 'Have you prepared a carbon report before?',
    },
    helper: {
      tr: 'Daha önce hazırladıysanız baz yıl karşılaştırması ve trend analizi raporunuza eklenecek.',
      en: 'If you have prepared one before, baseline comparison and trend analysis will be added to your report.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — daha önce hazırladık', en: 'Yes — we prepared one before' } },
      { value: 'no', label: { tr: 'Hayır — ilk raporumuz', en: 'No — this is our first report' } },
      { value: 'skip', label: { tr: 'Atlamak istiyorum', en: 'I want to skip' } },
    ],
    nextByValue: {
      yes: 'A7a',
      no: 'A7b',
      skip: 'A7b',
    },
    systemMessages: {
      yes: {
        tr: 'Baz yılınızı bir sonraki adımda soracağız. Önceki raporunuzdaki veriler varsa karşılaştırmalı analiz yapabiliriz.',
        en: 'We will ask your baseline year in the next step. If you have previous report data, we can create comparative analysis.',
      },
    },
  },
  {
    id: 'A7a',
    number: '8a',
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'year_select',
    required: false,
    conditionalRequired: { questionId: 'A7', equals: 'yes' },
    reportField: 'baseline_year',
    text: {
      tr: 'Baz yılınız hangi yıl?',
      en: 'What is your baseline year?',
    },
    placeholder: {
      tr: 'Baz yılı seçin',
      en: 'Select baseline year',
    },
    helper: {
      tr: 'Baz yıl, emisyon trendlerinizi kıyaslayacağınız referans yıldır. Genellikle en eski güvenilir veri yılı seçilir.',
      en: 'The baseline year is the reference year used to compare your emissions trend. Usually, the earliest reliable data year is selected.',
    },
    options: Array.from({ length: 11 }, (_, i) => CURRENT_YEAR - 11 + i).map((year) => ({
      value: String(year),
      label: { tr: String(year), en: String(year) },
    })),
    validateAgainst: {
      questionId: 'A4',
      rule: 'less_than',
      messageSame: {
        tr: 'Baz yıl ile raporlama yılı aynı olamaz. Lütfen daha önceki bir yıl seçin.',
        en: 'Baseline year and reporting year cannot be the same. Please select an earlier year.',
      },
      messageAfter: {
        tr: 'Baz yıl, raporlama yılından önce olmalıdır.',
        en: 'Baseline year must be before the reporting year.',
      },
    },
    systemMessages: {
      selected: {
        tr: 'Baz yıl olarak seçilen yıl belirlendi. Bu yıla ait emisyon verilerinizi raporun sonunda girmenizi isteyeceğiz.',
        en: 'Baseline year selected. We will ask you to enter emission data for this year at the end of the report flow.',
      },
    },
    next: 'A7b',
  },
  {
    id: 'A7b',
    number: 9,
    stage: 1,
    block: 'A',
    isoRef: 'ISO 14064-1 §9.3.1',
    type: 'compound',
    // Every field is optional: an inventory is valid without any of them, and
    // the report prints "Not declared" for whatever is left blank. They are
    // asked together because they are all the same kind of thing — what the
    // report states about the organization on its first page.
    required: false,
    reportField: 'company.iso_declaration',
    text: {
      tr: 'Raporda yer alacak kuruluş bilgilerini tamamlayın.',
      en: 'Complete the organization details that appear in your report.',
    },
    helper: {
      tr: 'Bu alanlar tam ISO 14064-1 raporunun "Kuruluş Bilgileri" tablosunda yayımlanır. Tamamı isteğe bağlıdır — boş bırakılanlar raporda "Beyan edilmedi" olarak görünür ve daha sonra Şirket Ayarları’ndan da doldurulabilir.',
      en: 'These are published in the "Organizational Information" table of the full ISO 14064-1 report. All are optional — anything left blank appears there as "Not declared", and can be filled in later from Company Settings.',
    },
    fields: [
      {
        id: 'registered_address',
        type: 'text',
        subtype: 'multi_line',
        required: false,
        maxLength: 500,
        label: { tr: 'Kayıtlı adres', en: 'Registered address' },
        placeholder: { tr: 'Kuruluşun ticaret sicilinde kayıtlı adresi', en: 'The address the legal entity is registered at' },
      },
      {
        id: 'tax_office',
        type: 'text',
        required: false,
        maxLength: 150,
        label: { tr: 'Vergi dairesi', en: 'Tax office' },
        placeholder: { tr: 'Vergi numarasının bağlı olduğu daire', en: 'The office the tax number is registered with' },
      },
      {
        id: 'trade_registry_number',
        type: 'text',
        required: false,
        maxLength: 100,
        label: { tr: 'Ticaret sicil numarası', en: 'Trade registry number' },
      },
      {
        id: 'telephone',
        type: 'text',
        required: false,
        maxLength: 50,
        label: { tr: 'Telefon', en: 'Telephone' },
        // An example in the company's own country (read when shown, once the
        // screen has set the company's HQ country).
        placeholder: {
          get tr() { return `Örn: ${phoneExample(companyCountry, true)}`; },
          get en() { return `e.g. ${phoneExample(companyCountry, false)}`; },
        },
        format: 'phone',
      },
      {
        id: 'website',
        type: 'text',
        required: false,
        maxLength: 255,
        label: { tr: 'İnternet sitesi', en: 'Website' },
        placeholder: { tr: 'Örn: www.sirketiniz.com.tr', en: 'e.g. www.yourcompany.com' },
        format: 'website',
      },
      {
        id: 'inventory_declaration_scope',
        type: 'text',
        subtype: 'multi_line',
        required: false,
        maxLength: 1000,
        label: { tr: 'Envanter beyanına dahil edilecek kapsam', en: 'Scope to be included in the inventory declaration' },
        placeholder: {
          tr: 'Bu envanterin kapsadığı faaliyetler — boş bırakılırsa ana faaliyet tanımınız kullanılır',
          en: 'The activities this inventory covers — your main activity description is used if left blank',
        },
      },
      {
        id: 'environmental_regulations',
        type: 'text',
        subtype: 'multi_line',
        required: false,
        maxLength: 2000,
        label: { tr: 'Uyulması gereken çevre mevzuatı', en: 'Environmental regulations to comply with' },
        placeholder: { tr: 'Her satıra bir mevzuat', en: 'One regulation per line' },
      },
      {
        id: 'certificates',
        type: 'text',
        subtype: 'multi_line',
        required: false,
        maxLength: 2000,
        label: { tr: 'Sahip olunan sertifikalar', en: 'Certificates held' },
        placeholder: {
          tr: 'Her satıra bir sertifika, örn. ISO 9001:2015 Kalite Yönetim Sistemi',
          en: 'One per line, e.g. ISO 9001:2015 Quality Management Systems',
        },
      },
    ],
    systemMessages: {
      selected: {
        tr: 'Kuruluş bilgileri kaydedildi. Bu bilgiler raporunuzun ilk tablosunda yer alacak.',
        en: 'Organization details saved. These appear in the first table of your report.',
      },
    },
    next: 'B1',
  },

  // ── BLOCK B ─ Activity Profile ─────────────────────────────────────────────
  {
    id: 'B1',
    number: 10,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    subtype: 'searchable',
    required: true,
    reportField: 'company.nace_sector',
    text: {
      tr: 'Şirketinizin ana sektörü nedir?',
      en: 'What is the primary sector of your company?',
    },
    placeholder: {
      tr: 'Sektör adı veya NACE kodu yazın...',
      en: 'Type sector name or NACE code...',
    },
    helper: {
      tr: 'NACE kodunuzu bilmiyorsanız sektörünüzü yazmaya başlayın, sistem eşleşen seçenekleri gösterir. Bu seçim hangi soruların sorulacağını belirler.',
      en: 'If you don\'t know your NACE code, start typing your sector and the system will show matching options. This selection determines which questions will be asked.',
    },
    options: [
      { value: 'NACE_A', label: { tr: 'NACE A — Tarım, ormancılık, balıkçılık', en: 'NACE A — Agriculture, forestry and fishing' }, cluster: 'agriculture' },
      { value: 'NACE_B', label: { tr: 'NACE B — Madencilik ve taş ocakçılığı', en: 'NACE B — Mining and quarrying' }, cluster: 'mining' },
      { value: 'NACE_C', label: { tr: 'NACE C — İmalat / Üretim', en: 'NACE C — Manufacturing' }, cluster: 'manufacturing' },
      { value: 'NACE_D', label: { tr: 'NACE D — Elektrik, gaz, buhar üretimi ve dağıtımı', en: 'NACE D — Electricity, gas, steam and air conditioning supply' }, cluster: 'energy' },
      { value: 'NACE_E', label: { tr: 'NACE E — Su temini, kanalizasyon, atık yönetimi', en: 'NACE E — Water supply, sewerage, waste management' }, cluster: 'utilities' },
      { value: 'NACE_F', label: { tr: 'NACE F — İnşaat', en: 'NACE F — Construction' }, cluster: 'construction' },
      { value: 'NACE_G', label: { tr: 'NACE G — Toptan ve perakende ticaret', en: 'NACE G — Wholesale and retail trade' }, cluster: 'services' },
      { value: 'NACE_H', label: { tr: 'NACE H — Ulaştırma ve depolama', en: 'NACE H — Transportation and storage' }, cluster: 'logistics' },
      { value: 'NACE_I', label: { tr: 'NACE I — Konaklama ve yiyecek-içecek', en: 'NACE I — Accommodation and food service' }, cluster: 'services' },
      { value: 'NACE_J', label: { tr: 'NACE J — Bilgi ve iletişim / Yazılım / BT', en: 'NACE J — Information and communication / Software / IT' }, cluster: 'services' },
      { value: 'NACE_K', label: { tr: 'NACE K — Finans ve sigortacılık', en: 'NACE K — Financial and insurance activities' }, cluster: 'finance' },
      { value: 'NACE_L', label: { tr: 'NACE L — Gayrimenkul faaliyetleri', en: 'NACE L — Real estate activities' }, cluster: 'services' },
      { value: 'NACE_M', label: { tr: 'NACE M — Mesleki, bilimsel ve teknik faaliyetler', en: 'NACE M — Professional, scientific and technical activities' }, cluster: 'services' },
      { value: 'NACE_N', label: { tr: 'NACE N — İdari ve destek hizmetleri', en: 'NACE N — Administrative and support services' }, cluster: 'services' },
      { value: 'NACE_O', label: { tr: 'NACE O — Kamu yönetimi ve savunma', en: 'NACE O — Public administration and defence' }, cluster: 'public' },
      { value: 'NACE_P', label: { tr: 'NACE P — Eğitim', en: 'NACE P — Education' }, cluster: 'public' },
      { value: 'NACE_Q', label: { tr: 'NACE Q — Sağlık ve sosyal hizmetler', en: 'NACE Q — Human health and social work' }, cluster: 'public' },
      { value: 'NACE_R', label: { tr: 'NACE R — Kültür, sanat, eğlence', en: 'NACE R — Arts, entertainment and recreation' }, cluster: 'services' },
      { value: 'NACE_SU', label: { tr: 'NACE S–U — Diğer hizmet faaliyetleri', en: 'NACE S–U — Other service activities' }, cluster: 'services' },
    ],
    validate: {
      requiredMessage: {
        tr: 'Lütfen şirketinizin ana sektörünü seçin.',
        en: 'Please select the primary sector of your company.',
      },
    },
    systemMessages: {
      NACE_C: {
        tr: 'İmalat sektörü seçildi. Proses emisyonları dahil tüm Kapsam 1 kategorileri için sorular gelecek. Üretim süreçlerinize dair teknik bilgilere ihtiyaç duyabiliriz.',
        en: 'Manufacturing sector selected. Questions will cover all Scope 1 categories including process emissions. We may need technical information about your production processes.',
      },
      NACE_G: {
        tr: 'Hizmet sektörü seçildi. Proses emisyon soruları atlanacak. Enerji, seyahat ve tedarik zinciri odaklı ilerleyeceğiz.',
        en: 'Service sector selected. Process emission questions will be skipped. We will focus on energy, travel and supply chain.',
      },
      NACE_K: {
        tr: 'Finans sektörü seçildi. Kapsam 3 Kategori 15 (Finansal Yatırımlar) için PCAF standardı uygulanacak.',
        en: 'Finance sector selected. PCAF standard will be applied for Scope 3 Category 15 (Financial Investments).',
      },
    },
    next: 'B2',
  },
  {
    id: 'B2',
    number: 11,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'multi_line',
    required: true,
    maxLength: 200,
    reportField: 'company.organization_description',
    text: {
      tr: 'Şirketinizin ana faaliyetini kısaca tanımlayın.',
      en: 'Briefly describe your company\'s main business activity.',
    },
    placeholder: {
      tr: 'Örn: Kurumsal eğitim ve danışmanlık hizmetleri sunuyoruz. İstanbul merkezli, yurt içi müşterilere hizmet veriyoruz.',
      en: 'Example: We provide corporate training and consulting services, headquartered in Istanbul, serving domestic clients.',
    },
    helper: {
      tr: 'ISO 14064-1 raporunun "Kuruluş Tanımı" bölümünde aynen kullanılacak. Sade ve açıklayıcı bir cümle yeterli. En fazla 200 karakter.',
      en: 'It is used verbatim in the "Organization Description" section of the ISO 14064-1 report. A simple and clear sentence is sufficient. Maximum 200 characters.',
    },
    validate: {
      requiredMessage: {
        tr: 'Faaliyet tanımı zorunludur. Kısa bir cümle yeterli.',
        en: 'Activity description is required. A short sentence is sufficient.',
      },
      maxLengthMessage: {
        tr: 'En fazla 200 karakter girebilirsiniz. Lütfen metni kısaltın.',
        en: 'Maximum 200 characters allowed. Please shorten the text.',
      },
    },
    next: 'B3',
  },
  {
    id: 'B3',
    number: 12,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'company.employee_count_band',
    text: {
      tr: 'Toplam çalışan sayınız nedir?',
      en: 'What is your total number of employees?',
    },
    placeholder: {
      tr: 'Çalışan sayısı aralığını seçin',
      en: 'Select employee count range',
    },
    helper: {
      tr: 'Raporlama yılı sonu itibarıyla tam zamanlı eşdeğer (FTE) çalışan sayınızı seçin. Bu bilgi Kapsam 3 çalışan ulaşım hesaplarında kullanılacak.',
      en: 'Select the full-time equivalent (FTE) employee count as of the end of the reporting year. Used for Scope 3 employee commuting calculations.',
    },
    options: [
      { value: '1_50', label: { tr: '1–50 çalışan', en: '1–50 employees' }, band: 'micro' },
      { value: '51_250', label: { tr: '51–250 çalışan', en: '51–250 employees' }, band: 'small' },
      { value: '251_1000', label: { tr: '251–1.000 çalışan', en: '251–1,000 employees' }, band: 'medium' },
      { value: '1001_5000', label: { tr: '1.001–5.000 çalışan', en: '1,001–5,000 employees' }, band: 'large' },
      { value: '5000_plus', label: { tr: '5.000+ çalışan', en: '5,000+ employees' }, band: 'enterprise' },
    ],
    validate: {
      requiredMessage: {
        tr: 'Lütfen çalışan sayısı aralığını seçin.',
        en: 'Please select the employee count range.',
      },
    },
    systemMessages: {
      '1001_5000': {
        tr: 'Büyük bir organizasyonunuz var. Çalışan ulaşım hesapları için lokasyon bazlı dağılım soracağız — bu daha doğru bir sonuç verecek.',
        en: 'You have a large organization. We will ask for location-based distribution for employee commuting calculations — this will give a more accurate result.',
      },
      '5000_plus': {
        tr: 'Büyük bir organizasyonunuz var. Çalışan ulaşım hesapları için lokasyon bazlı dağılım soracağız — bu daha doğru bir sonuç verecek.',
        en: 'You have a large organization. We will ask for location-based distribution for employee commuting calculations — this will give a more accurate result.',
      },
    },
    next: 'B4',
  },
  {
    id: 'B4',
    number: 13,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'numeric',
    required: true,
    maxLength: 6,
    numericOnly: true,
    reportField: 'company.facility_count',
    text: {
      tr: 'Kaç farklı fiziksel lokasyonda faaliyet gösteriyorsunuz?',
      en: 'How many physical locations does your company operate from?',
    },
    placeholder: { tr: 'Örn: 3', en: 'Example: 3' },
    helper: {
      tr: 'Ofis, fabrika, depo, şube gibi tüm fiziksel lokasyonları sayın. Her lokasyon için ayrı emisyon verisi gireceksiniz. Bu sayı Aşama 2\'ye otomatik taşınacak.',
      en: 'Count all physical locations including offices, factories, warehouses, and branches. You will enter separate emission data for each. This number is carried over to Stage 2 automatically.',
    },
    validate: {
      requiredMessage: { tr: 'Lokasyon sayısı zorunludur.', en: 'Location count is required.' },
      formatMessage: { tr: 'Lütfen yalnızca rakam girin.', en: 'Please enter digits only.' },
      maxLengthMessage: { tr: 'En fazla 6 karakter girin.', en: 'Maximum 6 characters allowed.' },
      minValue: 1,
      minValueMessage: { tr: 'En az 1 tesis girilmelidir.', en: 'At least 1 facility must be entered.' },
      maxValue: 10000,
      maxValueMessage: { tr: 'Gerçekçi bir tesis sayısı girin.', en: 'Enter a realistic number of facilities.' },
    },
    next: 'B5',
  },
  {
    id: 'B5',
    number: 14,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'multi_select',
    required: true,
    reportField: 'company.location_types',
    text: {
      tr: 'Bu lokasyonların türleri neler?',
      en: 'What types of locations does your company operate?',
    },
    helper: {
      tr: 'Birden fazla seçebilirsiniz. Seçimleriniz hangi emisyon kaynaklarının sorulacağını belirler. Fabrika seçerseniz endüstriyel proses soruları eklenir, veri merkezi seçerseniz PUE sorusu gelir.',
      en: 'You may select multiple options. Your selections determine which emission sources will be asked. Selecting factory adds industrial process questions; selecting data center adds a PUE question.',
    },
    options: [
      { value: 'office', label: { tr: 'Ofis', en: 'Office' } },
      { value: 'factory', label: { tr: 'Fabrika / Üretim tesisi', en: 'Factory / Production facility' } },
      { value: 'warehouse', label: { tr: 'Depo / Lojistik merkezi', en: 'Warehouse / Logistics center' } },
      { value: 'field', label: { tr: 'Saha / Açık alan operasyonu', en: 'Field / Outdoor operations' } },
      { value: 'datacenter', label: { tr: 'Veri Merkezi', en: 'Data Center' } },
      { value: 'retail', label: { tr: 'Perakende mağaza / Showroom', en: 'Retail store / Showroom' } },
      { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir lokasyon türü seçin.', en: 'Please select at least one location type.' },
    },
    systemMessages: {
      factory: {
        tr: 'Üretim tesisi seçildi. Endüstriyel proses emisyonları ve ağır makine kullanımı için ek sorular gelecek.',
        en: 'Production facility selected. Additional questions about industrial process emissions and heavy machinery will be added.',
      },
      datacenter: {
        tr: 'Veri merkezi seçildi. Enerji verimliliği (PUE) için ek soru eklenecek — bu değer elektrik emisyonlarını doğrudan etkiler.',
        en: 'Data center selected. An additional question about energy efficiency (PUE) will be added — this directly affects electricity emissions.',
      },
    },
    next: 'B6',
  },
  {
    id: 'B6',
    number: 15,
    stage: 1,
    block: 'B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: false,
    reportField: 'company.revenue_band',
    text: {
      tr: 'Yıllık ciro aralığınız nedir? (İsteğe bağlı)',
      en: 'What is your approximate annual revenue range? (Optional)',
    },
    placeholder: {
      tr: 'Ciro aralığını seçin veya atlayın',
      en: 'Select revenue range or skip',
    },
    helper: {
      tr: 'Bu bilgi Kapsam 3 materyalite analizi için kullanılır. Paylaşmak istemezseniz atlayabilirsiniz — yalnızca hangi kategorilerin öncelikli sorulacağını etkiler.',
      en: 'This information is used for Scope 3 materiality analysis. You may skip — it only affects which categories will be prioritized.',
    },
    options: [
      { value: 'under_1m', label: { tr: '1 Milyon TL\'nin altı', en: 'Under 1 Million TRY' }, band: 'micro' },
      { value: '1m_10m', label: { tr: '1–10 Milyon TL', en: '1–10 Million TRY' }, band: 'small' },
      { value: '10m_100m', label: { tr: '10–100 Milyon TL', en: '10–100 Million TRY' }, band: 'medium' },
      { value: '100m_1b', label: { tr: '100 Milyon – 1 Milyar TL', en: '100 Million – 1 Billion TRY' }, band: 'large' },
      { value: 'over_1b', label: { tr: '1 Milyar TL ve üzeri', en: '1 Billion TRY and above' }, band: 'enterprise' },
      { value: 'skip', label: { tr: 'Atlamak istiyorum', en: 'I want to skip' } },
    ],
    systemMessages: {
      '100m_1b': {
        tr: 'Büyük ölçekli şirketiniz için Kapsam 3\'ün tüm 15 kategorisini değerlendirmenizi öneririz. Bu daha kapsamlı ama çok daha güvenilir bir rapor anlamına gelir.',
        en: 'For your large-scale company, we recommend evaluating all 15 Scope 3 categories. This means a more comprehensive but much more reliable report.',
      },
      over_1b: {
        tr: 'Büyük ölçekli şirketiniz için Kapsam 3\'ün tüm 15 kategorisini değerlendirmenizi öneririz. Bu daha kapsamlı ama çok daha güvenilir bir rapor anlamına gelir.',
        en: 'For your large-scale company, we recommend evaluating all 15 Scope 3 categories. This means a more comprehensive but much more reliable report.',
      },
      skip: {
        tr: 'Ciro bilgisi girilmedi. Kapsam 3 kategori önceliklendirmesi için ilerleyen adımda manuel seçim yapmanızı isteyeceğiz.',
        en: 'Revenue information not entered. We will ask you to make a manual selection for Scope 3 category prioritization in a later step.',
      },
    },
    next: 'C1',
  },

  // ── BLOCK C ─ Structural Information ──────────────────────────────────────
  {
    id: 'C1',
    number: 16,
    stage: 1,
    block: 'C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'company.has_subsidiaries',
    text: {
      tr: 'Bağlı şirket veya iştirakiniz var mı?',
      en: 'Does your company have any subsidiaries or affiliates?',
    },
    helper: {
      tr: 'Bağlı şirket veya iştiraklerin olması durumunda her biri için organizasyon sınırı testi yapılacak. Bu ISO 14064-1\'in zorunlu kıldığı bir adım.',
      en: 'If you have subsidiaries or affiliates, an organizational boundary test will be conducted for each. This is a mandatory step under ISO 14064-1.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      yes: {
        tr: 'Her bağlı şirket veya iştirak için Aşama 2\'de organizasyon sınırı testi yapacağız. Bu, ISO 14064-1 §5.1\'in zorunlu kıldığı bir adım — hangi şirketlerin rapora dahil edileceğini birlikte belirleyeceğiz.',
        en: 'We will conduct an organizational boundary test for each subsidiary or affiliate in Stage 2. This is mandatory under ISO 14064-1 §5.1 — we will determine together which companies are included in the report.',
      },
    },
    next: 'C2',
  },
  {
    id: 'C2',
    number: 17,
    stage: 1,
    block: 'C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'company.has_international_ops',
    text: {
      tr: 'Yurt dışında operasyonunuz var mı?',
      en: 'Does your company have any international operations?',
    },
    helper: {
      tr: 'Yurt dışı tesis, şube veya çalışanınız varsa her ülke için farklı emisyon faktörleri kullanılacak. Bu özellikle elektrik emisyonlarını önemli ölçüde etkiler.',
      en: 'If you have overseas facilities, branches or employees, different emission factors will be used for each country. This significantly affects electricity emissions in particular.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      yes: {
        tr: 'Yurt dışı operasyonlarınız için her ülkenin elektrik şebeke emisyon faktörü ayrıca uygulanacak. Örneğin Fransa\'daki bir tesisiniz Türkiye\'dekinden çok farklı bir elektrik emisyon faktörüne sahip olabilir.',
        en: 'The electricity grid emission factor of each country will be applied separately for your international operations. For example, a facility in France may have a very different electricity emission factor than one in Turkey.',
      },
    },
    next: 'C3',
  },
  {
    id: 'C3',
    number: 18,
    stage: 1,
    block: 'C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'company.has_franchise_jv',
    text: {
      tr: 'Franchise veya ortak girişim (JV) var mı?',
      en: 'Does your company have any franchise agreements or joint ventures?',
    },
    helper: {
      tr: 'Franchise veriyorsanız veya ortak girişiminiz varsa operasyonel kontrol testi gerekir. Bu, emisyonların kimin raporuna gireceğini belirler.',
      en: 'If you have franchise agreements or joint ventures, an operational control test is required. This determines whose report the emissions will be included in.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      yes: {
        tr: 'Franchise veya ortak girişimde operasyonel kontrolü elinde bulunduran taraf tüm emisyonları raporlar. Aşama 2\'de bu kontrolün kimde olduğunu birlikte belirleyeceğiz.',
        en: 'The party holding operational control of a franchise or joint venture reports all emissions. We will determine in Stage 2 who holds this control.',
      },
    },
    next: 'D2',
  },

  // ── BLOCK D ─ Reporting Preferences ───────────────────────────────────────
  {
    id: 'D2',
    number: 19,
    stage: 1,
    block: 'D',
    isoRef: 'ISO 14064-1 §6.2',
    type: 'info',
    required: false,
    reportField: null,
    text: {
      tr: 'Kapsam 2 hesaplama metodolojisi hakkında bilgi',
      en: 'Information about Scope 2 calculation methodology',
    },
    helper: {
      tr: 'Bu versiyon yalnızca konum bazlı (location-based) Kapsam 2 metodolojisini desteklemektedir. Bu yöntemde elektrik emisyonları, tesisinizin bulunduğu bölgenin ortalama şebeke emisyon faktörü kullanılarak hesaplanır. Piyasa bazlı (market-based) metodoloji — yenilenebilir enerji sertifikalarını dikkate alan yöntem — ileride eklenecektir.',
      en: 'This version supports only the location-based Scope 2 methodology. Electricity emissions are calculated using the average grid emission factor of the region where your facility is located. The market-based methodology — which accounts for renewable energy certificates — will be added in the future.',
    },
    systemMessages: {
      onLoad: {
        tr: 'Konum bazlı yöntem uygulanacak. Aşama 4\'te tesis başına elektrik tüketiminizi girmeniz yeterli olacak.',
        en: 'Location-based method will be applied. In Stage 4, entering electricity consumption per facility will be sufficient.',
      },
    },
    next: 'D3',
  },
  {
    id: 'D3',
    number: 20,
    stage: 1,
    block: 'D',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'report.boundary_approach',
    text: {
      tr: 'Hangi organizasyon sınırı yaklaşımını kullanacaksınız?',
      en: 'Which organizational boundary approach will you use?',
    },
    helper: {
      tr: 'Bu seçim hangi tesislerinizin ve bağlı şirketlerinizin rapora dahil edileceğini belirler. Emin değilseniz "Operasyonel Kontrol" ile devam edin — en yaygın kullanılan yaklaşım budur.',
      en: 'This selection determines which of your facilities and subsidiaries will be included in the report. If unsure, continue with "Operational Control" — it is the most widely used approach.',
    },
    options: [
      {
        value: 'operational_control',
        label: { tr: 'Operasyonel Kontrol (Önerilen)', en: 'Operational Control (Recommended)' },
        description: {
          tr: 'Operasyonel politikaları siz belirleyen tüm tesisler dahil edilir. En yaygın yaklaşım.',
          en: 'All facilities where you set operational policies are included. The most common approach.',
        },
      },
      {
        value: 'financial_control',
        label: { tr: 'Finansal Kontrol', en: 'Financial Control' },
        description: {
          tr: 'Finansal ve operasyonel politikaları yönetme yetkisi olduğunuz birimler dahil edilir. Genellikle konsolide finansal tablolarla örtüşür.',
          en: 'Units where you have authority to manage financial and operating policies are included. Generally aligns with consolidated financial statements.',
        },
      },
      {
        value: 'equity_share',
        label: { tr: 'Hisse Payı', en: 'Equity Share' },
        description: {
          tr: 'Her tesisten hisse oranınız kadar emisyon payı alınır. Ortak girişimlerde kullanılır.',
          en: 'Emissions are allocated proportionally based on your equity share in each facility. Used for joint ventures.',
        },
      },
    ],
    validate: {
      requiredMessage: {
        tr: 'Lütfen organizasyon sınırı yaklaşımını seçin. Emin değilseniz "Operasyonel Kontrol" ile devam edebilirsiniz.',
        en: 'Please select the organizational boundary approach. If unsure, you can continue with "Operational Control".',
      },
    },
    systemMessages: {
      operational_control: {
        tr: 'Operasyonel kontrol: Şirketin operasyonel politikalarını yönetme yetkisine sahip olduğu tüm işletmeler envantere dahil edilir.',
        en: 'Operational control: All operations where the company has authority to introduce and implement its operating policies are included.',
      },
      financial_control: {
        tr: 'Finansal kontrol: Şirketin finansal ve operasyonel politikalarını yönetme yetkisine sahip olduğu işletmeler dahil edilir.',
        en: 'Financial control: Operations where the company has the ability to direct the financial and operating policies are included.',
      },
      equity_share: {
        tr: 'Hisse Payı yaklaşımı seçildi. Bir sonraki aşamada her tesis ve bağlı şirket için hisse oranınızı girmenizi isteyeceğiz. Emisyonlar bu orana göre orantılı hesaplanacak.',
        en: 'Equity Share approach selected. In the next stage, we will ask you to enter your equity share for each facility and subsidiary. Emissions will be calculated proportionally.',
      },
    },
    next: 'D4',
  },
  {
    id: 'D4',
    number: 21,
    stage: 1,
    block: 'D',
    isoRef: 'ISO 14064-1 §6.1',
    type: 'single_select',
    required: true,
    reportField: 'report.scope3_approach',
    text: {
      tr: 'Kapsam 3 kapsamını nasıl belirlemek istersiniz?',
      en: 'How would you like to determine the scope of your Scope 3 reporting?',
    },
    helper: {
      tr: 'Materyalite bazlı yaklaşım şirketinize en önemli kategorileri öne çıkarır — daha hızlı ve verimli. Tam 15 kategori ise kapsamlı ama daha uzun sürer.',
      en: 'The materiality-based approach highlights the most important categories for your company — faster and more efficient. Full 15 categories is comprehensive but takes longer.',
    },
    options: [
      {
        value: 'materiality',
        label: { tr: 'Materyalite Bazlı (Önerilen)', en: 'Materiality-Based (Recommended)' },
        description: {
          tr: 'Sektörünüz ve büyüklüğünüze göre materyel kategoriler öne çıkar, düşük öncelikli kategoriler arka planda kalır. Daha hızlı ve pratik.',
          en: 'Material categories are highlighted based on your sector and size; lower priority categories stay in the background. Faster and more practical.',
        },
      },
      {
        value: 'full',
        label: { tr: 'Tam 15 Kategori', en: 'Full 15 Categories' },
        description: {
          tr: 'Kapsam 3\'ün tüm 15 kategorisi eksiksiz sorulur. Daha kapsamlı rapor, daha uzun sürer.',
          en: 'All 15 Scope 3 categories are asked in full. More comprehensive report, takes longer.',
        },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen Kapsam 3 yaklaşımını seçin.', en: 'Please select the Scope 3 approach.' },
    },
    systemMessages: {
      materiality_no_revenue: {
        tr: 'Ciro bilgisi girilmediği için materyalite hesabı yalnızca sektör (NACE) bazlı yapılacak. Bu yeterli bir başlangıç noktasıdır.',
        en: 'Since no revenue information was entered, materiality calculation will be based on sector (NACE) only. This is a sufficient starting point.',
      },
      full: {
        tr: 'Tüm 15 Kapsam 3 kategorisi sorulacak. Bazı kategoriler için veri olmayabilir — bu normaldir. Veri olmayan kategorileri atlayabilir veya "veri yok" olarak işaretleyebilirsiniz.',
        en: 'All 15 Scope 3 categories will be asked. There may be no data for some categories — this is normal. You can skip or mark them as "no data".',
      },
      complete: {
        tr: 'Harika! Aşama 1 tamamlandı. Şimdi organizasyon sınırınızı belirlemek için Aşama 2\'ye geçiyoruz.',
        en: 'Great! Stage 1 is complete. We are now moving to Stage 2 to define your organizational boundary.',
      },
    },
    next: '2A-0',
  },

  // ── STAGE 2 ─ Organizational Boundary ────────────────────────────────────
  {
    id: '2A-0',
    number: 22,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'info',
    required: false,
    text: {
      tr: 'Aşama 2: Organizasyon Sınırı',
      en: 'Stage 2: Organizational Boundary',
    },
    helper: {
      tr: 'Bu aşamada GHG envanterinize dahil edilecek organizasyon birimlerini, tesisleri ve faaliyetleri belirleyeceğiz. Seçtiğiniz konsolidasyon yaklaşımı (operasyonel kontrol, finansal kontrol veya hisse oranı) esas alınacak.',
      en: 'In this stage, we will define the organizational units, facilities, and activities included in your GHG inventory. The consolidation approach you selected (operational control, financial control, or equity share) will be applied.',
    },
    next: '2A-1',
  },
  {
    id: '2A-1',
    number: 23,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'numeric',
    required: true,
    reportField: 'org_boundary.facility_count',
    prefillFrom: 'B4',
    text: {
      tr: 'Kaç fiziksel tesisiniz var? (B4\'ten otomatik gelir)',
      en: 'How many physical facilities do you have? (auto-filled from B4)',
    },
    placeholder: {
      tr: 'Örn: 3',
      en: 'e.g. 3',
    },
    helper: {
      tr: 'Şirketinizin sahibi olduğu veya operasyonel kontrolünü elinde bulundurduğu tüm fiziksel konumları (fabrika, ofis, depo, vb.) sayınız. Bir önceki soruda verilen değer otomatik doldurulur.',
      en: 'Count all physical locations (factory, office, warehouse, etc.) owned or under operational control of your company. The value entered earlier is auto-filled.',
    },
    validate: {
      requiredMessage: { tr: 'Lütfen tesis sayısını girin.', en: 'Please enter the number of facilities.' },
      minValue: 1,
      minValueMessage: { tr: 'En az 1 tesis girilmelidir.', en: 'At least 1 facility must be entered.' },
    },
    systemMessages: {
      filled: {
        tr: 'Tesis sayısı alındı. Şimdi her tesis için ad ve ülke bilgisini gireceğiz.',
        en: 'Facility count received. We will now enter the name and country for each facility.',
      },
    },
    loopType: 'per_facility',
    loopNext: '2A-2',
    next: '2A-2',
  },
  {
    // Was a single free-text field ("name — country" typed as one string).
    // Question Map splits this into 2A-2-name (string) + 2A-2-country
    // (select, triggers_field: site_ef_country, advisor_approval: true) —
    // country must be a real, parseable value because it drives two things
    // downstream: (1) which national grid EF this site's Scope 2 electricity
    // uses, and (2) the advisor-approval check for an overseas site being
    // added while C2 (has_international_ops) = No. Neither is possible to
    // do reliably against free text.
    id: '2A-2',
    number: 24,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'compound',
    required: true,
    loopSource: '2A-1',
    loopNext: '2A-3',
    reportField: 'org_boundary.facilities[N].name_country',
    text: {
      tr: '[Tesis N] Tesisin adı ve bulunduğu ülke nedir?',
      en: '[Facility N] What is the name and country of this facility?',
    },
    helper: {
      tr: 'Tesisin tanımlayıcı adını girin ve bulunduğu ülkeyi seçin. Ülke, bu tesisin elektrik şebeke emisyon faktörünü belirler. Türkiye\'deki bir tesis için şebeke bağlantısını (iletim / dağıtım) da seçin: resmi faktör buna göre değişir. Bağlantı türü fatura veya sözleşmede açıkça belirtilmemişse "Bilmiyorum"u seçin ve elektrik şirketinden ya da tesis sorumlusundan teyit alın; o zamana kadar bu tesisin elektriği hesaplanmaz, beklemede kalır. Veri girişi rolündeyseniz seçtiğiniz bağlantı yönetici onaylayınca uygulanır.',
      en: "Enter the facility's identifying name and select the country it is located in. Country determines this site's electricity grid emission factor. For a facility in Turkey also choose the grid connection (transmission / distribution): the official factor depends on it. If the connection type is not clearly stated on the bill or contract, choose \"I don't know\" and confirm it with the electricity company or the person responsible for the facility; until then this facility's electricity is not calculated and stays pending. If you have the data-entry role, the connection you choose is applied once an approver accepts it.",
    },
    fields: [
      {
        id: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Tesis adı', en: 'Facility name' },
        placeholder: { tr: 'Örn: İstanbul Genel Merkezi', en: 'e.g. Istanbul Headquarters' },
      },
      {
        id: 'country',
        type: 'select',
        required: true,
        label: { tr: 'Ülke', en: 'Country' },
        renderAs: 'native_select',
        options: COUNTRY_SELECT_OPTIONS,
      },
      {
        // The official Turkish electricity consumption factor depends on the
        // grid connection (ETKB: transmission 0.436, distribution 0.469);
        // without it the facility's electricity waits.
        id: 'grid_connection',
        type: 'select',
        required: true,
        conditionalOn: 'country',
        conditionalOnValue: ['TR'],
        label: { tr: 'Elektrik şebeke bağlantısı', en: 'Electricity grid connection' },
        renderAs: 'native_select',
        options: [
          { value: 'distribution', label: { tr: 'Dağıtım şebekesi (çoğu tesis — OG/AG aboneliği)', en: 'Distribution grid (most sites — MV/LV supply)' } },
          { value: 'transmission', label: { tr: 'İletim şebekesi (doğrudan TEİAŞ / YG bağlantısı)', en: 'Transmission grid (direct TEİAŞ / HV connection)' } },
          // Owner's decision: not knowing it is an answer; the facility's
          // electricity waits (not calculated) until the connection is known.
          { value: 'unknown', label: { tr: 'Bilmiyorum (teyit edilecek — elektrik beklemede kalır)', en: "I don't know (to be confirmed — electricity stays pending)" } },
        ],
      },
    ],
    validate: {
      requiredMessage: { tr: 'Tesis adı, ülkesi ve (Türkiye için) şebeke bağlantısı zorunludur.', en: 'Facility name, country and (for Turkey) the grid connection are required.' },
    },
    next: '2A-3',
  },
  {
    id: '2A-3',
    number: 25,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'single_line',
    required: true,
    maxLength: 200,
    loopSource: '2A-1',
    loopNext: '2A-4',
    reportField: 'org_boundary.facilities[N].activity_type',
    text: {
      tr: '[Tesis N] Bu tesis ne tür faaliyet yürütüyor?',
      en: '[Facility N] What type of activity does this facility carry out?',
    },
    placeholder: {
      tr: 'Örn: Üretim / montaj, Genel merkez ofisi, Lojistik deposu',
      en: 'e.g. Manufacturing / assembly, Head office, Logistics warehouse',
    },
    helper: {
      tr: 'Tesisin ana faaliyetini kısaca tanımlayın (üretim, ofis, depo, Ar-Ge vb.). Bu bilgi kapsam sınırı açıklamasında kullanılır.',
      en: 'Briefly describe the main activity of the facility (manufacturing, office, warehouse, R&D, etc.). Used in the scope boundary description.',
    },
    validate: {
      requiredMessage: { tr: 'Faaliyet türü zorunludur.', en: 'Activity type is required.' },
      maxLengthMessage: { tr: 'En fazla 200 karakter girilebilir.', en: 'Maximum 200 characters allowed.' },
    },
    next: '2A-4',
  },
  {
    // Same fix as 2A-2: name+country split into a real compound field
    // instead of one free-text string, so country (2A-4-country) is a
    // parseable value again.
    id: '2A-4',
    number: 26,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'compound',
    // repeatable — a company can have several subsidiaries.
    repeatable: true,
    required: false,
    conditionalShow: { questionId: 'C1', includesValue: 'yes' },
    reportField: 'org_boundary.subsidiaries[N].name_country',
    text: {
      tr: 'Bağlı şirket veya iştiraklerin adı ve ülkesi nedir?',
      en: 'What is the name and country of your subsidiary or affiliate?',
    },
    helper: {
      tr: 'Her bağlı şirket veya iştirak için adını ve ülkesini girin. Birden fazlaysa "+ Başka Ekle" ile ekleyin.',
      en: 'Enter the name and country of each subsidiary or affiliate. If there are several, add them with "+ Add Another".',
    },
    fields: [
      {
        id: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Bağlı şirket adı', en: 'Subsidiary name' },
        placeholder: { tr: 'Örn: XYZ Lojistik A.Ş.', en: 'e.g. XYZ Logistics Ltd.' },
      },
      {
        id: 'country',
        type: 'select',
        required: false,
        label: { tr: 'Ülke', en: 'Country' },
        renderAs: 'native_select',
        options: COUNTRY_SELECT_OPTIONS,
      },
    ],
    next: '2A-5',
  },
  {
    id: '2A-5',
    number: 27,
    stage: 2,
    block: '2A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'numeric',
    required: false,
    conditionalShow: { questionId: 'D3', includesValue: 'equity_share' },
    reportField: 'org_boundary.subsidiaries[N].equity_pct',
    text: {
      tr: 'Bu bağlı şirketteki hisse oranınız nedir? (%)',
      en: 'What is your equity share in this subsidiary? (%)',
    },
    placeholder: {
      tr: 'Örn: 60',
      en: 'e.g. 60',
    },
    helper: {
      tr: 'Hisse Payı yaklaşımında, bir bağlı şirketteki emisyonlar sahip olduğunuz hisse oranıyla orantılı olarak raporunuza dahil edilir. Örneğin %60 hisseniz varsa o şirketin toplam emisyonlarının %60\'ı sizin envanterinizde görünür.\n\nBu bilgiyi şirketin ana sözleşmesinden veya hissedarlık tescil belgelerinden bulabilirsiniz.\n\nYalnızca D3 sorusunda "Hisse Payı (Equity Share)" yaklaşımını seçtiyseniz bu soru aktif olur.',
      en: 'Under the Equity Share approach, a subsidiary\'s emissions are included in your inventory proportional to your ownership stake. For example, if you own 60% of a subsidiary, 60% of its total emissions appear in your inventory.\n\nYou can find this figure in the company\'s articles of association or shareholder registry documents.\n\nThis question is only active if you selected "Equity Share" as your consolidation approach in question D3.',
    },
    validate: {
      minValue: 0,
      maxValue: 100,
      rangeMessage: { tr: 'Hisse oranı 0–100 arasında olmalıdır.', en: 'Equity share must be between 0 and 100.' },
    },
    units: ['%'],
    next: '2B-OC1',
  },
  {
    id: '2B-OC1',
    number: 28,
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: 'D3', includesValue: 'operational_control' },
    reportField: 'org_boundary.facilities[N].sets_op_policies',
    text: {
      tr: 'Tesislerinizde operasyonel politikaları siz mi belirliyorsunuz?',
      en: 'Do you set the operational policies at your facilities?',
    },
    helper: {
      tr: 'Operasyonel kontrol yaklaşımında envantere yalnızca operasyonel politikalarını belirleme yetkisine sahip olduğunuz tesisler dahil edilir. Bu soru tanımladığınız tüm tesisler için geçerlidir: yetkinizin olmadığı bir tesis varsa "Hayır" seçin.',
      en: 'Under the operational control approach, only facilities where you have the authority to set operating policies are included. This question covers all the facilities you listed: if there is one where you lack this authority, choose "No".',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tüm tesislerde politikaları biz belirliyoruz', en: 'Yes — we set the policies at all facilities' } },
      { value: 'no', label: { tr: 'Hayır — en az bir tesiste bu yetkimiz yok', en: 'No — we lack this authority at one or more facilities' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      yes: {
        tr: 'Tesisleriniz operasyonel kontrol kapsamında envantere dahil edilecek.',
        en: 'Your facilities will be included in the inventory under operational control.',
      },
      no: {
        tr: 'Şimdi hangi tesislerde bu yetkinizin olmadığını ve gerekçesini soracağız.',
        en: 'Next we ask at which facilities you lack this authority, and why.',
      },
    },
    // "No" used to go straight on: which facility was never asked, and the
    // 2C exclusion questions the message promises never appeared.
    nextByValue: {
      yes: '2B-OC2',
      no: '2B-OC1a',
    },
    next: '2B-OC2',
  },
  {
    id: '2B-OC1a',
    number: '28a',
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'org_boundary.no_operational_control_sites',
    text: {
      tr: 'Hangi tesislerde operasyonel politikaları siz belirlemiyorsunuz?',
      en: 'At which facilities do you not set the operating policies?',
    },
    helper: {
      tr: 'Tanımladığınız tesislerden seçin; birden fazlaysa "+ Başka Ekle" ile ekleyin. Gerekçeyi sonraki sorularda belirteceksiniz.',
      en: 'Choose from the facilities you defined; add more with "+ Add Another". You give the reason in the next questions.',
    },
    fields: [
      { id: 'facility', type: 'text', optionsFrom: 'facilities', required: true, label: { tr: 'Tesis', en: 'Facility' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen en az bir tesis seçin.', en: 'Please choose at least one facility.' } },
    next: '2B-FC1',
  },
  {
    id: '2B-OC2',
    number: 29,
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: '2B-OC1', includesValue: 'yes' },
    reportField: 'org_boundary.facilities[N].daily_ops_manager',
    text: {
      tr: 'Tesislerinizde günlük operasyonları kim yönetiyor?',
      en: 'Who manages the day-to-day operations at your facilities?',
    },
    helper: {
      tr: 'Günlük operasyon yönetimi, envanter sınırının doğru kurulması açısından önemlidir. En uygun seçeneği seçin.',
      en: 'Day-to-day operations management is important for correctly establishing the inventory boundary. Select the most applicable option.',
    },
    options: [
      { value: 'central_mgmt', label: { tr: 'Merkezi yönetim (ana şirket)', en: 'Central management (parent company)' } },
      { value: 'local_mgmt', label: { tr: 'Yerel yönetim (her tesisin kendisi)', en: 'Local management (each facility)' } },
      { value: 'shared', label: { tr: 'Paylaşımlı yönetim', en: 'Shared management' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    next: '2B-FC1',
  },
  {
    id: '2B-FC1',
    number: 30,
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: 'D3', includesValue: 'financial_control' },
    reportField: 'org_boundary.facilities[N].in_consolidated_statements',
    text: {
      tr: 'Tesisleriniz konsolide finansal tablolarınızda yer alıyor mu?',
      en: 'Are your facilities included in your consolidated financial statements?',
    },
    helper: {
      tr: 'Finansal kontrol yaklaşımında yalnızca konsolide finansal tablolarda yer alan birimler envantere dahil edilir.',
      en: 'Under the financial control approach, only entities included in consolidated financial statements are added to the inventory.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tümü konsolide tablolarda yer alıyor', en: 'Yes — all are in the consolidated statements' } },
      { value: 'no', label: { tr: 'Hayır — en az biri konsolide tablolarda yer almıyor', en: 'No — one or more are not in the consolidated statements' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      yes: {
        tr: 'Tesisleriniz finansal kontrol kapsamında envantere dahil edilecek.',
        en: 'Your facilities will be included in the inventory under financial control.',
      },
      no: {
        tr: 'Konsolide tablolarda yer almayan tesisler finansal kontrol kapsamı dışında tutulacak.',
        en: 'Facilities not in the consolidated statements will be excluded from the financial control scope.',
      },
    },
    nextByValue: {
      yes: '2B-FC2',
      no: '2B-EQ1',
    },
    next: '2B-FC2',
  },
  {
    id: '2B-FC2',
    number: 31,
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: '2B-FC1', includesValue: 'yes' },
    reportField: 'org_boundary.facilities[N].has_fin_op_authority',
    text: {
      tr: 'Tesislerinizde finansal ve operasyonel politikaları belirleme yetkisi sizde mi?',
      en: 'Do you have the authority to set financial and operating policies at your facilities?',
    },
    helper: {
      tr: 'Finansal kontrol, yalnızca finansal VE operasyonel politikaları yönetme yetkisine sahip olduğunuz tesisleri kapsar.',
      en: 'Financial control covers only facilities where you have the authority to manage both financial AND operating policies.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — her ikisi de bende', en: 'Yes — I have both' } },
      { value: 'no', label: { tr: 'Hayır — tam yetkim yok', en: 'No — I do not have full authority' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    next: '2B-EQ1',
  },
  {
    id: '2B-EQ1',
    number: 32,
    stage: 2,
    block: '2B',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'numeric',
    required: false,
    conditionalShow: { questionId: 'D3', includesValue: 'equity_share' },
    prefillFrom: '2A-5',
    reportField: 'org_boundary.facilities[N].equity_pct',
    text: {
      tr: '[Her varlık] Bu varlıktaki hisse oranınız (2A-5\'ten otomatik)',
      en: '[Each asset] Your equity share in this asset (auto-filled from 2A-5)',
    },
    placeholder: {
      tr: 'Örn: 75',
      en: 'e.g. 75',
    },
    helper: {
      tr: 'Hisse Payı yaklaşımı seçildiğinde bu varlığa ait emisyonlar girilen oran kadar envantere yansıtılır. 2A-5\'te girilen değer otomatik doldurulur.',
      en: 'When the Equity Share approach is selected, emissions from this asset are reflected in the inventory proportional to the entered rate. Auto-filled from 2A-5.',
    },
    validate: {
      minValue: 0,
      maxValue: 100,
      rangeMessage: { tr: 'Hisse oranı 0–100 arasında olmalıdır.', en: 'Equity share must be between 0 and 100.' },
    },
    units: ['%'],
    next: '2C-1',
  },
  {
    id: '2C-1',
    number: 33,
    stage: 2,
    block: '2C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: false,
    // Was keyed to 'org_boundary.any_exclusions', which no question sets, so
    // these were never asked. Shown when a facility is outside operational control.
    conditionalShow: { questionId: '2B-OC1', equals: 'no' },
    reportField: 'org_boundary.exclusions[N].reason_category',
    text: {
      tr: 'Bu tesisleri neden envanter sınırı dışında tutuyorsunuz?',
      en: 'Why are you leaving these facilities out of the inventory boundary?',
    },
    helper: {
      tr: 'ISO 14064-1, kapsam dışı bırakılan her varlık için gerekçe belgelenmesini zorunlu kılar. En uygun kategoriyi seçin.',
      en: 'ISO 14064-1 requires documented justification for every excluded asset. Select the most applicable category.',
    },
    options: [
      { value: 'no_control', label: { tr: 'Kontrol/sahiplik bulunmuyor', en: 'No control / ownership' } },
      { value: 'no_data', label: { tr: 'Emisyon verisi mevcut değil', en: 'Emission data not available' } },
      { value: 'immaterial', label: { tr: 'Materyal değil (düşük emisyon büyüklüğü)', en: 'Not material (low emission magnitude)' } },
      { value: 'operational_boundary', label: { tr: 'Operasyonel sınır dışında', en: 'Outside operational boundary' } },
      { value: 'sold_divested', label: { tr: 'Satıldı / elden çıkarıldı', en: 'Sold / divested' } },
      { value: 'other', label: { tr: 'Diğer (açıklama ekle)', en: 'Other (add explanation)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen dışlama gerekçe kategorisini seçin.', en: 'Please select the exclusion reason category.' },
    },
    next: '2C-2',
  },
  {
    id: '2C-2',
    number: 34,
    stage: 2,
    block: '2C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: false,
    // Was keyed to 'org_boundary.any_exclusions', which no question sets, so
    // these were never asked. Shown when a facility is outside operational control.
    conditionalShow: { questionId: '2B-OC1', equals: 'no' },
    reportField: 'org_boundary.exclusions[N].magnitude',
    text: {
      tr: 'Bu tesislerin tahmini emisyon büyüklüğü nedir?',
      en: 'What is the estimated emission size of these facilities?',
    },
    helper: {
      tr: 'Kesin değer bilinmese de yaklaşık büyüklük, materyal olmayan dışlamaların belgelenmesi için gereklidir (ISO 14064-1 §5.1).',
      en: 'Even if the exact value is unknown, an approximate magnitude is required to document immaterial exclusions (ISO 14064-1 §5.1).',
    },
    options: [
      { value: 'very_low', label: { tr: 'Çok düşük (< 1 tCO2e / yıl)', en: 'Very low (< 1 tCO2e / year)' } },
      { value: 'low', label: { tr: 'Düşük (1–10 tCO2e / yıl)', en: 'Low (1–10 tCO2e / year)' } },
      { value: 'medium', label: { tr: 'Orta (10–100 tCO2e / yıl)', en: 'Medium (10–100 tCO2e / year)' } },
      { value: 'high', label: { tr: 'Yüksek (> 100 tCO2e / yıl)', en: 'High (> 100 tCO2e / year)' } },
    ],
    systemMessages: {
      high: {
        tr: 'Uyarı: Yüksek emisyonlu bir varlığın kapsam dışı bırakılması raporun materyalitesini olumsuz etkileyebilir. ISO 14064-1 kapsamında gerekçenizi dikkatlice belgeleyin.',
        en: 'Warning: Excluding a high-emission asset may negatively affect the materiality of the report. Document your justification carefully under ISO 14064-1.',
      },
    },
    next: '2C-3',
  },
  {
    id: '2C-3',
    number: 35,
    stage: 2,
    block: '2C',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: false,
    // Was keyed to 'org_boundary.any_exclusions', which no question sets, so
    // these were never asked. Shown when a facility is outside operational control.
    conditionalShow: { questionId: '2B-OC1', equals: 'no' },
    reportField: 'org_boundary.exclusions[N].future_inclusion_plan',
    text: {
      tr: 'Bu tesisleri ileride rapora dahil etmeyi düşünüyor musunuz?',
      en: 'Do you plan to include these facilities in future reports?',
    },
    helper: {
      tr: 'İlerideki raporlama planınızı belirtmek, paydaşlara şeffaflık sağlar ve sürekli iyileştirme taahhüdünü gösterir.',
      en: 'Indicating your future reporting plan provides transparency to stakeholders and demonstrates a commitment to continuous improvement.',
    },
    options: [
      { value: 'yes_next_year', label: { tr: 'Evet — gelecek rapor döneminde dahil edilecek', en: 'Yes — will be included in the next reporting period' } },
      { value: 'yes_future', label: { tr: 'Evet — ileride dahil etmeyi planlıyorum (belirli yıl yok)', en: 'Yes — planning to include in the future (no specific year)' } },
      { value: 'no', label: { tr: 'Hayır — dahil etme planım yok', en: 'No — no plans to include' } },
    ],
    systemMessages: {
      yes_next_year: {
        tr: 'Gelecek yıl dahil etme planı kaydedildi. Bir sonraki raporlama döneminde bu varlık envantere eklenecek.',
        en: 'Next-year inclusion plan recorded. This asset will be added to the inventory in the next reporting period.',
      },
      complete: {
        tr: 'Organizasyon sınırı tanımlandı. Şimdi Kapsam 1 (Doğrudan) emisyonlarını girmeye başlayacağız.',
        en: 'Organizational boundary defined. We will now begin entering Scope 1 (Direct) emissions.',
      },
    },
    next: 'SCOPE-GROUPING',
  },
  {
    // Asked once per report, right before Scope 1 begins. Purely a presentation
    // choice — it does not change which questions get asked, only whether the
    // Scope 2 intro screen (4-GİRİŞ) is shown as its own break (see the
    // nextId override in CarbonAIPage.jsx's submit handler) and how the
    // progress sidebar groups the two stages (see ProgressSidebar).
    id: 'SCOPE-GROUPING',
    number: 36,
    stage: 2,
    block: '2C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'org_boundary.scope_grouping',
    text: {
      tr: 'Kapsam 1 ve Kapsam 2 sorularını nasıl yanıtlamak istersiniz?',
      en: 'How would you like to answer the Scope 1 and Scope 2 questions?',
    },
    helper: {
      tr: 'Kapsam 1 ve 2 birlikte sorulur (önerilen). Kapsam 3 her zaman ayrı bir bölüm olarak devam eder.',
      en: 'Scope 1 and 2 are asked together (recommended). Scope 3 always continues as a separate section.',
    },
    options: [
      {
        value: 'combined',
        label: { tr: 'Birlikte (önerilen)', en: 'Together (recommended)' },
        description: {
          tr: 'Kapsam 1 ve Kapsam 2 aralarında ayrım yapılmadan tek bir akış olarak sorulur. Kapsam 3 ayrı kalır.',
          en: 'Scope 1 and Scope 2 are asked as one continuous flow. Scope 3 remains separate.',
        },
      },
      {
        value: 'separate',
        label: { tr: 'Ayrı ayrı', en: 'Separately' },
        description: {
          tr: 'Kapsam 1 tamamlandıktan sonra Kapsam 2\'ye ayrı bir bölüm olarak geçilir.',
          en: 'Scope 2 begins as its own separate section after Scope 1 is complete.',
        },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    next: '3-GİRİŞ',
  },

  // ── STAGE 3 ─ Scope 1 Emissions ───────────────────────────────────────────
  {
    id: '3-GİRİŞ',
    number: 37,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'info',
    required: false,
    text: {
      tr: 'Kapsam 1 Giriş Ekranı — Doğrudan kontrol ettiğiniz emisyon kaynaklarını keşfedelim.',
      en: 'Scope 1 Introduction — Let\'s identify your direct emission sources.',
    },
    helper: {
      tr: 'Kapsam 1, şirketinizin sahip olduğu veya kontrol ettiği kaynaklardan doğrudan atmosfere salınan emisyonları kapsar. 4 kategori sırayla sorulacak: Sabit Yanma · Hareketli Yanma · Proses Emisyonları · Kaçak Emisyonlar. Önemli: Kiralık araçlar ve kiralık binaların enerji kullanımı bu kapsamın dışındadır — onlar ilerleyen aşamalarda Kapsam 3\'te ele alınacak.',
      en: 'Scope 1 covers direct GHG emissions from sources owned or controlled by your company. 4 categories will be asked in sequence: Stationary Combustion · Mobile Combustion · Process Emissions · Fugitive Emissions. Note: Rented vehicles and energy use of rented buildings are excluded — they will be covered in Scope 3.',
    },
    next: '3A-0',
  },
  {
    id: '3A-0',
    number: 38,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.stationary_combustion.exists',
    text: {
      tr: 'Sabit bir noktada yakıt yakan herhangi bir sisteminiz var mı?',
      en: 'Do you have any stationary combustion equipment?',
    },
    helper: {
      tr: 'Kazan, fırın, jeneratör, ısıtma sistemi gibi sabit bir noktada yakıt yakan her ekipman bu kapsamda. Hareketli araçlar bir sonraki bölümde sorulacak.',
      en: 'Any equipment that burns fuel at a fixed point — boilers, furnaces, generators, heating systems. Mobile vehicles will be asked in the next section.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '3A-1',
      no: '3B-0',
    },
    next: '3B-0', // safe fallback for skip-loop (conditionalShow hidden path)
    systemMessages: {
      yes: {
        tr: 'Sabit yanma ekipmanlarınızı katalogdan seçeceğiz. Her ekipman için yakıt türü ve tüketim miktarını soracağız.',
        en: 'We will select your stationary combustion equipment from a catalog. We will ask for fuel type and consumption amount for each equipment.',
      },
    },
  },
  {
    id: '3A-1',
    number: 39,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'multi_select',
    subtype: 'searchable_catalog',
    required: true,
    reportField: 'scope1.stationary_combustion.equipment_list',
    loopType: 'per_equipment',
    loopNext: '3A-2',
    text: {
      tr: 'Sabit yanma ekipmanlarınız hangileri?',
      en: 'Which stationary combustion equipment do you have?',
    },
    placeholder: {
      tr: 'Ekipman adı veya türü arayın...',
      en: 'Search equipment name or type...',
    },
    helper: {
      tr: 'Listede olmayan bir ekipmanınız varsa "Diğer" seçeneğini kullanın. Her seçilen ekipman için ayrı bir veri girişi yapacaksınız.',
      en: 'If you have equipment not in the list, use the "Other" option. You will enter separate data for each selected equipment.',
    },
    options: [
      { value: 'EQ-3A-01', label: { tr: 'EQ-3A-01 — Sıcak su kazanı', en: 'EQ-3A-01 — Hot water boiler' }, defaultFuels: ['Doğalgaz', 'Fuel oil', 'LPG'] },
      { value: 'EQ-3A-02', label: { tr: 'EQ-3A-02 — Buhar kazanı', en: 'EQ-3A-02 — Steam boiler' }, defaultFuels: ['Doğalgaz', 'Fuel oil', 'Kömür'] },
      { value: 'EQ-3A-03', label: { tr: 'EQ-3A-03 — Kızgın yağ kazanı', en: 'EQ-3A-03 — Thermal oil boiler' }, defaultFuels: ['Doğalgaz', 'Fuel oil'] },
      { value: 'EQ-3A-04', label: { tr: 'EQ-3A-04 — Kombi / duvar tipi kazan', en: 'EQ-3A-04 — Combi / wall-mounted boiler' }, defaultFuels: ['Doğalgaz', 'LPG'] },
      { value: 'EQ-3A-05', label: { tr: 'EQ-3A-05 — Kojenerasyon (CHP) sistemi', en: 'EQ-3A-05 — Cogeneration (CHP) system' }, defaultFuels: ['Doğalgaz'] },
      { value: 'EQ-3A-06', label: { tr: 'EQ-3A-06 — Isı pompası (fosil destekli hibrit)', en: 'EQ-3A-06 — Heat pump (fossil-hybrid)' }, defaultFuels: ['Doğalgaz'] },
      // One generator type: the fuel is asked for each equipment at 3A-4, so
      // "diesel", "natural gas" and "portable" generators were the same
      // choice (owner's request, 2026-12-17). EQ-3A-08 and EQ-3A-09 are
      // retired, not deleted: an inventory that chose one keeps it (see
      // selectableOptions).
      { value: 'EQ-3A-07', label: { tr: 'EQ-3A-07 — Jeneratör', en: 'EQ-3A-07 — Generator' }, defaultFuels: ['Motorin', 'Doğalgaz'] },
      { value: 'EQ-3A-08', label: { tr: 'EQ-3A-08 — Doğalgaz jeneratörü', en: 'EQ-3A-08 — Natural gas generator' }, defaultFuels: ['Doğalgaz'], retired: true },
      { value: 'EQ-3A-09', label: { tr: 'EQ-3A-09 — Seyyar jeneratör', en: 'EQ-3A-09 — Portable generator' }, defaultFuels: ['Motorin', 'Benzin'], retired: true },
      { value: 'EQ-3A-10', label: { tr: 'EQ-3A-10 — Endüstriyel fırın (genel)', en: 'EQ-3A-10 — Industrial furnace (general)' }, defaultFuels: ['Doğalgaz', 'Fuel oil'] },
      { value: 'EQ-3A-11', label: { tr: 'EQ-3A-11 — Tünel / döner fırın', en: 'EQ-3A-11 — Tunnel / rotary kiln' }, defaultFuels: ['Doğalgaz', 'Kömür'] },
      { value: 'EQ-3A-12', label: { tr: 'EQ-3A-12 — Kurutma fırını / spray dryer', en: 'EQ-3A-12 — Drying oven / spray dryer' }, defaultFuels: ['Doğalgaz'] },
      { value: 'EQ-3A-13', label: { tr: 'EQ-3A-13 — Ergitme / döküm fırını', en: 'EQ-3A-13 — Melting / casting furnace' }, defaultFuels: ['Doğalgaz', 'Fuel oil'] },
      { value: 'EQ-3A-14', label: { tr: 'EQ-3A-14 — Isıl işlem fırını', en: 'EQ-3A-14 — Heat treatment furnace' }, defaultFuels: ['Doğalgaz'] },
      { value: 'EQ-3A-15', label: { tr: 'EQ-3A-15 — Flare (yakma bacası)', en: 'EQ-3A-15 — Flare stack' }, defaultFuels: ['Doğalgaz', 'Diğer fosil yakıt'] },
      { value: 'EQ-3A-16', label: { tr: 'EQ-3A-16 — Rejeneratif termal oksidatör (RTO)', en: 'EQ-3A-16 — Regenerative thermal oxidizer (RTO)' }, defaultFuels: ['Doğalgaz'] },
      { value: 'EQ-3A-17', label: { tr: 'EQ-3A-17 — Pişirme / sterilizasyon fırını', en: 'EQ-3A-17 — Cooking / sterilization oven' }, defaultFuels: ['Doğalgaz', 'LPG'] },
      { value: 'EQ-3A-18', label: { tr: 'EQ-3A-18 — Buhar kazanı (tekstil/boya)', en: 'EQ-3A-18 — Steam boiler (textile/dyeing)' }, defaultFuels: ['Doğalgaz', 'Fuel oil'] },
      { value: 'EQ-3A-19', label: { tr: 'EQ-3A-19 — Endüstriyel çamaşırhane kazanı', en: 'EQ-3A-19 — Industrial laundry boiler' }, defaultFuels: ['Doğalgaz'] },
      { value: 'EQ-3A-20', label: { tr: 'EQ-3A-20 — Endüstriyel mutfak ocağı', en: 'EQ-3A-20 — Industrial kitchen stove' }, defaultFuels: ['Doğalgaz', 'LPG'] },
      { value: 'EQ-3A-21', label: { tr: 'EQ-3A-21 — Sıcak hava jeneratörü', en: 'EQ-3A-21 — Hot air generator' }, defaultFuels: ['Doğalgaz', 'Fuel oil'] },
      { value: 'EQ-3A-22', label: { tr: 'EQ-3A-22 — Radyan ısıtıcı (yakıtlı)', en: 'EQ-3A-22 — Radiant heater (fuel-fired)' }, defaultFuels: ['Doğalgaz', 'LPG'] },
      { value: 'EQ-3A-23', label: { tr: 'EQ-3A-23 — Atık yakma fırını', en: 'EQ-3A-23 — Waste incineration furnace' }, defaultFuels: ['Diğer fosil yakıt'] },
      { value: 'EQ-3A-24', label: { tr: 'EQ-3A-24 — Biyokütle / pellet kazanı', en: 'EQ-3A-24 — Biomass / pellet boiler' }, defaultFuels: ['Biyokütle / Odun pellet'] },
      { value: 'EQ-3A-25', label: { tr: 'EQ-3A-25 — Yakıtlı forklift ısıtıcısı', en: 'EQ-3A-25 — Fuel-fired forklift heater' }, defaultFuels: ['LPG', 'Doğalgaz'] },
      { value: 'EQ-3A-99', label: { tr: 'EQ-3A-99 — Diğer (listede yok)', en: 'EQ-3A-99 — Other (not in list)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir ekipman seçin.', en: 'Please select at least one equipment item.' },
    },
    systemMessages: {
      // Key must match the option value exactly (hyphens, not underscores)
      'EQ-3A-99': {
        tr: 'Ekipman adını ve yakıt türünü giriniz. Bu ekipman incelemeye alınacak ve onaylanırsa standart listeye eklenecek.',
        en: 'Please enter the equipment name and fuel type. This equipment will be reviewed and if approved, added to the standard list.',
      },
    },
    next: '3A-1a',
  },
  {
    id: '3A-1a',
    number: 40,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'text',
    subtype: 'single_line',
    required: false,
    maxLength: 150,
    conditionalShow: { questionId: '3A-1', includesValue: 'EQ-3A-99' },
    reportField: 'scope1.stationary_combustion.other_equipment_name',
    text: {
      tr: '[EQ-3A-99] Ekipman adı ve yakıt türü nedir?',
      en: '[EQ-3A-99] What is the equipment name and fuel type?',
    },
    placeholder: {
      tr: 'Ekipman adı: Örn: Katalitik yakıcı | Yakıt: Doğalgaz',
      en: 'Equipment name: e.g. Catalytic combustor | Fuel: Natural gas',
    },
    helper: {
      tr: 'Ekipmanı mümkün olduğunca spesifik tanımlayın. Bu bilgi sistem yöneticileri tarafından incelenecek. Bu aşamada DEFRA varsayılan EF uygulanacak.',
      en: 'Describe the equipment as specifically as possible. This information will be reviewed by administrators. DEFRA default EF will be applied at this stage.',
    },
    validate: {
      maxLengthMessage: { tr: 'Ekipman açıklaması en fazla 150 karakter olabilir.', en: 'Equipment description must be at most 150 characters.' },
    },
    next: '3A-2',
  },
  {
    id: '3A-2',
    number: 41,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    // Was a single equipment_loop free-text field ("Adet: 2 | Tesis: İstanbul
    // Ofisi") — nothing stopped a user typing non-numeric text into the count
    // ("a" was accepted as-is), and the count could never be read back out
    // programmatically. Split into a compound, same fix as 2A-2 (name+country)
    // and 3D-4 (refill+capacity).
    type: 'compound',
    loopSource: '3A-1',
    loopNext: '3A-2b',
    required: true,
    reportField: 'scope1.stationary_combustion.equipment_details',
    text: {
      tr: '[Ekipman adı] — Kaç adet ve hangi tesiste?',
      en: '[Equipment name] — How many units and at which site?',
    },
    helper: {
      tr: 'Aynı türde birden fazla ekipmanınız varsa toplam adedi girin. Farklı tesislerdeyse en çok bulunduğu tesisi seçin — yakıt tüketimi sonraki sorularda yakıt türüne göre toplam olarak girilir, bu seçim hesaplamayı değiştirmez. Bu tipteki ekipmanların yakıtı veya kapasitesi farklıysa kaç farklı grup olduğunu yazın — sonraki sorular her grup için ayrı sorulur.',
      en: 'If you have several units of the same type, enter the total count. If they are at different sites, choose the site where most of them are — fuel use is entered later as a total per fuel, so this choice does not change the calculation. If units of this type differ in fuel or capacity, enter how many groups there are — the next questions are asked once per group.',
    },
    fields: [
      {
        id: 'unit_count',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Adet', en: 'Number of units' },
        placeholder: { tr: 'Örn: 2', en: 'e.g. 2' },
      },
      {
        id: 'site',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Tesis', en: 'Site' },
        placeholder: { tr: 'Örn: İstanbul Ofisi', en: 'e.g. Istanbul Office' },
        // A pick-list of the facilities named in 2A-2 when there are any
        // (resolveFieldOptions); typed text only as a fallback.
        optionsFrom: 'facilities',
      },
      {
        // Units of one type that differ (fuel, model year, gas …): the
        // questions after this one are asked once per group (groupedLoopItems).
        id: 'group_count',
        type: 'text',
        subtype: 'numeric',
        required: false,
        label: { tr: 'Farklı grup sayısı — opsiyonel (yakıt veya kapasite farklıysa)', en: 'Number of different groups — optional (if fuel or capacity differs)' },
        placeholder: { tr: 'Hepsi aynıysa boş bırakın', en: 'Leave empty if they are all the same' },
        // groupedLoopItems asks at most 20 groups; more used to be cut to 20
        // without a word.
        maxValue: 20,
        rangeMessage: {
          tr: 'En fazla 20 farklı grup girilebilir. Yakıtı ve kullanımı aynı olan birimleri tek grupta toplayın.',
          en: 'At most 20 different groups can be entered. Put units with the same fuel and use in one group.',
        },
      },
    ],
    notAbove: [
      { field: 'group_count', max: 'unit_count', message: { tr: 'Grup sayısı adetten fazla olamaz.', en: 'The number of groups cannot exceed the number of units.' } },
    ],
    validate: {
      requiredMessage: { tr: 'Adet ve tesis zorunludur.', en: 'Count and site are required.' },
    },
    next: '3A-2b',
  },
  {
    // Question Map: 3A-2b (rf.op_control_3a, advisor_approval: true) — was
    // entirely missing. Without it every stationary combustion source was
    // silently assumed to be Scope 1, even when the company doesn't operate
    // the facility (e.g. equipment at a site leased out to a tenant), which
    // belongs in Scope 3 Category 8 (Upstream Leased Assets) instead. Mirrors
    // the same scope-boundary pattern already used by 3B-2 for vehicles.
    id: '3A-2b',
    number: '41b',
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3A-1',
    loopNext: '3A-3',
    required: true,
    reportField: 'scope1.stationary_combustion.op_control',
    // Asked after 3A-2 so the site is already known; pre-answered from 2B-OC1a
    // (sites declared outside operational control) — the user still confirms.
    text: {
      tr: '[Ekipman adı] — Bu ekipmanın bulunduğu tesis üzerinde işletme kontrolünüz var mı?',
      en: '[Equipment name] — Do you have operational control over the facility where this equipment is located?',
    },
    helper: {
      tr: 'İşletme kontrolü: tesisin işletme politikalarını siz belirliyor ve günlük operasyonu siz yönetiyorsanız "Evet". Ekipman kiraya verdiğiniz veya başka bir tarafın işlettiği bir tesisteyse "Hayır" — bu durumda emisyon Kapsam 1 yerine Kapsam 3 Kategori 8\'e (Yukarı Akış Kiralanan Varlıklar) girer.',
      en: 'Operational control: answer "Yes" if you set the facility\'s operating policies and manage day-to-day operations. If the equipment is at a facility you lease out to a tenant or that another party operates, answer "No" — this moves the emissions from Scope 1 to Scope 3 Category 8 (Upstream Leased Assets).',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — işletme kontrolümüz var → Kapsam 1', en: 'Yes — we have operational control → Scope 1' }, scope: 1 },
      { value: 'no', label: { tr: 'Hayır — başka taraf işletiyor → Kapsam 3 (Kategori 8)', en: 'No — another party operates it → Scope 3 (Category 8)' }, scope: 3 },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      no: {
        tr: 'İşletme kontrolünüz olmadığından bu kaynak Kapsam 1\'e dahil edilmeyecek — Kapsam 3 Kategori 8 (Yukarı Akış Kiralanan Varlıklar) altında değerlendirilecek ve danışman onayına gönderilecek.',
        en: 'Since you do not have operational control, this source will not be included in Scope 1 — it will be assessed under Scope 3 Category 8 (Upstream Leased Assets) and sent for advisor approval.',
      },
    },
    next: '3A-3',
  },
  {
    id: '3A-3',
    number: 42,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'equipment_loop',
    loopSource: '3A-1',
    loopNext: '3A-4',
    required: false,
    reportField: 'scope1.stationary_combustion.equipment_capacity',
    text: {
      tr: '[Ekipman adı] — Teknik kapasite nedir?',
      en: '[Equipment name] — What is the technical capacity?',
    },
    placeholder: { tr: 'Örn: 500 kW', en: 'Example: 500 kW' },
    helper: {
      tr: 'Nameplate (etiket) kapasitesi veya teknik belgeden alınan değer. Yanıtlarınızla birlikte yalnızca belgeleme amacıyla kaydedilir; emisyon hesaplamasında veya azaltım analizinde kullanılmaz. Bilmiyorsanız atlayabilirsiniz.',
      en: 'Nameplate capacity or value from technical documentation. It is saved with your answers for documentation only — it is not used in the emissions calculation or in any reduction analysis. You may skip if unknown.',
    },
    units: ['kW', 'kcal/h', 'kg buhar/h', 'MJ/h', 'hp'],
    next: '3A-4',
  },
  {
    id: '3A-4',
    number: 43,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'multi_select',
    loopSource: '3A-1',
    loopNext: '3A-5',
    required: true,
    reportField: 'scope1.stationary_combustion.fuel_types',
    text: {
      tr: '[Ekipman adı] — Hangi yakıt türlerini kullanıyor?',
      en: '[Equipment name] — What fuel types does this equipment use?',
    },
    helper: {
      tr: 'Bu ekipmanın kullandığı yakıtların tümünü seçin — her biri için ayrı tüketim girişi yapacaksınız.',
      en: 'Select every fuel this equipment uses — you will enter separate consumption for each.',
    },
    options: [
      { value: 'natural_gas', label: { tr: 'Doğalgaz', en: 'Natural gas' } },
      { value: 'fuel_oil', label: { tr: 'Fuel oil (No.2, No.6)', en: 'Fuel oil (No.2, No.6)' } },
      { value: 'diesel', label: { tr: 'Motorin / Dizel', en: 'Diesel' } },
      { value: 'lpg', label: { tr: 'LPG', en: 'LPG' } },
      { value: 'coal', label: { tr: 'Kömür', en: 'Coal' } },
      { value: 'biomass', label: { tr: 'Biyokütle / Odun pellet', en: 'Biomass / Wood pellet' } },
      notCalculated({ value: 'other_fossil', label: { tr: 'Diğer fosil yakıt', en: 'Other fossil fuel' } }),
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir yakıt türü seçin.', en: 'Please select at least one fuel type.' },
    },
    systemMessages: {
      biomass: {
        tr: 'Biyokütle CO₂ emisyonları ISO 14064-1 kapsamında Kapsam 1\'de raporlanır, ancak fosil yakıt emisyonlarından ayrı gösterilir.',
        en: 'Biomass CO₂ emissions are reported in Scope 1 under ISO 14064-1, but shown separately from fossil fuel emissions.',
      },
    },
    next: '3A-5',
  },
  {
    id: '3A-5',
    number: 44,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'fuel_loop',
    loopSource: '3A-4',
    loopNext: '3A-5bio',
    required: true,
    reportField: 'scope1.stationary_combustion.consumption',
    text: {
      tr: '[Ekipman] — [Yakıt türü] — Raporlama yılındaki toplam tüketim miktarı nedir?',
      en: '[Equipment] — [Fuel type] — What was the total consumption in the reporting year?',
    },
    placeholder: { tr: 'Örn: 15.000 m³', en: 'Example: 15,000 m³' },
    helper: {
      tr: 'Yıllık toplam tüketim. Fatura verisi en doğru kaynaktır. Bilmiyorsanız tahmini değer girebilirsiniz — bir sonraki soruda nasıl elde ettiğinizi soracağız.',
      en: 'Annual total consumption. Invoice data is the most accurate source. If unknown, you can enter an estimated value — the next question will ask how you obtained it.',
    },
    units: {
      natural_gas: ['m³', 'kWh'],
      fuel_oil: ['litre', 'kg'],
      diesel: ['litre'],
      lpg: ['kg', 'litre'],
      coal: ['ton', 'kg'],
      biomass: ['ton', 'kg', 'kWh'],
      other_fossil: ['litre', 'kg', 'ton'],
    },
    validate: {
      requiredMessage: { tr: 'Lütfen tüketim miktarını girin.', en: 'Please enter the consumption amount.' },
    },
    next: '3A-5bio',
  },
  {
    // Biomass is calculated by its type; its CO₂ is biogenic and reported
    // apart from the scope totals (only the CH₄ and N₂O count in Scope 1).
    id: '3A-5bio',
    number: '44a',
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.stationary_combustion.biomass_type',
    conditionalShow: { questionId: '3A-5', hasKey: 'biomass' },
    text: {
      tr: 'Yaktığınız biyokütle hangisi?',
      en: 'Which biomass do you burn?',
    },
    helper: {
      tr: 'Odun peleti kg veya ton, biyogaz kWh olarak girilir. Biyokütle yanmasının CO₂\'i biyojeniktir: kapsam toplamlarına eklenmez, raporda ayrıca gösterilir; CH₄ ve N₂O Kapsam 1\'e dahil edilir.',
      en: 'Wood pellets are entered in kg or tonnes, biogas in kWh. The CO₂ of burning biomass is biogenic: it is not added to the scope totals but shown separately; its CH₄ and N₂O count in Scope 1.',
    },
    options: [
      { value: 'wood_pellets', label: { tr: 'Odun peleti', en: 'Wood pellets' } },
      { value: 'biogas', label: { tr: 'Biyogaz', en: 'Biogas' } },
      { value: 'other', label: { tr: 'Diğer biyokütle (henüz hesaplanmıyor)', en: 'Other biomass (not calculated yet)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen biyokütle türünü seçin.', en: 'Please choose the biomass type.' },
    },
    next: '3A-6',
  },
  {
    id: '3A-6',
    number: 45,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3A-4',
    // Was 'nextByValue' routed straight to '3A-6a' — but nextByValue is never
    // consulted while a loop question is mid-loop (submitAnswer's loop branch
    // only reads loopNext), so that detour never fired for any fuel type.
    // Point loopNext at 3A-6a instead: once the fuel loop finishes, the
    // conditionalShow skip-walk shows 3A-6a only if any iteration used
    // engineering_estimate/sector_average, else falls through to 3A-EF.
    loopNext: '3A-6a',
    required: true,
    reportField: 'scope1.stationary_combustion.data_source',
    text: {
      tr: '[Yakıt türü] — Tüketim verisi nasıl elde edildi?',
      en: '[Fuel type] — How was this consumption data obtained?',
    },
    helper: {
      tr: 'Veri kaynağı raporunuzda belgelenir. Fatura verisi en güvenilir kaynaktır — mümkünse bunu kullanın.',
      en: 'The data source is documented in your report. Invoice data is the most reliable source — use it if available.',
    },
    options: [
      { value: 'invoice_meter', label: { tr: 'Fatura veya sayaç ölçümü — en doğru yöntem', en: 'Invoice or meter reading — most accurate' }, dataQuality: 'high' },
      { value: 'engineering_estimate', label: { tr: 'Mühendislik hesabı veya tahmin', en: 'Engineering calculation or estimate' }, dataQuality: 'medium' },
      { value: 'sector_average', label: { tr: 'Sektör ortalaması kullanıldı', en: 'Sector average used' }, dataQuality: 'low' },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen veri kaynağını seçin.', en: 'Please select the data source.' },
    },
    systemMessages: {
      sector_average: {
        tr: 'Sektör ortalaması kullanımı veri kalitesini düşürür. Fatura veya sayaç verisi mevcutsa o kaynağı kullanmanızı öneririz.',
        en: 'Using sector averages reduces data quality. If invoice or meter data is available, we recommend using that source.',
      },
    },
    next: '3A-6a',
  },
  {
    id: '3A-6a',
    number: 46,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'text',
    subtype: 'multi_line',
    required: true,
    maxLength: 300,
    conditionalShow: { questionId: '3A-6', inValues: ['engineering_estimate', 'sector_average'] },
    reportField: 'scope1.stationary_combustion.estimation_method',
    text: {
      tr: '[Tahmin / Sektör ortalaması ise] Tahmin yöntemi ve kaynağı nedir?',
      en: '[If estimated] What estimation method and source was used?',
    },
    placeholder: {
      tr: 'Örn: Makine teknik şartnamesinden günlük çalışma saati × nominal tüketim değeri hesaplandı.',
      en: 'Example: Daily operating hours × nominal consumption value calculated from machine technical specifications.',
    },
    helper: {
      tr: 'Bu açıklama raporunuzda "Veri Kalitesi Notları" bölümünde aynen yayınlanacak. Ne kadar açık yazarsanız rapor o kadar güvenilir olur.',
      en: 'This description will be published verbatim in the "Data Quality Notes" section of your report. The clearer you write, the more reliable the report.',
    },
    validate: {
      requiredMessage: { tr: 'Tahmin yöntemi zorunludur. Kısa bir açıklama yeterli.', en: 'Estimation method is required. A short explanation is sufficient.' },
      maxLengthMessage: { tr: 'Açıklama en fazla 300 karakter olabilir.', en: 'Description must be at most 300 characters.' },
    },
    next: '3A-EF',
  },
  {
    id: '3A-EF',
    number: 47,
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.stationary_combustion.supplier_ef',
    text: {
      tr: 'Yakıtlarınız için tedarikçinin emisyon faktörü belgesi var mı?',
      en: 'Do you have a supplier emission factor document for your fuels?',
    },
    helper: {
      tr: 'Tedarikçinizin ısıl değer belgesi, yakıt analiz raporu veya çevre beyanı varsa bu Seviye 1 (en doğru) veri sayılır. Sonraki adımda belge detaylarını gireceksiniz.',
      en: 'A calorific value document, fuel analysis report or environmental declaration from your supplier counts as Level 1 (most accurate) data. You will enter the document details in the next step.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tedarikçi belgesi / ısıl değer beyanı var', en: 'Yes — supplier document / calorific value declaration available' }, efLevel: 1 },
      { value: 'no', label: { tr: 'Hayır — belge yok', en: 'No — no document available' }, efLevel: 2 },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      no: {
        tr: 'Önerilen emisyon faktörü: DEFRA 2023 doğalgaz EF — 0.2023 kg CO₂e/kWh (TTW). Kaynak: DEFRA 2023. Bu değer hesaplamada kullanılacak.',
        en: 'Suggested emission factor: DEFRA 2023 natural gas EF — 0.2023 kg CO₂e/kWh (TTW). Source: DEFRA 2023. This value will be used in the calculation.',
      },
    },
    nextByValue: {
      yes: '3A-EF-a',
      no: '3B-0',
    },
    next: '3B-0',
  },
  {
    id: '3A-EF-a',
    number: '47a',
    stage: 3,
    block: '3A',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'compound',
    required: true,
    reportField: 'scope1.stationary_combustion.ef_document',
    conditionalShow: { questionId: '3A-EF', equals: 'yes' },
    text: {
      tr: 'Tedarikçi emisyon faktörü belgesini girin',
      en: 'Enter supplier emission factor document details',
    },
    helper: {
      tr: 'Tedarikçi belgesindeki emisyon faktörü değerini, birimini, kaynak adını ve yılını girin. Bu bilgiler ISO 14064-1 uyumu için raporunuzda belgelenecek.',
      en: 'Enter the emission factor value, unit, source name and year from the supplier document. This information will be documented in your report for ISO 14064-1 compliance.',
    },
    fields: [
      {
        id: 'ef_value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Emisyon faktörü değeri', en: 'Emission factor value' },
        placeholder: { tr: 'Örn: 0.2023', en: 'e.g. 0.2023' },
      },
      {
        id: 'ef_unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'kgCO2e_kWh', label: { tr: 'kg CO₂e / kWh', en: 'kg CO₂e / kWh' } },
          { value: 'kgCO2e_litre', label: { tr: 'kg CO₂e / litre', en: 'kg CO₂e / litre' } },
          { value: 'kgCO2e_kg', label: { tr: 'kg CO₂e / kg', en: 'kg CO₂e / kg' } },
          { value: 'kgCO2e_m3', label: { tr: 'kg CO₂e / m³', en: 'kg CO₂e / m³' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'ef_source',
        format: 'name',
        type: 'text',
        required: true,
        label: { tr: 'Belge kaynağı (tedarikçi / rapor adı)', en: 'Document source (supplier / report name)' },
        placeholder: { tr: 'Örn: XYZ Doğalgaz A.Ş. — Emisyon Beyanı 2023', en: 'e.g. XYZ Natural Gas Ltd. — Emission Declaration 2023' },
        maxLength: 200,
      },
      {
        id: 'ef_year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Beyan yılı', en: 'Declaration year' },
        placeholder: { tr: 'Örn: 2023', en: 'e.g. 2023' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm EF belge alanlarını doldurun.', en: 'Please fill in all EF document fields.' },
    },
    next: '3B-0',
  },

  {
    id: '3B-0',
    number: 48,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.mobile_combustion.exists',
    text: {
      tr: 'Şirketinizin sahip olduğu veya kontrol ettiği araç, iş makinesi ya da taşıt var mı?',
      en: 'Does your company own or control any vehicles, machinery or vessels?',
    },
    helper: {
      tr: 'Şirkete ait veya finansal kiralamadaki (leasing) araçlar bu kapsamda. Kısa dönem operasyonel kiralık araçlar bu kapsama girmez — onlar Kapsam 3\'te ele alınır.',
      en: 'Company-owned or financial lease (leasing) vehicles are in scope. Short-term operational rental vehicles are not — they are covered in Scope 3.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '3B-1',
      no: '3C-0',
    },
    systemMessages: {
      yes: {
        tr: 'DEFRA emisyon faktörü metodolojisine göre araç tipi, yakıt türü, büyüklük ve kullanım verisi soracağız. Her araç türü için ayrı hesaplama yapılacak.',
        en: 'We will ask for vehicle type, fuel type, size and usage data per DEFRA emission factor methodology. A separate calculation will be made for each vehicle type.',
      },
    },
  },
  {
    id: '3B-1',
    number: 49,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'multi_select',
    subtype: 'searchable_catalog',
    required: true,
    reportField: 'scope1.mobile_combustion.vehicle_list',
    loopType: 'per_vehicle',
    loopNext: '3B-2',
    text: {
      tr: 'Araç tipleriniz hangileri?',
      en: 'What types of vehicles does your company have?',
    },
    placeholder: {
      tr: 'Araç tipi veya ismi arayın...',
      en: 'Search vehicle type or name...',
    },
    helper: {
      tr: 'Araç emisyonu, tükettiği yakıtın türü ve miktarına göre hesaplanır (litre × envanterde seçilen standardın o yıla ait yakıt faktörü); karayolu araçları ve iş makineleri ayrı yakıt faktörü kullanır, aracın büyüklüğü sonucu değiştirmez. Aynı tipte birden fazla aracınız varsa adedi sonraki adımda gireceksiniz.',
      en: 'Vehicle emissions are calculated from the type and amount of fuel used (litres × the fuel factor of the standard chosen for this inventory, for its year); road vehicles and off-road machines use separate fuel factors, and vehicle size does not change the result. If you have multiple vehicles of the same type, you will enter the count in the next step.',
    },
    options: [
      { value: 'EQ-3B-01', label: { tr: 'EQ-3B-01 — Binek araç', en: 'EQ-3B-01 — Passenger car' } },
      { value: 'EQ-3B-02', label: { tr: 'EQ-3B-02 — Minibüs / van (≤9 kişi)', en: 'EQ-3B-02 — Minibus / van (≤9 persons)' } },
      { value: 'EQ-3B-03', label: { tr: 'EQ-3B-03 — Otobüs / servis aracı', en: 'EQ-3B-03 — Bus / shuttle vehicle' } },
      { value: 'EQ-3B-04', label: { tr: 'EQ-3B-04 — Motosiklet', en: 'EQ-3B-04 — Motorcycle' } },
      { value: 'EQ-3B-05', label: { tr: 'EQ-3B-05 — Hafif ticari araç / kamyonet (≤3.5t)', en: 'EQ-3B-05 — Light commercial vehicle / pickup (≤3.5t)' } },
      { value: 'EQ-3B-06', label: { tr: 'EQ-3B-06 — Orta ticari araç (3.5–7.5t)', en: 'EQ-3B-06 — Medium commercial vehicle (3.5–7.5t)' } },
      { value: 'EQ-3B-07', label: { tr: 'EQ-3B-07 — Ağır ticari araç küçük (7.5–17t)', en: 'EQ-3B-07 — Heavy commercial vehicle small (7.5–17t)' } },
      { value: 'EQ-3B-08', label: { tr: 'EQ-3B-08 — Ağır ticari araç orta (17–25t)', en: 'EQ-3B-08 — Heavy commercial vehicle medium (17–25t)' } },
      { value: 'EQ-3B-09', label: { tr: 'EQ-3B-09 — Ağır ticari araç büyük (25–33t)', en: 'EQ-3B-09 — Heavy commercial vehicle large (25–33t)' } },
      { value: 'EQ-3B-10', label: { tr: 'EQ-3B-10 — TIR / artic tır (33t+)', en: 'EQ-3B-10 — Articulated truck (33t+)' } },
      { value: 'EQ-3B-11', label: { tr: 'EQ-3B-11 — Forklift (içten yanmalı)', en: 'EQ-3B-11 — Forklift (internal combustion)' } },
      { value: 'EQ-3B-12', label: { tr: 'EQ-3B-12 — Kepçe / ekskavatör', en: 'EQ-3B-12 — Excavator / backhoe' } },
      { value: 'EQ-3B-13', label: { tr: 'EQ-3B-13 — Buldozer / greyder', en: 'EQ-3B-13 — Bulldozer / grader' } },
      { value: 'EQ-3B-14', label: { tr: 'EQ-3B-14 — Vinç (mobil)', en: 'EQ-3B-14 — Mobile crane' } },
      { value: 'EQ-3B-15', label: { tr: 'EQ-3B-15 — Tarım traktörü / biçerdöver', en: 'EQ-3B-15 — Agricultural tractor / harvester' } },
      { value: 'EQ-3B-16', label: { tr: 'EQ-3B-16 — Beton pompası / mikseri', en: 'EQ-3B-16 — Concrete pump / mixer' } },
      notCalculated({ value: 'EQ-3B-17', label: { tr: 'EQ-3B-17 — Kıyı / iç hat gemisi', en: 'EQ-3B-17 — Coastal / inland waterway vessel' } }),
      notCalculated({ value: 'EQ-3B-18', label: { tr: 'EQ-3B-18 — Feribot / Ro-Ro', en: 'EQ-3B-18 — Ferry / Ro-Ro' } }),
      notCalculated({ value: 'EQ-3B-19', label: { tr: 'EQ-3B-19 — Küçük tekne / hizmet botu', en: 'EQ-3B-19 — Small boat / service vessel' } }),
      notCalculated({ value: 'EQ-3B-20', label: { tr: 'EQ-3B-20 — Kurumsal uçak (jet)', en: 'EQ-3B-20 — Corporate aircraft (jet)' } }),
      notCalculated({ value: 'EQ-3B-21', label: { tr: 'EQ-3B-21 — Helikopter', en: 'EQ-3B-21 — Helicopter' } }),
      notCalculated({ value: 'EQ-3B-22', label: { tr: 'EQ-3B-22 — Dizel lokomotif', en: 'EQ-3B-22 — Diesel locomotive' } }),
      notCalculated({ value: 'EQ-3B-23', label: { tr: 'EQ-3B-23 — Fabrika içi ray aracı', en: 'EQ-3B-23 — Factory rail vehicle' } }),
      notCalculated({ value: 'EQ-3B-99', label: { tr: 'EQ-3B-99 — Diğer (listede yok)', en: 'EQ-3B-99 — Other (not in list)' } }),
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir araç tipi seçin.', en: 'Please select at least one vehicle type.' },
    },
    systemMessages: {
      // Keys must match option values exactly (hyphens). Both aircraft types share
      // the same guidance: corporate aircraft = Scope 1, employee flights = Scope 3 Cat 6.
      'EQ-3B-20': {
        tr: 'Şirkete ait hava taşıtı Kapsam 1\'de raporlanır. Çalışanların iş amaçlı charter dışı uçuşları ise Kapsam 3 Kategori 6\'ya girer. Bu iki kategorinin ayrı tutulması önemli.',
        en: 'Company-owned aircraft is reported in Scope 1. Employee non-charter business flights fall under Scope 3 Category 6. It is important to keep these two categories separate.',
      },
      'EQ-3B-21': {
        tr: 'Şirkete ait hava taşıtı Kapsam 1\'de raporlanır. Çalışanların iş amaçlı charter dışı uçuşları ise Kapsam 3 Kategori 6\'ya girer. Bu iki kategorinin ayrı tutulması önemli.',
        en: 'Company-owned aircraft is reported in Scope 1. Employee non-charter business flights fall under Scope 3 Category 6. It is important to keep these two categories separate.',
      },
    },
    next: '3B-2',
  },
  {
    id: '3B-2',
    number: 50,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3B-1',
    loopNext: '3B-3',
    required: true,
    reportField: 'scope1.mobile_combustion.ownership',
    text: {
      tr: '[Araç tipi] — Mülkiyet durumu nedir?',
      en: '[Vehicle type] — What is the ownership status?',
    },
    helper: {
      tr: 'Bu soru Kapsam 1 ile Kapsam 3 arasındaki sınırı belirler. Doğru yanıtlamak emisyonların doğru kapsama atanması için kritik.',
      en: 'This question defines the boundary between Scope 1 and Scope 3. Answering correctly is critical for assigning emissions to the right scope.',
    },
    options: [
      { value: 'owned', label: { tr: 'Şirkete ait — ruhsat şirkette → Kapsam 1', en: 'Company-owned — registered to company → Scope 1' }, scope: 1 },
      { value: 'financial_lease', label: { tr: 'Finansal kiralama / Uzun dönem leasing — bilançoda varlık kayıtlı → Kapsam 1', en: 'Financial lease / Long-term leasing — asset on balance sheet → Scope 1' }, scope: 1 },
      { value: 'operational_lease', label: { tr: 'Operasyonel kiralama — günlük / haftalık / aylık kiralık → Kapsam 3 (Kategori 13)', en: 'Operational lease — daily / weekly / monthly rental → Scope 3 (Category 13)' }, scope: 3 },
      { value: 'employee_owned', label: { tr: 'Çalışana ait — şirket yakıt veya km ödemesi yapıyor → Kapsam 3 (Kategori 6)', en: 'Employee-owned — company pays fuel or mileage → Scope 3 (Category 6)' }, scope: 3 },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen mülkiyet durumunu seçin.', en: 'Please select ownership status.' },
    },
    systemMessages: {
      operational_lease: {
        tr: 'Operasyonel kiralık araçlar Kapsam 3 Kategori 13\'e girer. Bu araç Kapsam 1\'e dahil edilmeyecek. Kapsam 3 bölümünde tekrar sorulacak.',
        en: 'Operational lease vehicles fall under Scope 3 Category 13. This vehicle will not be included in Scope 1. It will be asked again in Scope 3.',
      },
      employee_owned: {
        tr: 'Çalışana ait araçlar için yapılan yakıt veya km ödemesi Kapsam 3 Kategori 6\'ya girer. Bu araç Kapsam 1\'e dahil edilmeyecek.',
        en: 'Fuel or mileage payments for employee-owned vehicles fall under Scope 3 Category 6. This vehicle will not be included in Scope 1.',
      },
    },
    next: '3B-3',
  },
  {
    id: '3B-3',
    number: 51,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    // Was a single equipment_loop free-text field ("Adet: 5 | Tesis: İstanbul
    // | Boyut: Orta") — nothing stopped a user typing non-numeric text into
    // the count. Split into a compound, same fix as 3A-2/2A-2/3D-4.
    type: 'compound',
    loopSource: '3B-1',
    loopNext: '3B-4',
    required: true,
    reportField: 'scope1.mobile_combustion.vehicle_details',
    text: {
      tr: '[Araç tipi] — Adet, tesis ve büyüklük/tonaj bandı nedir?',
      en: '[Vehicle type] — How many units, at which site, and what size/tonnage band?',
    },
    helper: {
      tr: 'Büyüklük/tonaj araç filonuzu kayıt altına almak içindir; emisyon, sonraki sorularda gireceğiniz yakıt miktarından (litre) hesaplanır ve tonaj sonucu değiştirmez. Kilometre ile hesaplama yalnızca binek araçlarda yapılır. Binek araçlar için motor hacmi, ticari araçlar için GVW (brüt araç ağırlığı) kullanılır. Bu tipteki araçların yakıtı, model yılı veya kullanımı farklıysa (örn. 2 dizel, 1 elektrikli) kaç farklı grup olduğunu yazın — sonraki sorular her grup için ayrı sorulur.',
      en: 'Size/tonnage records your fleet; emissions are calculated from the fuel amount (litres) you enter in the next questions, and the tonnage does not change the result. Calculation by kilometres is done for passenger cars only. Engine displacement for passenger cars, GVW (Gross Vehicle Weight) for commercial vehicles. If vehicles of this type differ in fuel, model year or use (e.g. 2 diesel, 1 electric), enter how many groups there are — the next questions are asked once per group.',
    },
    fields: [
      {
        id: 'unit_count',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Adet', en: 'Number of units' },
        placeholder: { tr: 'Örn: 5', en: 'e.g. 5' },
      },
      {
        id: 'site',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Tesis', en: 'Site' },
        placeholder: { tr: 'Örn: İstanbul', en: 'e.g. Istanbul' },
        // A pick-list of the facilities named in 2A-2 when there are any
        // (resolveFieldOptions); typed text only as a fallback.
        optionsFrom: 'facilities',
      },
      {
        // A pick-list with the unit in each band (engine litres for cars,
        // gross vehicle weight in tonnes for vans and lorries): typed text
        // ("2", "orta") left the unit open. Not used in the calculation.
        id: 'size_band',
        type: 'select',
        required: true,
        label: { tr: 'Büyüklük / tonaj bandı (motor hacmi L veya brüt ağırlık t)', en: 'Size / tonnage band (engine L or gross weight t)' },
        // Only the bands of the vehicle type asked about (a car's engine
        // sizes, a lorry's tonnage); types not listed show every band.
        optionsByItem: {
          'EQ-3B-01': ['car_small', 'car_medium', 'car_large', 'unknown'],
          'EQ-3B-02': ['van', 'unknown'],
          'EQ-3B-03': ['hgv_17', 'hgv_heavy', 'unknown'],
          'EQ-3B-04': ['motorcycle', 'unknown'],
          'EQ-3B-05': ['van', 'unknown'],
          'EQ-3B-06': ['hgv_7_5', 'unknown'],
          'EQ-3B-07': ['hgv_17', 'unknown'],
          'EQ-3B-08': ['hgv_heavy', 'unknown'],
          'EQ-3B-09': ['hgv_heavy', 'unknown'],
          'EQ-3B-10': ['hgv_heavy', 'unknown'],
          // Off-road machines, vessels, aircraft and rail have no road band.
          ...Object.fromEntries(NON_ROAD_VEHICLES.map(k => [k, ['not_road']])),
        },
        options: [
          { value: 'car_small', label: { tr: 'Binek — küçük (< 1,4 L motor)', en: 'Car — small (< 1.4 L engine)' } },
          { value: 'car_medium', label: { tr: 'Binek — orta (1,4–2,0 L motor)', en: 'Car — medium (1.4–2.0 L engine)' } },
          { value: 'car_large', label: { tr: 'Binek — büyük (> 2,0 L motor)', en: 'Car — large (> 2.0 L engine)' } },
          { value: 'van', label: { tr: 'Hafif ticari / kamyonet (≤ 3,5 t)', en: 'Van / light commercial (≤ 3.5 t)' } },
          { value: 'hgv_7_5', label: { tr: 'Kamyon 3,5–7,5 t', en: 'Lorry 3.5–7.5 t' } },
          { value: 'hgv_17', label: { tr: 'Kamyon 7,5–17 t', en: 'Lorry 7.5–17 t' } },
          { value: 'hgv_heavy', label: { tr: 'Kamyon / TIR > 17 t', en: 'Lorry / HGV > 17 t' } },
          { value: 'motorcycle', label: { tr: 'Motosiklet', en: 'Motorcycle' } },
          { value: 'unknown', label: { tr: 'Bilinmiyor', en: 'Unknown' } },
          { value: 'not_road', label: { tr: 'Karayolu aracı değil — bant yok', en: 'Not a road vehicle — no band' } },
        ],
      },
      {
        // Units of one type that differ (fuel, model year, gas …): the
        // questions after this one are asked once per group (groupedLoopItems).
        id: 'group_count',
        type: 'text',
        subtype: 'numeric',
        required: false,
        label: { tr: 'Farklı grup sayısı — opsiyonel (yakıt, model yılı veya kullanım farklıysa)', en: 'Number of different groups — optional (if fuel, model year or use differs)' },
        placeholder: { tr: 'Hepsi aynıysa boş bırakın', en: 'Leave empty if they are all the same' },
        // groupedLoopItems asks at most 20 groups; more used to be cut to 20
        // without a word.
        maxValue: 20,
        rangeMessage: {
          tr: 'En fazla 20 farklı grup girilebilir. Yakıtı ve kullanımı aynı olan birimleri tek grupta toplayın.',
          en: 'At most 20 different groups can be entered. Put units with the same fuel and use in one group.',
        },
      },
    ],
    notAbove: [
      { field: 'group_count', max: 'unit_count', message: { tr: 'Grup sayısı adetten fazla olamaz.', en: 'The number of groups cannot exceed the number of units.' } },
    ],
    validate: {
      requiredMessage: { tr: 'Adet ve tesis zorunludur.', en: 'Count and site are required.' },
    },
    next: '3B-4',
  },
  {
    id: '3B-4',
    number: 52,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3B-1',
    loopNext: '3B-5',
    required: false,
    reportField: 'scope1.mobile_combustion.euro_standard',
    text: {
      tr: '[Araç tipi] — Model yılı veya Euro emisyon normu nedir?',
      en: '[Vehicle type] — What is the model year or Euro emission standard?',
    },
    placeholder: {
      tr: 'Model yılı: 2019 veya Euro normu seçin',
      en: 'Model year: 2019 or select Euro standard',
    },
    helper: {
      tr: 'Euro normu bazı EF tablolarında kullanılır. Bilmiyorsanız atlayın — sistem en güncel Euro normunu varsayılan olarak uygular.',
      en: 'Euro standard is used in some EF tables. If unknown, skip — the system will apply the latest Euro standard as default.',
    },
    // Euro norms are road-vehicle standards: a locomotive, ship or aircraft
    // gets only "not applicable" (onlyForItems).
    options: [
      { value: 'euro_3', label: { tr: 'Euro 3', en: 'Euro 3' }, onlyForItems: ROAD_VEHICLES },
      { value: 'euro_4', label: { tr: 'Euro 4', en: 'Euro 4' }, onlyForItems: ROAD_VEHICLES },
      { value: 'euro_5', label: { tr: 'Euro 5', en: 'Euro 5' }, onlyForItems: ROAD_VEHICLES },
      { value: 'euro_6d', label: { tr: 'Euro 6d', en: 'Euro 6d' }, onlyForItems: ROAD_VEHICLES },
      { value: 'unknown', label: { tr: 'Bilinmiyor — en güncel uygulanacak', en: 'Unknown — latest will be applied' }, onlyForItems: ROAD_VEHICLES },
      { value: 'not_applicable', label: { tr: 'Uygulanmaz — Euro normu yalnızca karayolu araçları için', en: 'Not applicable — Euro standards are for road vehicles only' }, onlyForItems: NON_ROAD_VEHICLES },
    ],
    next: '3B-5',
  },
  {
    id: '3B-5',
    number: 53,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3B-1',
    loopNext: '3B-6',
    required: true,
    reportField: 'scope1.mobile_combustion.fuel_type',
    text: {
      tr: '[Araç tipi] — Yakıt tipi nedir?',
      en: '[Vehicle type] — What fuel type does this vehicle use?',
    },
    helper: {
      tr: 'Araç tipinize göre uygun yakıt seçenekleri gösterildi. Elektrikli araç seçerseniz şarj tüketimi Kapsam 2\'ye aktarılır.',
      en: 'Suitable fuel options are shown for your vehicle type. If you select electric vehicle, charge consumption will be transferred to Scope 2.',
    },
    options: [
      { value: 'diesel', label: { tr: 'Motorin / Dizel', en: 'Diesel' } },
      { value: 'petrol', label: { tr: 'Benzin', en: 'Petrol' } },
      { value: 'lpg_cng', label: { tr: 'LPG / Doğalgaz (CNG/LNG) — LPG faktörüyle hesaplanır', en: 'LPG / Natural gas (CNG/LNG) — calculated with the LPG factor' } },
      { value: 'electric', label: { tr: 'Elektrik → Kapsam 2\'ye aktarılır', en: 'Electric → Transferred to Scope 2' }, scope: 2 },
      { value: 'hybrid', label: { tr: 'Hibrit (fosil + elektrik) → ikisi ayrı hesaplanır', en: 'Hybrid (fossil + electric) → calculated separately' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen yakıt tipini seçin.', en: 'Please select fuel type.' },
    },
    systemMessages: {
      electric: {
        tr: 'Elektrikli araçların şarj tüketimi Kapsam 2\'de raporlanır. Aşama 4\'te bu aracın yıllık şarj tüketimini (kWh) girmenizi hatırlatacağız.',
        en: 'Electric vehicle charge consumption is reported in Scope 2. We will remind you to enter this vehicle\'s annual charge consumption (kWh) in Stage 4.',
      },
    },
    next: '3B-6',
  },
  {
    id: '3B-6',
    number: 54,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3B-1',
    loopNext: '3B-7',
    required: true,
    reportField: 'scope1.mobile_combustion.activity_data',
    text: {
      tr: '[Araç tipi] — Aktivite verisi: yakıt tüketimi mi, mesafe mi?',
      en: '[Vehicle type] — Activity data: fuel consumption or distance?',
    },
    helper: {
      tr: 'Yakıt faturası varsa onu kullanın — daha doğru sonuç verir (Seviye 1) ve her araç tipi için hesaplanır. Km yalnızca binek araçlarda hesaplanır (Seviye 2); diğer araç tipleri için yakıt litresi girin.',
      en: 'If you have fuel invoices, use them — more accurate (Level 1) and calculated for every vehicle type. Km is only calculated for passenger cars (Level 2); for other vehicle types enter fuel in litres.',
    },
    options: [
      { value: 'fuel_litres', label: { tr: 'Yıllık yakıt tüketimi (litre) — Seviye 1 — tercih edilen', en: 'Annual fuel consumption (litres) — Level 1 — preferred' }, dataQuality: 'high' },
      { value: 'annual_km', label: { tr: 'Yıllık km — Seviye 2 — yalnızca binek araçlarda hesaplanır', en: 'Annual km — Level 2 — calculated for passenger cars only' }, dataQuality: 'medium' },
      // Tonne-km is for freight services, not a direct Scope 1 calculation of
      // the company's own vehicles: fuel litres (or a vehicle-type km) is.
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen aktivite verisi türünü seçin.', en: 'Please select the activity data type.' },
    },
    systemMessages: {
      annual_km: {
        tr: 'Mesafe bazlı hesaplama tahmini bir sonuç üretir — yakıt faturası verisine göre %10–30 sapma olabilir. Raporunuzda "Mesafe bazlı — Seviye 2 tahmini" olarak işaretlenecek.',
        en: 'Distance-based calculation produces an estimated result — may deviate 10–30% from fuel invoice data. Will be marked as "Distance-based — Level 2 estimate" in your report.',
      },
    },
    next: '3B-7',
  },
  {
    // The amount itself — 3B-6 only picks fuel vs distance, and nothing
    // asked how many litres / km, so vehicles reached the summary and the
    // report with no activity data at all. Collected only: turning it into
    // emissions is a calculation decision, not made here.
    id: '3B-7',
    number: '54a',
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'equipment_loop',
    loopSource: '3B-1',
    loopNext: '3B-EF',
    required: true,
    reportField: 'scope1.mobile_combustion.activity_amount',
    text: {
      tr: '[Araç tipi] — Raporlama yılındaki toplam miktar nedir?',
      en: '[Vehicle type] — What is the total amount for the reporting year?',
    },
    placeholder: { tr: 'Örn: 12.000', en: 'e.g. 12,000' },
    helper: {
      tr: 'Bir önceki soruda seçtiğiniz veri türüne göre bu araç tipinin yıllık toplamını girin: yakıt tüketimi (litre) veya mesafe (km).',
      en: 'Enter the annual total for this vehicle type according to the data type you chose in the previous question: fuel consumption (litres) or distance (km).',
    },
    units: ['litre', 'km', 'ton-km'],
    // Only the unit of the data type picked in 3B-6 for this vehicle.
    unitFrom: { questionId: '3B-6', map: { fuel_litres: 'litre', annual_km: 'km', tonne_km: 'ton-km' } },
    validate: {
      requiredMessage: { tr: 'Lütfen yıllık miktarı girin.', en: 'Please enter the annual amount.' },
    },
    next: '3B-EF',
  },
  {
    id: '3B-EF',
    number: 55,
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.mobile_combustion.supplier_ef',
    text: {
      tr: 'Araçlarınız için tedarikçi veya üretici emisyon faktörü belgesi var mı?',
      en: 'Do you have a supplier or manufacturer emission factor document for your vehicles?',
    },
    helper: {
      tr: 'Araç üreticisinin LCA belgesi veya yakıt tedarikçisinin emisyon beyanı varsa bu Seviye 1 veri sayılır. Sonraki adımda belge detaylarını gireceksiniz.',
      en: 'A vehicle manufacturer LCA document or fuel supplier emission declaration counts as Level 1 data. You will enter the document details in the next step.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — üretici LCA veya yakıt tedarikçi belgesi var', en: 'Yes — manufacturer LCA or fuel supplier document available' }, efLevel: 1 },
      { value: 'no', label: { tr: 'Hayır — belge yok', en: 'No — no document available' }, efLevel: 2 },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      no: {
        tr: 'Araç tipi ve yakıt türüne göre DEFRA 2023 emisyon faktörü tablosundan uygun değer kullanılacak.',
        en: 'An appropriate value from the DEFRA 2023 emission factor table will be used based on vehicle type and fuel type.',
      },
    },
    nextByValue: {
      yes: '3B-EF-a',
      no: '3C-0',
    },
    next: '3C-0',
  },
  {
    id: '3B-EF-a',
    number: '55a',
    stage: 3,
    block: '3B',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'compound',
    required: true,
    reportField: 'scope1.mobile_combustion.ef_document',
    conditionalShow: { questionId: '3B-EF', equals: 'yes' },
    text: {
      tr: 'Araç emisyon faktörü belgesini girin',
      en: 'Enter vehicle emission factor document details',
    },
    helper: {
      tr: 'Üretici LCA belgesi veya yakıt tedarikçisi emisyon beyanındaki EF değerini, birimini, kaynağını ve yılını girin.',
      en: 'Enter the EF value, unit, source and year from the manufacturer LCA document or fuel supplier emission declaration.',
    },
    fields: [
      {
        id: 'ef_value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Emisyon faktörü değeri', en: 'Emission factor value' },
        placeholder: { tr: 'Örn: 2.6824', en: 'e.g. 2.6824' },
      },
      {
        id: 'ef_unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'kgCO2e_litre', label: { tr: 'kg CO₂e / litre', en: 'kg CO₂e / litre' } },
          { value: 'kgCO2e_km', label: { tr: 'kg CO₂e / km', en: 'kg CO₂e / km' } },
          { value: 'kgCO2e_kWh', label: { tr: 'kg CO₂e / kWh', en: 'kg CO₂e / kWh' } },
          { value: 'kgCO2e_kg', label: { tr: 'kg CO₂e / kg', en: 'kg CO₂e / kg' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'ef_source',
        format: 'name',
        type: 'text',
        required: true,
        label: { tr: 'Belge kaynağı (üretici / tedarikçi / rapor adı)', en: 'Document source (manufacturer / supplier / report name)' },
        placeholder: { tr: 'Örn: Ford Motor Company — LCA Raporu 2023', en: 'e.g. Ford Motor Company — LCA Report 2023' },
        maxLength: 200,
      },
      {
        id: 'ef_year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Beyan yılı', en: 'Declaration year' },
        placeholder: { tr: 'Örn: 2023', en: 'e.g. 2023' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm EF belge alanlarını doldurun.', en: 'Please fill in all EF document fields.' },
    },
    next: '3C-0',
  },

  {
    id: '3C-0',
    number: 56,
    stage: 3,
    block: '3C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: false,
    conditionalShow: { questionId: 'B1', inValues: ['NACE_A', 'NACE_B', 'NACE_C', 'NACE_D', 'NACE_E', 'NACE_F'] },
    reportField: 'scope1.process_emissions.exists',
    text: {
      tr: 'Yanma dışı herhangi bir üretim, kimyasal veya biyolojik süreciniz var mı?',
      en: 'Do you have any non-combustion industrial process emissions?',
    },
    helper: {
      tr: 'Kalsinasyon, metal eritme, kimyasal reaksiyon, atık su arıtma gibi yanma dışı süreçler bu kapsamda. Üretim yapıyorsanız muhtemelen bu tür emisyonlarınız vardır.',
      en: 'Non-combustion processes such as calcination, metal melting, chemical reactions and wastewater treatment fall under this scope. If you manufacture, you likely have such emissions.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    nextByValue: {
      yes: '3C-1',
      no: '3D-0',
    },
    next: '3D-0', // safe fallback for skip-loop (conditionalShow hidden path)
  },
  {
    id: '3C-1',
    number: 57,
    stage: 3,
    block: '3C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'multi_select',
    subtype: 'searchable_catalog',
    required: true,
    reportField: 'scope1.process_emissions.equipment_list',
    loopType: 'per_process',
    loopNext: '3C-2',
    text: {
      tr: 'Proses ekipmanlarınız hangileri?',
      en: 'Which process equipment do you operate?',
    },
    placeholder: {
      tr: 'Proses ekipmanı veya proses türü arayın...',
      en: 'Search process equipment or process type...',
    },
    helper: {
      tr: 'Sektörünüze uygun ekipmanlar öne çıkarıldı. Her ekipman için üretim miktarı ve ölçüm yöntemi soracağız.',
      en: 'Equipment relevant to your sector has been highlighted. We will ask for production quantity and measurement method for each equipment.',
    },
    options: [
      { value: 'EQ-3C-01', label: { tr: 'EQ-3C-01 — Çimento / klinker fırını (NACE C23)', en: 'EQ-3C-01 — Cement / clinker kiln (NACE C23)' }, nace: 'C23' },
      { value: 'EQ-3C-02', label: { tr: 'EQ-3C-02 — Kireç fırını (NACE C23)', en: 'EQ-3C-02 — Lime kiln (NACE C23)' }, nace: 'C23' },
      { value: 'EQ-3C-03', label: { tr: 'EQ-3C-03 — Cam eritme fırını (NACE C23)', en: 'EQ-3C-03 — Glass melting furnace (NACE C23)' }, nace: 'C23' },
      notCalculated({ value: 'EQ-3C-04', label: { tr: 'EQ-3C-04 — Seramik / tuğla pişirme (NACE C23)', en: 'EQ-3C-04 — Ceramic / brick firing (NACE C23)' }, nace: 'C23' }),
      { value: 'EQ-3C-05', label: { tr: 'EQ-3C-05 — Yüksek fırın / demir-çelik (NACE C24)', en: 'EQ-3C-05 — Blast furnace / iron-steel (NACE C24)' }, nace: 'C24' },
      { value: 'EQ-3C-06', label: { tr: 'EQ-3C-06 — Elektrik ark ocağı EAF (NACE C24)', en: 'EQ-3C-06 — Electric arc furnace EAF (NACE C24)' }, nace: 'C24' },
      { value: 'EQ-3C-07', label: { tr: 'EQ-3C-07 — Alüminyum eritme (NACE C24)', en: 'EQ-3C-07 — Aluminium smelting (NACE C24)' }, nace: 'C24' },
      { value: 'EQ-3C-08', label: { tr: 'EQ-3C-08 — Amonyak / üre üretimi (NACE C20)', en: 'EQ-3C-08 — Ammonia / urea production (NACE C20)' }, nace: 'C20' },
      { value: 'EQ-3C-09', label: { tr: 'EQ-3C-09 — Nitrik asit üretimi (NACE C20)', en: 'EQ-3C-09 — Nitric acid production (NACE C20)' }, nace: 'C20' },
      notCalculated({ value: 'EQ-3C-10', label: { tr: 'EQ-3C-10 — Petrokimya / rafine prosesi (NACE C19)', en: 'EQ-3C-10 — Petrochemical / refinery process (NACE C19)' }, nace: 'C19' }),
      notCalculated({ value: 'EQ-3C-11', label: { tr: 'EQ-3C-11 — Endüstriyel atık su arıtma (NACE E)', en: 'EQ-3C-11 — Industrial wastewater treatment (NACE E)' }, nace: 'E' }),
      notCalculated({ value: 'EQ-3C-12', label: { tr: 'EQ-3C-12 — Biyogaz / biyometan sistemi', en: 'EQ-3C-12 — Biogas / biomethane system' } }),
      notCalculated({ value: 'EQ-3C-13', label: { tr: 'EQ-3C-13 — Kompost / organik atık işleme', en: 'EQ-3C-13 — Composting / organic waste processing' } }),
      notCalculated({ value: 'EQ-3C-99', label: { tr: 'EQ-3C-99 — Diğer proses (listede yok)', en: 'EQ-3C-99 — Other process (not in list)' } }),
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir proses ekipmanı seçin.', en: 'Please select at least one process equipment item.' },
    },
    next: '3C-2',
  },
  {
    id: '3C-2',
    number: 58,
    stage: 3,
    block: '3C',
    isoRef: 'ISO 14064-1 §5.2',
    // Was an equipment_loop question whose text/placeholder asked for BOTH
    // production quantity and measurement method, but `options` (added for
    // the method chips) makes AnswerInput render chips only — the quantity
    // could never actually be typed in, so "50,000" from the placeholder was
    // never collectible. Split into a compound so the quantity is a real
    // required numeric field, same fix as 3A-2/3B-3.
    type: 'compound',
    loopSource: '3C-1',
    loopNext: '3C-EF',
    required: true,
    reportField: 'scope1.process_emissions.production_data',
    text: {
      tr: '[Proses adı] — Üretim miktarı ve ölçüm yöntemi nedir?',
      en: '[Process name] — What is the production quantity and measurement method?',
    },
    helper: {
      tr: 'Çimento klinkeri, kireç, cam, çelik, alüminyum, amonyak ve nitrik asit için ton ürün girin — bu prosesler hesaplanır. Diğer prosesler için kendi biriminizle girin; onlar için henüz emisyon faktörü yok. Ölçüm yöntemi IPCC Tier seviyesini ve veri kalitesini belirler.',
      en: 'For cement clinker, lime, glass, steel, aluminium, ammonia and nitric acid enter tonnes of product — these processes are calculated. For other processes use your own unit; there is no emission factor for them yet. The measurement method sets the IPCC Tier and data quality.',
    },
    fields: [
      {
        id: 'quantity',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Üretim miktarı (ton)', en: 'Production quantity (tonnes)' },
        placeholder: { tr: 'Örn: 50.000', en: 'e.g. 50,000' },
      },
      {
        id: 'method',
        type: 'select',
        required: true,
        label: { tr: 'Ölçüm yöntemi', en: 'Measurement method' },
        options: [
          { value: 'cems_tier3', label: { tr: 'Sürekli ölçüm sistemi (CEMS) — Tier 3 (en doğru)', en: 'Continuous emission monitoring (CEMS) — Tier 3 (most accurate)' }, tier: 3 },
          { value: 'periodic_tier2', label: { tr: 'Periyodik ölçüm — Tier 2', en: 'Periodic measurement — Tier 2' }, tier: 2 },
          { value: 'calculation_tier1', label: { tr: 'Hesaplama / tahmin — Tier 1', en: 'Calculation / estimate — Tier 1' }, tier: 1 },
        ],
      },
    ],
    validate: {
      requiredMessage: { tr: 'Üretim miktarı ve ölçüm yöntemi zorunludur.', en: 'Production quantity and measurement method are required.' },
    },
    next: '3C-EF',
  },
  {
    id: '3C-EF',
    number: 59,
    stage: 3,
    block: '3C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.process_emissions.facility_ef',
    text: {
      tr: 'Prosesleriniz için tesis spesifik emisyon faktörü var mı?',
      en: 'Do you have a facility-specific emission factor for your processes?',
    },
    helper: {
      tr: 'Tesis ölçümüne dayalı veya mühendislik hesabından üretilen bir EF en doğru sonucu verir. Yoksa sistem sektör protokolüne (WBCSD/World Steel/IPCC) göre öneride bulunur.',
      en: 'An EF based on facility measurement or engineering calculation gives the most accurate result. If not available, the system will suggest based on sector protocol (WBCSD/World Steel/IPCC).',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tesis ölçümü veya mühendislik hesabı', en: 'Yes — facility measurement or engineering calculation' }, efLevel: 1 },
      { value: 'no', label: { tr: 'Hayır — yok', en: 'No — not available' }, efLevel: 2 },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      no: {
        tr: 'Sektörünüze uygun varsayılan emisyon faktörü kullanılacak: Çimento → WBCSD Protokolü, Çelik → World Steel, Diğer → IPCC Tier 1.',
        en: 'A default emission factor appropriate for your sector will be used: Cement → WBCSD Protocol, Steel → World Steel, Other → IPCC Tier 1.',
      },
    },
    nextByValue: {
      yes: '3C-EF-a',
      no: '3D-0',
    },
    next: '3D-0',
  },
  {
    id: '3C-EF-a',
    number: '59a',
    stage: 3,
    block: '3C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'compound',
    required: true,
    reportField: 'scope1.process_emissions.ef_document',
    conditionalShow: { questionId: '3C-EF', equals: 'yes' },
    text: {
      tr: 'Tesis spesifik emisyon faktörünü girin',
      en: 'Enter facility-specific emission factor details',
    },
    helper: {
      tr: 'Tesis ölçümü veya mühendislik hesabına dayalı emisyon faktörü değerini, birimini, kaynağını ve yılını girin.',
      en: 'Enter the emission factor value, unit, source and year based on facility measurement or engineering calculation.',
    },
    fields: [
      {
        id: 'ef_value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Emisyon faktörü değeri', en: 'Emission factor value' },
        placeholder: { tr: 'Örn: 0.8250', en: 'e.g. 0.8250' },
      },
      {
        id: 'ef_unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'kgCO2e_tonne_product', label: { tr: 'kg CO₂e / ton ürün', en: 'kg CO₂e / tonne product' } },
          { value: 'tCO2e_tonne_product', label: { tr: 't CO₂e / ton ürün', en: 't CO₂e / tonne product' } },
          { value: 'kgCO2e_kg', label: { tr: 'kg CO₂e / kg', en: 'kg CO₂e / kg' } },
          { value: 'kgCO2e_m3', label: { tr: 'kg CO₂e / m³', en: 'kg CO₂e / m³' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'ef_source',
        format: 'name',
        type: 'text',
        required: true,
        label: { tr: 'Kaynak (ölçüm raporu / mühendislik hesabı açıklaması)', en: 'Source (measurement report / engineering calculation description)' },
        placeholder: { tr: 'Örn: Tesis çıkış bacası ölçümü — Çevre Mühendisliği Raporu 2023', en: 'e.g. Stack measurement at facility — Environmental Engineering Report 2023' },
        maxLength: 200,
      },
      {
        id: 'ef_year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Ölçüm / hesap yılı', en: 'Measurement / calculation year' },
        placeholder: { tr: 'Örn: 2023', en: 'e.g. 2023' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm EF belge alanlarını doldurun.', en: 'Please fill in all EF document fields.' },
    },
    next: '3D-0',
  },

  {
    id: '3D-0',
    number: 60,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'multi_select',
    subtype: 'searchable_catalog',
    required: true,
    reportField: 'scope1.fugitive.equipment_list',
    notCalculated: {
      tr: 'Kaçak emisyonlar (soğutucu gaz, SF₆, metan) henüz hesaplanmıyor: GWP değerleri AR6 olarak birleştirilene kadar. Yanıtlarınız raporda gösterilir ve "Hesaplanmadı" olarak listelenir; toplamlara eklenmez.',
      en: 'Fugitive emissions (refrigerants, SF₆, methane) are not calculated yet: not until the GWP values are unified to AR6. Your answers are shown in the report and listed as "Not calculated"; they are not added to the totals.',
    },
    loopType: 'per_fugitive',
    loopNext: '3D-2',
    text: {
      tr: 'Kaçak emisyon kaynaklarınız hangileri?',
      en: 'Which fugitive emission sources do you have?',
    },
    placeholder: {
      tr: 'Kaçak emisyon kaynağı arayın...',
      en: 'Search fugitive emission source...',
    },
    helper: {
      tr: 'Soğutucu gaz içeren her sistem bu kapsama girer — küçük bir ofis kliması bile dahil. GWP değerleri çok yüksek olduğundan bunları atlamak raporunuzu önemli ölçüde eksik bırakır.',
      en: 'Any system containing refrigerant gases falls under this scope — even a small office air conditioner. Skipping these will significantly underreport your emissions due to very high GWP values.',
    },
    options: [
      { value: 'EQ-3D-01', label: { tr: 'EQ-3D-01 — Split klima (R-410A / R-32)', en: 'EQ-3D-01 — Split air conditioner (R-410A / R-32)' } },
      { value: 'EQ-3D-02', label: { tr: 'EQ-3D-02 — VRF/VRV merkezi klima sistemi', en: 'EQ-3D-02 — VRF/VRV central air conditioning system' } },
      { value: 'EQ-3D-03', label: { tr: 'EQ-3D-03 — Chiller (su soğutma grubu)', en: 'EQ-3D-03 — Chiller (water cooling unit)' } },
      { value: 'EQ-3D-04', label: { tr: 'EQ-3D-04 — Soğuk oda / endüstriyel soğutucu', en: 'EQ-3D-04 — Cold room / industrial refrigerator' } },
      { value: 'EQ-3D-05', label: { tr: 'EQ-3D-05 — Isı pompası (soğutucu gaz döngülü)', en: 'EQ-3D-05 — Heat pump (refrigerant cycle)' } },
      { value: 'EQ-3D-06', label: { tr: 'EQ-3D-06 — Ticari buzdolabı / soğutma rafı', en: 'EQ-3D-06 — Commercial refrigerator / cooling shelf' } },
      { value: 'EQ-3D-07', label: { tr: 'EQ-3D-07 — Araç kliması (filo)', en: 'EQ-3D-07 — Vehicle air conditioning (fleet)' } },
      { value: 'EQ-3D-08', label: { tr: 'EQ-3D-08 — Doğalgaz boru hattı (tesis içi)', en: 'EQ-3D-08 — Natural gas pipeline (within facility)' } },
      { value: 'EQ-3D-09', label: { tr: 'EQ-3D-09 — Kompresör istasyonu / vana grubu', en: 'EQ-3D-09 — Compressor station / valve group' } },
      { value: 'EQ-3D-10', label: { tr: 'EQ-3D-10 — LPG / LNG depolama tankı', en: 'EQ-3D-10 — LPG / LNG storage tank' } },
      { value: 'EQ-3D-11', label: { tr: 'EQ-3D-11 — SF₆ gazlı şalt tesisi (GIS)', en: 'EQ-3D-11 — SF₆ gas-insulated switchgear (GIS)' } },
      { value: 'EQ-3D-12', label: { tr: 'EQ-3D-12 — SF₆ gazlı yüksek gerilim trafosu', en: 'EQ-3D-12 — SF₆ gas high-voltage transformer' } },
      { value: 'EQ-3D-13', label: { tr: 'EQ-3D-13 — HFC/PFC kullanan proses ekipmanı', en: 'EQ-3D-13 — Process equipment using HFC/PFC' } },
      { value: 'EQ-3D-14', label: { tr: 'EQ-3D-14 — NF₃ kullanan temizleme ekipmanı', en: 'EQ-3D-14 — Cleaning equipment using NF₃' } },
      { value: 'EQ-3D-99', label: { tr: 'EQ-3D-99 — Diğer (listede yok)', en: 'EQ-3D-99 — Other (not in list)' } },
      { value: 'none', exclusive: true, label: { tr: 'Hiçbiri — kaçak emisyon kaynağım yok', en: 'None — I have no fugitive emission sources' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen kaçak emisyon kaynaklarınızı seçin veya "Hiçbiri" seçeneğini işaretleyin.', en: 'Please select your fugitive emission sources or check "None".' },
    },
    systemMessages: {
      office_no_ac: {
        tr: 'Ofis ortamında klima sistemi genellikle bulunur. Klima sisteminiz varsa bu kaynağı eklemenizi öneririz — soğutucu gazların GWP değerleri çok yüksek.',
        en: 'Office environments typically have air conditioning. If you have AC, we recommend adding this source — refrigerant GWP values are very high.',
      },
    },
    next: '3D-2',
  },
  {
    id: '3D-2',
    number: 61,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    // Was an equipment_loop question whose text/placeholder asked for unit
    // count, site AND gas type, but `options` (added for the gas-type chips)
    // makes AnswerInput render chips only — count and site could never
    // actually be typed in. Split into a compound so all three are real
    // fields, same fix as 3A-2/3B-3/3C-2.
    type: 'compound',
    loopSource: '3D-0',
    loopNext: '3D-4',
    required: true,
    reportField: 'scope1.fugitive.equipment_details',
    text: {
      tr: '[Ekipman adı] — Adet, tesis ve soğutucu/gaz türü nedir?',
      en: '[Equipment] — How many units, at which site, and which refrigerant/gas?',
    },
    helper: {
      tr: 'Gaz türü ekipman tipine göre önerildi. Emin değilseniz klima veya soğutma servis fişinizi kontrol edin — gaz türü orada yazıyor. Bu tipteki ekipmanların gaz türü veya dolum miktarı farklıysa kaç farklı grup olduğunu yazın — dolum sorusu her grup için ayrı sorulur ve her grubun gazını orada seçebilirsiniz.',
      en: 'Gas type was suggested based on equipment type. If unsure, check your AC or refrigeration service receipt — the gas type is listed there. If units of this type differ in gas type or refill, enter how many groups there are — the refill question is asked once per group and you can pick each group’s gas there.',
    },
    fields: [
      {
        id: 'unit_count',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Adet', en: 'Number of units' },
        placeholder: { tr: 'Örn: 8', en: 'e.g. 8' },
      },
      {
        id: 'site',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Tesis', en: 'Site' },
        placeholder: { tr: 'Örn: İstanbul', en: 'e.g. Istanbul' },
        // A pick-list of the facilities named in 2A-2 when there are any
        // (resolveFieldOptions); typed text only as a fallback.
        optionsFrom: 'facilities',
      },
      {
        id: 'gas_type',
        type: 'select',
        required: true,
        label: { tr: 'Soğutucu / gaz türü', en: 'Refrigerant / gas type' },
        // Only the gases this equipment can hold: a gas pipeline offered
        // refrigerants (R-410A …) and no methane.
        optionsByItem: GAS_OPTIONS_BY_EQUIPMENT,
        options: [
          { value: 'R410A', label: { tr: 'R-410A (GWP: 2.088)', en: 'R-410A (GWP: 2,088)' }, gwp: 2088 },
          { value: 'R32', label: { tr: 'R-32 (GWP: 675)', en: 'R-32 (GWP: 675)' }, gwp: 675 },
          { value: 'R22', label: { tr: 'R-22 (GWP: 1.810) — aşamalı kaldırılıyor', en: 'R-22 (GWP: 1,810) — being phased out' }, gwp: 1810 },
          { value: 'R134a', label: { tr: 'R-134a (GWP: 1.430)', en: 'R-134a (GWP: 1,430)' }, gwp: 1430 },
          { value: 'R404A', label: { tr: 'R-404A (GWP: 3.922) — yüksek GWP', en: 'R-404A (GWP: 3,922) — high GWP' }, gwp: 3922 },
          { value: 'R1234yf', label: { tr: 'R-1234yf (GWP: 4) — düşük GWP', en: 'R-1234yf (GWP: 4) — low GWP' }, gwp: 4 },
          { value: 'SF6', label: { tr: 'SF₆ (GWP: 23.500) — çok yüksek GWP', en: 'SF₆ (GWP: 23,500) — very high GWP' }, gwp: 23500 },
          // Not refrigerants: a gas pipeline or LNG tank leaks methane, NF₃
          // cleaning equipment NF₃ (AR6 GWP-100).
          { value: 'CH4', label: { tr: 'Metan / doğalgaz (CH₄, GWP: 29,8)', en: 'Methane / natural gas (CH₄, GWP: 29.8)' }, gwp: 29.8 },
          { value: 'NF3', label: { tr: 'NF₃ (GWP: 17.400) — çok yüksek GWP', en: 'NF₃ (GWP: 17,400) — very high GWP' }, gwp: 17400 },
          { value: 'unknown', label: { tr: 'Bilinmiyor — sistem konservatif değer uygular', en: 'Unknown — system applies conservative value' }, gwp: null },
        ],
      },
      {
        // Units of one type that differ (fuel, model year, gas …): the
        // questions after this one are asked once per group (groupedLoopItems).
        id: 'group_count',
        type: 'text',
        subtype: 'numeric',
        required: false,
        label: { tr: 'Farklı grup sayısı — opsiyonel (gaz türü veya dolum farklıysa)', en: 'Number of different groups — optional (if gas type or refill differs)' },
        placeholder: { tr: 'Hepsi aynıysa boş bırakın', en: 'Leave empty if they are all the same' },
        // groupedLoopItems asks at most 20 groups; more used to be cut to 20
        // without a word.
        maxValue: 20,
        rangeMessage: {
          tr: 'En fazla 20 farklı grup girilebilir. Yakıtı ve kullanımı aynı olan birimleri tek grupta toplayın.',
          en: 'At most 20 different groups can be entered. Put units with the same fuel and use in one group.',
        },
      },
    ],
    notAbove: [
      { field: 'group_count', max: 'unit_count', message: { tr: 'Grup sayısı adetten fazla olamaz.', en: 'The number of groups cannot exceed the number of units.' } },
    ],
    validate: {
      requiredMessage: { tr: 'Adet, tesis ve gaz türü zorunludur.', en: 'Count, site and gas type are required.' },
    },
    systemMessages: {
      SF6: {
        tr: 'SF₆ GWP değeri 23.500 — 1 kg SF₆ kaçağı 23,5 ton CO₂\'ye eşdeğer. Servis kayıtlarından kesin dolum miktarını almanızı kesinlikle öneririz.',
        en: 'SF₆ GWP value is 23,500 — 1 kg SF₆ leak equals 23.5 tonnes of CO₂. We strongly recommend obtaining the exact refill amount from service records.',
      },
      R404A: {
        tr: 'R-404A yüksek GWP\'li. Kaçak miktarına özellikle dikkat ediniz.',
        en: 'R-404A has a high GWP. Pay special attention to the leakage amount.',
      },
    },
    next: '3D-4',
  },
  {
    // Question Map splits this into 3D-4-refill (required float) + 3D-4-capacity
    // (optional float) — was one free-text field ("Dolum: 2.5 kg | Kapasite: 8 kg")
    // that could never be read back programmatically. That blocked the zero-refill
    // check below (Advisor Trigger #6/#7: a refill of exactly 0 needs a follow-up
    // decision, which is impossible to detect reliably against free text).
    id: '3D-4',
    number: 62,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'compound',
    loopSource: '3D-0',
    loopNext: '3D-4-zero-decision',
    required: true,
    reportField: 'scope1.fugitive.refill_data',
    text: {
      tr: '[Ekipman] — Yıllık dolum miktarı ve sistem kapasitesi nedir?',
      en: '[Equipment] — What is the annual refill quantity and system capacity?',
    },
    helper: {
      tr: 'Yıllık dolum miktarını servis faturasından veya servis formundan alabilirsiniz — "yüklenen gaz miktarı" olarak geçer. Bu yıl hiç dolum yapılmadıysa 0 girin. Kapasite bilgisi kaçak oranını hesaplamak için kullanılır, opsiyoneldir.',
      en: 'You can get the annual refill amount from the service invoice or form — it appears as "gas charged". Enter 0 if no refill was done this year. Capacity information is used to calculate the leak rate and is optional.',
    },
    fields: [
      {
        id: 'refill_kg',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Yıllık dolum miktarı (kg)', en: 'Annual refill quantity (kg)' },
        placeholder: { tr: 'Örn: 2.5 (dolum yoksa 0)', en: 'e.g. 2.5 (enter 0 if none)' },
      },
      {
        id: 'capacity_kg',
        type: 'text',
        subtype: 'numeric',
        required: false,
        label: { tr: 'Sistem kapasitesi (kg) — opsiyonel', en: 'System capacity (kg) — optional' },
        placeholder: { tr: 'Örn: 8', en: 'e.g. 8' },
      },
      {
        // Only for the 2nd, 3rd … group of a type split at 3D-2 (groupOnly):
        // the gas chosen there is the first group's.
        id: 'gas_type',
        type: 'select',
        required: false,
        groupOnly: true,
        // Only the gases this equipment can hold: a gas pipeline offered
        // refrigerants (R-410A …) and no methane.
        optionsByItem: GAS_OPTIONS_BY_EQUIPMENT,
        label: { tr: 'Bu grubun soğutucu / gaz türü (Soru 61\'dekinden farklıysa)', en: 'This group’s refrigerant / gas type (if different from Question 61)' },
        options: [
          { value: 'R410A', label: { tr: 'R-410A (GWP: 2.088)', en: 'R-410A (GWP: 2,088)' }, gwp: 2088 },
          { value: 'R32', label: { tr: 'R-32 (GWP: 675)', en: 'R-32 (GWP: 675)' }, gwp: 675 },
          { value: 'R22', label: { tr: 'R-22 (GWP: 1.810) — aşamalı kaldırılıyor', en: 'R-22 (GWP: 1,810) — being phased out' }, gwp: 1810 },
          { value: 'R134a', label: { tr: 'R-134a (GWP: 1.430)', en: 'R-134a (GWP: 1,430)' }, gwp: 1430 },
          { value: 'R404A', label: { tr: 'R-404A (GWP: 3.922) — yüksek GWP', en: 'R-404A (GWP: 3,922) — high GWP' }, gwp: 3922 },
          { value: 'R1234yf', label: { tr: 'R-1234yf (GWP: 4) — düşük GWP', en: 'R-1234yf (GWP: 4) — low GWP' }, gwp: 4 },
          { value: 'SF6', label: { tr: 'SF₆ (GWP: 23.500) — çok yüksek GWP', en: 'SF₆ (GWP: 23,500) — very high GWP' }, gwp: 23500 },
          // Not refrigerants: a gas pipeline or LNG tank leaks methane, NF₃
          // cleaning equipment NF₃ (AR6 GWP-100).
          { value: 'CH4', label: { tr: 'Metan / doğalgaz (CH₄, GWP: 29,8)', en: 'Methane / natural gas (CH₄, GWP: 29.8)' }, gwp: 29.8 },
          { value: 'NF3', label: { tr: 'NF₃ (GWP: 17.400) — çok yüksek GWP', en: 'NF₃ (GWP: 17,400) — very high GWP' }, gwp: 17400 },
          { value: 'unknown', label: { tr: 'Bilinmiyor — sistem konservatif değer uygular', en: 'Unknown — system applies conservative value' }, gwp: null },
        ],
      },
    ],
    // A refill larger than the whole charge of the system is a typo (50,000
    // kg into an 8 kg system used to be accepted). Skipped without capacity.
    notAbove: [
      { field: 'refill_kg', max: 'capacity_kg', message: { tr: 'Yıllık dolum miktarı sistem kapasitesinden büyük olamaz. Servis faturasındaki kg değerini kontrol edin.', en: 'The annual refill cannot be larger than the system capacity. Check the kg on the service invoice.' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen yıllık dolum miktarını girin.', en: 'Please enter the annual refill quantity.' },
    },
    systemMessages: {
      // 'selected' sentinel: fires once either sub-field has been filled in.
      // Reminds the user where to find the refill quantity on their service invoice.
      selected: {
        tr: 'Servis faturanızda "yüklenen gaz miktarı" veya "şarj edilen gaz" yazıyor. Bu değeri direkt kullanabilirsiniz.',
        en: 'Your service invoice shows "gas charged" or "gas loaded". You can use this value directly.',
      },
    },
    next: '3D-4-zero-decision',
  },
  {
    // Advisor Triggers #6/#7 (ipcc_default_leakage / zero_leakage_declaration) —
    // a refill of exactly 0 doesn't mean "no leak", it means the user must
    // consciously choose between a conservative IPCC default and a documented
    // zero-leak declaration. Only shown for equipment where 3D-4's refill_kg
    // was 0; conditionalShowMatches drills into that compound sub-field across
    // every item in the finished 3D-0 loop (see its `field` support).
    id: '3D-4-zero-decision',
    number: '62a',
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    conditionalShow: { questionId: '3D-4', field: 'refill_kg', equals: 0 },
    required: true,
    reportField: 'scope1.fugitive.zero_refill_decision',
    text: {
      tr: 'Bazı ekipmanlarda yıllık dolum 0 olarak girildi. Bu kaynaklar için kaçak emisyonu nasıl hesaplansın?',
      en: 'Annual refill was entered as 0 for some equipment. How should leakage emissions be calculated for those sources?',
    },
    helper: {
      tr: 'Dolum yapılmamış olması sistemin çalışmadığı ya da hiç kaçak olmadığı anlamına gelmez. IPCC varsayılan kaçak oranı muhafazakar bir tahmindir ve genellikle önerilir. Sıfır kaçak beyanı yalnızca bakım kayıtlarıyla doğrulanabiliyorsa seçilmelidir — bu seçim danışman onayına gönderilir.',
      en: 'Zero refill does not necessarily mean the system was not running or had no leaks. The IPCC default leak rate is a conservative estimate and is generally recommended. Only declare zero leakage if you can substantiate it with maintenance records — this choice is sent for advisor approval.',
    },
    options: [
      { value: 'ipcc_default', label: { tr: 'IPCC varsayılan kaçak oranını uygula (önerilen)', en: 'Apply IPCC default leak rate (recommended)' } },
      { value: 'zero_declared', label: { tr: 'Sıfır kaçak olduğunu beyan ediyorum (belgeli/doğrulanmış)', en: 'I declare zero leakage (documented/verified)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      ipcc_default: {
        tr: 'IPCC Tier 1 varsayılan kaçak oranı uygulanacak. Bu kayıt danışman onayına gönderilecek.',
        en: 'The IPCC Tier 1 default leak rate will be applied. This entry will be sent for advisor approval.',
      },
      zero_declared: {
        tr: 'Sıfır kaçak beyanınız kaydedildi. Bu yüksek riskli bir varsayımdır ve danışman onayına gönderilecek — destekleyici bakım kayıtlarınızı hazır bulundurun.',
        en: 'Your zero-leakage declaration has been recorded. This is a high-risk assumption and will be sent for advisor approval — please have supporting maintenance records ready.',
      },
    },
    next: '3D-EF',
  },
  {
    id: '3D-EF',
    number: 63,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    loopSource: '3D-0',
    loopNext: 'TY-1',
    required: true,
    reportField: 'scope1.fugitive.gwp_reference',
    text: {
      tr: 'GWP referansı: IPCC AR6 (2021) onaylıyor musunuz?',
      en: 'GWP reference: Do you approve IPCC AR6 (2021)?',
    },
    helper: {
      tr: 'Sistem IPCC AR6 (2021) GWP değerlerini kullanıyor. Bu en güncel uluslararası standarttır. Farklı bir raporlama çerçevesi gerektiriyorsa AR4 veya AR5 seçebilirsiniz.',
      en: 'The system uses IPCC AR6 (2021) GWP values. This is the most current international standard. If a different reporting framework requires it, you can select AR4 or AR5.',
    },
    options: [
      { value: 'AR6', label: { tr: 'Onayla — IPCC AR6 (2021) kullanılsın (önerilen)', en: 'Approve — Use IPCC AR6 (2021) (recommended)' } },
      // Was one "AR4/AR5" option that silently recorded AR4 — AR5 could not
      // be chosen at all.
      { value: 'AR5', label: { tr: 'IPCC AR5 (2014) kullanılsın', en: 'Use IPCC AR5 (2014)' } },
      { value: 'AR4', label: { tr: 'IPCC AR4 (2007) kullanılsın', en: 'Use IPCC AR4 (2007)' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen GWP referansını onaylayın.', en: 'Please approve the GWP reference.' },
    },
    next: 'TY-1',
  },

  {
    id: 'TY-1',
    number: 64,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'scope1.confirmed',
    text: {
      tr: 'Kapsam 1 özeti: Tespit edilen kaynaklar ve miktarlar doğru mu?',
      en: 'Scope 1 summary: Are the identified sources and quantities correct?',
    },
    helper: {
      tr: 'Kapsam 1 için girdiğiniz kaynaklar ve miktarlar aşağıda. Yanlış veya eksik bir şey varsa düzenleyebilirsiniz.',
      en: 'The Scope 1 sources and amounts you entered are shown below. If anything is incorrect or missing, you can edit.',
    },
    options: [
      { value: 'confirmed', label: { tr: 'Onayla — Kapsam 1 tamamlandı', en: 'Approve — Scope 1 complete' } },
      { value: 'edit', label: { tr: 'Düzenle — Bir kaynağı değiştirmek istiyorum', en: 'Edit — I want to change a source' } },
      { value: 'add_source', label: { tr: 'Kaynak ekle — Gözden kaçan bir kaynak var', en: 'Add source — I missed a source' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      confirmed: {
        tr: 'Kapsam 1 tamamlandı! Şimdi Kapsam 2 — satın alınan enerji emisyonlarına geçiyoruz.',
        en: 'Scope 1 complete! We are now moving to Scope 2 — purchased energy emissions.',
      },
    },
    // showSummaryTable: true causes the questionnaire UI to render
    // the Scope1SummaryTable component above the answer chips for this question.
    showSummaryTable: true,
    nextByValue: {
      confirmed: '4-GİRİŞ',
      edit: 'TY-edit',   // section picker — user chooses which block to revisit
      add_source: 'TY-2',
    },
  },

  {
    id: 'TY-edit',
    number: '63b',
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'section_picker',
    required: true,
    text: {
      tr: 'Hangi Kapsam 1 bölümünü düzenlemek istiyorsunuz?',
      en: 'Which Scope 1 section would you like to edit?',
    },
    helper: {
      tr: 'Seçtiğiniz bölümün ilk sorusuna yönlendirileceksiniz. Yalnızca o bölümü güncelleyip Kapsam 1 özet ekranına dönebilirsiniz.',
      en: 'You will be taken to the first question of the selected section. Update just that section and return to the Scope 1 summary.',
    },
    options: [
      {
        value: '3A-0',
        label: { tr: '3A — Sabit Yanma', en: '3A — Stationary Combustion' },
        description: { tr: 'Kazan, jeneratör, fırın ve sabit yakma ekipmanları', en: 'Boilers, generators, furnaces and stationary combustion equipment' },
      },
      {
        value: '3B-0',
        label: { tr: '3B — Mobil Yanma', en: '3B — Mobile Combustion' },
        description: { tr: 'Şirkete ait araçlar ve iş makineleri', en: 'Company-owned vehicles and machinery' },
      },
      {
        value: '3C-0',
        label: { tr: '3C — Proses Emisyonları', en: '3C — Process Emissions' },
        description: { tr: 'Kimyasal, biyolojik ve endüstriyel prosesler', en: 'Chemical, biological and industrial processes' },
      },
      {
        value: '3D-0',
        label: { tr: '3D — Kaçak Emisyonlar', en: '3D — Fugitive Emissions' },
        description: { tr: 'Soğutma sistemleri ve gaz sızıntıları', en: 'Cooling systems and gas leaks' },
      },
    ],
    nextByValue: {
      '3A-0': '3A-0',
      '3B-0': '3B-0',
      '3C-0': '3C-0',
      '3D-0': '3D-0',
    },
  },

  {
    id: 'TY-2',
    number: 65,
    stage: 3,
    block: '3D',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 300,
    conditionalShow: { questionId: 'TY-1', equals: 'add_source' },
    reportField: 'scope1.missed_source',
    text: {
      tr: 'Gözden kaçan kaynağı tanımlayın.',
      en: 'Describe the missed emission source.',
    },
    placeholder: {
      tr: 'Örn: Çatımızda hava ısıtma sistemi var, LPG ile çalışıyor',
      en: 'Example: We have a roof heating system that runs on LPG',
    },
    helper: {
      tr: 'Kaynağı kendi ifadenizle yazın. Sistem hangi kategoriye gireceğini belirleyecek ve onayınızı soracak.',
      en: 'Describe the source in your own words. The system will determine which category it belongs to and ask for your confirmation.',
    },
    validate: {
      maxLengthMessage: { tr: 'Açıklama en fazla 300 karakter olabilir.', en: 'Description must be at most 300 characters.' },
    },
    next: '4-GİRİŞ',
  },

  // ── STAGE 4 ─ Scope 2 Emissions ───────────────────────────────────────────
  {
    id: '4-GİRİŞ',
    number: 66,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'info',
    required: false,
    text: {
      tr: 'Kapsam 2 Giriş Ekranı — Dışarıdan satın aldığınız enerjinin emisyonlarını hesaplayalım.',
      en: 'Scope 2 Introduction — Let\'s calculate the emissions from your purchased energy.',
    },
    systemMessages: {
      onLoad: {
        tr: 'Kapsam 2, dışarıdan satın aldığınız elektrik, ısı, buhar veya soğutma enerjisinden kaynaklanan dolaylı emisyonları kapsar. Bu versiyonda location-based (konum bazlı) metodoloji uygulanır: emisyonlar tesisinizin bulunduğu bölgenin ortalama şebeke faktörüyle hesaplanır.',
        en: 'Scope 2 covers indirect emissions from purchased electricity, heat, steam, or cooling energy. This version applies the location-based methodology: emissions are calculated using the average grid factor of your facility\'s region.',
      },
      warning: {
        tr: 'Dikkat: Kendi ürettiğiniz enerji (güneş paneli, rüzgar türbini vb.) bu kapsamın dışındadır. Aşama 3\'teki araçlarınızın elektrik şarjı da bu aşamada kayıt altına alınacak.',
        en: 'Note: Self-generated energy (solar panels, wind turbines, etc.) is outside this scope. Your electric vehicle charging from Stage 3 will also be recorded here.',
      },
    },
    next: '4A-0',
  },
  {
    id: '4A-0',
    number: 67,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.grid_electricity',
    text: {
      tr: 'Şebekeden elektrik satın alıyor musunuz?',
      en: 'Do you purchase electricity from the grid?',
    },
    helper: {
      tr: 'Fatura ödediğiniz her türlü elektrik tüketimi bu kapsamda. Tamamen güneş enerjisi gibi kendi üretiminizle çalışıyorsanız \'Hayır\' seçebilirsiniz.',
      en: 'Any electricity consumption for which you pay a bill falls under this scope. If you operate entirely on self-generation such as solar, you may select \'No\'.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      yes: {
        tr: 'Her tesisiniz için ayrı elektrik tüketimi soracağız. Faturalarınızı veya sayaç verilerinizi hazır bulundurmanızı öneririz.',
        en: 'We will ask for electricity consumption data for each facility separately. We recommend having your invoices or meter readings ready.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '4A-1',
      no: '4A-EV',
    },
  },
  {
    id: '4A-1',
    number: 68,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'text',
    subtype: 'numeric',
    required: true,
    loopType: 'per_facility',
    loopSource: '2A-1',
    loopNext: '4A-1a',
    reportField: 'scope2.facility_electricity_kwh',
    text: {
      tr: '[Tesis adı] — Yıllık elektrik tüketimi nedir?',
      en: '[Site name] — What is the annual electricity consumption?',
    },
    placeholder: {
      tr: 'Örn: 45.000 kWh',
      en: 'Example: 45,000 kWh',
    },
    helper: {
      tr: 'Yıllık toplam tüketim. Fatura veya sayaç verisi en doğru kaynaktır. Faturanız MWh ise birim olarak MWh seçin. Bilmiyorsanız tahmin ile başlayabilirsiniz.',
      en: 'Annual total consumption. Invoice or meter data is the most accurate source. If your invoice is in MWh, choose MWh as the unit. You can start with an estimate if unsure.',
    },
    units: ['kWh', 'MWh'],
    systemMessages: {
      facilityStart: {
        tr: 'Tesis [N]/[Toplam]: [Tesis adı]. Bu tesis için elektrik tüketimini giriyoruz.',
        en: 'Site [N]/[Total]: [Site name]. Entering electricity consumption for this site.',
      },
      mwhConverted: {
        tr: 'MWh değeriniz kWh\'a dönüştürüldü: [değer] MWh = [değer×1000] kWh.',
        en: 'Your MWh value was converted to kWh: [value] MWh = [value×1000] kWh.',
      },
      tlWarning: {
        tr: 'Fatura tutarı girildi. Para biriminden kWh tahmini yapacağız — daha az doğru.',
        en: 'Invoice amount entered. We will estimate kWh from the monetary amount — less accurate.',
      },
      zeroWarning: {
        tr: 'Bu tesis için 0 kWh girdiniz. Tesis o yıl hiç elektrik kullanmadıysa doğru; değilse "Önceki soru" ile dönüp düzeltin.',
        en: 'You entered 0 kWh for this facility. That is right if it used no electricity that year; otherwise go back with "Previous question" and correct it.',
      },
      empty: {
        tr: 'Lütfen yıllık elektrik tüketimini girin.',
        en: 'Please enter the annual electricity consumption.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Tüketim miktarı zorunludur.', en: 'Consumption amount is required.' },
    },
    // nextByValue removed: 4A-1 is text/numeric — the answer is a number string,
    // never the unit key 'kwh'/'mwh'/'tl'. Route via next; 4A-1a is conditional.
    next: '4A-2',
  },
  {
    id: '4A-1a',
    number: 69,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'text',
    subtype: 'numeric',
    required: false,
    // Only when some site's consumption was entered as an invoice amount in
    // TL. 4A-1 offers kWh / MWh only today, so this stays hidden — it was
    // asked of everyone, with a helper about converting an amount nobody
    // could have entered.
    conditionalShow: { questionId: '4A-1', unitIn: ['TL'] },
    reportField: 'scope2.facility_unit_price',
    text: {
      tr: '[Fatura tutarı girilmişse] Birim elektrik fiyatı nedir? (İsteğe bağlı)',
      en: '[If invoice amount entered] What is the unit electricity price? (Optional)',
    },
    placeholder: {
      tr: 'Örn: 3.85 TL/kWh',
      en: 'Example: 3.85 TL/kWh',
    },
    helper: {
      tr: 'Faturanızın son sayfasında veya EPDK web sitesinde birim fiyatı bulabilirsiniz. Bu değerle fatura tutarından kWh hesaplanacak. Tahmin olduğundan raporunuzda belgelenecek.',
      en: 'You can find the unit price on the last page of your invoice or on the EPDK website. kWh will be calculated from the invoice amount using this value. It will be documented as an estimate in your report.',
    },
    systemMessages: {
      calculated: {
        tr: 'Tahmini tüketim: [TL tutarı] / [birim fiyat] = [kWh]. Bu tahmin raporunuzda \'tahmini veri\' olarak işaretlenecek.',
        en: 'Estimated consumption: [TL amount] / [unit price] = [kWh]. This estimate will be flagged as \'estimated data\' in your report.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Birim fiyat zorunludur.', en: 'Unit price is required.' },
    },
    next: '4A-2',
  },
  {
    id: '4A-2',
    number: 70,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.facility_shared_building',
    text: {
      tr: 'Tesislerinizden biri veya birkaçı paylaşımlı ya da kiralık bir binada mı?',
      en: 'Are any of your sites in a shared or rented building?',
    },
    helper: {
      tr: 'Ofis binanızı başka şirketlerle paylaşıyorsanız veya kiracıysanız \'Evet\' seçin. Tüketim payını bina yönetiminden belgesiyle veya metrekare oranıyla hesaplayacağız.',
      en: 'If you share your office building with other companies or are a tenant, select \'Yes\'. We will calculate your consumption share using a building management document or floor area ratio.',
    },
    options: [
      { value: 'no', label: { tr: 'Hayır — tesisin tamamı bizim / bağımsız bina', en: 'No — we own the entire site / independent building' } },
      { value: 'yes', label: { tr: 'Evet — paylaşımlı bina (kiracı, ortak kullanım vb.)', en: 'Yes — shared building (tenant, common use, etc.)' } },
    ],
    systemMessages: {
      yes: {
        tr: 'Paylaşımlı bina seçildi. Bina yönetiminden tüketim payı belgesi alabilir misiniz? Belge varsa en doğru veridir. Yoksa metrekare bazlı tahmin yapabiliriz.',
        en: 'Shared building selected. Can you obtain a consumption allocation document from building management? A document is the most accurate data. If not, we can estimate using floor area.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      no: '4A-3',
      yes: '4A-2s',
    },
  },
  {
    // Which sites the shared-building questions are about — 4A-2a…2c used
    // to be asked once with no site named, so it was unclear which of
    // several facilities the share or the m² belonged to.
    id: '4A-2s',
    number: '70a',
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    repeatable: true,
    required: true,
    conditionalShow: { questionId: '4A-2', equals: 'yes' },
    reportField: 'scope2.shared_building_sites',
    text: {
      tr: 'Hangi tesis(ler) paylaşımlı ya da kiralık bir binada?',
      en: 'Which facilities are in a shared or leased building?',
    },
    helper: {
      tr: 'Tanımladığınız tesislerden seçin; birden fazlaysa "+ Başka Ekle" ile ekleyin.',
      en: 'Choose from the facilities you defined; add more with "+ Add Another".',
    },
    fields: [
      { id: 'facility', type: 'text', optionsFrom: 'facilities', required: true, label: { tr: 'Tesis', en: 'Facility' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir tesis seçin.', en: 'Please choose at least one facility.' },
    },
    next: '4A-2a',
  },
  {
    id: '4A-2a',
    number: 71,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: '4A-2', equals: 'yes' },
    reportField: 'scope2.building_mgmt_doc_available',
    text: {
      tr: '[Paylaşımlı bina] Bina yönetiminden tüketim payı belgesi alabilir misiniz?',
      en: '[Shared building] Can you obtain a consumption allocation document from building management?',
    },
    helper: {
      tr: 'Bina yönetiminden şirketinize düşen kWh payını gösteren resmi belge en doğru veridir. Alınamazsa metrekare oranı ile tahmin yapılabilir.',
      en: 'An official document from building management showing your company\'s kWh share is the most accurate data. If unavailable, estimation using floor area ratio is possible.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — bina yönetimi belge sağlayabilir', en: 'Yes — building management can provide a document' } },
      { value: 'no', label: { tr: 'Hayır — belge alınamıyor', en: 'No — document not available' } },
    ],
    systemMessages: {
      yes: {
        tr: 'Bina yönetiminden alacağınız tüketim payı belgesi Seviye 1 veri sayılır — en doğru yöntem budur.',
        en: 'The consumption share document from building management is considered Level 1 data — this is the most accurate method.',
      },
      no: {
        tr: 'Metrekare bazlı tahmin uygulanacak: Şirket alanı (m²) / Bina toplam alanı (m²) × Bina toplam tüketimi = Şirket payı. Aşama 6\'da kabul olarak belgelenecek.',
        en: 'Floor area-based estimation will be applied: Company area (m²) / Building total area (m²) × Building total consumption = Company share. Will be documented as an assumption in Stage 6.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    next: '4A-3',
    nextByValue: {
      yes: '4A-2b',
      no: '4A-2c',
    },
  },
  {
    id: '4A-2b',
    number: 72,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'text',
    subtype: 'numeric',
    required: true,
    conditionalShow: { questionId: '4A-2a', equals: 'yes' },
    reportField: 'scope2.building_mgmt_kwh',
    text: {
      tr: 'Bina yönetiminin beyan ettiği yıllık tüketim payınız (kWh) nedir?',
      en: 'What annual consumption share (kWh) has building management declared for you?',
    },
    placeholder: {
      tr: 'Örn: 18.500 kWh',
      en: 'Example: 18,500 kWh',
    },
    helper: {
      tr: 'Paylaşımlı binadaki tesisiniz için bina yönetiminin size ilettiği yıllık kWh değerini girin. Değer yanıtlarınızla birlikte kaydedilir.',
      en: 'Enter the annual kWh value building management communicated for your site in the shared building. It is saved with your answers.',
    },
    systemMessages: {
      higher: {
        tr: 'Bina yönetimi beyanı daha önce girdiğiniz değerden yüksek. Hangisi daha doğru? Bina yönetimi beyanı güncel ise onu kullanmanızı öneririz.',
        en: 'Building management declaration is higher than the value you previously entered. Which is more accurate? We recommend using the building management declaration if it is current.',
      },
      saved: {
        tr: 'Bina yönetimi beyanı kaydedildi: [kWh]. Bu değer Seviye 1 veri olarak işaretlendi.',
        en: 'Building management declaration saved: [kWh]. This value has been flagged as Level 1 data.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Tüketim payı zorunludur.', en: 'Consumption share is required.' },
    },
    next: '4A-3',
  },
  {
    id: '4A-2c',
    number: 73,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: '4A-2a', equals: 'no' },
    reportField: 'scope2.building_m2_estimate',
    text: {
      tr: '[Belge yok] Şirketin net kira alanı ve binanın toplam alanı nedir?',
      en: '[No document] What is the company\'s net floor area and the building\'s total area?',
    },
    placeholder: {
      tr: 'Şirket alanı: 350 m² | Bina toplam: 2.400 m²',
      en: 'Company area: 350 m² | Building total: 2,400 m²',
    },
    helper: {
      tr: 'Pay oranı = Şirket alanı / Bina toplam alanı. Örn: 350/2400 = %14.6 → Bu oran bina toplam elektrik tüketimine uygulanır. Kira sözleşmenizde net alan yazıyor.',
      en: 'Share ratio = Company area / Building total area. Example: 350/2400 = 14.6% → This ratio is applied to the building\'s total electricity consumption. Net area is stated in your lease agreement.',
    },
    fields: [
      { id: 'company_m2', label: { tr: 'Şirket kira alanı (m²)', en: 'Company lease area (m²)' }, type: 'numeric', required: true },
      { id: 'building_m2', label: { tr: 'Bina toplam alanı (m²)', en: 'Building total area (m²)' }, type: 'numeric', required: true },
    ],
    systemMessages: {
      logicError: {
        tr: 'Şirket kira alanı, bina toplam alanından büyük olamaz. Lütfen değerleri kontrol edin.',
        en: 'Company lease area cannot be greater than the building total area. Please check the values.',
      },
      calculated: {
        tr: 'Pay oranı: [şirket_m2]/[bina_m2] = %[oran]. Tahmini tüketiminiz: [kWh]. Bu tahmin raporunuzda \'m² bazlı tahmini\' olarak belgelenecek.',
        en: 'Share ratio: [company_m2]/[building_m2] = [ratio]%. Estimated consumption: [kWh]. This estimate will be documented as \'m²-based estimate\' in your report.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Her iki alan da zorunludur.', en: 'Both fields are required.' },
      logicMessage: { tr: 'Şirket alanı bina alanından büyük olamaz.', en: 'Company area cannot exceed building area.' },
    },
    notAbove: [
      { field: 'company_m2', max: 'building_m2', message: { tr: 'Şirket kira alanı, bina toplam alanından büyük olamaz. Lütfen değerleri kontrol edin.', en: 'Company lease area cannot be greater than the building total area. Please check the values.' } },
    ],
    next: '4A-3',
  },
  {
    id: '4A-3',
    number: 74,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.onsite_generation',
    text: {
      tr: '[Tesis adı] — Sahadaki yenilenebilir enerji üretiminiz var mı?',
      en: '[Site name] — Do you have on-site renewable energy generation?',
    },
    helper: {
      tr: 'Çatı güneş paneli, rüzgar türbini, biyogaz sistemi gibi sahada enerji üretiminiz varsa \'Evet\' seçin. Bu üretim Kapsam 2\'den düşülmez ama ayrıca raporlanır.',
      en: 'If you have on-site energy generation such as rooftop solar panels, wind turbines, or biogas systems, select \'Yes\'. This generation is not deducted from Scope 2 but is reported separately.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      yes: {
        tr: 'Sahadaki yenilenebilir enerji üretiminiz Kapsam 2 hesabından düşülmez. Ancak raporunuzda ayrı bir bölümde \'sıfır emisyonlu üretim\' olarak gösterilecek. Bu durum şirketinizin iklim çabasını daha görünür kılar.',
        en: 'Your on-site renewable energy generation is not deducted from Scope 2. However, it will be shown as \'zero-emission generation\' in a separate section of your report, making your company\'s climate efforts more visible.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '4A-3a',
      no: '4A-EF',
    },
  },
  {
    id: '4A-3a',
    number: 75,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: '4A-3', equals: 'yes' },
    reportField: 'scope2.onsite_generation_detail',
    text: {
      tr: '[Sahada üretim] Yılda ne kadar elektrik üretiyorsunuz ve bir kısmını şebekeye satıyor musunuz?',
      en: '[On-site generation] How much electricity do you generate per year, and do you sell any to the grid?',
    },
    placeholder: {
      tr: 'Üretim: 12.000 kWh | Şebeke satışı: Hayır',
      en: 'Production: 12,000 kWh | Grid sales: No',
    },
    helper: {
      tr: 'Yıllık üretim miktarını inverter veya sayaç verilerinden alabilirsiniz. Şebekeye sattığınız kısım ayrı kaydedilecek — satış Kapsam 2\'yi azaltmaz, yalnızca raporlanır.',
      en: 'You can obtain the annual production amount from inverter or meter data. The portion sold to the grid will be recorded separately — grid sales do not reduce Scope 2, they are only reported.',
    },
    fields: [
      // Which site generates — the question used to name none.
      { id: 'facility', type: 'text', optionsFrom: 'facilities', required: true, label: { tr: 'Üretimin yapıldığı tesis', en: 'Facility where it is generated' } },
      { id: 'production_kwh', label: { tr: 'Yıllık üretim (kWh)', en: 'Annual production (kWh)' }, type: 'numeric', required: true },
      { id: 'grid_sales', label: { tr: 'Şebekeye satış var mı?', en: 'Any grid sales?' }, type: 'boolean', required: true },
      { id: 'grid_sales_kwh', label: { tr: 'Şebeke satış miktarı (kWh)', en: 'Grid sales amount (kWh)' }, type: 'numeric', required: false, conditionalOn: 'grid_sales' },
    ],
    systemMessages: {
      gridSales: {
        tr: 'Şebekeye sattığınız enerji Kapsam 2 hesabınızı azaltmaz. Yalnızca sahada tüketilen kısım raporunuzu etkiler. Örneğin: 12.000 kWh üretip 4.000 kWh sattıysanız 8.000 kWh sahada tüketim sayılır ve bu Kapsam 2\'nizden bağımsız raporlanır.',
        en: 'Energy sold to the grid does not reduce your Scope 2 calculation. Only the portion consumed on-site affects your report. For example: if you produce 12,000 kWh and sell 4,000 kWh, 8,000 kWh counts as on-site consumption and is reported independently of your Scope 2.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Üretim miktarı zorunludur.', en: 'Production amount is required.' },
    },
    notAbove: [
      { field: 'grid_sales_kwh', max: 'production_kwh', message: { tr: 'Şebekeye satış, yıllık üretimden fazla olamaz. Lütfen değerleri kontrol edin.', en: 'Grid sales cannot be more than the annual production. Please check the values.' } },
    ],
    next: '4A-EF',
  },
  {
    id: '4A-EF',
    number: 76,
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.supplier_ef_declaration',
    text: {
      tr: 'Elektrik tedarikçinizin resmi emisyon beyanı var mı?',
      en: 'Does your electricity supplier have an official emission declaration?',
    },
    helper: {
      tr: 'Tedarikçinizin resmi emisyon beyanı piyasa bazlı Kapsam 2 sonucunda kullanılır. Envanter toplamı her zaman konum bazlıdır: her tesisin kendi ülkesinin şebeke emisyon faktörü. İki sonuç raporda ayrı verilir, toplanmaz.',
      en: 'Your supplier\'s official emission declaration is used in the market-based Scope 2 result. The inventory total is always location-based: each facility\'s own country grid emission factor. The report gives the two results separately; they are never added together.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tedarikçi resmi emisyon beyanı var', en: 'Yes — supplier has an official emission declaration' } },
      { value: 'no', label: { tr: 'Hayır — beyan yok', en: 'No — no declaration available' } },
    ],
    systemMessages: {
      no_turkey: {
        tr: 'Türkiye şebeke emisyon faktörü öneriliyor: 0.4312 kg CO₂e/kWh (TÜİK/DEFRA 2023). Kaynak: DEFRA Greenhouse Gas Conversion Factors 2023. Kullanmak ister misiniz?',
        en: 'Turkey grid emission factor suggested: 0.4312 kg CO₂e/kWh (TÜİK/DEFRA 2023). Source: DEFRA Greenhouse Gas Conversion Factors 2023. Would you like to use this?',
      },
      no_country_ef_missing: {
        tr: 'Bu ülke için Seviye 2 EF bulunamadı. Bölgesel ortalama (Seviye 3) uygulandı. Ülkenin ulusal enerji ajansından güncel EF almanızı öneririz.',
        en: 'Level 2 EF not found for this country. Regional average (Level 3) was applied. We recommend obtaining current EF from the country\'s national energy agency.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '4A-EF-a',
      no: '4A-EV',
    },
    next: '4A-EV',
  },
  {
    // "Evet" on 4A-EF used to lead nowhere — the document was never asked
    // for. A factor valid for the reporting year feeds the market-based
    // Scope 2 result; the location-based grid factor stays in the inventory
    // (questionnaire/step_entries.py scope2_market_based).
    id: '4A-EF-a',
    number: '76a',
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    required: true,
    reportField: 'scope2.supplier_ef_document',
    conditionalShow: { questionId: '4A-EF', equals: 'yes' },
    text: {
      tr: 'Tedarikçi emisyon beyanının bilgilerini girin',
      en: 'Enter the supplier emission declaration details',
    },
    helper: {
      tr: 'Elektrik tedarikçinizin beyanındaki emisyon faktörünü, birimini, belge adını, yılını ve beyanın geçerli olduğu pazarı (ülkeyi) girin. Beyan yalnızca o ülkedeki tesislerin piyasa bazlı sonucunda kullanılır.',
      en: 'Enter the emission factor, its unit, the document name and year from the electricity supplier declaration, and the market (country) it covers. It is used only in the market-based result of the facilities in that country.',
    },
    fields: [
      {
        id: 'ef_value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Emisyon faktörü değeri', en: 'Emission factor value' },
        placeholder: { tr: 'Örn: 0.2023', en: 'e.g. 0.2023' },
      },
      {
        id: 'ef_unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'kgCO2e_kWh', label: { tr: 'kg CO₂e / kWh', en: 'kg CO₂e / kWh' } },
          { value: 'kgCO2e_MWh', label: { tr: 'kg CO₂e / MWh', en: 'kg CO₂e / MWh' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'ef_source',
        format: 'name',
        type: 'text',
        required: true,
        label: { tr: 'Belge kaynağı (tedarikçi / rapor adı)', en: 'Document source (supplier / report name)' },
        placeholder: { tr: 'Örn: XYZ Elektrik A.Ş. — Emisyon Beyanı 2023', en: 'e.g. XYZ Electricity Ltd. — Emission Declaration 2023' },
        maxLength: 200,
      },
      {
        id: 'ef_year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Beyan yılı', en: 'Declaration year' },
        placeholder: { tr: 'Örn: 2023', en: 'e.g. 2023' },
      },
      {
        // A supplier's declaration is valid for its own electricity market
        // only: a Turkish supplier's factor is not applied to a site abroad.
        id: 'ef_market',
        type: 'select',
        renderAs: 'native_select',
        optionsFrom: 'facility_countries',
        options: COUNTRY_SELECT_OPTIONS,
        required: true,
        label: { tr: 'Beyanın geçerli olduğu pazar (ülke)', en: 'Market (country) the declaration covers' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm beyan alanlarını doldurun.', en: 'Please fill in all declaration fields.' },
    },
    next: '4A-EV',
  },
  {
    // 3B-5 promises the charging of electric vehicles is asked in Stage 4.
    // Charging already on a site bill (4A-1) is not counted twice.
    id: '4A-EV',
    number: '76b',
    stage: 4,
    block: '4A',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    required: true,
    reportField: 'scope2.ev_charging',
    conditionalShow: { questionId: '3B-5', equals: 'electric' },
    text: {
      tr: 'Elektrikli araçlarınızın yıllık şarj elektriği ne kadar?',
      en: 'How much electricity did your electric vehicles use for charging in the year?',
    },
    helper: {
      tr: 'Şarj faturası, şarj istasyonu kaydı veya araç uygulamasındaki toplam kWh. Araçlar tesiste şarj ediliyorsa bu elektrik zaten tesis faturasında (4A-1) vardır — iki kez sayılmaz.',
      en: 'Total kWh from charging invoices, charger records or the vehicle app. Charging at your sites is already on the site bill (4A-1) — it is not counted twice.',
    },
    fields: [
      { id: 'ev_kwh', type: 'text', subtype: 'numeric', required: true, label: { tr: 'Yıllık şarj elektriği (kWh)', en: 'Annual charging electricity (kWh)' }, placeholder: { tr: 'Örn: 4.500', en: 'e.g. 4,500' } },
      {
        id: 'in_site_bill',
        type: 'select',
        required: true,
        label: { tr: 'Bu elektrik 4A-1\'deki tesis elektriğine dahil mi?', en: 'Is this electricity part of the site electricity in 4A-1?' },
        options: [
          { value: 'yes', label: { tr: 'Evet — tesiste şarj ediliyor (ayrıca sayılmaz)', en: 'Yes — charged at our sites (not counted again)' } },
          { value: 'no', label: { tr: 'Hayır — dışarıda / ayrı faturalı şarj', en: 'No — charged elsewhere / billed separately' } },
        ],
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen şarj elektriğini ve faturaya dahil olup olmadığını girin.', en: 'Please enter the charging electricity and whether it is on the site bill.' },
    },
    next: '4B-0',
  },
  {
    id: '4B-0',
    number: 77,
    stage: 4,
    block: '4B',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.purchased_heat_steam',
    text: {
      tr: 'Dışarıdan ısı, buhar, soğutma veya sıkıştırılmış hava satın alıyor musunuz?',
      en: 'Do you purchase heat, steam, cooling or compressed air from external sources?',
    },
    helper: {
      tr: 'Bölgesel ısıtma/soğutma ağına bağlıysanız, fabrika dışından buhar satın alıyorsanız veya ortak kompresör sistemi kullanıyorsanız \'Evet\' seçin. Çoğu ofis şirketi için bu \'Hayır\'dır.',
      en: 'If you are connected to a district heating/cooling network, purchase steam from outside the plant, or use a shared compressor system, select \'Yes\'. For most office companies, this is \'No\'.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      yes: {
        tr: 'Satın aldığınız enerji türlerini ve yıllık miktarlarını soracağız. Tedarikçi faturanızı hazır bulundurmanızı öneririz.',
        en: 'We will ask for the types and annual amounts of energy you purchase. We recommend having your supplier invoices ready.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '4B-1',
      no: '4C-1',
    },
  },
  {
    id: '4B-1',
    number: 78,
    stage: 4,
    block: '4B',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'multi_select',
    required: true,
    reportField: 'scope2.purchased_energy_types',
    text: {
      tr: 'Satın aldığınız enerji türleri hangileri?',
      en: 'Which types of energy do you purchase?',
    },
    helper: {
      tr: 'Satın aldığınız türlerin hepsini seçin — her biri için yıllık miktarı bir sonraki soruda gireceksiniz. Birim olarak GJ veya MWh tercih edilir — faturanızda hangisi yazıyorsa onu kullanın.',
      en: 'Select every type you buy — you enter the annual amount for each in the next question. GJ or MWh is preferred — use whichever appears on your invoice.',
    },
    options: [
      { value: 'heat', label: { tr: 'Isı / Merkezi ısıtma (district heating)', en: 'Heat / District heating' }, unit: ['GJ', 'MWh'] },
      { value: 'steam', label: { tr: 'Buhar', en: 'Steam' }, unit: ['GJ', 'MWh', 'tonnes'] },
      { value: 'cooling', label: { tr: 'Soğutma / Merkezi soğutma (district cooling)', en: 'Cooling / District cooling' }, unit: ['GJ', 'MWh'] },
      { value: 'compressed_air', label: { tr: 'Sıkıştırılmış hava', en: 'Compressed air' }, unit: ['GJ', 'm³'] },
    ],
    systemMessages: {
      steam: {
        tr: 'Buhar için basınç (bar) ve sıcaklık (°C) değerlerini biliyorsanız daha doğru emisyon faktörü uygulanabilir. İsteğe bağlıdir — bilmiyorsanız genel EF kullanılır.',
        en: 'If you know the pressure (bar) and temperature (°C) values for steam, a more accurate emission factor can be applied. This is optional — if unknown, a general EF will be used.',
      },
    },
    validate: {
      requiredMessage: { tr: 'En az bir enerji türü seçin.', en: 'Select at least one energy type.' },
    },
    next: '4B-2',
  },
  {
    // Question Map: 4B-consumption + 4B-unit (both required) — 4B-1's own text
    // already asks "types AND annual amounts", but the UI only ever captured
    // the type multi-select and skipped straight to 4B-EF, so no purchased
    // heat/steam/cooling/compressed-air quantity was ever recorded.
    id: '4B-2',
    number: '78a',
    stage: 4,
    block: '4B',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'fuel_loop',
    loopSource: '4B-1',
    loopNext: '4B-EF',
    required: true,
    reportField: 'scope2.purchased_energy_consumption',
    text: {
      tr: '[Enerji türü] — Yıllık tüketim miktarı nedir?',
      en: '[Energy type] — What is the annual consumption quantity?',
    },
    placeholder: { tr: 'Örn: 850 GJ', en: 'Example: 850 GJ' },
    helper: {
      tr: 'Tedarikçi faturanızdaki yıllık toplam miktarı girin.',
      en: 'Enter the annual total amount from your supplier invoice.',
    },
    units: {
      heat: ['GJ', 'MWh'],
      steam: ['GJ', 'MWh', 'tonnes'],
      cooling: ['GJ', 'MWh'],
      compressed_air: ['GJ', 'm³'],
    },
    validate: {
      requiredMessage: { tr: 'Lütfen tüketim miktarını girin.', en: 'Please enter the consumption amount.' },
    },
    next: '4B-EF',
  },
  {
    id: '4B-EF',
    number: 79,
    stage: 4,
    block: '4B',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    reportField: 'scope2.heat_supplier_ef_declaration',
    text: {
      tr: 'Satın aldığınız ısı, buhar veya soğutma için tedarikçinin emisyon beyanı var mı?',
      en: 'Does the supplier of your purchased heat, steam or cooling have an emission declaration?',
    },
    helper: {
      tr: 'Bölgesel ısı/buhar ağı işleticisi veya tedarikçi emisyon beyanı sağlıyorsa en doğru veridir. Yoksa sistem bölgesel ısıtma/buhar EF\'sini önerecek.',
      en: 'If the district heat/steam network operator or supplier provides an emission declaration, this is the most accurate data. Otherwise, the system will suggest the regional heating/steam EF.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — tedarikçi emisyon beyanı var', en: 'Yes — supplier has an emission declaration' } },
      { value: 'no', label: { tr: 'Hayır — beyan yok', en: 'No — no declaration available' } },
    ],
    systemMessages: {
      no_heat: {
        tr: 'DEFRA bölgesel ısıtma EF öneriliyor. Kaynak: DEFRA Greenhouse Gas Conversion Factors 2023. Tedarikçi beyanı pratikte nadir olduğundan Seviye 2 standart kabul görür.',
        en: 'DEFRA district heating EF suggested. Source: DEFRA Greenhouse Gas Conversion Factors 2023. Level 2 is the standard since supplier declarations are rare in practice.',
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      yes: '4B-EF-a',
      no: '4C-1',
    },
    next: '4C-1',
  },
  {
    // "Evet" on 4B-EF used to lead nowhere — the document was never asked
    // for. A factor valid for the reporting year feeds the market-based
    // Scope 2 result; the location-based grid factor stays in the inventory
    // (questionnaire/step_entries.py scope2_market_based).
    id: '4B-EF-a',
    number: '79a',
    stage: 4,
    block: '4B',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'compound',
    required: true,
    reportField: 'scope2.heat_supplier_ef_document',
    conditionalShow: { questionId: '4B-EF', equals: 'yes' },
    text: {
      tr: 'Tedarikçi emisyon beyanının bilgilerini girin',
      en: 'Enter the supplier emission declaration details',
    },
    helper: {
      tr: 'Isı/buhar tedarikçinizin beyanındaki emisyon faktörünü, birimini, belge adını ve yılını girin. Bu bilgiler raporunuzda belgelenir.',
      en: 'Enter the emission factor, its unit, the document name and year from the heat/steam supplier declaration. This is documented in your report.',
    },
    fields: [
      {
        id: 'ef_value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Emisyon faktörü değeri', en: 'Emission factor value' },
        placeholder: { tr: 'Örn: 0.2023', en: 'e.g. 0.2023' },
      },
      {
        id: 'ef_unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'kgCO2e_GJ', label: { tr: 'kg CO₂e / GJ', en: 'kg CO₂e / GJ' } },
          { value: 'kgCO2e_MWh', label: { tr: 'kg CO₂e / MWh', en: 'kg CO₂e / MWh' } },
          { value: 'kgCO2e_kWh', label: { tr: 'kg CO₂e / kWh', en: 'kg CO₂e / kWh' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'ef_source',
        format: 'name',
        type: 'text',
        required: true,
        label: { tr: 'Belge kaynağı (tedarikçi / rapor adı)', en: 'Document source (supplier / report name)' },
        placeholder: { tr: 'Örn: XYZ Isı Dağıtım A.Ş. — Emisyon Beyanı 2023', en: 'e.g. XYZ District Heating — Emission Declaration 2023' },
        maxLength: 200,
      },
      {
        id: 'ef_year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Beyan yılı', en: 'Declaration year' },
        placeholder: { tr: 'Örn: 2023', en: 'e.g. 2023' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm beyan alanlarını doldurun.', en: 'Please fill in all declaration fields.' },
    },
    next: '4C-1',
  },
  {
    id: '4C-1',
    number: 80,
    stage: 4,
    block: '4C',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'single_select',
    required: true,
    // The questionnaire renders Scope2SummaryTable (entered amounts) under it.
    showSummaryTable: 'scope2',
    reportField: 'scope2.confirmed',
    text: {
      tr: 'Kapsam 2 özeti: Tespit edilen enerji kaynakları ve miktarlar doğru mu?',
      en: 'Scope 2 summary: Are the identified energy sources and quantities correct?',
    },
    helper: {
      tr: 'Kapsam 2 için girdiğiniz enerji kaynakları ve miktarlar aşağıda. Yanlış veya eksik bir şey varsa düzenleyebilirsiniz.',
      en: 'All your Scope 2 sources and calculated emissions are shown below. You can edit if anything is incorrect or missing.',
    },
    options: [
      { value: 'confirmed', label: { tr: 'Onayla — Kapsam 2 tamamlandı', en: 'Confirm — Scope 2 complete' } },
      { value: 'edit', label: { tr: 'Düzenle — Bir tesisin verisini değiştirmek istiyorum', en: 'Edit — I want to change a site\'s data' } },
      { value: 'add_source', label: { tr: 'Kaynak ekle — Gözden kaçan bir enerji kaynağı var', en: 'Add source — I missed an energy source' } },
      { value: 'skip_to_report', label: { tr: 'Raporu şimdi oluştur — eksik olacak ama Kapsam 3 isteğe bağlı olduğu için sorun değil', en: "Generate my report now — it won't be complete, but that's fine since Scope 3 is optional" } },
    ],
    systemMessages: {
      confirmed: {
        tr: 'Kapsam 2 tamamlandı! Şimdi Kapsam 3 — değer zinciri emisyonlarına geçiyoruz.',
        en: 'Scope 2 complete! Moving to Scope 3 — value chain emissions.',
      },
      scope3cat3: {
        tr: 'Not: Kapsam 2 verilerinizden Kapsam 3 Kategori 3 (enerji ilişkili emisyonlar) otomatik hesaplanacak. Ayrıca veri girmenize gerek yok.',
        en: 'Note: Scope 3 Category 3 (energy-related emissions) will be automatically calculated from your Scope 2 data. No additional data entry is required.',
      },
      skip_to_report: {
        tr: 'Anlaşıldı — Kapsam 3 (değer zinciri emisyonları) atlandı. Raporunuz Kapsam 3 verisi olmadan, yani eksik olarak oluşturulacak — ISO 14064-1 kapsamında Kapsam 3 raporlaması isteğe bağlı olduğu için bu tamamen normal. İstediğiniz zaman geri dönüp Kapsam 3\'ü tamamlayabilirsiniz. Şimdi son adımlara — hariç tutmalar, kabuller ve ISO uyum kontrollerine geçiyoruz.',
        en: "Got it — Scope 3 (value chain emissions) has been skipped. Your report will be generated without Scope 3 data, so it won't be complete — that's expected and fine, since Scope 3 reporting is optional under ISO 14064-1. You can come back and finish Scope 3 anytime. Moving to the final steps now — exclusions, assumptions and ISO compliance checks.",
      },
    },
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: {
      confirmed: 'K3C1-0',
      // A picker, as for Scope 1 (TY-edit): only the chosen section is gone
      // through again, then back here — "Düzenle" used to restart at Q67.
      edit: '4C-edit',
      add_source: '4C-edit',
      skip_to_report: '6-GİRİŞ',
    },
  },

  // ── STAGE 5 ─ Scope 3 Emissions ───────────────────────────────────────────
  // 27 questions · #80–#106 · DOCX v3.0
  {
    id: '4C-edit',
    number: '80a',
    stage: 4,
    block: '4C',
    isoRef: 'ISO 14064-1 §5.3',
    type: 'section_picker',
    required: true,
    text: {
      tr: 'Hangi Kapsam 2 bölümünü düzenlemek istiyorsunuz?',
      en: 'Which Scope 2 section would you like to edit?',
    },
    helper: {
      tr: 'Seçtiğiniz bölümün ilk sorusuna yönlendirileceksiniz. Önceki yanıtlarınız dolu gelir; yalnızca değiştirmek istediğinizi güncelleyip Kapsam 2 özet ekranına dönersiniz.',
      en: 'You will be taken to the first question of the selected section. Your earlier answers are filled in; change only what you need and return to the Scope 2 summary.',
    },
    options: [
      {
        value: '4A-0',
        label: { tr: '4A — Satın Alınan Elektrik', en: '4A — Purchased Electricity' },
        description: { tr: 'Tesis tüketimleri, paylaşımlı bina, sahada üretim, tedarikçi beyanı', en: 'Site consumption, shared building, on-site generation, supplier declaration' },
      },
      {
        value: '4B-0',
        label: { tr: '4B — Satın Alınan Isı / Buhar / Soğutma', en: '4B — Purchased Heat / Steam / Cooling' },
        description: { tr: 'Bölgesel ısıtma, buhar, soğutma, basınçlı hava', en: 'District heating, steam, cooling, compressed air' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir bölüm seçin.', en: 'Please choose a section.' },
    },
    nextByValue: {
      '4A-0': '4A-0',
      '4B-0': '4B-0',
    },
  },
  {
    id: 'K3C1-0',
    number: 81,
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat1.applicable',
    text: {
      tr: 'Şirketiniz dışarıdan mal veya hizmet satın alıyor mu?',
      en: 'Does your company purchase goods or services from external suppliers?',
    },
    helper: {
      tr: 'Ofis malzemesi, BT ekipmanı, danışmanlık gibi her türlü dış satın alım bu kapsamda. Neredeyse her şirketin bu kategoride emisyonu vardır.',
      en: 'All external purchases such as office supplies, IT equipment and consulting fall in this scope. Almost every company has emissions in this category.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      no_warning: {
        tr: 'Neredeyse her şirketin satın aldığı mal ve hizmetleri vardır — ofis malzemesi, IT, temizlik, danışmanlık gibi. Gerçekten hiçbir dış satın alım yok mu?',
        en: 'Almost every company purchases goods and services — office supplies, IT, cleaning, consulting. Are you sure there are no external purchases?',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C1-1', no: 'K3C2-0' },
  },
  {
    id: 'K3C1-1',
    number: 82,
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'multi_select',
    required: true,
    reportField: 'scope3.cat1.categories',
    text: {
      tr: 'Satın aldığınız mal/hizmet kategorileri hangileri?',
      en: 'Which categories of goods and services do you purchase?',
    },
    helper: {
      tr: 'Satın aldığınız kategorilerin hepsini seçin. Her seçilen kategori için yıllık harcama tutarı soracağız — bu Seviye 3 varsayılan hesap için yeterli.',
      en: 'Select every category you purchase. We will ask for annual spend for each selected category — sufficient for a Level 3 default calculation.',
    },
    placeholder: { tr: 'Kategori arayın veya listeden seçin...', en: 'Search or select from list...' },
    options: [
      { value: 'SC-01', label: { tr: 'SC-01 — Hammadde ve ara mallar (NACE C öncelikli)', en: 'SC-01 — Raw materials and intermediate goods (NACE C priority)' } },
      { value: 'SC-02', label: { tr: 'SC-02 — Ambalaj malzemeleri', en: 'SC-02 — Packaging materials' } },
      { value: 'SC-03', label: { tr: 'SC-03 — BT ekipmanı ve elektronik', en: 'SC-03 — IT equipment and electronics' } },
      { value: 'SC-04', label: { tr: 'SC-04 — Ofis malzemeleri ve kırtasiye', en: 'SC-04 — Office supplies and stationery' } },
      { value: 'SC-05', label: { tr: 'SC-05 — Makine ve endüstriyel ekipman', en: 'SC-05 — Machinery and industrial equipment' } },
      { value: 'SC-06', label: { tr: 'SC-06 — İnşaat ve tesis hizmetleri', en: 'SC-06 — Construction and facility services' } },
      { value: 'SC-07', label: { tr: 'SC-07 — Profesyonel hizmetler (danışmanlık, hukuk, muhasebe)', en: 'SC-07 — Professional services (consulting, legal, accounting)' } },
      { value: 'SC-08', label: { tr: 'SC-08 — Lojistik ve taşımacılık hizmetleri (⚠ Kategori 4 çakışma kontrolü)', en: 'SC-08 — Logistics and transport services (⚠ Cat.4 overlap check)' } },
      { value: 'SC-09', label: { tr: 'SC-09 — Gıda ve içecek (kurumsal yemekhane vb.)', en: 'SC-09 — Food and beverages (corporate canteen, etc.)' } },
      { value: 'SC-10', label: { tr: 'SC-10 — Enerji ilişkili ürünler (⚠ K1 çakışma kontrolü)', en: 'SC-10 — Energy-related products (⚠ K1 overlap check)' } },
      { value: 'SC-11', label: { tr: 'SC-11 — Su ve atık su hizmetleri', en: 'SC-11 — Water and wastewater services' } },
      { value: 'SC-12', label: { tr: 'SC-12 — Diğer mal ve hizmetler', en: 'SC-12 — Other goods and services' } },
    ],
    // Keyed by option value so they actually show when the option is picked
    // (they were 'sc08_warning' / 'sc10_warning' and never matched).
    systemMessages: {
      'SC-08': {
        tr: 'Lojistik hizmetleri satın alıyorsunuz. Aynı harcamayı Kategori 4\'e de girmeyin — bu çift sayıma yol açar.',
        en: 'You purchase logistics services. Do not enter the same spend in Category 4 — this causes double counting.',
      },
      'SC-10': {
        tr: 'Enerji ilişkili ürünler seçtiniz. Kapsam 1\'de girdiğiniz yakıtları (Soru 44, 54a) burada tekrar harcama olarak girmeyin — bu çift sayıma yol açar.',
        en: 'You chose energy-related products. Do not enter the fuels you already gave in Scope 1 (Questions 44, 54a) again here as spend — this causes double counting.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen en az bir seçenek belirtin.', en: 'Please select at least one option.' } },
    next: 'K3C1-2',
  },
  {
    id: 'K3C1-2',
    number: 83,
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'text',
    subtype: 'numeric',
    required: true,
    loopType: 'per_category',
    loopSource: 'K3C1-1',
    loopNext: 'K3C1-3',
    reportField: 'scope3.cat1.spend',
    text: {
      tr: '[Kategori adı] — Yıllık harcama tutarı nedir?',
      en: '[Category] — What is the annual spend?',
    },
    helper: {
      tr: 'Yıllık toplam harcama. Kesin değer gerekmez — muhasebe verilerinizden yaklaşık tutar yeterli. Sistem bu tutardan Seviye 3 emisyon tahmini yapacak.',
      en: 'Total annual spend. Exact value not required — an approximate figure from accounting data is sufficient. The system will calculate a Level 3 emission estimate.',
    },
    placeholder: { tr: 'Örn: 450.000 TL', en: 'e.g. 450,000 TL' },
    units: ['TL', 'USD', 'EUR'],
    systemMessages: {
      estimate_preview: {
        tr: '[Kategori] için tahmini Seviye 3 emisyon: ≈ [X] tCO₂e. Bu tahmin EPA USEEIO sektör faktörüne dayanır. Daha doğru değer için tedarikçi verisi ekleyebilirsiniz.',
        en: 'Estimated Level 3 emission for [Category]: ≈ [X] tCO₂e. Based on EPA USEEIO sector factor. You can add supplier data for more accuracy.',
      },
      zeroWarning: {
        tr: 'Bu kategori için 0 harcama girdiniz. Gerçekten harcama yoksa bu kategoriyi Soru 82\'de seçmeyebilirsiniz; varsa "Önceki soru" ile düzeltin.',
        en: 'You entered 0 spend for this category. If there really is none you can leave it unselected in Question 82; otherwise go back with "Previous question" and correct it.',
      },
    },
    validate: { requiredMessage: { tr: 'Bu alan zorunludur.', en: 'This field is required.' } },
    next: 'K3C1-3',
  },
  {
    id: 'K3C1-3',
    number: 84,
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: false,
    reportField: 'scope3.cat1.level2_upgrade',
    text: {
      tr: '[Kategori] — Satın aldığınız miktarı (ton, adet vb.) biliyor musunuz?',
      en: '[Category] — Do you know the quantity you bought (tonnes, units, etc.)?',
    },
    helper: {
      tr: 'İsteğe bağlı. Satın aldığınız miktarı biliyorsanız (kg, adet, m²) Seviye 2\'ye geçebilirsiniz — daha doğru bir sonuç verir.',
      en: 'Optional. If you know the quantity purchased (kg, units, m²) you can upgrade to Level 2 — gives a more accurate result.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — miktar biliyorum (Seviye 2)', en: 'Yes — I have quantity data (Level 2)' } },
      { value: 'no', label: { tr: 'Hayır — harcama yeterli (Seviye 3)', en: 'No — spend data is sufficient (Level 3)' } },
    ],
    nextByValue: {
      yes: 'K3C1-3a',
      no: 'K3C1-4',
    },
    next: 'K3C1-4',
  },
  {
    // "Evet — miktar biliyorum" used to lead nowhere. Collected per category
    // (same loop as K3C1-2); calculated per material (K3C1-3m) where a factor exists.
    id: 'K3C1-3a',
    number: '84a',
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'equipment_loop',
    loopSource: 'K3C1-1',
    loopNext: 'K3C1-3m',
    // Optional per category: a user who knows the quantity for one category
    // only had to invent numbers for the others to get past this question.
    required: false,
    conditionalShow: { questionId: 'K3C1-3', equals: 'yes' },
    reportField: 'scope3.cat1.quantity',
    text: {
      tr: '[Kategori] — Raporlama yılında satın alınan miktar nedir?',
      en: '[Category] — What quantity was purchased in the reporting year?',
    },
    placeholder: { tr: 'Örn: 12.000', en: 'e.g. 12,000' },
    helper: {
      tr: 'Bu kategoride yıl içinde satın aldığınız toplam miktarı girin ve birimini seçin. Bu kategorinin miktarını bilmiyorsanız boş bırakıp devam edin.',
      en: 'Enter the total quantity purchased in this category during the year and pick its unit. If you do not know it for this category, leave it blank and continue.',
    },
    units: ['kg', 'ton', 'adet', 'm²', 'm³', 'litre'],
    validate: {
      requiredMessage: { tr: 'Lütfen miktarı girin.', en: 'Please enter the quantity.' },
    },
    next: 'K3C1-3m',
  },
  {
    // Raw materials and packaging by kg are calculated with the factor of
    // their material — "SC-01 500 ton" alone does not say which factor applies.
    id: 'K3C1-3m',
    number: '84b',
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    loopSource: 'K3C1-1',
    loopItemsOnly: ['SC-01', 'SC-02'],
    loopNext: 'K3C1-4',
    required: false,
    conditionalShow: { questionId: 'K3C1-3', equals: 'yes' },
    reportField: 'scope3.cat1.material',
    text: {
      tr: '[Kategori] — Ağırlıkça en büyük pay hangi malzemenin?',
      en: '[Category] — Which material makes up most of it by weight?',
    },
    helper: {
      tr: 'Miktar kg veya ton girildiyse bu malzemenin emisyon faktörüyle hesaplanır. Malzeme listede yoksa "Diğer" seçin — bu kategori o zaman hesaplanmaz.',
      en: 'A quantity in kg or tonnes is calculated with this material\'s emission factor. If the material is not listed, pick "Other" — the category is then not calculated.',
    },
    options: [
      { value: 'chemical', label: { tr: 'Kimyasal', en: 'Chemical' } },
      { value: 'chemical_oil', label: { tr: 'Kimyasal yağ', en: 'Chemical oil' } },
      { value: 'mineral_oil', label: { tr: 'Mineral yağ', en: 'Mineral oil' } },
      { value: 'plastic', label: { tr: 'Plastik', en: 'Plastic' } },
      { value: 'plastic_hdpe', label: { tr: 'Plastik — HDPE', en: 'Plastic — HDPE' } },
      { value: 'metal_primary', label: { tr: 'Metal (birincil)', en: 'Metal (primary)' } },
      { value: 'metal_recycled', label: { tr: 'Metal (geri dönüştürülmüş)', en: 'Metal (recycled)' } },
      { value: 'metal_aluminium', label: { tr: 'Alüminyum', en: 'Aluminium' } },
      { value: 'wood', label: { tr: 'Ahşap', en: 'Wood' } },
      { value: 'carton', label: { tr: 'Karton', en: 'Cardboard' } },
      { value: 'paper', label: { tr: 'Kağıt', en: 'Paper' } },
      { value: 'glass', label: { tr: 'Cam', en: 'Glass' } },
      { value: 'foam_tape', label: { tr: 'Köpük bant', en: 'Foam tape' } },
      { value: 'other', label: { tr: 'Diğer (listede yok)', en: 'Other (not listed)' } },
    ],
    next: 'K3C1-4',
  },
  {
    id: 'K3C1-4',
    number: 85,
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: false,
    reportField: 'scope3.cat1.supplier_declaration',
    text: {
      tr: '[Kategori] — Tedarikçi emisyon beyanı olan tedarikçiniz var mı?',
      en: '[Category] — Do any suppliers have emission declarations?',
    },
    helper: {
      tr: 'PCF belgesi, EPD veya tedarikçi GHG raporu varsa girin. Sistem Seviye 3 tahminiyle karşılaştırır.',
      en: 'Enter if you have a PCF certificate, EPD or supplier GHG report. The system will compare it with the Level 3 estimate.',
    },
    placeholder: { tr: 'Tedarikçi adı | tCO₂e veya kg CO₂e/birim | Yıl', en: 'Supplier name | tCO₂e or kg CO₂e/unit | Year' },
    options: [
      { value: 'yes', label: { tr: 'Evet — tedarikçi beyanı var (Seviye 1)', en: 'Yes — supplier declaration available (Level 1)' } },
      { value: 'no', label: { tr: 'Hayır — Seviye 3/2 ile devam', en: 'No — continue with Level 3/2' } },
    ],
    systemMessages: {
      low_declaration: {
        tr: 'Bu tedarikçinin beyanı Seviye 3 tahmininden önemli ölçüde düşük. Bu tedarikçi daha yeşil bir tedarik zinciri anlamına gelebilir.',
        en: 'This supplier\'s declaration is significantly lower than the Level 3 estimate. This supplier may represent a greener supply chain.',
      },
      high_declaration: {
        tr: 'Bu tedarikçinin beyanı Seviye 3 tahmininden çok yüksek. Beyan değerini ve kaynağını kontrol etmenizi öneririz.',
        en: 'This supplier\'s declaration is much higher than the Level 3 estimate. We recommend verifying the declaration value and source.',
      },
    },
    nextByValue: {
      yes: 'K3C1-4a',
      no: 'K3C2-0',
    },
    next: 'K3C2-0',
  },
  {
    // "Evet — tedarikçi beyanı var" said "girin" but there was nothing to fill
    // in. Collected only; nothing is calculated from it here.
    id: 'K3C1-4a',
    number: '85a',
    stage: 5,
    block: '5A',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    // One row per declaration, each tied to a Q82 category — there used to
    // be room for a single supplier and no way to say what it covered.
    repeatable: true,
    required: true,
    conditionalShow: { questionId: 'K3C1-4', equals: 'yes' },
    reportField: 'scope3.cat1.supplier_declaration_document',
    text: {
      tr: 'Tedarikçi emisyon beyanlarının bilgilerini girin',
      en: 'Enter the supplier emission declaration details',
    },
    helper: {
      tr: 'Her beyan için kategoriyi, tedarikçiyi, PCF belgesi, EPD veya tedarikçi GHG raporundaki değeri, birimini ve yılını girin. Birden fazla beyan varsa "+ Başka Ekle" ile ekleyin.',
      en: 'For each declaration enter the category, the supplier, and the value, unit and year from the PCF, EPD or supplier GHG report. Add more with "+ Add Another".',
    },
    fields: [
      { id: 'category', type: 'text', optionsFrom: 'answer:K3C1-1', required: true, label: { tr: 'Kategori', en: 'Category' } },
      {
        id: 'supplier',
        format: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Tedarikçi / belge adı', en: 'Supplier / document name' },
        placeholder: { tr: 'Örn: XYZ Ambalaj A.Ş. — EPD 2024', en: 'e.g. XYZ Packaging Ltd. — EPD 2024' },
      },
      {
        id: 'value',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Beyan edilen değer', en: 'Declared value' },
        placeholder: { tr: 'Örn: 1,25', en: 'e.g. 1.25' },
      },
      {
        id: 'unit',
        type: 'select',
        required: true,
        label: { tr: 'Birim', en: 'Unit' },
        options: [
          { value: 'tCO2e_total', label: { tr: 't CO₂e (toplam)', en: 't CO₂e (total)' } },
          { value: 'kgCO2e_kg', label: { tr: 'kg CO₂e / kg', en: 'kg CO₂e / kg' } },
          { value: 'kgCO2e_unit', label: { tr: 'kg CO₂e / adet', en: 'kg CO₂e / unit' } },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' } },
        ],
      },
      {
        id: 'year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Beyan yılı', en: 'Declaration year' },
        placeholder: { tr: 'Örn: 2024', en: 'e.g. 2024' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm beyan alanlarını doldurun.', en: 'Please fill in all declaration fields.' },
    },
    next: 'K3C2-0',
  },
  {
    id: 'K3C2-0',
    number: 86,
    stage: 5,
    block: '5B',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat2.applicable',
    notCalculated: {
      tr: 'Sermaye malları henüz hesaplanmıyor: harcama bazlı onaylı bir emisyon faktörü yok. Girdiğiniz bilgiler raporda gösterilir ve "Hesaplanmadı" olarak listelenir; toplamlara eklenmez.',
      en: 'Capital goods are not calculated yet: there is no approved spend-based emission factor. What you enter is shown in the report and listed as "Not calculated"; it is not added to the totals.',
    },
    text: {
      tr: 'Bu raporlama yılında herhangi bir sermaye varlığı satın aldınız mı?',
      en: 'Did you purchase any capital goods during this reporting year?',
    },
    helper: {
      tr: 'Bina, makine, araç, BT altyapısı gibi birden fazla yıl kullanılan büyük yatırımlar bu kapsamda. Sarf malzemeleri Kategori 1\'e girer.',
      en: 'Large investments used for more than one year — buildings, machinery, vehicles, IT infrastructure. Consumables go in Category 1.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C2-1', no: 'K3C3-INFO' },
  },
  {
    // repeatable: a company routinely buys more than one kind of capital good
    // in a year (e.g. a building AND machinery) — a single compound entry
    // could only ever record one. "+ Add Another" lets the user log as many
    // purchases as needed before confirming.
    id: 'K3C2-1',
    number: 87,
    stage: 5,
    block: '5B',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat2.items',
    text: {
      tr: 'Satın aldığınız sermaye mallarının kategorisi, alım yılı ve harcama tutarı nedir?',
      en: 'What capital goods did you buy — category, purchase year and amount spent?',
    },
    helper: {
      tr: 'Her varlık için kategori, satın alma yılı ve tutarı girin. Yıl bu raporlama yılıyla eşleşmiyorsa dışarıda bırakılır — GHG Protocol Kategori 2 kuralı.',
      en: 'Enter category, purchase year and amount for each asset. If the year does not match this reporting year it is excluded — GHG Protocol Category 2 rule.',
    },
    placeholder: { tr: 'Kategori: Bina | Yıl: 2025 | Tutar: 2.800.000 TL', en: 'Category: Building | Year: 2025 | Amount: 2,800,000 TL' },
    fields: [
      {
        id: 'category',
        type: 'select',
        required: true,
        label: { tr: 'Sermaye malı kategorisi', en: 'Capital goods category' },
        options: [
          { value: 'CG-01', label: { tr: 'CG-01 — Bina ve inşaat', en: 'CG-01 — Buildings and construction' } },
          { value: 'CG-02', label: { tr: 'CG-02 — Makine ve üretim ekipmanı', en: 'CG-02 — Machinery and production equipment' } },
          { value: 'CG-03', label: { tr: 'CG-03 — Araç (üretim emisyonu — kullanım K1\'de)', en: 'CG-03 — Vehicle (production emission — use in K1)' } },
          { value: 'CG-04', label: { tr: 'CG-04 — BT altyapısı ve veri merkezi', en: 'CG-04 — IT infrastructure and data center' } },
          { value: 'CG-05', label: { tr: 'CG-05 — Enerji üretim sistemleri (güneş, rüzgar vb.)', en: 'CG-05 — Energy generation systems (solar, wind, etc.)' } },
          { value: 'CG-06', label: { tr: 'CG-06 — Endüstriyel altyapı', en: 'CG-06 — Industrial infrastructure' } },
          { value: 'CG-07', label: { tr: 'CG-07 — Tıbbi ve laboratuvar ekipmanı', en: 'CG-07 — Medical and laboratory equipment' } },
          { value: 'CG-08', label: { tr: 'CG-08 — Diğer sermaye malları', en: 'CG-08 — Other capital goods' } },
        ],
      },
      { id: 'purchase_year', type: 'numeric', format: 'year', required: true, label: { tr: 'Satın alma yılı', en: 'Purchase year' } },
      { id: 'spend_amount', type: 'numeric', required: true, label: { tr: 'Harcama tutarı', en: 'Spend amount' } },
      { id: 'currency', type: 'select', required: true, label: { tr: 'Para birimi', en: 'Currency' }, options: [{ value: 'TL' }, { value: 'USD' }, { value: 'EUR' }] },
    ],
    systemMessages: {
      year_mismatch: {
        tr: 'GHG Protocol Kategori 2\'ye göre bu varlık girilen yıl raporuna girer, bu raporlama döneminize dahil edilmeyecek.',
        en: 'Per GHG Protocol Cat.2, this asset belongs to the entered year\'s report and will not be included in this reporting period.',
      },
      large_investment: {
        tr: 'Bu yatırım tutarı dikkat çekici büyüklükte. Raporda \'olağandışı sermaye yatırımı\' notu eklemenizi öneririz.',
        en: 'This investment amount is notably large. We recommend adding an \'extraordinary capital investment\' note to the report.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C3-INFO',
  },
  {
    id: 'K3C3-INFO',
    number: 88,
    stage: 5,
    block: '5C',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat3.confirmed',
    text: {
      tr: 'Kategori 3 (yakıt ve enerji ile ilgili faaliyetler) bu yöntemle hesaplansın mı?',
      en: 'Should Category 3 (fuel- and energy-related activities) be calculated this way?',
    },
    helper: {
      tr: 'Kategori 3, Kapsam 1 yakıt verilerinizden DEFRA WTT faktörleri ve Kapsam 2 elektrik verilerinizden IEA T&D kayıp oranları kullanılarak hesaplanacak.',
      en: 'Category 3 will be calculated with DEFRA WTT factors from your Scope 1 fuel data and IEA T&D loss rates from your Scope 2 electricity data.',
    },
    options: [
      { value: 'confirmed', label: { tr: 'Evet — bu yöntemle devam et', en: 'Yes — continue with this method' } },
      { value: 'custom', label: { tr: 'Hayır, farklı bir WTT/T&D faktörü kullanmak istiyorum', en: 'No, I want to use a different WTT/T&D factor' } },
    ],
    systemMessages: {
      onLoad: {
        tr: 'Kategori 3 hesabı: K1 yakıt tüketimi × DEFRA WTT faktörleri + K2 elektrik × IEA T&D kayıp oranı (Türkiye: %14.8). Kaynak: DEFRA 2023 + IEA 2023.',
        en: 'Cat.3 calculation: K1 fuel × DEFRA WTT factors + K2 electricity × IEA T&D loss rate (Turkey: 14.8%). Source: DEFRA 2023 + IEA 2023.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { confirmed: 'K3C4-0', custom: 'K3C3-custom' },
    next: 'K3C4-0',
  },
  {
    // "Hayır, farklı bir faktör" used to lead straight on with nothing
    // asked: the factor the user wanted to give was never recorded. Only
    // recorded here — how it is used is not decided by this question.
    id: 'K3C3-custom',
    number: '88a',
    stage: 5,
    block: '5C',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: 'K3C3-INFO', equals: 'custom' },
    reportField: 'scope3.cat3.custom_factor',
    text: {
      tr: 'Kullanmak istediğiniz WTT / T&D faktörünü girin',
      en: 'Enter the WTT / T&D factor you want to use',
    },
    helper: {
      tr: 'Faktörü, birimini ve kaynağını girin. Bu bilgiler envanterinize kaydedilir ve danışman incelemesinde görülür.',
      en: 'Enter the factor, its unit and its source. This is saved with your inventory and shown in the advisor review.',
    },
    fields: [
      { id: 'factor_type', type: 'select', required: true, label: { tr: 'Faktör türü', en: 'Factor type' }, options: [
        { value: 'wtt', label: { tr: 'WTT (yakıt üretimi ve taşınması)', en: 'WTT (well-to-tank)' } },
        { value: 'td_loss', label: { tr: 'T&D kayıp oranı (iletim ve dağıtım)', en: 'T&D loss rate' } },
      ] },
      { id: 'value', type: 'text', subtype: 'numeric', required: true, label: { tr: 'Değer', en: 'Value' }, placeholder: { tr: 'Örn: 0,0386 veya %2,1', en: 'e.g. 0.0386 or 2.1%' } },
      { id: 'unit', type: 'text', required: true, maxLength: 60, label: { tr: 'Birim', en: 'Unit' }, placeholder: { tr: 'Örn: kg CO₂e / kWh veya %', en: 'e.g. kg CO₂e / kWh or %' } },
      { id: 'source', type: 'text', format: 'name', required: true, maxLength: 200, label: { tr: 'Kaynak', en: 'Source' }, placeholder: { tr: 'Örn: TEİAŞ 2024 kayıp raporu', en: 'e.g. national grid operator 2024 loss report' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm alanları doldurun.', en: 'Please fill in all fields.' } },
    next: 'K3C4-0',
  },
  {
    id: 'K3C4-0',
    number: 89,
    stage: 5,
    block: '5D',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat4.applicable',
    text: {
      tr: 'Mal veya hammaddeleriniz dışarıdan taşınarak size ulaşıyor mu?',
      en: 'Are goods or raw materials transported to you from external suppliers?',
    },
    helper: {
      tr: 'Tedarikçiden şirkete gelen her türlü kargo, nakliye ve kurye bu kapsamda. Kendi araçlarınızla yaptığınız taşıma K1\'e girer.',
      en: 'All cargo, freight and courier from suppliers to your company falls in this scope. Transport with your own vehicles goes in Scope 1.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C4-1', no: 'K3C5-0' },
  },
  {
    id: 'K3C4-1',
    number: 90,
    stage: 5,
    block: '5D',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat4.data_level',
    text: {
      tr: 'Yukarı akış taşımacılık (tedarikçiden size gelen sevkiyat) verisi hakkında ne kadar bilginiz var?',
      en: 'What level of upstream transport data do you have?',
    },
    helper: {
      tr: 'Seviyenizi seçin — en fazla bilginize uygun olanı. Daha düşük seviyeyle başlayıp sonra güncelleyebilirsiniz.',
      en: 'Select your level — the one that best matches your available data. You can start with a lower level and update later.',
    },
    options: [
      { value: 'S1', label: { tr: 'Lojistik firma GLEC/ISO 14083 emisyon raporu var — Seviye 1', en: 'Logistics company has GLEC/ISO 14083 emission report — Level 1' } },
      { value: 'S2', label: { tr: 'Sevkiyat detayı var (ton, km, mod) — Seviye 2', en: 'Shipment details available (tonnes, km, mode) — Level 2' } },
      { value: 'S3', label: { tr: 'Sadece lojistik fatura tutarım var — Seviye 3', en: 'Only logistics invoice amount available — Level 3' } },
    ],
    systemMessages: {
      s3_cat1_overlap: {
        tr: 'Kategori 1\'de lojistik hizmet harcaması girdiniz. Aynı tutarı buraya da girmeyin — çift sayım olur.',
        en: 'You entered logistics service spend in Category 1. Do not enter the same amount here — this causes double counting.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C5-0') — S1/S2/S3 were only ever asked which
    // data level the user has, then jumped straight to Waste with no shipment
    // data ever captured. Question Map: k3c4_transport_mode/load/distance are
    // all "required" fields that this question alone can't satisfy.
    nextByValue: { S1: 'K3C4-2c', S2: 'K3C4-2', S3: 'K3C4-2b' },
  },
  {
    // "GLEC/ISO 14083 raporu var — Seviye 1" used to open the same tonne-km
    // form as Level 2, and the report itself was never asked for. Collected
    // only; the shipment rows (K3C4-2) that follow are unchanged.
    id: 'K3C4-2c',
    number: '90a',
    stage: 5,
    block: '5D',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: 'K3C4-1', equals: 'S1' },
    reportField: 'scope3.cat4.glec_report',
    text: {
      tr: 'Lojistik firmasının GLEC / ISO 14083 emisyon raporunun bilgilerini girin',
      en: "Enter the details of the logistics company's GLEC / ISO 14083 emission report",
    },
    helper: {
      tr: 'Raporu hazırlayan firmayı, rapordaki toplam emisyonu ve raporun yılını girin. Ardından sevkiyat bilgilerini de soracağız.',
      en: 'Enter the company that issued the report, the total emissions in it and the report year. Shipment details are asked next.',
    },
    fields: [
      {
        id: 'provider',
        format: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Lojistik firması', en: 'Logistics company' },
        placeholder: { tr: 'Örn: XYZ Lojistik A.Ş.', en: 'e.g. XYZ Logistics Ltd.' },
      },
      {
        id: 'total_tco2e',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Rapordaki toplam emisyon (t CO₂e)', en: 'Total emissions in the report (t CO₂e)' },
        placeholder: { tr: 'Örn: 12,5', en: 'e.g. 12.5' },
      },
      {
        id: 'year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Rapor yılı', en: 'Report year' },
        placeholder: { tr: 'Örn: 2024', en: 'e.g. 2024' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm rapor alanlarını doldurun.', en: 'Please fill in all report fields.' },
    },
    next: 'K3C4-2',
  },
  {
    // repeatable: a company ships via more than one mode/route over a year.
    id: 'K3C4-2',
    number: '90b',
    stage: 5,
    block: '5D',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat4.shipments',
    text: {
      tr: 'Hangi taşıma moduyla, kaç ton yük, kaç km taşındı?',
      en: 'Which transport mode was used, how many tonnes were carried and over how many km?',
    },
    helper: {
      tr: 'Her sevkiyat rotası için taşıma modunu, taşınan yükü (ton) ve mesafeyi (km) girin. Ton-km sistem tarafından otomatik hesaplanır. Doluluk oranını bilmiyorsanız boş bırakın — GLEC Tier 1 %50 varsayılanı uygulanır.',
      en: 'Enter the transport mode, load carried (tonnes) and distance (km) for each shipment route. Tonne-km is calculated automatically. Leave load factor blank if unknown — the GLEC Tier 1 50% default will be applied.',
    },
    fields: [
      { id: 'transport_mode', type: 'select', required: true, label: { tr: 'Taşıma modu', en: 'Transport mode' }, options: TM_OPTIONS },
      { id: 'load_tonne', type: 'numeric', required: true, label: { tr: 'Yük (ton)', en: 'Load (tonnes)' } },
      { id: 'distance_km', type: 'numeric', required: true, label: { tr: 'Mesafe (km)', en: 'Distance (km)' } },
      { id: 'load_factor_pct', type: 'numeric', format: 'percent', required: false, label: { tr: 'Doluluk oranı (%) — opsiyonel', en: 'Load factor (%) — optional' } },
    ],
    // The "left blank → 50 % default" note is shown by scope3RowWarning only
    // for a row without a load factor (it used to show for every answer).
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C5-0',
  },
  {
    // S3 fallback — user only has the logistics invoice total, not per-shipment
    // ton/km/mode data. Kept separate from K3C4-2 rather than folding a "spend"
    // field into that compound, to avoid mixing two mutually-exclusive data
    // models (activity-based vs. spend-based) into one entry schema.
    id: 'K3C4-2b',
    number: '90c',
    stage: 5,
    block: '5D',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'text',
    subtype: 'numeric',
    required: true,
    conditionalShow: { questionId: 'K3C4-1', equals: 'S3' },
    reportField: 'scope3.cat4.total_spend',
    text: {
      tr: 'Yıllık toplam lojistik/nakliye fatura tutarı nedir?',
      en: 'What is the total annual logistics/freight invoice amount?',
    },
    placeholder: { tr: 'Örn: 450.000 TL', en: 'Example: 450,000 TL' },
    helper: {
      tr: 'Harcama bazlı tahmin (EEIO) uygulanacak — ton-km bazlı hesaptan daha az doğrudur. Mümkünse lojistik firmanızdan sevkiyat detayı istemenizi öneririz.',
      en: 'A spend-based estimate (EEIO) will be applied — less accurate than a tonne-km calculation. We recommend requesting shipment details from your logistics provider if possible.',
    },
    validate: { requiredMessage: { tr: 'Lütfen tutarı girin.', en: 'Please enter the amount.' } },
    next: 'K3C5-0',
  },
  {
    id: 'K3C5-0',
    number: 91,
    stage: 5,
    block: '5E',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat5.applicable',
    text: {
      tr: 'Faaliyetlerinizden kaynaklanan atık var mı?',
      en: 'Do your operations generate waste?',
    },
    helper: {
      tr: 'Ofis kağıdı, ambalaj atığı, elektronik atık dahil neredeyse her şirketin atığı vardır. Bertaraf yöntemi emisyon büyüklüğünü dramatik biçimde etkiler.',
      en: 'Almost every company generates waste including office paper, packaging and e-waste. Disposal method dramatically affects emission magnitude.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      no_warning: {
        tr: 'Ofis kağıdı ve elektronik atık da bu kapsama girer. Emin misiniz?',
        en: 'Office paper and e-waste also fall in this scope. Are you sure?',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C5-1', no: 'K3C6-0' },
  },
  {
    id: 'K3C5-1',
    number: 92,
    stage: 5,
    block: '5E',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat5.data_level',
    text: {
      tr: 'Atık verileriniz hakkında ne kadar bilginiz var?',
      en: 'How much do you know about your waste data?',
    },
    helper: {
      tr: 'Veri düzeyinizi seçin. Bertaraf firmasının beyanı varsa önce beyandaki toplam emisyonu, ardından atık türlerinizi, miktarlarını ve bertaraf yöntemlerini gireceksiniz; diğer düzeylerde doğrudan bu ayrıntılara geçersiniz.',
      en: 'Select your data level then mark the waste types you have. We will ask for quantity and disposal method for each type.',
    },
    options: [
      { value: 'S1', label: { tr: 'Bertaraf firması emisyon beyanı var — Seviye 1', en: 'Disposal company emission declaration available — Level 1' } },
      { value: 'S2_type', label: { tr: 'Atık türü ve miktarı biliyorum — Seviye 2', en: 'I know waste type and quantity — Level 2' } },
      { value: 'S2_total', label: { tr: 'Genel toplam miktar biliyorum — Seviye 2 (karma EF)', en: 'I know total quantity only — Level 2 (blended EF)' } },
      { value: 'S3', label: { tr: 'Hiç bilgim yok — Seviye 3 (çalışan başına tahmin: kişi başı yılda 115 kg atık, düzenli depolama faktörüyle)', en: 'No data — Level 3 (per-employee estimate: 115 kg of waste per person a year, with the landfill factor)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C6-0') — the helper text promises "we will ask
    // for quantity and disposal method for each type" but nothing after this
    // question ever asked for it, for any of the four data levels.
    nextByValue: { S1: 'K3C5-2c', S2_type: 'K3C5-2', S2_total: 'K3C5-2b', S3: 'K3C6-0' },
  },
  {
    // "Bertaraf firması emisyon beyanı var — Seviye 1" used to open the Level 2 rows only; the declaration was never asked for. Collected only; the rows after it are unchanged.
    id: 'K3C5-2c',
    number: '92a',
    stage: 5,
    block: '5E',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: 'K3C5-1', equals: 'S1' },
    reportField: 'scope3.cat5.disposal_declaration',
    text: {
      tr: 'Bertaraf firmasının emisyon beyanının bilgilerini girin',
      en: 'Enter the details of the disposal company emission declaration',
    },
    helper: {
      tr: 'Beyanı veren bertaraf firmasını, beyandaki toplam emisyonu ve yılını girin. Ardından atık türlerini de soracağız.',
      en: 'Enter the disposal company, the total emissions in its declaration and the year. Waste types are asked next.',
    },
    fields: [
      {
        id: 'provider',
        format: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Bertaraf firması', en: 'Disposal company' },
        placeholder: { tr: 'Örn: XYZ Geri Dönüşüm A.Ş.', en: 'e.g. XYZ Recycling Ltd.' },
      },
      {
        id: 'total_tco2e',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Rapordaki toplam emisyon (t CO₂e)', en: 'Total emissions in the report (t CO₂e)' },
        placeholder: { tr: 'Örn: 12,5', en: 'e.g. 12.5' },
      },
      {
        id: 'year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Rapor yılı', en: 'Report year' },
        placeholder: { tr: 'Örn: 2024', en: 'e.g. 2024' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm rapor alanlarını doldurun.', en: 'Please fill in all report fields.' },
    },
    next: 'K3C5-2',
  },
  {
    // repeatable — a company has more than one waste stream (paper, plastic,
    // e-waste, ...) in a year. Covers S1 (disposal company declaration) and
    // S2_type (known type+quantity) — both need the same per-type breakdown,
    // S1 just has better-quality data behind the EF questions that follow.
    id: 'K3C5-2',
    number: '92b',
    stage: 5,
    block: '5E',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat5.waste_items',
    text: {
      tr: 'Hangi atık türünden ne kadar oluştu ve nasıl bertaraf edildi?',
      en: 'Which type of waste, how much of it, and how was it disposed of?',
    },
    helper: {
      tr: 'Her atık türü için yıllık miktarı (kg) ve bertaraf yöntemini girin.',
      en: 'Enter the annual quantity (kg) and disposal method for each waste type.',
    },
    fields: [
      { id: 'waste_type', type: 'select', required: true, label: { tr: 'Atık türü', en: 'Waste type' }, options: WT_OPTIONS },
      // "Diğer" said nothing about what the waste is.
      { id: 'other_desc', type: 'text', required: true, maxLength: 120, conditionalOn: 'waste_type', conditionalOnValue: ['WT-99'], label: { tr: 'Atık türü açıklaması', en: 'Waste type description' }, placeholder: { tr: 'Örn: Kimyasal çamur', en: 'e.g. chemical sludge' } },
      { id: 'quantity_kg', type: 'numeric', required: true, placeholder: { tr: 'Örn: 50.000 (50 ton = 50.000 kg)', en: 'e.g. 50,000 (50 t = 50,000 kg)' }, label: { tr: 'Miktar (kg)', en: 'Quantity (kg)' } },
      { id: 'disposal_method', type: 'select', required: true, label: { tr: 'Bertaraf yöntemi', en: 'Disposal method' }, options: WASTE_DISPOSAL_OPTIONS },
    ],
    systemMessages: {
      selected: {
        tr: 'Metal geri dönüşümü negatif emisyon üretir (alüminyum: -9.100 kg CO₂e/ton). Bu değer toplam Kapsam 3 emisyonunuzu azaltır. Bu faktörlerin kaynağı doğrulanmamıştır; yöntem kararı beklemektedir.',
        en: 'Metal recycling produces negative emissions (aluminium: -9,100 kg CO₂e/tonne). This value reduces your total Scope 3 emissions. The source of these factors is not verified; the methodology decision is pending.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C6-0',
  },
  {
    // S2_total fallback — user only knows the overall waste quantity, not a
    // per-type breakdown. A blended DEFRA mixed-waste EF is applied.
    id: 'K3C5-2b',
    number: '92c',
    stage: 5,
    block: '5E',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'text',
    subtype: 'numeric',
    required: true,
    conditionalShow: { questionId: 'K3C5-1', equals: 'S2_total' },
    reportField: 'scope3.cat5.total_quantity_kg',
    text: {
      tr: 'Yıllık toplam atık miktarı nedir (kg)?',
      en: 'What is the total annual waste quantity (kg)?',
    },
    placeholder: { tr: 'Örn: 12.000', en: 'Example: 12,000' },
    helper: {
      tr: 'Toplam miktara düzenli depolama (genel atık) emisyon faktörü uygulanır; değeri envanterin faktör standardına ve yılına göre belirlenir. Türe göre ayrım yapabilirseniz sonuç daha doğru olur.',
      en: 'The landfill (general waste) emission factor is applied to the total; its value follows the factor standard and year of the inventory. Breaking this down by type would give a more accurate result.',
    },
    validate: { requiredMessage: { tr: 'Lütfen miktarı girin.', en: 'Please enter the quantity.' } },
    next: 'K3C6-0',
  },
  {
    id: 'K3C6-0',
    number: 93,
    stage: 5,
    block: '5F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat6.applicable',
    text: {
      tr: 'Çalışanlarınız iş amaçlı seyahat ediyor mu?',
      en: 'Do your employees travel for business purposes?',
    },
    helper: {
      tr: 'Uçak, tren, kiralık araç, otel konaklaması hepsi bu kapsamda. Kurumsal seyahat kartı veya seyahat acentesi raporu varsa çok hızlı bitirirsiniz.',
      en: 'Flights, trains, rental cars, hotel stays all fall in this scope. If you have a corporate travel card or agency report, this will be quick.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C6-1', no: 'K3C7-0' },
  },
  {
    id: 'K3C6-1',
    number: 94,
    stage: 5,
    block: '5F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat6.data_level',
    text: {
      tr: 'İş seyahatleriniz hakkında hangi veriye sahipsiniz?',
      en: 'What business travel data do you have?',
    },
    helper: {
      tr: 'Acente veya platform raporunuz varsa önce rapordaki toplam emisyonu, ardından seyahat ayrıntılarını gireceksiniz. Yoksa veri düzeyinize uygun seçeneği işaretleyin.',
      en: 'If you have an agency or platform report, you will enter its total emissions first, then the trip details. Otherwise pick the option matching your data.',
    },
    options: [
      { value: 'S1', label: { tr: 'Seyahat acentesi / platform emisyon raporu (SAP Concur, TravelPerk vb.) — Seviye 1', en: 'Travel agency / platform emission report (SAP Concur, TravelPerk, etc.) — Level 1' } },
      { value: 'S2', label: { tr: 'Mod ve mesafe bazlı veri var — Seviye 2', en: 'Mode and distance-based data available — Level 2' } },
      { value: 'S3', label: { tr: 'Sadece harcama verisi var — Seviye 3', en: 'Only spend data available — Level 3' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C7-0') — the cabin-class/RFI system messages
    // below (moved to K3C6-2) promised data that was never actually asked for.
    nextByValue: { S1: 'K3C6-2c', S2: 'K3C6-2', S3: 'K3C6-2b' },
  },
  {
    // "Seyahat acentesi / platform raporu — Seviye 1" used to open the Level 2 trip rows only; the report was never asked for. Collected only; the trip rows after it are unchanged.
    id: 'K3C6-2c',
    number: '94a',
    stage: 5,
    block: '5F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    conditionalShow: { questionId: 'K3C6-1', equals: 'S1' },
    reportField: 'scope3.cat6.agency_report',
    text: {
      tr: 'Seyahat acentesi / platform emisyon raporunun bilgilerini girin',
      en: 'Enter the details of the travel agency / platform emission report',
    },
    helper: {
      tr: 'Raporu sağlayan acenteyi veya platformu, rapordaki toplam emisyonu ve yılını girin. Ardından seyahat ayrıntılarını da soracağız.',
      en: 'Enter the agency or platform, the total emissions in its report and the year. Trip details are asked next.',
    },
    fields: [
      {
        id: 'provider',
        format: 'name',
        type: 'text',
        required: true,
        maxLength: 200,
        label: { tr: 'Acente / platform', en: 'Agency / platform' },
        placeholder: { tr: 'Örn: SAP Concur', en: 'e.g. SAP Concur' },
      },
      {
        id: 'total_tco2e',
        type: 'text',
        subtype: 'numeric',
        required: true,
        label: { tr: 'Rapordaki toplam emisyon (t CO₂e)', en: 'Total emissions in the report (t CO₂e)' },
        placeholder: { tr: 'Örn: 12,5', en: 'e.g. 12.5' },
      },
      {
        id: 'year',
        type: 'text',
        subtype: 'numeric',
        required: true,
        format: 'year',
        label: { tr: 'Rapor yılı', en: 'Report year' },
        placeholder: { tr: 'Örn: 2024', en: 'e.g. 2024' },
      },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen tüm rapor alanlarını doldurun.', en: 'Please fill in all report fields.' },
    },
    next: 'K3C6-2',
  },
  {
    // repeatable — a company has more than one trip/mode over a year.
    id: 'K3C6-2',
    number: '94b',
    stage: 5,
    block: '5F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat6.trips',
    text: {
      tr: 'Her seyahat için ulaşım türü, mesafe (veya otel gecesi) ve uçuşsa kabin sınıfı nedir?',
      en: 'For each trip: how did you travel, how far (or how many hotel nights) and, for flights, in which cabin class?',
    },
    helper: {
      tr: 'Her seyahat modu için kişi-km (uçak/tren/otobüs/feribot), km (kiralık araç) veya gece sayısı (otel) girin.',
      en: 'Enter person-km (flight/train/bus/ferry), km (rental car) or number of nights (hotel) for each travel mode.',
    },
    fields: [
      { id: 'travel_mode', type: 'select', required: true, label: { tr: 'Seyahat modu', en: 'Travel mode' }, options: BT_OPTIONS },
      // The label names the unit for the chosen mode (labelByValue).
      { id: 'quantity', type: 'numeric', required: true, label: { tr: 'Kişi-km / km / gece', en: 'Person-km / km / nights' },
        labelByValue: { field: 'travel_mode', labels: { 'BT-01': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-02': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-03': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-04': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-05': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-06': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-07': { tr: 'Km', en: 'Km' }, 'BT-08': { tr: 'Km', en: 'Km' }, 'BT-09': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-11': { tr: 'Kişi-km', en: 'Person-km' }, 'BT-10': { tr: 'Gece sayısı', en: 'Number of nights' } } } },
      { id: 'other_desc', type: 'text', required: true, maxLength: 120, conditionalOn: 'travel_mode', conditionalOnValue: ['BT-99'], label: { tr: 'Seyahat türü açıklaması', en: 'Travel type description' }, placeholder: { tr: 'Örn: Charter uçuş', en: 'e.g. charter flight' } },
      {
        id: 'cabin_class', type: 'select', required: false,
        conditionalOn: 'travel_mode', conditionalOnValue: BT_FLIGHT_MODES,
        label: { tr: 'Kabin sınıfı', en: 'Cabin class' }, options: CABIN_CLASS_OPTIONS,
      },
      {
        id: 'rfi_applied', type: 'boolean', required: false,
        conditionalOn: 'travel_mode', conditionalOnValue: BT_FLIGHT_MODES,
        label: { tr: 'RFI (radyatif zorlama) tercihiniz — yalnızca kayıt için, hesabı değiştirmez', en: 'Your RFI (radiative forcing) preference — recorded only, it does not change the calculation' },
      },
      {
        id: 'rental_fuel', type: 'select', required: false,
        conditionalOn: 'travel_mode', conditionalOnValue: ['BT-07'],
        label: { tr: 'Yakıt türü', en: 'Fuel type' }, options: RENTAL_FUEL_OPTIONS,
      },
      {
        id: 'hotel_class', type: 'select', required: false,
        conditionalOn: 'travel_mode', conditionalOnValue: ['BT-10'],
        label: { tr: 'Otel kategorisi — yalnızca kayıt için', en: 'Hotel category — recorded only' }, options: HOTEL_CLASS_OPTIONS,
      },
    ],
    systemMessages: {
      selected: {
        tr: 'Havayolunda kabin sınıfı emisyonu büyük etkiler: Economy 1x · Business 2.9x · First 4x. Sınıf bilinmiyorsa Economy varsayılanı uygulanır. Uçuş faktörleri radyatif zorlamayı (RF) zaten içerir (DEFRA önerisi); RFI tercihiniz kaydedilir ama sonucu değiştirmez. Otel geceleri, kategori ne olursa olsun tek otel faktörüyle (Türkiye) hesaplanır.',
        en: 'Aviation cabin class has a large emission impact: Economy 1x · Business 2.9x · First 4x. If class is unknown, the Economy default is applied. The flight factors already include radiative forcing (RF), as DEFRA recommends; your RFI preference is recorded but does not change the result. Hotel nights are calculated with one hotel factor (Türkiye) whatever the category.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C7-0',
  },
  {
    // S3 fallback — only total travel spend is available, no per-trip data.
    id: 'K3C6-2b',
    number: '94c',
    stage: 5,
    block: '5F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'text',
    subtype: 'numeric',
    required: true,
    conditionalShow: { questionId: 'K3C6-1', equals: 'S3' },
    reportField: 'scope3.cat6.total_spend',
    text: {
      tr: 'Yıllık toplam iş seyahati harcaması nedir?',
      en: 'What is the total annual business travel spend?',
    },
    placeholder: { tr: 'Örn: 180.000 TL', en: 'Example: 180,000 TL' },
    helper: {
      tr: 'Harcama bazlı tahmin (EEIO) uygulanacak — mod bazlı hesaptan daha az doğrudur.',
      en: 'A spend-based estimate (EEIO) will be applied — less accurate than a mode-based calculation.',
    },
    validate: { requiredMessage: { tr: 'Lütfen tutarı girin.', en: 'Please enter the amount.' } },
    next: 'K3C7-0',
  },
  {
    id: 'K3C7-0',
    number: 95,
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat7.data_source',
    notCalculated: {
      tr: 'Çalışan ulaşımı henüz hesaplanmıyor (gerçek iş günü sayısı ve ev ofisi faktörü belirlenene kadar). Yanıtlarınız raporda gösterilir ve "Hesaplanmadı" olarak listelenir; toplamlara eklenmez.',
      en: 'Employee commuting is not calculated yet (until the real working days and the homeworking factor are set). Your answers are shown in the report and listed as "Not calculated"; they are not added to the totals.',
    },
    text: {
      tr: 'Çalışanlar işe nasıl geliyor? İşe gidiş-geliş anketi yapıldı mı?',
      en: 'How do employees commute? Has a commute survey been conducted?',
    },
    helper: {
      tr: 'Anket veriniz varsa daha doğru. Yoksa şehir ve sektör bazlı ulaşım modu dağılımı tahmini uygularız. Elektrikli araç kullanım oranı da girebilirsiniz.',
      en: 'If you have survey data, results will be more accurate. Otherwise we apply a city and sector-based modal split estimate. You can also enter EV usage rate.',
    },
    options: [
      { value: 'survey', label: { tr: 'Evet — anket veya çalışan verisi var', en: 'Yes — survey or employee data available' } },
      { value: 'estimate', label: { tr: 'Hayır — tahmin kullanacağız', en: 'No — we will use an estimate' } },
    ],
    systemMessages: {
      // Was keyed 'istanbul_split' — not a valid option value, so it never fired.
      // Renamed to the 'estimate' option it's actually describing.
      estimate: {
        tr: 'Şehir/sektör bazlı bir ulaşım modu dağılımı tahmini örneği: Özel araç %45 · Toplu taşıma %40 · Diğer %15, ortalama mesafe 18 km. Aşağıdaki sorularda kendi tahmininizi girebilir veya bu değerlere yakın bir dağılım kullanabilirsiniz.',
        en: 'An example city/sector-based modal split estimate: Private car 45% · Public transport 40% · Other 15%, average distance 18 km. You can enter your own estimate in the following questions, or use a distribution close to this.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C8-0') — none of the fields the helper text and
    // system messages describe (headcount split, modal split %, distance, EV
    // count, shuttle ownership — Question Map: 9 required/conditional fields)
    // were ever actually asked.
    next: 'K3C7-1',
  },
  {
    id: 'K3C7-1',
    number: '95a',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    reportField: 'scope3.cat7.headcount_split',
    text: {
      tr: 'Kaç çalışanınız tam zamanlı ofiste, kaçı hibrit, kaçı uzaktan çalışıyor?',
      en: 'How many of your employees work full-time in the office, hybrid, or remotely?',
    },
    helper: {
      tr: 'Toplamı Aşama 1\'deki çalışan sayınızla yaklaşık eşleşmeli. Hibrit çalışma modeli varsa ofis günlerinde işe gidiş-geliş emisyon faktörü, uzaktan günlerde DEFRA ev ofis EF (2.49 kg CO₂e/gün) uygulanır.',
      en: 'The total should roughly match your Stage 1 employee count. For hybrid employees, commute EF applies on office days and DEFRA home office EF (2.49 kg CO₂e/day) on remote days.',
    },
    fields: [
      { id: 'fulltime_count', type: 'numeric', required: true, label: { tr: 'Tam zamanlı ofis çalışanı', en: 'Full-time office employees' } },
      { id: 'hybrid_count', type: 'numeric', required: true, label: { tr: 'Hibrit çalışan', en: 'Hybrid employees' } },
      { id: 'remote_count', type: 'numeric', required: true, label: { tr: 'Uzaktan çalışan', en: 'Remote employees' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C7-2',
  },
  {
    id: 'K3C7-2',
    number: '95b',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'text',
    subtype: 'numeric',
    required: true,
    conditionalShow: { questionId: 'K3C7-1', field: 'hybrid_count', greaterThan: 0 },
    reportField: 'scope3.cat7.hybrid_office_days',
    text: {
      tr: 'Hibrit çalışanlar haftada kaç gün ofise geliyor?',
      en: 'How many days per week do hybrid employees come to the office?',
    },
    placeholder: { tr: 'Örn: 3', en: 'Example: 3' },
    helper: {
      tr: 'Ortalama değeri girin. Bu, yıllık ofis günü sayısını hesaplamak için kullanılır.',
      en: 'Enter the average value. This is used to calculate the annual office day count.',
    },
    // Days in a week: "40" used to be accepted.
    validate: {
      requiredMessage: { tr: 'Lütfen ofis günü sayısını girin.', en: 'Please enter the office day count.' },
      minValue: 0,
      maxValue: 7,
      rangeMessage: { tr: 'Haftalık ofis günü 0 ile 7 arasında olmalıdır.', en: 'Office days per week must be between 0 and 7.' },
    },
    next: 'K3C7-3',
  },
  {
    id: 'K3C7-3',
    number: '95c',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    reportField: 'scope3.cat7.modal_split',
    text: {
      tr: 'Çalışanlarınızın yüzde kaçı işe hangi yolla geliyor?',
      en: 'What percentage of your employees commute by each means of transport?',
    },
    helper: {
      tr: 'Dört değer toplamda yaklaşık %100 olmalı. Anketiniz yoksa en yakın tahmininizi girin.',
      en: 'The four values should add up to roughly 100%. If you have no survey, enter your best estimate.',
    },
    fields: [
      { id: 'car_pct', type: 'numeric', required: true, label: { tr: 'Özel araç (%)', en: 'Private car (%)' } },
      { id: 'transit_pct', type: 'numeric', required: true, label: { tr: 'Toplu taşıma (%)', en: 'Public transport (%)' } },
      { id: 'shuttle_pct', type: 'numeric', required: true, label: { tr: 'Servis aracı (%)', en: 'Shuttle bus (%)' } },
      { id: 'walk_pct', type: 'numeric', required: true, label: { tr: 'Yürüme / bisiklet (%)', en: 'Walk / cycle (%)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    // The four shares must add up to about 100 % (checked in validateCarbonIQAnswer
    // and on the server); 12 % in total used to be accepted.
    sumRange: { fields: ['car_pct', 'transit_pct', 'shuttle_pct', 'walk_pct'], min: 90, max: 110 },
    next: 'K3C7-6',
  },
  {
    id: 'K3C7-6',
    number: '95d',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    summaryLabel: { tr: 'Servis', en: 'Shuttle' },
    type: 'single_select',
    required: true,
    conditionalShow: { questionId: 'K3C7-3', field: 'shuttle_pct', greaterThan: 0 },
    reportField: 'scope3.cat7.shuttle_ownership',
    text: {
      tr: 'Personel servis araçları kime ait?',
      en: 'Who owns the staff shuttle buses?',
    },
    helper: {
      tr: 'Bu, servis emisyonunun hangi kapsama gireceğini belirler: şirket mülkiyeti Kapsam 1, sözleşmeli hizmet Kategori 4, çalışan/üçüncü taraf servisi bu kategoride kalır.',
      en: 'This determines which scope the shuttle emissions belong to: company-owned falls in Scope 1, a contracted service in Category 4, third-party/employee shuttle stays in this category.',
    },
    options: [
      { value: 'company_owned', label: { tr: 'Şirkete ait araç → Kapsam 1', en: 'Company-owned vehicle → Scope 1' }, scope: 1 },
      { value: 'contracted', label: { tr: 'Sözleşmeli nakliye firması → Kategori 4', en: 'Contracted transport company → Category 4' }, scope: 3 },
      { value: 'third_party', label: { tr: 'Üçüncü taraf / bilinmiyor → bu kategoride kalır', en: 'Third-party / unknown → stays in this category' }, scope: 3 },
    ],
    systemMessages: {
      company_owned: {
        tr: 'Şirkete ait servis aracının yakıt tüketimi Kapsam 1\'de (3B) raporlanmalı — burada tekrar sayılmayacak.',
        en: 'Fuel consumption for a company-owned shuttle should be reported in Scope 1 (3B) — it will not be double-counted here.',
      },
      contracted: {
        tr: 'Sözleşmeli nakliye hizmeti Kategori 4\'e (Yukarı Akış Taşımacılık) dahil edilmelidir — çift sayımı önlemek için burada hariç tutulacak.',
        en: 'A contracted transport service should be included in Category 4 (Upstream Transport) — it will be excluded here to avoid double counting.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    next: 'K3C7-4',
  },
  {
    id: 'K3C7-4',
    number: '95e',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    summaryLabel: { tr: 'Ortalama mesafe (km)', en: 'Average distance (km)' },
    type: 'text',
    subtype: 'numeric',
    required: true,
    reportField: 'scope3.cat7.avg_distance_km',
    text: {
      tr: 'Çalışanların evden işe tek yön ortalama mesafesi kaç km?',
      en: 'What is the average one-way distance from home to work (km)?',
    },
    placeholder: { tr: 'Örn: 15', en: 'Example: 15' },
    helper: {
      tr: 'Anketiniz varsa ortalama değeri kullanın. Yoksa şehir ortalamasına yakın bir tahmin girin (büyükşehirlerde tipik olarak 12–20 km).',
      en: 'Use the average from your survey if available. Otherwise enter an estimate close to the city average (typically 12–20 km in large cities).',
    },
    // A one-way commute; 15,000 km used to be accepted.
    validate: {
      requiredMessage: { tr: 'Lütfen mesafeyi girin.', en: 'Please enter the distance.' },
      minValue: 0,
      maxValue: 300,
      rangeMessage: { tr: 'Tek yön ortalama mesafe 0 ile 300 km arasında olmalıdır.', en: 'The average one-way distance must be between 0 and 300 km.' },
    },
    next: 'K3C7-5',
  },
  {
    id: 'K3C7-5',
    number: '95f',
    stage: 5,
    block: '5G',
    isoRef: 'ISO 14064-1 §5.4',
    summaryLabel: { tr: 'Elektrikli araç kullanan', en: 'EV users' },
    type: 'text',
    subtype: 'numeric',
    required: false,
    reportField: 'scope3.cat7.ev_count',
    text: {
      tr: 'Özel aracıyla gelen kaç çalışan elektrikli araç kullanıyor?',
      en: 'How many employees who commute by private car use an electric vehicle?',
    },
    placeholder: { tr: 'Örn: 4 (yoksa 0 girin)', en: 'Example: 4 (enter 0 if none)' },
    helper: {
      tr: 'Elektrikli araç kullananlar için Kapsam 2\'deki şebeke emisyon faktörü uygulanır — fosil yakıtlı araçlardan daha düşük emisyon.',
      en: 'Electric vehicle users get the Scope 2 grid emission factor applied — lower emissions than fossil-fuel vehicles.',
    },
    // Remote staff do not commute: at most the office + hybrid staff of
    // 95a (120,000 EV commuters used to be accepted for a 120-person company).
    notAboveAnswer: {
      questionId: 'K3C7-1',
      fields: ['fulltime_count', 'hybrid_count'],
      message: {
        tr: 'Elektrikli araçla gelen çalışan sayısı, ofise gelen çalışan sayısını ({limit}, Soru 95a) aşamaz.',
        en: 'EV commuters cannot exceed the employees who come to the office ({limit}, Question 95a).',
      },
    },
    next: 'K3C8-0',
  },
  {
    id: 'K3C8-0',
    number: 96,
    stage: 5,
    block: '5H',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat8.applicable',
    text: {
      tr: 'Kiralık bina veya uzun dönem kiralık ekipmanınız var mı?',
      en: 'Do you lease any buildings or long-term equipment?',
    },
    helper: {
      tr: 'Organizasyon sınırında Operasyonel Kontrol yaklaşımını seçtiyseniz kiralık binalarınız zaten Kapsam 1 ve 2\'de raporlandı — bu kategori büyük olasılıkla boş kalacak.',
      en: 'If you chose the Operational Control approach for your organizational boundary, your leased buildings are already reported in Scope 1 and 2 — this category will likely be empty.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      operational_control_note: {
        tr: 'Operasyonel Kontrol yaklaşımı seçtiğinizden kiralık binalarınız büyük olasılıkla K1\'de raporlandı. Bu kategori yalnızca K1\'e dahil edilemeyen kiralık varlıklar içindir.',
        en: 'Since you selected Operational Control, leased buildings are likely already in K1. This category is only for leased assets that could not be included in K1.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C8-1', no: 'K3C9-0' },
  },
  {
    id: 'K3C8-1',
    number: 97,
    stage: 5,
    block: '5H',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    // Several leased assets / products: one row each (an older single
    // answer opens as the first row).
    repeatable: true,
    required: true,
    reportField: 'scope3.cat8.assets',
    text: {
      tr: 'Kiraladığınız varlık nedir, alanı kaç m² ve bina sahibinden enerji tüketimi beyanı alabiliyor musunuz?',
      en: 'What do you lease, how large is it (m²), and does the building owner declare its energy use?',
    },
    helper: {
      tr: 'Hesap, bina sahibinin beyan ettiği yıllık enerji tüketimiyle (kWh) yapılır. Yalnızca alan (m²) girilirse hesaplanmaz: alan için yayımlanmış bir m² faktörü yoktur ve envanterde "hesaplanmadı" olarak gösterilir. Birden fazla kiralık varlığınız varsa (örn. ofis ve depo) her birini "+ Başka Ekle" ile ayrı girin.',
      en: 'It is calculated from the annual energy use (kWh) the building owner declares. An area (m²) alone is not calculated: no published factor per m² exists, and the inventory shows it as "not calculated". If you lease more than one asset (e.g. an office and a warehouse), add each with "+ Add Another".',
    },
    placeholder: { tr: 'Tür: Ofis binası | Alan: 350 m² | Beyan: Hayır', en: 'Type: Office building | Area: 350 m² | Declaration: No' },
    fields: [
      {
        id: 'asset_type',
        type: 'select',
        required: true,
        label: { tr: 'Kiralık varlık türü', en: 'Leased asset type' },
        options: [
          { value: 'KV-01', label: { tr: 'KV-01 — Kiralık ofis binası', en: 'KV-01 — Leased office building' } },
          { value: 'KV-02', label: { tr: 'KV-02 — Kiralık üretim/fabrika', en: 'KV-02 — Leased production/factory' } },
          { value: 'KV-03', label: { tr: 'KV-03 — Kiralık depo/lojistik', en: 'KV-03 — Leased warehouse/logistics' } },
          { value: 'KV-04', label: { tr: 'KV-04 — Kiralık ekipman (uzun dönem)', en: 'KV-04 — Leased equipment (long-term)' } },
          { value: 'KV-05', label: { tr: 'KV-05 — Kiralık veri merkezi/co-location', en: 'KV-05 — Leased data center/co-location' } },
        ],
      },
      // Which of the company's registered sites this asset is, when it is one.
      // The facility is the asset's identity: if that site's energy is already
      // in Scope 1/2 of the inventory, Category 8 does not count it again,
      // whatever the answer below says. Optional: leave empty for an asset
      // that is not one of your sites (e.g. the landlord operates it).
      { id: 'facility', type: 'text', optionsFrom: 'facilities', required: false, label: { tr: 'Bu varlık kayıtlı tesislerinizden biri mi? (Tesis)', en: 'Is this one of your registered sites? (Facility)' } },
      // Buildings only — leased equipment (KV-04) has no floor area.
      { id: 'area_m2', type: 'numeric', required: true, conditionalOn: 'asset_type', conditionalOnValue: ['KV-01', 'KV-02', 'KV-03', 'KV-05'], label: { tr: 'Alan (m²)', en: 'Area (m²)' } },
      { id: 'owner_declaration', type: 'boolean', required: true, label: { tr: 'Bina sahibi enerji beyanı var mı?', en: 'Building owner energy declaration available?' } },
      // Required once the owner declaration is answered "Evet" (hidden otherwise).
      { id: 'declaration_kwh', type: 'numeric', required: true, conditionalOn: 'owner_declaration', label: { tr: 'Beyan edilen tüketim (kWh)', en: 'Declared consumption (kWh)' } },
      { id: 'declaration_energy', type: 'select', required: true, conditionalOn: 'owner_declaration', label: { tr: 'Bu kWh hangi enerji?', en: 'Which energy are these kWh?' }, options: ENERGY_CARRIER_OPTIONS },
      // Category 8 is only for leased assets whose emissions are NOT already
      // in Scope 1/2 (GHG Protocol Scope 3 Standard, Cat. 8): a leased office
      // the company operates is one of its sites, its electricity is in
      // Question 68, and counting it here again doubled it.
      {
        id: 'in_scope12',
        type: 'select',
        required: true,
        label: { tr: 'Bu varlığın enerjisi Kapsam 1/2\'de zaten raporlandı mı?', en: 'Is this asset\'s energy already reported in Scope 1/2?' },
        options: [
          { value: 'included', label: { tr: 'Evet — tesislerimizden biri; enerjisi Soru 68\'de (Kapsam 1/2) → burada tekrar sayılmaz', en: 'Yes — it is one of our sites; its energy is in Question 68 (Scope 1/2) → not counted again here' } },
          { value: 'not_included', label: { tr: 'Hayır — Kapsam 1/2\'de yok (örn. bina sahibi işletiyor) → Kategori 8\'de sayılır', en: 'No — not in Scope 1/2 (e.g. the landlord operates it) → counted in Category 8' } },
        ],
      },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C9-0',
  },
  {
    id: 'K3C9-0',
    number: 98,
    stage: 5,
    block: '5I',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat9.applicable',
    text: {
      tr: 'Müşterilere veya dağıtım kanallarına mal gönderiliyor mu?',
      en: 'Are goods shipped to customers or distribution channels?',
    },
    helper: {
      tr: 'Şirketten müşteriye giden her türlü nakliye bu kapsamda. Kategori 4 (yukarı akış) ile fark: bu sefer siz gönderensiniz.',
      en: 'All freight from the company to customers falls in this scope. Unlike Category 4 (upstream), here you are the sender.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      // Was keyed 'glec_info' — not a valid option value nor the 'selected'
      // sentinel single_select checks, so this message could never fire.
      yes: {
        tr: 'Kategori 4 ile aynı yapıyı kullanacağız: GLEC Framework emisyon faktörleri, taşıma modu ve ton-km verisi.',
        en: 'We will use the same structure as Cat.4: GLEC Framework emission factors, transport mode and tonne-km data.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C10-0' regardless of answer) — despite the
    // system message promising "mode and tonne-km data" would be asked, no
    // shipment data was ever captured for either answer.
    nextByValue: { yes: 'K3C9-1', no: 'K3C10-0' },
  },
  {
    // repeatable — same reasoning as K3C4-2 (multiple downstream shipment routes).
    // No separate S1/S2/S3 data-level gate here: Question Map lists only
    // k3c9_transport_mode/load/distance (no k3c9_data_level field), so this
    // goes straight from the yes/no gate into activity data capture.
    id: 'K3C9-1',
    number: '98a',
    stage: 5,
    block: '5I',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat9.shipments',
    text: {
      tr: 'Hangi taşıma moduyla, kaç ton yük, kaç km taşındı?',
      en: 'Which transport mode was used, how many tonnes were carried and over how many km?',
    },
    helper: {
      tr: 'Her dağıtım rotası için taşıma modunu, taşınan yükü (ton) ve mesafeyi (km) girin. Ton-km sistem tarafından otomatik hesaplanır.',
      en: 'Enter the transport mode, load carried (tonnes) and distance (km) for each distribution route. Tonne-km is calculated automatically.',
    },
    fields: [
      { id: 'transport_mode', type: 'select', required: true, label: { tr: 'Taşıma modu', en: 'Transport mode' }, options: TM_OPTIONS },
      { id: 'load_tonne', type: 'numeric', required: true, label: { tr: 'Yük (ton)', en: 'Load (tonnes)' } },
      { id: 'distance_km', type: 'numeric', required: true, label: { tr: 'Mesafe (km)', en: 'Distance (km)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C10-0',
  },
  {
    // Question Map: k3c10_active is "auto" — should default to inapplicable
    // for service-sector NACE codes rather than being asked of every user
    // (mirrors 3C-0's existing industrial-sector gate exactly).
    id: 'K3C10-0',
    number: 99,
    stage: 5,
    block: '5J',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: false,
    conditionalShow: { questionId: 'B1', inValues: ['NACE_A', 'NACE_B', 'NACE_C', 'NACE_D', 'NACE_E', 'NACE_F'] },
    reportField: 'scope3.cat10.applicable',
    text: {
      tr: 'Sattığınız ürünler müşteri tarafından daha fazla işleniyor mu?',
      en: 'Are your sold products further processed by customers?',
    },
    helper: {
      tr: 'Ara ürün satıyorsanız bu kategori geçerlidir. Müşteri firmanın proses emisyonu burada raporlanır. Hizmet sektörü (NACE G-N) için genellikle uygulanamaz.',
      en: 'This category applies if you sell intermediate products. Customer processing emissions are reported here. Usually not applicable to the service sector (NACE G-N).',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — müşteri proses yapıyor', en: 'Yes — customer processes further' } },
      { value: 'no', label: { tr: 'Hayır — son ürün satıyoruz', en: 'No — we sell final products' } },
    ],
    nextByValue: {
      yes: 'K3C10-1',
      no: 'K3C11-0',
    },
    next: 'K3C11-0',
  },
  {
    // "Evet — müşteri proses yapıyor" used to lead straight to Category 11:
    // nothing about the processed products was ever asked. Collected only.
    id: 'K3C10-1',
    number: '99a',
    stage: 5,
    block: '5J',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    // Several leased assets / products: one row each (an older single
    // answer opens as the first row).
    repeatable: true,
    required: true,
    conditionalShow: { questionId: 'K3C10-0', equals: 'yes' },
    reportField: 'scope3.cat10.intermediate_products',
    text: {
      tr: 'Müşteride işlenen ürün ve satış miktarı nedir?',
      en: 'Which product is processed by customers, and how much was sold?',
    },
    helper: {
      tr: 'Ara ürününüzü, raporlama yılında satılan miktarı ve müşterinin uyguladığı işlemi girin. Birden fazla ürün müşteride işleniyorsa her birini "+ Başka Ekle" ile ayrı girin.',
      en: 'Enter your intermediate product, the quantity sold in the reporting year and the processing the customer applies. If more than one product is processed by customers, add each with "+ Add Another".',
    },
    fields: [
      { id: 'product', format: 'name', type: 'text', required: true, maxLength: 200, label: { tr: 'Ara ürün', en: 'Intermediate product' }, placeholder: { tr: 'Örn: Sülfürik asit', en: 'e.g. Sulphuric acid' } },
      { id: 'quantity', type: 'numeric', required: true, label: { tr: 'Satılan miktar', en: 'Quantity sold' } },
      { id: 'unit', type: 'select', required: true, label: { tr: 'Birim', en: 'Unit' }, options: [{ value: 'tonnes', label: { tr: 'ton', en: 'tonnes' } }, { value: 'kg', label: { tr: 'kg', en: 'kg' } }, notCalculated({ value: 'm3', label: { tr: 'm³', en: 'm³' } }), notCalculated({ value: 'litres', label: { tr: 'litre', en: 'litres' } }), notCalculated({ value: 'units', label: { tr: 'adet', en: 'units' } })] },
      { id: 'processing_type', type: 'select', required: true, label: { tr: 'İşlem türü', en: 'Processing type' }, options: [{ value: 'energy_intensive', label: { tr: 'Enerji yoğun (ergitme, fırınlama…)', en: 'Energy-intensive (melting, firing…)' } }, { value: 'light', label: { tr: 'Hafif (montaj, kesme, paketleme…)', en: 'Light (assembly, cutting, packing…)' } }, { value: 'chemical', label: { tr: 'Kimyasal işlem', en: 'Chemical processing' } }] },
      { id: 'customer_process', type: 'text', required: false, maxLength: 300, label: { tr: 'Müşterideki işlem (opsiyonel)', en: 'Processing at the customer (optional)' }, placeholder: { tr: 'Örn: boya üretiminde hammadde', en: 'e.g. raw material in paint production' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C11-0',
  },
  {
    id: 'K3C11-0',
    number: 100,
    stage: 5,
    block: '5K',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat11.applicable',
    text: {
      tr: 'Sattığınız ürünler kullanım aşamasında emisyon üretiyor mu?',
      en: 'Do your sold products generate emissions during use?',
    },
    helper: {
      tr: 'Yakıt, araç, elektrikli cihaz, HVAC ekipmanı gibi kullanımda enerji tüketen ürünler bu kapsama girer. Enerji şirketleri için en büyük Kapsam 3 kalemi olabilir.',
      en: 'Products that consume energy during use — fuels, vehicles, electrical appliances, HVAC equipment — fall in this scope. Can be the largest Scope 3 item for energy companies.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      fuel_product_note: {
        tr: 'Yakıt veya enerji ürünü satıyorsanız bu genellikle Kapsam 3\'ün en büyük kalemidir. Satış hacmi × yakıt EF × müşteri kullanım oranı hesaplanır.',
        en: 'If you sell fuel or energy products, this is typically the largest Scope 3 item. Calculation: sales volume × fuel EF × customer usage rate.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { yes: 'K3C11-1', no: 'K3C12-0' },
  },
  {
    id: 'K3C11-1',
    number: 101,
    stage: 5,
    block: '5K',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    // Several leased assets / products: one row each (an older single
    // answer opens as the first row).
    repeatable: true,
    required: true,
    reportField: 'scope3.cat11.products',
    text: {
      tr: 'Hangi ürünü ne kadar sattınız ve ortalama kaç yıl kullanılıyor?',
      en: 'Which product did you sell, how much of it, and for how many years is it used on average?',
    },
    helper: {
      tr: 'Kullanım ömrü bilinmiyorsa sektör standardı uygulanır. Ürününüz için LCA belgesi varsa, belgedeki değer kullanılır (daha doğru sonuç). Birden fazla ürün tipiniz varsa her birini "+ Başka Ekle" ile ayrı girin.',
      en: 'If use lifetime is unknown, sector standard is applied. If your product has an LCA document, its value is used (more accurate). If you sell more than one product type, add each with "+ Add Another".',
    },
    placeholder: { tr: 'Ürün: Elektrikli ısıtıcı | Satış: 1.200 adet | Ömür: 10 yıl', en: 'Product: Electric heater | Sales: 1,200 units | Lifetime: 10 years' },
    fields: [
      {
        id: 'product_type',
        type: 'select',
        required: true,
        label: { tr: 'Ürün tipi', en: 'Product type' },
        options: [
          { value: 'P-01', label: { tr: 'P-01 — Yakıt ve enerji ürünleri (doğrudan — en yüksek emisyon)', en: 'P-01 — Fuel and energy products (direct — highest emission)' } },
          { value: 'P-02', label: { tr: 'P-02 — Motorlu taşıtlar (kullanım yakıt emisyonu)', en: 'P-02 — Motor vehicles (use-phase fuel emission)' } },
          { value: 'P-03', label: { tr: 'P-03 — Elektrikli cihazlar ve ev aletleri', en: 'P-03 — Electrical appliances and household devices' } },
          { value: 'P-04', label: { tr: 'P-04 — Binalarda kullanılan ürünler (HVAC vb.)', en: 'P-04 — Products used in buildings (HVAC, etc.)' } },
          { value: 'P-05', label: { tr: 'P-05 — Diğer kullanımda enerji tüketen ürünler', en: 'P-05 — Other products consuming energy during use' } },
        ],
      },
      { id: 'sales_volume', type: 'numeric', required: true, label: { tr: 'Satış hacmi', en: 'Sales volume' } },
      { id: 'sales_unit', type: 'select', required: true, label: { tr: 'Satış birimi', en: 'Sales unit' }, options: [{ value: 'units', label: { tr: 'adet', en: 'units' } }, { value: 'kg', label: { tr: 'kg', en: 'kg' } }, { value: 'tonnes', label: { tr: 'ton', en: 'tonnes' } }, { value: 'litres', label: { tr: 'litre', en: 'litres' } }] },
      { id: 'use_lifetime_years', type: 'numeric', required: false, format: 'years', label: { tr: 'Kullanım ömrü (yıl)', en: 'Use lifetime (years)' } },
      { id: 'lca_available', type: 'boolean', required: false, label: { tr: 'LCA belgesi mevcut mu?', en: 'LCA certificate available?' } },
      // The LCA's own figure, asked once "Evet" is chosen (collected only).
      { id: 'lca_kgco2e_per_unit', type: 'numeric', required: true, conditionalOn: 'lca_available', label: { tr: 'LCA\'daki kullanım aşaması emisyonu (kg CO₂e / birim)', en: 'Use-phase emissions in the LCA (kg CO₂e / unit)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C12-0',
  },
  {
    id: 'K3C12-0',
    number: 102,
    stage: 5,
    block: '5L',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat12.applicable',
    text: {
      tr: 'Sattığınız ürünler fiziksel bir ürün mü?',
      en: 'Are your sold products physical goods (not services)?',
    },
    helper: {
      tr: 'Müşterinin ürünü bertaraf etmesi veya geri dönüştürmesinden kaynaklanan emisyonlar bu kapsamda. Hizmet şirketleri için genellikle uygulanamaz. Not: Kendi tesisinizdeki atıklar burada değil, Kategori 5\'te (Faaliyetlerde oluşan atık) sorulur.',
      en: 'Emissions from customers disposing of or recycling your products fall in this scope. Usually not applicable for service companies. Note: waste at your own sites is asked in Category 5 (Waste generated in operations), not here.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — fiziksel ürün satıyoruz', en: 'Yes — we sell physical products' } },
      { value: 'no', label: { tr: 'Hayır — hizmet satıyoruz', en: 'No — we sell services' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C13-0' regardless of answer) — Question Map's
    // k3c12_product_name/weight/composition/disposal fields were never asked.
    nextByValue: { yes: 'K3C12-1', no: 'K3C13-0' },
  },
  {
    // repeatable — a company sells more than one product line with different
    // end-of-life profiles.
    id: 'K3C12-1',
    number: '102a',
    stage: 5,
    block: '5L',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat12.products',
    text: {
      tr: 'Sattığınız ürün nedir, birim ağırlığı ve ana malzemesi ne, ömrü sonunda nasıl bertaraf ediliyor?',
      en: 'What product do you sell, what are its unit weight and main material, and how is it disposed of at the end of its life?',
    },
    helper: {
      tr: 'Her ürün için tipik ömür sonu bertaraf yöntemini (müşterinin çoğunlukla nasıl attığını) tahmin edin.',
      en: 'For each product, estimate the typical end-of-life disposal method (how customers most commonly dispose of it).',
    },
    fields: [
      { id: 'product_name', type: 'text', required: true, label: { tr: 'Ürün adı', en: 'Product name' }, maxLength: 100 },
      { id: 'units_sold', type: 'numeric', required: false, label: { tr: 'Raporlama yılında satılan adet', en: 'Units sold in the reporting year' } },
      { id: 'weight_kg', type: 'numeric', required: true, label: { tr: 'Birim ürün ağırlığı (kg)', en: 'Unit product weight (kg)' } },
      { id: 'primary_material', type: 'select', required: true, label: { tr: 'Ana malzeme', en: 'Primary material' }, options: WT_OPTIONS },
      { id: 'disposal_method', type: 'select', required: true, label: { tr: 'Beklenen bertaraf yöntemi', en: 'Expected disposal method' }, options: WASTE_DISPOSAL_OPTIONS },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C13-0',
  },
  {
    id: 'K3C13-0',
    number: 103,
    stage: 5,
    block: '5M',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.cat13.applicable',
    text: {
      tr: 'Herhangi bir varlığı başkasına kiraya veriyor musunuz?',
      en: 'Do you lease any assets to others?',
    },
    helper: {
      tr: 'Sahibi olduğunuz bir binayı, depoyu, aracı veya ekipmanı başka bir şirkete kiraya veriyorsanız \'Evet\' seçin. Bir sonraki adımda her varlığı ayrı ayrı gireceksiniz.',
      en: 'Select \'Yes\' if you lease a building, warehouse, vehicle or equipment you own to another company. You will enter each asset in the next step.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    // Was a dead end (next: 'K3C14-0' regardless of answer) — Question Map's
    // k3c13_asset_description field was never asked.
    nextByValue: { yes: 'K3C13-1', no: 'K3C14-0' },
  },
  {
    // repeatable — a company may lease out more than one asset.
    id: 'K3C13-1',
    number: '103a',
    stage: 5,
    block: '5M',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat13.assets',
    text: {
      tr: 'Kiraya verdiğiniz varlık nedir ve kiracıdan enerji verisi alabiliyor musunuz?',
      en: 'What asset do you lease out, and can you get energy data from the tenant?',
    },
    helper: {
      tr: 'Her kiraya verilen varlık için kısa bir açıklama ve kiracıdan enerji tüketim verisi alınıp alınamadığını belirtin.',
      en: 'For each leased-out asset, provide a short description and whether energy consumption data can be obtained from the tenant.',
    },
    fields: [
      { id: 'asset_description', type: 'text', required: true, label: { tr: 'Varlık açıklaması', en: 'Asset description' }, maxLength: 150 },
      { id: 'tenant_data_available', type: 'boolean', required: true, label: { tr: 'Kiracıdan enerji verisi alınabiliyor mu?', en: 'Can energy data be obtained from tenant?' } },
      { id: 'tenant_kwh', type: 'numeric', required: true, conditionalOn: 'tenant_data_available', label: { tr: 'Kiracının yıllık enerji tüketimi (kWh)', en: 'Tenant annual energy consumption (kWh)' } },
      { id: 'tenant_energy', type: 'select', required: true, conditionalOn: 'tenant_data_available', label: { tr: 'Bu kWh hangi enerji?', en: 'Which energy are these kWh?' }, options: ENERGY_CARRIER_OPTIONS },
      { id: 'area_m2', type: 'numeric', required: true, conditionalOn: 'tenant_data_available', conditionalOnValue: [false, 'false'], label: { tr: 'Kiraya verilen alan (m²)', en: 'Leased area (m²)' } },
    ],
    systemMessages: {
      selected: {
        tr: 'Hesap, kiracının yıllık enerji tüketimiyle (kWh) yapılır. Kiracı verisi alınamıyorsa alan (m²) kaydedilir ama hesaplanmaz: alan için yayımlanmış bir m² faktörü yoktur — Kategori 8\'deki yaklaşımla aynı.',
        en: 'It is calculated from the tenant\'s annual energy use (kWh). If tenant data is unavailable, the area (m²) is recorded but not calculated: no published factor per m² exists — same approach as Category 8.',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C14-0',
  },
  {
    // Question Map: k3c14_active is "auto" — "C3'ten otomatik — C3=Hayır ->
    // False" (auto from C3, C3=No -> False). Was asked of every user
    // regardless of whether they even reported having JVs/franchises in C3.
    id: 'K3C14-0',
    number: 104,
    stage: 5,
    block: '5N',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: false,
    conditionalShow: { questionId: 'C3', equals: 'yes' },
    reportField: 'scope3.cat14.applicable',
    text: {
      tr: 'Franchise ağınızın emisyon verisi var mı?',
      en: 'Does your franchise network have emission data?',
    },
    helper: {
      tr: 'Franchise veren şirket olarak franchise işletmelerinin emisyonlarını raporlamalısınız. GHG raporu olan işletmelerin raporladığı toplam kullanılır (Seviye 1). Raporu olmayan işletmeler için onaylı bir alan bazlı faktör olmadığından emisyon henüz hesaplanmaz; işletme sayısı ve alan kaydedilir. Franchise modeliniz yoksa \'Uygulanamaz\'ı seçin.',
      en: 'As a franchisor you must report emissions from franchise operations. The total reported by franchisees with GHG reports is used (Level 1). For franchisees without reports there is no approved per-area factor yet, so their emissions are not calculated; the outlet count and area are recorded. If you have no franchise model, select Not applicable.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — franchise GHG raporları var (Seviye 1)', en: 'Yes — franchise GHG reports available (Level 1)' } },
      // Value kept ("no") so earlier answers stay valid; the label no longer
      // promises an estimate the calculation never made.
      { value: 'no', label: { tr: 'Hayır — emisyon verisi yok (kaydedilir, henüz hesaplanmaz)', en: 'No — no emission data (recorded, not calculated yet)' } },
      { value: 'na', label: { tr: 'Uygulanamaz — franchise modelimiz yok', en: 'Not applicable — we have no franchise model' } },
    ],
    nextByValue: { yes: 'K3C14-1', no: 'K3C14-2', na: 'K3C15-0' },
    // Shown only to companies with franchises (conditionalShow above). For everyone else the question is skipped,
    // and a skip follows `next`: without it the skip had nowhere to go and the questionnaire announced "All
    // questions completed" here, leaving out category 15, the Scope 3 summary, Stage 6 and the sign-off.
    // Same destination as the question's own "not applicable" answer.
    next: 'K3C15-0',
  },
  {
    // "Evet — GHG raporları var" used to lead nowhere. Collected only — the
    // reported totals are stored for the report; nothing is calculated here.
    id: 'K3C14-1',
    number: '104a',
    stage: 5,
    block: '5N',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    reportField: 'scope3.cat14.reported',
    text: {
      tr: 'Franchise işletmelerinizin raporladığı toplam emisyon nedir?',
      en: 'What total emissions do your franchisees report?',
    },
    helper: {
      tr: 'Franchise işletmelerinin GHG raporlarındaki Kapsam 1 ve 2 toplamını girin. Bazı işletmelerin raporu yoksa, raporu olanların toplamını yazın.',
      en: 'Enter the Scope 1 and 2 total from the franchisees\' GHG reports. If some franchisees have no report, enter the total of those that do.',
    },
    fields: [
      { id: 'franchise_count', type: 'numeric', required: true, label: { tr: 'Franchise işletme sayısı', en: 'Number of franchise outlets' } },
      { id: 'reporting_count', type: 'numeric', required: true, label: { tr: 'Raporu olan işletme sayısı', en: 'Outlets with a GHG report' } },
      { id: 'total_tco2e', type: 'numeric', required: true, label: { tr: 'Raporlanan toplam emisyon (tCO₂e)', en: 'Total reported emissions (tCO₂e)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C15-0',
  },
  {
    // "Hayır — tahmin kullanacağız" used to lead nowhere: an estimate needs
    // at least the outlet count and size. Collected only.
    id: 'K3C14-2',
    number: '104b',
    stage: 5,
    block: '5N',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    required: true,
    reportField: 'scope3.cat14.estimate_inputs',
    notCalculated: {
      tr: 'Franchise işletmeleri raporlanmış emisyon olmadan henüz hesaplanmıyor: onaylı alan bazlı bir faktör yok. İşletme sayısı ve alan raporda gösterilir ve "Hesaplanmadı" olarak listelenir; toplamlara eklenmez.',
      en: 'Franchise outlets are not calculated yet without reported emissions: there is no approved per-area factor. The outlet count and area are shown in the report and listed as "Not calculated"; they are not added to the totals.',
    },
    text: {
      tr: 'Franchise işletmelerinizin sayısı ve toplam alanı nedir?',
      en: 'How many franchise outlets do you have and what is their total area?',
    },
    helper: {
      tr: 'İşletme sayısı ve yaklaşık toplam kapalı alan raporda kaydedilir; ileride onaylı bir faktörle hesaplanabilmesi için girin. Kesin bilmiyorsanız yaklaşık değer girebilirsiniz.',
      en: 'The outlet count and approximate total floor area are recorded in the report, so they can be calculated once an approved factor exists. Approximate values are fine.',
    },
    fields: [
      { id: 'franchise_count', type: 'numeric', required: true, label: { tr: 'Franchise işletme sayısı', en: 'Number of franchise outlets' } },
      { id: 'total_area_m2', type: 'numeric', required: true, label: { tr: 'Toplam kapalı alan (m²)', en: 'Total floor area (m²)' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3C15-0',
  },
  {
    id: 'K3C15-0',
    number: 105,
    stage: 5,
    block: '5O',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: false,
    reportField: 'scope3.cat15.applicable',
    text: {
      tr: 'Finansal yatırımlarınız var mı?',
      en: 'Do you have financial investments?',
    },
    helper: {
      tr: 'Hisse senedi, tahvil, proje finansmanı veya kredi gibi finansal yatırımlarınız varsa, yatırım yaptığınız şirketin emisyonundan payınıza düşen kısım raporlanır. Bankalar ve finans şirketleri için en önemli Kapsam 3 kategorisidir; diğer şirketler için isteğe bağlıdır.',
      en: 'If you hold financial investments such as shares, bonds, project finance or loans, your share of the investee company\'s emissions is reported. Most important Scope 3 category for banks and financial companies; optional for other companies.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet', en: 'Yes' } },
      { value: 'no', label: { tr: 'Hayır', en: 'No' } },
    ],
    systemMessages: {
      pcaf_info: {
        tr: 'PCAF (Partnership for Carbon Accounting Financials) standardı uygulanacak. Her varlık sınıfı için ayrı atıf formülü var. Yatırım tutarı ve portföy şirketlerin emisyon verisi soracağız.',
        en: 'PCAF (Partnership for Carbon Accounting Financials) standard will be applied. Each asset class has a separate attribution formula. We will ask for investment amount and portfolio company emission data.',
      },
    },
    nextByValue: { yes: 'K3C15-1', no: 'K3-TY' },
  },
  {
    // repeatable — a diversified investment portfolio has more than one
    // asset class (e.g. both equity and a mortgage book), same reasoning as
    // K3C2's capital-goods fix.
    id: 'K3C15-1',
    number: 106,
    stage: 5,
    block: '5O',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'compound',
    repeatable: true,
    required: true,
    reportField: 'scope3.cat15.investments',
    text: {
      tr: 'Yatırımınız hangi varlık sınıfında, tutarı nedir ve yatırım yapılan şirketin değeri ne kadar?',
      en: 'What is the asset class and amount of your investment, and what is the investee company worth?',
    },
    helper: {
      tr: 'PCAF Atıf Formülü: tCO₂e = (Yatırım / Şirket değeri + Borç) × Şirket toplam emisyonu. GHG raporu yoksa sektörel EF kullanılır.',
      en: 'PCAF Attribution Formula: tCO₂e = (Investment / Company value + Debt) × Company total emissions. If no GHG report, sector EF is used.',
    },
    placeholder: { tr: 'Sınıf: Hisse senedi | Tutar: 5M TL | Şirket değeri: 50M TL', en: 'Class: Equity | Amount: 5M TL | Company value: 50M TL' },
    fields: [
      {
        id: 'asset_class',
        type: 'select',
        required: true,
        label: { tr: 'Varlık sınıfı', en: 'Asset class' },
        options: [
          { value: 'VA-01', label: { tr: 'VA-01 — Halka açık hisse senetleri', en: 'VA-01 — Listed equities' } },
          { value: 'VA-02', label: { tr: 'VA-02 — Halka açık tahviller', en: 'VA-02 — Corporate bonds' } },
          { value: 'VA-03', label: { tr: 'VA-03 — Proje finansmanı', en: 'VA-03 — Project finance' } },
          { value: 'VA-04', label: { tr: 'VA-04 — Ticari gayrimenkul kredisi', en: 'VA-04 — Commercial real estate loan' } },
          { value: 'VA-05', label: { tr: 'VA-05 — İpotek / konut kredisi', en: 'VA-05 — Mortgage / home loan' } },
          { value: 'VA-06', label: { tr: 'VA-06 — Motorlu taşıt kredisi', en: 'VA-06 — Motor vehicle loan' } },
          { value: 'VA-07', label: { tr: 'VA-07 — Özel sermaye', en: 'VA-07 — Private equity' } },
        ],
      },
      { id: 'investment_amount', type: 'numeric', required: true, label: { tr: 'Yatırım tutarı (TL)', en: 'Investment amount (TRY)' } },
      { id: 'company_value', type: 'numeric', required: true, label: { tr: 'Şirket değeri (TL)', en: 'Company value (TRY)' } },
      { id: 'company_debt', type: 'numeric', required: false, label: { tr: 'Şirket borcu (TL)', en: 'Company debt (TRY)' } },
      { id: 'ghg_report_available', type: 'boolean', required: true, label: { tr: 'GHG raporu mevcut mu?', en: 'GHG report available?' } },
      { id: 'company_emissions_tco2e', type: 'numeric', required: true, conditionalOn: 'ghg_report_available', label: { tr: 'Şirket emisyonları (tCO₂e)', en: 'Company emissions (tCO₂e)' } },
    ],
    systemMessages: {
      pcaf_calc: {
        tr: 'PCAF atıf hesabı: ([Yatırım] / ([Şirket değeri] + [Borç])) × [Şirket emisyonu] = [tCO₂e]. PCAF veri kalitesi skoru: [1–5].',
        en: 'PCAF attribution: ([Investment] / ([Company value] + [Debt])) × [Company emissions] = [tCO₂e]. PCAF data quality score: [1–5].',
      },
    },
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: 'K3-TY',
  },
  {
    id: 'K3-TY',
    number: 107,
    stage: 5,
    block: '5P',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'scope3.confirmed',
    text: {
      tr: 'Kapsam 3 özeti: Tüm kategoriler ve miktarlar doğru mu?',
      en: 'Scope 3 summary: Are all categories and quantities correct?',
    },
    helper: {
      tr: 'Kapsam 3 kategorilerinde girdikleriniz aşağıda. Bir kategoriyi düzenleyebilir veya atladığınız bir kategoriyi ekleyebilirsiniz; bitince bu özete geri dönersiniz.',
      en: 'All your Scope 3 categories are summarized. You can make edits or add skipped categories later.',
    },
    options: [
      { value: 'confirmed', label: { tr: 'Onayla — Kapsam 3 tamamlandı, Aşama 6\'ya geç', en: 'Confirm — Scope 3 complete, proceed to Stage 6' } },
      { value: 'edit', label: { tr: 'Düzenle — Bir kategoriyi değiştirmek istiyorum', en: 'Edit — I want to change a category' } },
      { value: 'add_category', label: { tr: 'Kategori ekle — Atladığım bir kategori var', en: 'Add category — I skipped a category' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    systemMessages: {
      success: {
        tr: 'Kapsam 3 tamamlandı!',
        en: 'Scope 3 complete!',
      },
      high_s3_ratio: {
        tr: 'Verilerinizin %[X]\'i Seviye 3 (harcama bazlı tahmin). Raporunuzu iyileştirmek için hangi kategorilerde tedarikçi verisi toplayabileceğinizi görmek ister misiniz?',
        en: '[X]% of your data is Level 3 (spend-based estimate). Would you like to see which categories you can improve by collecting supplier data?',
      },
    },
    // Scope3SummaryTable is rendered above the answer chips.
    showSummaryTable: 'scope3',
    // Was 'K3C1-0' for both — editing one category meant walking all of
    // Scope 3 (Q81 onwards) again. The picker jumps to one category and the
    // flow returns here when it ends (scope1EditReturn / SECTION_EDIT_FLOWS).
    nextByValue: { confirmed: '6-GİRİŞ', edit: 'K3-TY-edit', add_category: 'K3-TY-edit' },
  },
  {
    id: 'K3-TY-edit',
    number: '107a',
    stage: 5,
    block: '5P',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'section_picker',
    required: true,
    text: {
      tr: 'Hangi Kapsam 3 kategorisine gitmek istiyorsunuz?',
      en: 'Which Scope 3 category do you want to go to?',
    },
    helper: {
      tr: 'Seçtiğiniz kategorinin ilk sorusuna yönlendirileceksiniz. O kategoriyi bitirince Kapsam 3 özetine geri dönersiniz.',
      en: 'You will be taken to the first question of the chosen category. When you finish it you return to the Scope 3 summary.',
    },
    options: [
      { value: 'K3C1-0', label: { tr: 'Kategori 1 — Satın alınan mal ve hizmetler', en: 'Category 1 — Purchased goods and services' } },
      { value: 'K3C2-0', label: { tr: 'Kategori 2 — Sermaye malları', en: 'Category 2 — Capital goods' } },
      { value: 'K3C3-INFO', label: { tr: 'Kategori 3 — Yakıt ve enerjiyle ilgili faaliyetler', en: 'Category 3 — Fuel- and energy-related activities' } },
      { value: 'K3C4-0', label: { tr: 'Kategori 4 — Yukarı akış nakliye ve dağıtım', en: 'Category 4 — Upstream transportation and distribution' } },
      { value: 'K3C5-0', label: { tr: 'Kategori 5 — Faaliyetlerde oluşan atık', en: 'Category 5 — Waste generated in operations' } },
      { value: 'K3C6-0', label: { tr: 'Kategori 6 — İş seyahatleri', en: 'Category 6 — Business travel' } },
      { value: 'K3C7-0', label: { tr: 'Kategori 7 — Çalışan ulaşımı', en: 'Category 7 — Employee commuting' } },
      { value: 'K3C8-0', label: { tr: 'Kategori 8 — Kiralanan varlıklar', en: 'Category 8 — Upstream leased assets' } },
      { value: 'K3C9-0', label: { tr: 'Kategori 9 — Aşağı akış nakliye ve dağıtım', en: 'Category 9 — Downstream transportation and distribution' } },
      { value: 'K3C10-0', label: { tr: 'Kategori 10 — Satılan ürünlerin işlenmesi', en: 'Category 10 — Processing of sold products' } },
      { value: 'K3C11-0', label: { tr: 'Kategori 11 — Satılan ürünlerin kullanımı', en: 'Category 11 — Use of sold products' } },
      { value: 'K3C12-0', label: { tr: 'Kategori 12 — Satılan ürünlerin ömür sonu', en: 'Category 12 — End-of-life treatment of sold products' } },
      { value: 'K3C13-0', label: { tr: 'Kategori 13 — Kiraya verilen varlıklar', en: 'Category 13 — Downstream leased assets' } },
      { value: 'K3C14-0', label: { tr: 'Kategori 14 — Franchise\'lar', en: 'Category 14 — Franchises' } },
      { value: 'K3C15-0', label: { tr: 'Kategori 15 — Yatırımlar', en: 'Category 15 — Investments' } },
    ],
    nextByValue: {
      'K3C1-0': 'K3C1-0',
      'K3C2-0': 'K3C2-0',
      'K3C3-INFO': 'K3C3-INFO',
      'K3C4-0': 'K3C4-0',
      'K3C5-0': 'K3C5-0',
      'K3C6-0': 'K3C6-0',
      'K3C7-0': 'K3C7-0',
      'K3C8-0': 'K3C8-0',
      'K3C9-0': 'K3C9-0',
      'K3C10-0': 'K3C10-0',
      'K3C11-0': 'K3C11-0',
      'K3C12-0': 'K3C12-0',
      'K3C13-0': 'K3C13-0',
      'K3C14-0': 'K3C14-0',
      'K3C15-0': 'K3C15-0',
    },
  },

  // ── STAGE 6 ─ Exclusions, Assumptions, Exceptions ────────────────────────
  // 16 questions · #107–#122 · DOCX v3.0
  {
    id: '6-GİRİŞ',
    number: 108,
    stage: 6,
    block: '6-GİRİŞ',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'info',
    required: false,
    text: {
      tr: 'Aşama 6 Giriş — Son adımlar: veri kalitesi, hariç tutmalar, istisnalar ve ISO uyum kontrolleri.',
      en: 'Stage 6 Introduction — Final steps: data quality, exclusions, exceptions and ISO compliance checks.',
    },
    helper: {
      tr: 'Bu aşamada raporunuz için birkaç beyan alınır: hariç tuttuğunuz kaynaklar, yaptığınız varsayımlar, standart yöntemden sapmalar, %5 önemlilik eşiği, belirsizlik ve baz yıl. Yanıtlarınız ISO 14064-1 raporunuzda yer alır.',
      en: 'In this stage you make a few declarations for your report: excluded sources, assumptions you made, deviations from the standard method, the 5% materiality threshold, uncertainty and the base year. Your answers appear in your ISO 14064-1 report.',
    },
    next: '6A-1',
  },
  // ── Stage 6-A: System-Flagged Exclusions ─────────────────────────────────
  // #108
  {
    id: '6A-1',
    number: 109,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'exclusions.flagged',
    text: {
      tr: 'Envanterinize dahil etmediğiniz (raporlamadığınız) bir tesis, faaliyet veya emisyon kaynağı var mı?',
      en: 'Is there a facility, activity or emission source you have not included (not reported) in your inventory?',
    },
    helper: {
      tr: 'ISO 14064-1 §5.1 uyarınca, önemli GHG kaynakları hariç tutuluyorsa bunların gerekçesiyle birlikte belgelenmesi zorunludur.',
      en: 'Under ISO 14064-1 §5.1, if significant GHG sources are excluded, they must be documented with justification.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — hariç tuttuğum bir kaynak var', en: 'Yes — I excluded a source' } },
      { value: 'none_flagged', label: { tr: 'Hayır — hariç tutma yok', en: 'No — no exclusions' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: { yes: '6A-1a', none_flagged: '6B-OV' },
  },
  {
    // The exclusion questions asked why, how much and until when — never
    // *what* was excluded.
    id: '6A-1a',
    number: '109a',
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    // One row per excluded source, each with its own reason and share: a
    // single free-text line ("Kocaeli Ofis, İzmir deposu") used to get one
    // reason (old Q110) and one share (old Q112) for all of them.
    type: 'compound',
    repeatable: true,
    // The same excluded source twice would be counted twice in the share.
    uniqueItems: true,
    required: true,
    reportField: 'exclusions.excluded_sources',
    text: {
      tr: 'Hangi tesis, faaliyet veya kaynak hariç tutuldu?',
      en: 'Which facility, activity or source was excluded?',
    },
    helper: {
      tr: 'Her hariç tutulan kaynak için adını, temel gerekçesini ve tahmini emisyon payını girin; birden fazlaysa "+ Başka Ekle" ile ekleyin. Bu bilgiler raporunuzun "Hariç tutmalar" bölümünde yer alır.',
      en: 'For each excluded source enter its name, main reason and estimated emission share; add more with "+ Add Another". This appears in the "Exclusions" section of your report.',
    },
    fields: [
      { id: 'source', type: 'text', required: true, maxLength: 200, label: { tr: 'Hariç tutulan tesis / faaliyet / kaynak', en: 'Excluded facility / activity / source' }, placeholder: { tr: 'Örn: Kocaeli Ofis', en: 'e.g. Kocaeli Office' } },
      { id: 'reason', type: 'select', required: true, label: { tr: 'Temel gerekçe', en: 'Main reason' }, options: [
          { value: 'not_controlled', label: { tr: 'Operasyonel kontrol dışında', en: 'Outside operational control' }, isoRef: '§5.1a' },
          { value: 'no_data', label: { tr: 'Veri erişilemez', en: 'Data inaccessible' }, isoRef: '§5.1b' },
          { value: 'materiality', label: { tr: 'Materyalite eşiği altında (<%5)', en: 'Below materiality threshold (<5%)' }, isoRef: '§5.1c' },
          { value: 'legal', label: { tr: 'Yasal veya idari engel', en: 'Legal or regulatory barrier' }, isoRef: '§5.1d' },
          { value: 'technical', label: { tr: 'Teknik sınırlama', en: 'Technical limitation' }, isoRef: '§5.1e' },
          { value: 'other', label: { tr: 'Diğer', en: 'Other' }, isoRef: '§5.1f' },
      ] },
      { id: 'share', type: 'select', required: true, label: { tr: 'Tahmini emisyon payı', en: 'Estimated emission share' }, options: [
          { value: 'lt1', label: { tr: '<%1 — ihmal edilebilir düzeyde', en: '<1% — negligible' } },
          { value: '1_5', label: { tr: '%1–5 — düşük etki', en: '1–5% — low impact' } },
          { value: '5_10', label: { tr: '%5–10 — orta etki', en: '5–10% — medium impact' } },
          { value: '10_20', label: { tr: '%10–20 — yüksek etki', en: '10–20% — high impact' } },
          { value: 'gt20', label: { tr: '>%20 — kritik düzeyde', en: '>20% — critical level' } },
      ] },
    ],
    validate: { requiredMessage: { tr: 'Lütfen en az bir hariç tutulan kaynak girin.', en: 'Please enter at least one excluded source.' } },
    next: '6A-3',
  },
  // #109
  {
    id: '6A-2',
    number: 110,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'exclusions.reason_type',
    text: {
      tr: 'Hariç tutmanın temel gerekçesi nedir?',
      en: 'What is the main reason for the exclusion?',
    },
    helper: {
      tr: 'ISO 14064-1, hariç tutma gerekçelerini şu kategorilerde belgeler: operasyonel kontrol dışı, veri erişilemez, materyalite eşiği altında, yasal engel, teknik sınırlama veya diğer.',
      en: 'ISO 14064-1 documents exclusion reasons in the following categories: outside operational control, data inaccessible, below materiality threshold, legal barrier, technical limitation, or other.',
    },
    options: [
      { value: 'not_controlled', label: { tr: 'Operasyonel kontrol dışında', en: 'Outside operational control' }, isoRef: '§5.1a' },
      { value: 'no_data', label: { tr: 'Veri erişilemez', en: 'Data inaccessible' }, isoRef: '§5.1b' },
      { value: 'materiality', label: { tr: 'Materyalite eşiği altında (<%5)', en: 'Below materiality threshold (<5%)' }, isoRef: '§5.1c' },
      { value: 'legal', label: { tr: 'Yasal veya idari engel', en: 'Legal or regulatory barrier' }, isoRef: '§5.1d' },
      { value: 'technical', label: { tr: 'Teknik sınırlama', en: 'Technical limitation' }, isoRef: '§5.1e' },
      { value: 'other', label: { tr: 'Diğer', en: 'Other' }, isoRef: '§5.1f' },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir gerekçe seçin.', en: 'Please select a reason.' },
    },
    next: '6A-3',
  },
  // #110
  {
    id: '6A-3',
    number: 111,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'multi_line',
    required: true,
    maxLength: 500,
    reportField: 'exclusions.justification',
    text: {
      tr: 'Hariç tutma gerekçenizi açıklayın (işletme gerekçesi).',
      en: 'Describe your exclusion justification (business justification).',
    },
    placeholder: {
      tr: 'Örn: İlgili tesis kiralamalı ve operasyonel kontrolümüz yoktur; bağımsız denetimden geçirilmiş veri temin edilememektedir.',
      en: 'Example: The facility is leased and we have no operational control; independently audited data cannot be obtained.',
    },
    helper: {
      tr: 'ISO 14064-1 §5.1 uyarınca işletme gerekçesi açık, ölçülebilir ve doğrulanabilir olmalıdır.',
      en: 'Under ISO 14064-1 §5.1, the business justification must be clear, measurable, and verifiable.',
    },
    validate: {
      requiredMessage: { tr: 'Lütfen gerekçeyi açıklayın.', en: 'Please describe the justification.' },
      maxLengthMessage: { tr: 'Gerekçe en fazla 500 karakter olabilir.', en: 'Justification must be at most 500 characters.' },
    },
    next: '6A-5',
  },
  // #111
  {
    id: '6A-4',
    number: 112,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'exclusions.emission_band',
    text: {
      tr: 'Hariç tutulan kaynağın tahmini emisyon payı nedir?',
      en: 'What is the estimated emission share of the excluded source?',
    },
    helper: {
      tr: 'ISO 14064-1, hariç tutmaların toplam envanter üzerindeki kümülatif etkisini değerlendirmenizi zorunlu kılar.',
      en: 'ISO 14064-1 requires you to assess the cumulative impact of exclusions on the total inventory.',
    },
    options: [
      { value: 'lt1', label: { tr: '<%1 — ihmal edilebilir düzeyde', en: '<1% — negligible' } },
      { value: '1_5', label: { tr: '%1–5 — düşük etki', en: '1–5% — low impact' } },
      { value: '5_10', label: { tr: '%5–10 — orta etki', en: '5–10% — medium impact' } },
      { value: '10_20', label: { tr: '%10–20 — yüksek etki', en: '10–20% — high impact' } },
      { value: 'gt20', label: { tr: '>%20 — kritik düzeyde', en: '>20% — critical level' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir emisyon bandı seçin.', en: 'Please select an emission band.' },
    },
    next: '6A-5',
  },
  // #112
  {
    id: '6A-5',
    number: 113,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 400,
    reportField: 'exclusions.future_plan',
    text: {
      tr: 'Bu kaynağı gelecekte envanterinize dahil etmeyi planlıyor musunuz? (İsteğe bağlı)',
      en: 'Do you plan to include this source in future inventories? (Optional)',
    },
    placeholder: {
      tr: 'Örn: Gelecek yılın raporuna dahil edilmesi hedeflenmektedir; tedarikçi veri paylaşımı protokolü müzakeresindedir.',
      en: 'Example: Planned for inclusion in the next year\'s report; supplier data sharing protocol is under negotiation.',
    },
    helper: {
      tr: 'Gelecek dahil etme planı, hariç tutmaların geçici niteliğini belgeler ve iyileştirme taahhüdünü gösterir.',
      en: 'A future inclusion plan documents the temporary nature of exclusions and demonstrates an improvement commitment.',
    },
    validate: {
      maxLengthMessage: { tr: 'Plan açıklaması en fazla 400 karakter olabilir.', en: 'Plan description must be at most 400 characters.' },
    },
    next: '6A-6',
  },
  // #113
  {
    id: '6A-6',
    number: 114,
    stage: 6,
    block: '6A',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'exclusions.cumulative_check',
    text: {
      tr: 'Tüm hariç tutmaların kümülatif emisyon payı ISO 14064-1 §5.1 eşiğinin altında mı?',
      en: 'Is the cumulative emission share of all exclusions below the ISO 14064-1 §5.1 threshold?',
    },
    helper: {
      tr: 'ISO 14064-1 §5.1, kümülatif hariç tutma payının toplam Kapsam 1+2 emisyonlarının %5\'ini geçmemesi gerektiğini belirtir. Bu oran aşılırsa ek belgeleme gerekebilir.',
      en: 'ISO 14064-1 §5.1 states that the cumulative exclusion share must not exceed 5% of total Scope 1+2 emissions. Additional documentation may be required if this threshold is exceeded.',
    },
    options: [
      { value: 'ok', label: { tr: 'Evet — kümülatif pay <%5 (eşik altında)', en: 'Yes — cumulative share <5% (below threshold)' } },
      { value: 'go_back', label: { tr: 'Hayır — eşik aşılıyor, gözden geçirmem gerekiyor', en: 'No — threshold exceeded, I need to review' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen eşik durumunu belirtin.', en: 'Please specify the threshold status.' },
    },
    systemMessages: {
      // "Eşik aşılıyor" used to send the user back to Q109 with no word on
      // what to do there.
      go_back: {
        tr: 'Eşik aşılıyorsa iki yol var: (1) hariç tuttuğunuz kaynağın verisini envantere ekleyin — ilgili bölüme 7. aşamadaki "Hayır — bir bölüme dönüp düzeltmek istiyorum" seçeneğiyle veya "Önceki soru" ile dönebilirsiniz; (2) hariç tutma listesini ve paylarını gözden geçirin. Şimdi hariç tutma sorularına dönüyoruz.',
        en: 'If the threshold is exceeded there are two ways forward: (1) add the excluded source\'s data to the inventory — go back to that section via "No — I want to go back and fix a section" in stage 7 or "Previous question"; (2) review the exclusion list and shares. Taking you back to the exclusion questions now.',
      },
    },
    nextByValue: { ok: '6B-OV', go_back: '6A-1' },
  },

  // ── Stage 6-B: Assumptions Overview ──────────────────────────────────────
  // #114
  {
    id: '6B-OV',
    number: 115,
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'single_select',
    required: true,
    reportField: 'assumptions.overview_decision',
    text: {
      tr: 'Envanterinizde yaptığınız varsayımları (kabulleri) rapora eklemek ister misiniz?',
      en: 'Would you like to add the assumptions you made in your inventory to the report?',
    },
    helper: {
      tr: 'ISO 14064-1 §7.3, önemli varsayımların raporlanmasını ister. Örnek: eksik bir ayın tüketimini tahminle tamamlamak, tedarikçi değeri yerine ulusal ortalama faktör kullanmak, bir tesisi sınır dışında bırakmak. "Evet" derseniz bunları üç kısa soruda girersiniz.',
      en: 'ISO 14064-1 §7.3 asks for significant assumptions to be reported. Examples: estimating a missing month\'s consumption, using a national average factor instead of a supplier value, leaving a site outside the boundary. If you choose "Yes" you enter them in three short questions.',
    },
    options: [
      { value: 'approve_all', label: { tr: 'Hayır — eklenecek varsayım yok', en: 'No — no assumptions to add' } },
      { value: 'review_detail', label: { tr: 'Evet — varsayımlarımı gireceğim', en: 'Yes — I will enter my assumptions' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: { approve_all: '6C-1', review_detail: '6B-2' },
    next: '6C-1', // safe fallback for skip-loop (conditionalShow hidden path)
  },

  // ── Stage 6-C: Exceptions ─────────────────────────────────────────────────
  // #115
  {
    id: '6C-1',
    number: 116,
    stage: 6,
    block: '6C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'single_select',
    required: true,
    reportField: 'exceptions.type',
    text: {
      tr: 'Envanter kapsamınızda standart metodolojiden sapma (istisna) uyguladığınız bir alan var mı?',
      en: 'Are there any areas in your inventory scope where you applied a deviation (exception) from the standard methodology?',
    },
    helper: {
      tr: 'İstisna; belirlenen sınır, metodoloji veya emisyon faktörünün yerine farklı bir yaklaşım kullanılmasıdır. ISO 14064-1 §5.2, istisnalar için gerekçe ve materyal eşiği değerlendirmesini zorunlu kılar.',
      en: 'An exception is the use of a different approach instead of the established boundary, methodology, or emission factor. ISO 14064-1 §5.2 requires justification and materiality threshold assessment for exceptions.',
    },
    options: [
      { value: 'none', label: { tr: 'Hayır — standart metodoloji kullanıldı', en: 'No — standard methodology applied' } },
      { value: 'ef_deviation', label: { tr: 'Evet — farklı emisyon faktörü kullanıldı', en: 'Yes — different emission factor used' } },
      { value: 'boundary_deviation', label: { tr: 'Evet — sınır kararında sapma var', en: 'Yes — deviation in boundary decision' } },
      { value: 'methodology_deviation', label: { tr: 'Evet — metodolojik sapma var', en: 'Yes — methodological deviation' } },
      { value: 'multiple', label: { tr: 'Evet — birden fazla istisna var', en: 'Yes — multiple exceptions exist' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: { none: '6D-1', ef_deviation: '6C-2', boundary_deviation: '6C-2', methodology_deviation: '6C-2', multiple: '6C-2' },
  },
  // #116
  {
    id: '6C-2',
    number: 117,
    stage: 6,
    block: '6C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'compound',
    // repeatable — 6C-1 offers "birden fazla istisna var".
    repeatable: true,
    // The same exception twice is one exception listed twice in the report.
    uniqueItems: true,
    required: true,
    reportField: 'exceptions.detail',
    text: {
      tr: 'İstisnanın ayrıntılarını ve materyalite değerlendirmesini girin.',
      en: 'Enter the details of the exception and the materiality assessment.',
    },
    helper: {
      tr: 'ISO 14064-1 §5.2, her istisna için: (a) gerekçe, (b) kullanılan alternatif yaklaşım ve (c) sonuçlara etkisinin değerlendirilmesini zorunlu kılar.',
      en: 'ISO 14064-1 §5.2 requires for each exception: (a) justification, (b) alternative approach used, and (c) assessment of impact on results.',
    },
    fields: [
      {
        id: 'exception_description',
        type: 'text',
        subtype: 'multi_line',
        required: true,
        maxLength: 400,
        label: { tr: 'İstisnanın açıklaması', en: 'Exception description' },
        placeholder: { tr: 'Hangi kaynakta, hangi metodoloji yerine hangisi kullanıldı?', en: 'Which source, which methodology was replaced by which alternative?' },
      },
      {
        id: 'materiality_pct',
        type: 'text',
        subtype: 'numeric',
        format: 'percent',
        required: true,
        maxLength: 5,
        label: { tr: 'Toplam emisyonlara tahmini etki (%)', en: 'Estimated impact on total emissions (%)' },
        placeholder: { tr: 'Örn: 2,5', en: 'Example: 2.5' },
      },
      {
        id: 'justification',
        type: 'text',
        subtype: 'multi_line',
        required: true,
        maxLength: 400,
        label: { tr: 'Gerekçe / işletme gerekçesi', en: 'Justification / business justification' },
        placeholder: { tr: 'Neden standart metodoloji yerine bu yaklaşım benimsendi?', en: 'Why was this approach adopted instead of the standard methodology?' },
      },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: '6C-3',
  },
  // #117
  {
    id: '6C-3',
    number: 118,
    stage: 6,
    block: '6C',
    isoRef: 'ISO 14064-1 §5.2',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 400,
    reportField: 'exceptions.improvement_commitment',
    text: {
      tr: 'Bu istisna için gelecek dönemde iyileştirme taahhüdünüz var mı? (İsteğe bağlı)',
      en: 'Do you have an improvement commitment for this exception in the future period? (Optional)',
    },
    placeholder: {
      tr: 'Örn: Gelecek dönemde tedarikçiden birincil veri toplanacak; istisna kaldırılacak.',
      en: 'Example: Primary data will be collected from the supplier in the next period; the exception will be removed.',
    },
    helper: {
      tr: 'İyileştirme taahhüdü, raporunuzu doğrulayacak üçüncü taraf denetçilere olumlu bir sinyal verir.',
      en: 'An improvement commitment sends a positive signal to third-party auditors who will verify your report.',
    },
    validate: {
      maxLengthMessage: { tr: 'Taahhüt açıklaması en fazla 400 karakter olabilir.', en: 'Commitment description must be at most 400 characters.' },
    },
    next: '6D-1',
  },

  // ── Stage 6-D: 5% Materiality Final Check ────────────────────────────────
  // #118
  {
    id: '6D-1',
    number: 119,
    stage: 6,
    block: '6D',
    isoRef: 'ISO 14064-1 §5.1',
    type: 'single_select',
    required: true,
    reportField: 'materiality.final_check',
    text: {
      tr: 'Tüm hariç tutmalar ve istisnalar dahil edildiğinde, toplam belirsizlik ve veri boşluğu envanterinizin %5\'inin altında mı kalıyor?',
      en: 'Including all exclusions and exceptions, does the total uncertainty and data gap remain below 5% of your inventory?',
    },
    helper: {
      tr: 'ISO 14064-1, kümülatif materyal eşiğini %5 olarak belirler. Bu eşiğin aşılması durumunda ek veri toplama veya metodoloji revizyonu önerilir.',
      en: 'ISO 14064-1 sets the cumulative materiality threshold at 5%. If this threshold is exceeded, additional data collection or methodology revision is recommended.',
    },
    options: [
      { value: 'ok', label: { tr: 'Evet — kümülatif belirsizlik <%5 (eşik altında)', en: 'Yes — cumulative uncertainty <5% (below threshold)' } },
      { value: 'go_back', label: { tr: 'Hayır — gözden geçirmem ve düzeltmem gerekiyor', en: 'No — I need to review and correct' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen eşik durumunu onaylayın.', en: 'Please confirm the threshold status.' },
    },
    systemMessages: {
      // "Eşik aşılıyor" used to send the user back to Q109 with no word on
      // what to do there.
      go_back: {
        tr: 'Eşik aşılıyorsa iki yol var: (1) hariç tuttuğunuz kaynağın verisini envantere ekleyin — ilgili bölüme 7. aşamadaki "Hayır — bir bölüme dönüp düzeltmek istiyorum" seçeneğiyle veya "Önceki soru" ile dönebilirsiniz; (2) hariç tutma listesini ve paylarını gözden geçirin. Şimdi hariç tutma sorularına dönüyoruz.',
        en: 'If the threshold is exceeded there are two ways forward: (1) add the excluded source\'s data to the inventory — go back to that section via "No — I want to go back and fix a section" in stage 7 or "Previous question"; (2) review the exclusion list and shares. Taking you back to the exclusion questions now.',
      },
    },
    nextByValue: { ok: '6E-1', go_back: '6A-1' },
  },

  // ── Stage 6-E: Uncertainty Analysis ──────────────────────────────────────
  // #119
  {
    id: '6E-1',
    number: 120,
    stage: 6,
    block: '6E',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 600,
    reportField: 'uncertainty.improvement_plan',
    text: {
      tr: 'Veri kalitesi ve belirsizliği azaltmak için planlanan iyileştirmeleriniz var mı? (İsteğe bağlı)',
      en: 'Are there any planned improvements to reduce data quality and uncertainty? (Optional)',
    },
    placeholder: {
      tr: 'Örn: Kapsam 3 Kategori 1 için tedarikçi anket sistemi gelecek yıl devreye alınacak; doğal gaz sayaçları akıllı sisteme geçirilecek.',
      en: 'Example: Supplier survey system for Scope 3 Cat.1 will go live next year; natural gas meters will be upgraded to smart system.',
    },
    helper: {
      tr: 'ISO 14064-1 §7.3, belirsizlik değerlendirmesi ve sürekli iyileştirme taahhüdünü raporlamanızı teşvik eder.',
      en: 'ISO 14064-1 §7.3 encourages you to report uncertainty assessment and continuous improvement commitments.',
    },
    validate: {
      maxLengthMessage: { tr: 'İyileştirme planı en fazla 600 karakter olabilir.', en: 'Improvement plan must be at most 600 characters.' },
    },
    next: '6F-1',
  },

  // ── Stage 6-F: Base Year & Structural Changes ─────────────────────────────
  // #120
  {
    id: '6F-1',
    number: 121,
    stage: 6,
    block: '6F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'multi_select',
    required: true,
    reportField: 'base_year.structural_changes',
    text: {
      tr: 'Raporlama döneminde organizasyon yapınızda önemli değişiklikler oldu mu?',
      en: 'Were there any significant changes in your organizational structure during the reporting period?',
    },
    helper: {
      tr: 'ISO 14064-1 §5.4, baz yıl yeniden hesaplamasını tetikleyen yapısal değişiklikleri tanımlar: birleşme/satın alma, tesis açma/kapama, dış kaynak kullanımı değişikliği, kontrol metodolojisi değişikliği.',
      en: 'ISO 14064-1 §5.4 identifies structural changes that trigger base year recalculation: mergers/acquisitions, facility opening/closing, outsourcing changes, control methodology changes.',
    },
    options: [
      { value: 'none', exclusive: true, label: { tr: 'Hayır — önemli değişiklik yok', en: 'No — no significant changes' } },
      { value: 'merger', label: { tr: 'Birleşme veya satın alma', en: 'Merger or acquisition' } },
      { value: 'divestiture', label: { tr: 'Satış veya elden çıkarma (divest)', en: 'Sale or divestiture' } },
      { value: 'facility_open', label: { tr: 'Yeni tesis açıldı', en: 'New facility opened' } },
      { value: 'facility_close', label: { tr: 'Tesis kapatıldı', en: 'Facility closed' } },
      { value: 'outsource_change', label: { tr: 'Dış kaynak kullanımı değişti', en: 'Outsourcing changed' } },
      { value: 'control_method', label: { tr: 'Kontrol metodolojisi değişti', en: 'Control methodology changed' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen en az bir seçenek belirtin.', en: 'Please specify at least one option.' },
    },
    nextByValue: { none: '7-GİRİŞ' },
    next: '6F-2',
  },
  // #121
  {
    id: '6F-2',
    number: 122,
    stage: 6,
    block: '6F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'base_year.materiality_test',
    text: {
      tr: 'Yapısal değişikliklerin toplam emisyonlar üzerindeki etkisi %5\'i aşıyor mu?',
      en: 'Does the impact of structural changes on total emissions exceed 5%?',
    },
    helper: {
      tr: 'ISO 14064-1 §5.4, yapısal değişikliğin emisyon etkisi %5\'i geçiyorsa baz yıl yeniden hesaplanmalıdır. %5\'in altındaysa yeniden hesaplama isteğe bağlıdır.',
      en: 'ISO 14064-1 §5.4 requires base year recalculation if the emission impact of the structural change exceeds 5%. If below 5%, recalculation is optional.',
    },
    options: [
      { value: 'yes', label: { tr: 'Evet — etki >%5, baz yıl yeniden hesaplanmalı', en: 'Yes — impact >5%, base year must be recalculated' } },
      { value: 'no', label: { tr: 'Hayır — etki <%5, yeniden hesaplama gerekmiyor', en: 'No — impact <5%, no recalculation required' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    nextByValue: { yes: '6F-3', no: '7-GİRİŞ' },
  },
  // #122
  {
    id: '6F-3',
    number: 123,
    stage: 6,
    block: '6F',
    isoRef: 'ISO 14064-1 §5.4',
    type: 'single_select',
    required: true,
    reportField: 'base_year.recalculation_decision',
    text: {
      tr: 'Baz yıl yeniden hesaplama kararınız nedir?',
      en: 'What is your base year recalculation decision?',
    },
    helper: {
      tr: 'Baz yıl yeniden hesaplaması, raporunuzun yıllık karşılaştırılabilirliğini sağlar. Seçtiğiniz karar raporunuzda belirtilir; sistem baz yıl rakamlarını kendiliğinden değiştirmez.',
      en: 'Base year recalculation keeps your report comparable year to year. The decision you choose is stated in your report; the system does not change base year figures by itself.',
    },
    options: [
      { value: 'recalculate_full', label: { tr: 'Tam yeniden hesaplama — tüm yıllar revize edilecek (karar raporda belirtilir)', en: 'Full recalculation — all years to be revised (decision stated in the report)' } },
      { value: 'recalculate_partial', label: { tr: 'Kısmi yeniden hesaplama — yalnızca etkilenen yıllar', en: 'Partial recalculation — affected years only' } },
      { value: 'defer', label: { tr: 'Ertele — sonraki raporlama döneminde ele alınacak', en: 'Defer — to be addressed in the next reporting period' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir karar belirtin.', en: 'Please specify a decision.' },
    },
    next: '7-GİRİŞ',
  },

  // ── STAGE 7 ─ Report Generation & Sign-Off ────────────────────────────────
  // 5 questions · #123–#127 · DOCX v3.0
  // #123
  {
    id: '7-GİRİŞ',
    number: 124,
    stage: 7,
    block: '7-GİRİŞ',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'info',
    required: false,
    text: {
      tr: 'Aşama 7 Giriş — Rapor Oluşturma ve İmzalama',
      en: 'Stage 7 Introduction — Report Generation and Sign-Off',
    },
    helper: {
      tr: 'Tebrikler, veri girişi tamamlandı! Bu son aşamada önce yanıtlarınızın eksiksiz olduğunu onaylayacak, ardından raporu imzalayacaksınız. Sonunda raporunuzu indirebilir ve görüntüleyebilirsiniz.',
      en: 'Congratulations, data entry is complete! In this final stage you first confirm that your answers are complete, then sign the report. At the end you can download and view your report.',
    },
    next: '7C-1',
  },
  // #124
  {
    id: '7C-1',
    number: 125,
    stage: 7,
    block: '7C',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'single_select',
    required: true,
    reportField: 'report.field_check',
    text: {
      tr: 'İmzalamadan önce: girdiğiniz bilgilerin eksiksiz olduğundan emin misiniz?',
      en: 'Before signing: are you sure the information you entered is complete?',
    },
    helper: {
      tr: 'Bir cevabı düzeltmek isterseniz "Önceki soru" ile geri dönebilir veya bölüm özetlerindeki "Düzenle" butonunu kullanabilirsiniz. Her şey tamamsa imzalama adımına geçin.',
      en: 'To correct an answer, go back with "Previous question" or use the "Edit" button in the section summaries. If everything is complete, proceed to signing.',
    },
    options: [
      { value: 'all_complete', label: { tr: 'Evet — tüm alanlar tamamlandı, imzalamaya geç', en: 'Yes — all fields complete, proceed to signing' } },
      { value: 'fix_missing', label: { tr: 'Hayır — bir bölüme dönüp düzeltmek istiyorum', en: 'No — I want to go back and fix a section' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    // Was fix_missing: '7-GİRİŞ' — the intro, which leads straight back here:
    // a loop with no way to reach the section to fix.
    nextByValue: { all_complete: '7C-2', fix_missing: '7C-edit' },
  },
  {
    id: '7C-edit',
    number: '125a',
    stage: 7,
    block: '7C',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'section_picker',
    required: true,
    text: {
      tr: 'Hangi aşamayı düzeltmek istiyorsunuz?',
      en: 'Which stage do you want to fix?',
    },
    helper: {
      tr: 'Seçtiğiniz aşamanın ilk sorusuna yönlendirileceksiniz. Önceki yanıtlarınız korunur; o aşamayı bitirince imzalama adımına geri dönersiniz.',
      en: 'You will be taken to the first question of the chosen stage. Your earlier answers are kept; when you finish that stage you return to the signing step.',
    },
    options: [
      { value: '2A-0', label: { tr: 'Aşama 2 — Organizasyon Sınırı', en: 'Stage 2 — Organizational Boundary' } },
      { value: '3A-0', label: { tr: 'Aşama 3 — Kapsam 1 (doğrudan emisyonlar)', en: 'Stage 3 — Scope 1 (direct emissions)' } },
      { value: '4A-0', label: { tr: 'Aşama 4 — Kapsam 2 (satın alınan enerji)', en: 'Stage 4 — Scope 2 (purchased energy)' } },
      { value: 'K3C1-0', label: { tr: 'Aşama 5 — Kapsam 3', en: 'Stage 5 — Scope 3' } },
      { value: '6A-1', label: { tr: 'Aşama 6 — Hariç Tutmalar ve Kabuller', en: 'Stage 6 — Exclusions and Assumptions' } },
    ],
    nextByValue: { '2A-0': '2A-0', '3A-0': '3A-0', '4A-0': '4A-0', 'K3C1-0': 'K3C1-0', '6A-1': '6A-1' },
  },
  // #125
  {
    id: '7C-2',
    number: 126,
    stage: 7,
    block: '7C',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'compound',
    required: true,
    reportField: 'report.sign_off',
    text: {
      tr: 'Rapor İmzalama — Yetkili imzanızı ve beyanınızı girin.',
      en: 'Report Sign-Off — Enter your authorized signature and declaration.',
    },
    helper: {
      tr: 'ISO 14064-1 §7.5, GHG envanter raporunun yetkili bir temsilci tarafından imzalanmasını zorunlu kılar. İmzalayan kişinin adı, unvanı ve tarih raporunuzda yer alacaktır.',
      en: 'ISO 14064-1 §7.5 requires the GHG inventory report to be signed by an authorized representative. The name, title, and date of the signatory will appear in your report.',
    },
    fields: [
      {
        id: 'signatory_name',
        type: 'text',
        subtype: 'single_line',
        required: true,
        maxLength: 100,
        format: 'name',
        label: { tr: 'Yetkili adı soyadı', en: 'Authorized name and surname' },
        placeholder: { tr: 'Örn: Ahmet Yılmaz', en: 'Example: John Smith' },
      },
      {
        id: 'signatory_title',
        type: 'text',
        subtype: 'single_line',
        required: true,
        maxLength: 100,
        label: { tr: 'Unvan / pozisyon', en: 'Title / position' },
        placeholder: { tr: 'Örn: Sürdürülebilirlik Müdürü', en: 'Example: Sustainability Manager' },
      },
      {
        id: 'declaration_accepted',
        type: 'single_select',
        required: true,
        label: { tr: 'Beyan onayı', en: 'Declaration acceptance' },
        options: [
          { value: 'accepted', label: { tr: 'Yukarıdaki bilgilerin doğru ve eksiksiz olduğunu beyan ederim', en: 'I declare that the above information is accurate and complete' } },
        ],
      },
    ],
    validate: { requiredMessage: { tr: 'Lütfen tüm zorunlu alanları doldurun.', en: 'Please fill in all required fields.' } },
    next: '7A-INFO',
  },
  // #126
  {
    id: '7A-INFO',
    number: 127,
    stage: 7,
    block: '7A',
    isoRef: 'ISO 14064-1 §7.5',
    type: 'info',
    required: false,
    text: {
      tr: 'Raporunuz Hazırlandı',
      en: 'Your Report is Ready',
    },
    helper: {
      tr: 'ISO 14064-1 uyumlu GHG envanter raporunuz oluşturuldu. Son adımdan sonra raporu indirme ve görüntüleme seçenekleri gösterilir; raporlarınıza "Raporlama" bölümünden de ulaşabilirsiniz.',
      en: 'Your ISO 14064-1 compliant GHG inventory report has been generated. After the last step you will see options to download and view it; your reports are also available under "Reporting".',
    },
    next: '7B-INFO',
  },
  // #127
  {
    id: '7B-INFO',
    number: 128,
    stage: 7,
    block: '7B',
    isoRef: 'ISO 14064-1 §7.5',
    // single_select so user can choose to review assumptions or finish
    type: 'single_select',
    required: true,
    text: {
      tr: 'GHG Envanteri Tamamlandı',
      en: 'GHG Inventory Complete',
    },
    helper: {
      tr: 'Tüm aşamalar tamamlandı. Envanteriniz ISO 14064-1 yapısına göre hazırlandı; bekleyen danışman onayları varsa "Onay Bekleyenler" sayfasında karara bağlanmalıdır. Girdiğiniz varsayımları görmek veya değiştirmek isterseniz "Kabulleri Gözden Geçir"i seçin.',
      en: 'All stages are complete. Your inventory has been prepared following the ISO 14064-1 structure; any pending advisor approvals still need a decision on the "Review" page. To see or change the assumptions you entered, choose "Review Assumptions".',
    },
    options: [
      { value: 'view_assumptions', label: { tr: 'Kabulleri Gözden Geçir', en: 'Review Assumptions' } },
      { value: 'done', label: { tr: 'Tamamlandı — kapat', en: 'Done — close' } },
    ],
    validate: { requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' } },
    nextByValue: { view_assumptions: '6B-2' },
  },

  // ── STAGE 6B-DETAILED ─ Assumptions Detail Review ────────────────────────
  // 6 questions · #128–#133 · DOCX v3.0
  // #128
  {
    id: '6B-0',
    number: 129,
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'info',
    required: false,
    text: {
      tr: 'Kabuller Detay — Metodolojik Kabuller İncelemesi',
      en: 'Assumptions Detail — Methodological Assumptions Review',
    },
    helper: {
      tr: 'Varsayımlarınızı üç tipte girersiniz: (A) Etki yönü, (B) Metodoloji kabulü, (C) Sınır kararı.',
      en: 'You enter your assumptions in three types: (A) Impact direction, (B) Methodology assumption, (C) Boundary decision.',
    },
    next: '6B-1',
  },
  // #129
  {
    id: '6B-1',
    number: 130,
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'single_select',
    required: true,
    reportField: 'assumptions.review_mode',
    text: {
      tr: 'Sistem kabullerini nasıl incelemek istersiniz?',
      en: 'How would you like to review the system assumptions?',
    },
    helper: {
      tr: '"Tümünü Onayla" seçeneği tüm sistem kabullerini olduğu gibi kabul eder. "Her Birini İncele" seçeneği her kabul tipini tek tek gözden geçirmenizi sağlar.',
      en: '"Approve All" accepts all system assumptions as-is. "Review Each" allows you to review each assumption type individually.',
    },
    options: [
      { value: 'approve_all', label: { tr: 'Tümünü Onayla — sistem kabullerini kabul ediyorum', en: 'Approve All — I accept all system assumptions' } },
      { value: 'review_each', label: { tr: 'Her Birini İncele — tip bazında gözden geçireyim', en: 'Review Each — let me review by type' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen bir seçenek belirtin.', en: 'Please select an option.' },
    },
    next: '6B-2',
  },
  // #130
  {
    id: '6B-2',
    number: '115a',
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'single_select',
    required: true,
    reportField: 'assumptions.type_a_direction',
    text: {
      tr: 'Tip A — Etki Yönü: Kullanılan emisyon faktörleri gerçek emisyonlarınızı nasıl etkiliyor?',
      en: 'Type A — Impact Direction: How do the emission factors used affect your actual emissions?',
    },
    helper: {
      tr: 'Tip A kabulü, seçilen emisyon faktörünün gerçek değere göre konumunu değerlendirir. "Fazla tahmin" durumunda rapor edilen emisyon gerçekten yüksektir; "Az tahmin" durumunda düşüktür.',
      en: 'Type A assumption assesses the position of the selected emission factor relative to the actual value. In "overestimate" cases, reported emissions are higher than actual; in "underestimate" cases, lower.',
    },
    options: [
      { value: 'overestimate', label: { tr: 'Fazla tahmin — gerçekten yüksek raporlanıyor olabilir', en: 'Overestimate — may be reported higher than actual' } },
      { value: 'underestimate', label: { tr: 'Az tahmin — gerçekten düşük raporlanıyor olabilir', en: 'Underestimate — may be reported lower than actual' } },
      { value: 'uncertain', label: { tr: 'Belirsiz — yön belirlenemiyor', en: 'Uncertain — direction cannot be determined' } },
      { value: 'neutral', label: { tr: 'Nötr — önemli bir etki beklenmez', en: 'Neutral — no significant impact expected' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen etki yönünü belirtin.', en: 'Please specify the impact direction.' },
    },
    next: '6B-3',
  },
  // #131
  {
    id: '6B-3',
    number: '115b',
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 400,
    reportField: 'assumptions.type_b_methodology',
    text: {
      tr: 'Tip B — Metodoloji Kabulü: Hesaplamada kullanılan metodolojik yaklaşımı onaylayın veya açıklayın. (İsteğe bağlı)',
      en: 'Type B — Methodology Assumption: Confirm or describe the methodological approach used in the calculation. (Optional)',
    },
    placeholder: {
      tr: 'Örn: Doğal gaz için IPCC AR5 GWP değerleri kullanıldı; yerelden ulusal EF\'e geçiş yapıldı.',
      en: 'Example: IPCC AR5 GWP values used for natural gas; transitioned from local to national EF.',
    },
    helper: {
      tr: 'Metodoloji kabulü, hesaplamanın temelindeki yaklaşımı (GWP seti, EF kaynağı, hesaplama yöntemi vb.) belgeler.',
      en: 'The methodology assumption documents the underlying approach (GWP set, EF source, calculation method, etc.) of the calculation.',
    },
    validate: {
      maxLengthMessage: { tr: 'Metodoloji açıklaması en fazla 400 karakter olabilir.', en: 'Methodology description must be at most 400 characters.' },
    },
    next: '6B-4',
  },
  // #132
  {
    id: '6B-4',
    number: '115c',
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'text',
    subtype: 'multi_line',
    required: false,
    maxLength: 400,
    reportField: 'assumptions.type_c_boundary',
    text: {
      tr: 'Tip C — Sınır Kararı: Envanter sınırında alınan kararları onaylayın veya açıklayın. (İsteğe bağlı)',
      en: 'Type C — Boundary Decision: Confirm or describe the decisions made regarding inventory boundary. (Optional)',
    },
    placeholder: {
      tr: 'Örn: Kiralık araç filosu operasyonel kontrol kapsamına alındı; yurt dışı satış ofisi kapsam dışı bırakıldı.',
      en: 'Example: Leased vehicle fleet included under operational control; overseas sales office excluded from scope.',
    },
    helper: {
      tr: 'Sınır kararı kabulü, hangi varlıkların envanterinize dahil edildiğini veya dışlandığını ve bunların gerekçelerini belgeler.',
      en: 'The boundary decision assumption documents which entities are included in or excluded from your inventory and their justifications.',
    },
    validate: {
      maxLengthMessage: { tr: 'Sınır kararı açıklaması en fazla 400 karakter olabilir.', en: 'Boundary decision description must be at most 400 characters.' },
    },
    next: '6B-5',
  },
  // #133
  {
    id: '6B-5',
    number: '115d',
    stage: 6,
    block: '6B',
    isoRef: 'ISO 14064-1 §7.3',
    type: 'single_select',
    required: true,
    reportField: 'assumptions.final_confirmation',
    text: {
      tr: 'Tüm kabuller gözden geçirildi. Metodolojik kabulleri onaylıyor musunuz?',
      en: 'All assumptions have been reviewed. Do you confirm the methodological assumptions?',
    },
    helper: {
      tr: 'Kabuller onaylandıktan sonra ISO 14064-1 uyumlu raporunuza dahil edilecektir. Düzenleme isterseniz kabul listesine geri dönebilirsiniz.',
      en: 'After confirmation, the assumptions will be included in your ISO 14064-1 compliant report. If you wish to edit, you can return to the assumption list.',
    },
    options: [
      { value: 'confirmed', label: { tr: 'Evet — kabulleri onaylıyorum', en: 'Yes — I confirm the assumptions' } },
      { value: 'edit', label: { tr: 'Hayır — düzenlemek istiyorum', en: 'No — I want to edit' } },
    ],
    validate: {
      requiredMessage: { tr: 'Lütfen kabullerinizi onaylayın.', en: 'Please confirm your assumptions.' },
    },
    // Was { confirmed: null } — null terminates the ENTIRE questionnaire
    // (advanceToQuestion(null) marks the report complete), so a user who
    // chose "Review Each" (the more careful, ISO-rigorous option at 6B-OV)
    // had their report finalized here, skipping 6C (Exceptions), 6D (5%
    // materiality), 6E (uncertainty), 6F (base year) and all of Stage 7
    // (sign-off/report generation) — while "Approve All" correctly continued
    // to 6C-1. The careful path was punished; the fast path worked.
    nextByValue: { confirmed: '6C-1', edit: '6B-2' },
  },
];

/** Total number of question objects in the inventory flow.
 *  NOT a good progress denominator on its own — it counts `type: 'info'`
 *  screens and conditional branches most users never see. The survey UI
 *  derives a per-user denominator instead (getApplicableQuestions). */
export const TOTAL_QUESTIONS = CARBONIQ_QUESTIONS.length;

/** Highest `number:` in the bank. Distinct from TOTAL_QUESTIONS because the
 *  info screens carry no number — numbering runs 1..134 across 138 objects.
 *  Use this, never TOTAL_QUESTIONS, as the denominator whenever a question's
 *  own `number` is shown to the user ("Q 36 / 134"). */
export const MAX_QUESTION_NUMBER = CARBONIQ_QUESTIONS.reduce(
  (max, q) => (typeof q.number === 'number' && q.number > max ? q.number : max),
  0,
);

// The company's headquarters country (from its registration), so questions
// whose format is Turkey-specific can adapt. Set by the questionnaire screen
// once it knows the company; null = unknown, treated as Turkey.
let companyCountry = null;
const TURKEY_CODES = ['TR', 'TUR', 'TURKEY', 'TÜRKIYE', 'TÜRKİYE', 'TURKIYE'];

export function setQuestionnaireCompanyCountry(code) {
  const c = String(code || '').trim().toUpperCase();
  companyCountry = c || null;
}

function isForeignCompany() {
  return !!companyCountry && !TURKEY_CODES.includes(companyCountry);
}

// A2 for a company based outside Turkey: VKN/TCKN don't exist there, so take
// the company's own tax / VAT registration number (GB123456789, 12-3456789…).
// Mirrors StepA2Serializer on the backend.
function foreignTaxIdQuestion(base) {
  return {
    ...base,
    subtype: 'single_line',
    numericOnly: false,
    allowedLengths: undefined,
    maxLength: 30,
    pattern: /^[A-Za-z0-9][A-Za-z0-9 ./-]{3,29}$/,
    placeholder: { tr: 'Örn: GB123456789', en: 'e.g. GB123456789' },
    helper: {
      tr: 'Şirketinizin kayıtlı olduğu ülkedeki vergi veya KDV (VAT) kayıt numarası. Sistem içi kimlik doğrulama için kullanılır, üçüncü taraflarla paylaşılmaz.',
      en: "Your company's tax or VAT registration number in the country where it is registered. It is used for internal identity verification and is not shared with third parties.",
    },
    validate: {
      ...base.validate,
      formatMessage: {
        tr: 'Vergi / KDV numaranızı girin (harf ve rakam, 4-30 karakter).',
        en: 'Enter your tax / VAT number (letters and digits, 4-30 characters).',
      },
    },
  };
}

// A type answered with "N different groups" at its count question (3A-2,
// 3B-3, 3D-2) is asked the questions after it once per group: the loop item
// "EQ-3B-01" becomes "EQ-3B-01", "EQ-3B-01#2", "EQ-3B-01#3". The first group
// keeps the plain key, so answers saved before groups existed still match.
export const LOOP_GROUP_SPLIT = {
  '3A-1': { countStep: '3A-2', questions: ['3A-3', '3A-4'] },
  '3B-1': { countStep: '3B-3', questions: ['3B-4', '3B-5', '3B-6', '3B-7'] },
  '3D-0': { countStep: '3D-2', questions: ['3D-4'] },
};

// "EQ-3B-01#2" → "EQ-3B-01": the type a group key belongs to.
export function baseLoopItem(key) {
  return String(key ?? '').split('#')[0];
}

// The group number of a loop item key (1 for a plain key).
export function loopItemGroup(key) {
  const n = parseInt(String(key ?? '').split('#')[1], 10);
  return Number.isFinite(n) && n > 1 ? n : 1;
}

// Expands a type list into its groups for the questions that are split.
export function groupedLoopItems(questionId, items, answers) {
  const split = Object.values(LOOP_GROUP_SPLIT).find(c => c.questions.includes(questionId));
  if (!split) return items;
  const counts = readAnswerValue(answers || {}, split.countStep);
  const out = [];
  for (const item of items) {
    out.push(item);
    const row = counts && typeof counts === 'object' ? counts[item] : null;
    const units = parseInt(String(row?.unit_count ?? '').replace(/\D/g, ''), 10);
    let groups = parseInt(String(row?.group_count ?? '').replace(/\D/g, ''), 10);
    if (!Number.isFinite(groups) || groups < 2) continue;
    if (Number.isFinite(units) && units > 0) groups = Math.min(groups, units);
    groups = Math.min(groups, 20);
    for (let g = 2; g <= groups; g += 1) out.push(`${item}#${g}`);
  }
  return out;
}

// 3A-1's defaultFuels (catalog names) → 3A-4 option values.
const DEFAULT_FUEL_VALUE = {
  'Doğalgaz': 'natural_gas', 'Fuel oil': 'fuel_oil', 'Motorin': 'diesel', 'LPG': 'lpg',
  'Kömür': 'coal', 'Biyokütle / Odun pellet': 'biomass', 'Diğer fosil yakıt': 'other_fossil',
};

// The fuels the equipment catalog lists for this loop item of 3A-4 (a diesel
// generator → diesel), so they can be offered first; [] elsewhere. The helper
// text promised these suggestions, but natural gas always came first.
export function suggestedOptionValues(question, loopItem) {
  if (question?.id !== '3A-4' || !loopItem) return [];
  const equipment = getQuestionById('3A-1')?.options?.find(o => o.value === baseLoopItem(loopItem));
  return (equipment?.defaultFuels || []).map(n => DEFAULT_FUEL_VALUE[n]).filter(Boolean);
}

// The options a picker offers. An option marked `retired` is no longer
// offered, but it stays a valid answer: an inventory that already chose it
// still shows it selected (and can keep or remove it), its label still
// resolves, and the server still accepts it.
export function selectableOptions(options, selected) {
  const chosen = new Set(Array.isArray(selected) ? selected : (selected == null ? [] : [selected]));
  return (options || []).filter(o => !o.retired || chosen.has(o.value));
}

export function getQuestionById(id) {
  const question = CARBONIQ_QUESTIONS.find((q) => q.id === id);
  if (id === 'A2' && question && isForeignCompany()) return foreignTaxIdQuestion(question);
  return question;
}

export function getInitialQuestionId() {
  return 'D1';
}

export function getNextQuestionId(question, answer) {
  if (!question) return null;
  if (question.nextByValue) {
    if (typeof answer === 'string') {
      // Use `in` (not `?? / != null`) so an explicit null value in nextByValue is
      // honoured as "terminate the flow" rather than falling through to question.next.
      // Example: 6B-5 has nextByValue: { confirmed: null } — that null must win.
      if (answer in question.nextByValue) return question.nextByValue[answer];
      return question.next ?? null;
    }
    // multi_select returns an array.
    // Strategy: check exclusive/sentinel values first (they have definitive routing),
    // then check the remaining selected values.  This prevents the routing from
    // depending on the arbitrary order items were selected by the user.
    if (Array.isArray(answer)) {
      const exclusiveOpts = new Set(
        (question.options || [])
          .filter(o => o.exclusive || o.value === 'none' || o.value === 'skip')
          .map(o => o.value)
      );
      // First pass: check exclusive/priority values
      for (const v of answer) {
        if (exclusiveOpts.has(v) && v in question.nextByValue) return question.nextByValue[v];
      }
      // Second pass: check all other values
      for (const v of answer) {
        if (!exclusiveOpts.has(v) && v in question.nextByValue) return question.nextByValue[v];
      }
    }
  }
  return question.next ?? null;
}

// Validates one compound entry's sub-fields against its schema. Shared by a
// plain compound question (obj = the answer itself) and a repeatable compound
// (obj = one entry in the items array) so the two don't drift.
function validateCompoundFields(fields, obj, lang) {
  for (const field of (fields || [])) {
    // Skip fields whose conditionalOn toggle is false/unset — they are hidden in the UI
    // and cannot be filled by the user, so they must not fail validation.
    // conditionalOnValue generalises this to non-boolean fields (e.g. K3C6-2's
    // cabin_class only applies when travel_mode is a flight code).
    if (field.conditionalOn) {
      const condVal = obj[field.conditionalOn];
      const condMet = field.conditionalOnValue
        ? field.conditionalOnValue.includes(condVal)
        : (condVal === true || condVal === 'true');
      if (!condMet) continue;
    }
    const fv = obj[field.id];
    const fempty = fv === undefined || fv === null || String(fv).trim() === '';
    // An optional field may be left blank, but once filled it gets the same
    // format checks as a required one — skipping it outright let text typed
    // into e.g. "Company debt" reach the backend, which answered with a raw
    // "Field 'company_debt': Expected a number" error.
    if (field.required === false && fempty) continue;
    if (fempty) {
      const flabel = field.label?.[lang] || field.label?.en || field.id;
      return {
        ok: false,
        field: field.id,
        message: field.validate?.requiredMessage?.[lang]
          || (lang === 'tr'
            ? `"${flabel}" alanı zorunludur.`
            : `"${flabel}" is required.`),
      };
    }
    if (field.maxLength && String(fv).length > field.maxLength) {
      const flabel = field.label?.[lang] || field.label?.en || field.id;
      return {
        ok: false,
        field: field.id,
        message: lang === 'tr'
          ? `"${flabel}" en fazla ${field.maxLength} karakter olabilir.`
          : `"${flabel}" must be at most ${field.maxLength} characters.`,
      };
    }
    // A declaration year is a real 4-digit year, not in the future; a
    // document source names something (a supplier or report), not just "5".
    if (field.format === 'year') {
      const flabel = field.label?.[lang] || field.label?.en || field.id;
      const y = /^\d{4}$/.test(String(fv).trim()) ? Number(String(fv).trim()) : NaN;
      if (Number.isNaN(y) || y < 1990 || y > CURRENT_YEAR) {
        return {
          ok: false,
        field: field.id,
          message: lang === 'tr'
            ? `"${flabel}" 1990 ile ${CURRENT_YEAR} arasında 4 haneli bir yıl olmalıdır.`
            : `"${flabel}" must be a 4-digit year between 1990 and ${CURRENT_YEAR}.`,
        };
      }
    }
    if (field.format === 'percent') {
      const pct = parseLocalizedNumber(fv);
      if (!Number.isNaN(pct) && (pct < 0 || pct > 100)) {
        const flabel = field.label?.[lang] || field.label?.en || field.id;
        return {
          ok: false,
        field: field.id,
          message: lang === 'tr'
            ? `"${flabel}" 0 ile 100 arasında olmalıdır.`
            : `"${flabel}" must be between 0 and 100.`,
        };
      }
    }
    // A duration in years (K3C11-1's use lifetime), where "2026" is a
    // calendar year typed by mistake.
    if (field.format === 'years') {
      const n = parseLocalizedNumber(fv);
      if (!Number.isNaN(n) && (n <= 0 || n > 100)) {
        return {
          ok: false,
        field: field.id,
          message: lang === 'tr' ? 'Yıl değil, yıl sayısı girin (1–100).' : 'Enter a number of years (1–100), not a calendar year.',
        };
      }
    }
    if (field.format === 'name' && !/\p{L}/u.test(String(fv))) {
      const flabel = field.label?.[lang] || field.label?.en || field.id;
      return {
        ok: false,
        field: field.id,
        message: lang === 'tr'
          ? `"${flabel}" için bir ad yazın; yalnızca rakam veya işaretten oluşamaz.`
          : `For "${flabel}", enter a name; it cannot be only digits or symbols.`,
      };
    }
    // Contact details use the same rules as the server (companies/contact.py),
    // so a bad phone or website is caught here, next to the form.
    if (field.format === 'phone' && !phoneOk(String(fv))) return { ok: false,
        field: field.id, message: phoneMessage(lang === 'tr', companyCountry) };
    if (field.format === 'website' && !websiteOk(String(fv))) return { ok: false,
        field: field.id, message: websiteMessage(lang === 'tr') };
    // Numeric compound sub-fields (distance, weight, quantity, spend amount,
    // etc.) were only checked for "non-empty" — a user could type "abc" into
    // "Distance (km)" and the Confirm/Done button never blocked it; the
    // backend's carboniq_validation.py rejects it, but with a raw technical
    // message instead of this file's friendly inline error. Mirror the
    // backend's number format + non-negative rule here so bad input is
    // caught before it ever leaves the browser.
    if (field.type === 'numeric' || field.subtype === 'numeric') {
      const flabel = field.label?.[lang] || field.label?.en || field.id;
      // Turkish "1.250,5" is valid here; normalizeCarbonIQNumbers turns it
      // into "1250.5" before the answer is sent. "15.000" / "2,500" can be
      // read two ways and is refused.
      if (isAmbiguousNumber(fv)) {
        return { ok: false, field: field.id, message: ambiguousNumberMessage(fv, lang) };
      }
      const n = parseLocalizedNumber(fv);
      if (Number.isNaN(n)) {
        return {
          ok: false,
        field: field.id,
          message: lang === 'tr'
            ? `"${flabel}" için geçerli bir sayı girin.`
            : `Please enter a valid number for "${flabel}".`,
        };
      }
      if (n < 0) {
        return {
          ok: false,
        field: field.id,
          message: lang === 'tr'
            ? `"${flabel}" negatif olmayan bir sayı olmalıdır.`
            : `"${flabel}" must be a non-negative number.`,
        };
      }
      // A field's own realistic range (3A-2's group count ≤ 20): the same
      // minValue / maxValue / rangeMessage as a question, checked on the
      // server too (the schema carries them for fields).
      if ((field.minValue !== undefined && n < field.minValue) || (field.maxValue !== undefined && n > field.maxValue)) {
        return {
          ok: false,
        field: field.id,
          message: field.rangeMessage?.[lang] || field.rangeMessage?.en || (field.maxValue === undefined
            ? (lang === 'tr' ? `"${flabel}" en az ${field.minValue} olmalıdır.` : `"${flabel}" must be at least ${field.minValue}.`)
            : (lang === 'tr'
              ? `"${flabel}" ${field.minValue ?? 0} ile ${field.maxValue} arasında olmalıdır.`
              : `"${flabel}" must be between ${field.minValue ?? 0} and ${field.maxValue}.`)),
        };
      }
    }
  }
  return { ok: true };
}

// Turn the amounts in an answer into plain "1250.5" form before it is saved,
// so "1.250,5" (Turkish) and "1,250.5" (English) reach the backend the same
// way. Only numeric amounts change; strict digit fields (tax IDs etc.) and
// anything that doesn't parse are left exactly as typed.
function canonicalNumber(v) {
  if (v === undefined || v === null || String(v).trim() === '') return v;
  const n = parseLocalizedNumber(v);
  if (Number.isNaN(n)) return v;
  // "2,1250" is 2.125, and "2.125" is exactly the form that reads two ways
  // (the server's calculation would take it as 2125): keep a fourth decimal.
  const out = String(n);
  return isAmbiguousNumber(out) ? `${out}0` : out;
}

function normalizeCompoundNumbers(fields, obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = { ...obj };
  for (const field of (fields || [])) {
    if ((field.type === 'numeric' || field.subtype === 'numeric') && !field.numericOnly && field.id in out) {
      out[field.id] = canonicalNumber(out[field.id]);
    }
  }
  return out;
}

export function normalizeCarbonIQNumbers(question, value) {
  if (!question || value === undefined || value === null) return value;
  if (question.type === 'compound') {
    if (question.repeatable && value && Array.isArray(value.items)) {
      return { ...value, items: value.items.map(item => normalizeCompoundNumbers(question.fields, item)) };
    }
    return normalizeCompoundNumbers(question.fields, value);
  }
  const isLoopQuantity =
    (question.type === 'fuel_loop' || question.type === 'equipment_loop') &&
    question.units && !(question.options && question.options.length);
  if (!question.numericOnly && !question.exactLength && !question.allowedLengths && typeof value === 'string'
      && (question.subtype === 'numeric' || question.type === 'numeric' || isLoopQuantity)) {
    // "1.250,5 kWh" -> "1250.5 kWh": only the amount before the first space.
    const s = value.trim();
    const i = s.indexOf(' ');
    return i === -1 ? canonicalNumber(s) : `${canonicalNumber(s.slice(0, i))}${s.slice(i)}`;
  }
  return value;
}

// The index of the first row that repeats an earlier one (same value in
// every field, ignoring case and surrounding spaces), or -1.
export function duplicateItemIndex(fields, items) {
  // I/ı/İ/i compare equal whatever the keyboard ("Invoice" vs "invoice"
  // under Turkish lower-casing is "ınvoice"); same key as the server's.
  const fold = (v) => String(v ?? '').trim().toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/̇/g, '');
  const key = (item) => JSON.stringify((fields || []).map(f => fold(item?.[f.id])));
  const seen = new Set();
  for (let i = 0; i < (items || []).length; i += 1) {
    const k = key(items[i]);
    if (seen.has(k)) return i;
    seen.add(k);
  }
  return -1;
}

// Supplier / facility-specific EF form → the step whose amounts it applies to.
export const EF_SOURCE_STEP = { '3A-EF-a': '3A-5', '3B-EF-a': '3B-7', '3C-EF-a': '3C-2', '4A-EF-a': '4A-1', '4B-EF-a': '4B-2' };
const EF_UNIT_GROUP = {
  kwh: 'energy', mwh: 'energy', gj: 'energy',
  litre: 'liquid', l: 'liquid', lt: 'liquid',
  kg: 'mass', ton: 'mass', tonne: 'mass', tonnes: 'mass', tonne_product: 'mass',
  'm³': 'gas', m3: 'gas',
  km: 'distance', 'ton-km': 'freight',
};

// The consumption units entered for an EF form's source step (["m³"]) when
// the chosen "kg CO₂e / <unit>" fits none of them, else null. The server
// (questionnaire/plausibility.py) refuses such a document: a factor in a
// unit no amount was entered in can never be applied, and was dropped
// silently in favour of the generic factor.
export function efUnitMismatch(questionId, efUnit, answers) {
  const src = EF_SOURCE_STEP[questionId];
  const m = /^(?:kg|t)CO2e_(.+)$/.exec(String(efUnit || ''));
  if (!src || !m) return null;
  const efGroup = EF_UNIT_GROUP[m[1].toLowerCase()];
  if (!efGroup) return null;
  const units = new Set();
  // 3C-2 production amounts are tonnes of product (the field has no unit).
  if (src === '3C-2') {
    const rows = readAnswerValue(answers, src);
    if (rows && typeof rows === 'object' && Object.keys(rows).length) units.add('tonne');
  } else {
    const walk = (v) => {
      if (typeof v === 'string') {
        const u = v.trim().match(/[\d.,]+\s*(\S+)$/);
        if (u) units.add(u[1]);
      } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(readAnswerValue(answers, src));
  }
  const list = [...units];
  if (!list.length || list.some(u => EF_UNIT_GROUP[u.toLowerCase()] === efGroup)) return null;
  return list;
}

function efUnitMismatchMessage(question, value, units, lang) {
  const opt = (question.fields || []).find(f => f.id === 'ef_unit')?.options?.find(o => o.value === value?.ef_unit);
  const efLabel = opt ? (opt.label?.[lang] || opt.label?.en) : value?.ef_unit;
  return lang === 'tr'
    ? `Seçtiğiniz birim (${efLabel}) tüketimi girdiğiniz birimle (${units.join(', ')}) uyuşmuyor; bu faktör hesaplamada kullanılamaz. Belgedeki birimi kontrol edin.`
    : `The unit you chose (${efLabel}) does not match the unit you entered the amounts in (${units.join(', ')}), so this factor could not be used in the calculation. Check the unit on the document.`;
}

export function validateCarbonIQAnswer(question, value, answers = {}, lang = 'en') {
  if (!question) return { ok: false, message: 'Question not found.' };

  // Info screens never need validation
  if (question.type === 'info') return { ok: true };

  // Repeatable compound (e.g. K3C2's multiple capital-goods purchases) — the
  // answer is { items: [...] }, each item validated against the same field
  // schema as a single compound. The "+ Add Another / Done" UI already keeps
  // an incomplete draft from ever reaching here, but this is the canonical
  // check, so it must not assume that.
  if (question.type === 'compound' && question.repeatable) {
    const items = (value && typeof value === 'object' && Array.isArray(value.items)) ? value.items : [];
    if (question.required && items.length === 0) {
      return {
        ok: false,
        message: question.validate?.requiredMessage?.[lang]
          || (lang === 'tr' ? 'Lütfen en az bir kayıt ekleyin.' : 'Please add at least one entry.'),
      };
    }
    for (const item of items) {
      const err = validateCompoundFields(question.fields, item || {}, lang);
      if (!err.ok) return err;
    }
    if (question.uniqueItems && duplicateItemIndex(question.fields, items) !== -1) {
      return {
        ok: false,
        message: lang === 'tr'
          ? 'Aynı kayıt listede iki kez var. Tekrar edeni kaldırın (×).'
          : 'The same entry is in the list twice. Remove the repeated one (×).',
      };
    }
    return { ok: true };
  }

  // compound — validate each sub-field individually
  if (question.type === 'compound') {
    const obj = (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    const fieldsErr = validateCompoundFields(question.fields, obj, lang);
    if (!fieldsErr.ok) return fieldsErr;
    if (EF_SOURCE_STEP[question.id]) {
      const units = efUnitMismatch(question.id, obj.ef_unit, answers);
      if (units) return { ok: false, message: efUnitMismatchMessage(question, obj, units, lang) };
    }
    // One amount that cannot exceed another (4A-2c company m² ≤ building m²,
    // 4A-3a grid sales ≤ production). Skipped while either is empty.
    for (const rule of question.notAbove || []) {
      const a = parseLocalizedNumber(obj[rule.field]);
      const b = parseLocalizedNumber(obj[rule.max]);
      if (Number.isFinite(a) && Number.isFinite(b) && String(obj[rule.field] ?? '').trim() !== '' && String(obj[rule.max] ?? '').trim() !== '' && a > b) {
        return { ok: false, message: rule.message?.[lang] || rule.message?.en };
      }
    }
    // Shares that must add up to ~100 % (K3C7-3's commute modal split).
    if (question.sumRange) {
      const { fields: ids, min, max } = question.sumRange;
      const total = ids.reduce((sum, id) => sum + (parseLocalizedNumber(obj[id]) || 0), 0);
      if (total < min || total > max) {
        const shown = Math.round(total * 10) / 10;
        return {
          ok: false,
          message: lang === 'tr'
            ? `Yüzdelerin toplamı %${shown}; toplam yaklaşık %100 olmalı (%${min}–%${max}).`
            : `The percentages add up to ${shown}%; the total should be about 100% (${min}–${max}%).`,
        };
      }
    }
    return { ok: true };
  }

  // country_city requires both fields to be non-empty
  if (question.type === 'country_city') {
    const isRequired =
      question.required ||
      (question.conditionalRequired &&
        answers[question.conditionalRequired.questionId] === question.conditionalRequired.equals);
    if (isRequired && (!value?.country || !value?.city)) {
      return {
        ok: false,
        message:
          question.validate?.requiredMessage?.[lang] ||
          (lang === 'tr' ? 'Lütfen ülke ve şehri girin.' : 'Please enter both country and city.'),
      };
    }
    return { ok: true };
  }

  const empty = Array.isArray(value)
    ? value.length === 0
    : value === undefined || value === null || String(value).trim() === '';

  const required =
    question.required ||
    (question.conditionalRequired &&
      answers[question.conditionalRequired.questionId] === question.conditionalRequired.equals);

  if (required && empty) {
    return {
      ok: false,
      message:
        question.validate?.requiredMessage?.[lang] ||
        (lang === 'tr' ? 'Bu alan zorunludur.' : 'This field is required.'),
    };
  }

  if (!required && empty) return { ok: true };

  if (question.pattern && (!question.pattern.test(String(value).trim()) || !/\d/.test(String(value)))) {
    return {
      ok: false,
      message:
        question.validate?.formatMessage?.[lang] ||
        (lang === 'tr' ? 'Geçersiz biçim.' : 'Invalid format.'),
    };
  }

  if (question.numericOnly) {
    if (!/^\d+$/.test(String(value))) {
      return {
        ok: false,
        message:
          question.validate?.formatMessage?.[lang] ||
          (lang === 'tr' ? 'Yalnızca rakam girin.' : 'Please enter digits only.'),
      };
    }
    // Strict-integer fields may still declare an inclusive range (e.g. B4's
    // 1..10000 facility count). The !numericOnly min/max block below never runs
    // for these, so enforce the bound here on the parsed integer. parseInt on a
    // /^\d+$/-validated string is a safe plain-integer parse (digits only, no
    // locale separators or unit suffix), so parseLocalizedNumber isn't needed.
    const { minValue, maxValue } = question.validate || {};
    const n = parseInt(String(value), 10);
    if (minValue !== undefined && n < minValue) {
      return {
        ok: false,
        message:
          question.validate?.rangeMessage?.[lang] ||
          question.validate?.minValueMessage?.[lang] ||
          (lang === 'tr' ? `Değer en az ${minValue} olmalıdır.` : `Value must be at least ${minValue}.`),
      };
    }
    if (maxValue !== undefined && n > maxValue) {
      return {
        ok: false,
        message:
          question.validate?.rangeMessage?.[lang] ||
          question.validate?.maxValueMessage?.[lang] ||
          (lang === 'tr' ? `Değer en fazla ${maxValue} olmalıdır.` : `Value must be at most ${maxValue}.`),
      };
    }
  }

  // fuel_loop/equipment_loop questions that collect a free-text quantity
  // (question.units defined, e.g. 3A-5's "annual consumption quantity") render
  // the same amount+unit text input as a 'numeric' question (CarbonAIPage's
  // AnswerInput falls through to it once `options` is empty), but were never
  // flagged as numeric here — so "ttt" passed straight to the backend for
  // those. Loop questions that render as a chip select instead (options.length
  // > 0, e.g. 3C-2's measurement-method picker) are unaffected.
  const isLoopQuantity =
    (question.type === 'fuel_loop' || question.type === 'equipment_loop') &&
    question.units && !(question.options && question.options.length);

  // subtype/type 'numeric' quantity fields (e.g. prices, consumption amounts)
  // allow decimals and an optional trailing unit ("1500 kWh") — unlike
  // numericOnly above, which is strict integer digits (e.g. tax IDs). Without
  // this, garbage text like "ttt" passed straight through to the backend.
  if (!question.numericOnly && (question.subtype === 'numeric' || question.type === 'numeric' || isLoopQuantity) && !question.exactLength && !question.allowedLengths) {
    const s = String(value).trim();
    const spaceIdx = s.indexOf(' ');
    const amountStr = spaceIdx === -1 ? s : s.slice(0, spaceIdx);
    if (isAmbiguousNumber(amountStr)) {
      return { ok: false, message: ambiguousNumberMessage(amountStr, lang) };
    }
    if (Number.isNaN(parseLocalizedNumber(amountStr))) {
      return {
        ok: false,
        message:
          question.validate?.formatMessage?.[lang] ||
          (lang === 'tr' ? 'Lütfen geçerli bir sayı girin.' : 'Please enter a valid number.'),
      };
    }
    // Every numeric question here is a physical quantity (consumption, area,
    // distance, spend, ...) — none are legitimately negative. The backend
    // (carboniq_validation.py) already rejects negatives; check it here too
    // so the user sees the friendly inline message instead of a round trip.
    if (parseLocalizedNumber(amountStr) < 0) {
      return {
        ok: false,
        message:
          question.validate?.formatMessage?.[lang] ||
          (lang === 'tr' ? 'Negatif olmayan bir sayı girin.' : 'Please enter a non-negative number.'),
      };
    }
    // question.validate.minValue/maxValue (e.g. 2A-1's "at least 1 facility",
    // 2B's "equity share 0-100") were defined on ~a dozen questions but never
    // actually read by this validator — a user could submit 0 facilities or
    // a 150% equity share and nothing caught it. rangeMessage covers both
    // bounds set together; min/maxValueMessage cover a single bound.
    const { minValue, maxValue } = question.validate || {};
    const amountNum = parseLocalizedNumber(amountStr);
    if (minValue !== undefined && amountNum < minValue) {
      return {
        ok: false,
        message:
          question.validate?.rangeMessage?.[lang] ||
          question.validate?.minValueMessage?.[lang] ||
          (lang === 'tr' ? `Değer en az ${minValue} olmalıdır.` : `Value must be at least ${minValue}.`),
      };
    }
    if (maxValue !== undefined && amountNum > maxValue) {
      return {
        ok: false,
        message:
          question.validate?.rangeMessage?.[lang] ||
          question.validate?.maxValueMessage?.[lang] ||
          (lang === 'tr' ? `Değer en fazla ${maxValue} olmalıdır.` : `Value must be at most ${maxValue}.`),
      };
    }
    // notAboveAnswer: at most the sum of fields of an earlier answer
    // (K3C7-5's EV commuters ≤ the office + hybrid staff of K3C7-1).
    // Skipped while that answer is missing; same rule on the server.
    const rule = question.notAboveAnswer;
    if (rule) {
      const src = readAnswerValue(answers, rule.questionId);
      if (src && typeof src === 'object') {
        const parts = rule.fields.map(f => parseLocalizedNumber(src[f]));
        if (parts.some(Number.isFinite)) {
          const limit = parts.filter(Number.isFinite).reduce((s, n) => s + n, 0);
          if (amountNum > limit) {
            return { ok: false, message: (rule.message?.[lang] || rule.message?.en || '').replace('{limit}', String(limit)) };
          }
        }
      }
    }
  }

  if (question.exactLength && String(value).length !== question.exactLength) {
    return {
      ok: false,
      message:
        question.validate?.formatMessage?.[lang] ||
        (lang === 'tr'
          ? `Tam ${question.exactLength} karakter girin.`
          : `Please enter exactly ${question.exactLength} characters.`),
    };
  }

  if (question.allowedLengths && !question.allowedLengths.includes(String(value).length)) {
    return {
      ok: false,
      message:
        question.validate?.formatMessage?.[lang] ||
        (lang === 'tr'
          ? `${question.allowedLengths.join(' veya ')} karakter girin.`
          : `Please enter ${question.allowedLengths.join(' or ')} characters.`),
    };
  }

  if (question.maxLength && String(value).length > question.maxLength) {
    return {
      ok: false,
      message:
        question.validate?.maxLengthMessage?.[lang] ||
        (lang === 'tr'
          ? `En fazla ${question.maxLength} karakter olabilir.`
          : `Maximum ${question.maxLength} characters allowed.`),
    };
  }

  if (question.validateAgainst?.rule === 'less_than') {
    const compareValue = Number(answers[question.validateAgainst.questionId]);
    const currentValue = Number(value);
    if (Number.isFinite(compareValue) && Number.isFinite(currentValue)) {
      if (currentValue === compareValue) {
        return { ok: false, message: question.validateAgainst.messageSame?.[lang] };
      }
      if (currentValue > compareValue) {
        return { ok: false, message: question.validateAgainst.messageAfter?.[lang] };
      }
    }
  }

  return { ok: true };
}

// K3C7-1 (office / hybrid / remote headcount) against the employee band
// chosen in Stage 1 (B3). Only a warning — the headcount may really have
// changed — shown when the total falls outside that band.
const EMPLOYEE_BANDS = { '1_50': [1, 50], '51_250': [51, 250], '251_1000': [251, 1000], '1001_5000': [1001, 5000], '5000_plus': [5001, Infinity] };
export function employeeCountWarning(question, value, answers, lang = 'en') {
  if (question?.id !== 'K3C7-1' || !value || typeof value !== 'object') return null;
  const band = EMPLOYEE_BANDS[readAnswerValue(answers || {}, 'B3')];
  if (!band) return null;
  const total = ['fulltime_count', 'hybrid_count', 'remote_count']
    .reduce((sum, k) => sum + (parseLocalizedNumber(value[k]) || 0), 0);
  if (total >= band[0] && total <= band[1]) return null;
  const bandText = band[1] === Infinity ? `${band[0] - 1}+` : `${band[0]}–${band[1]}`;
  const n = total.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');
  return lang === 'tr'
    ? `Girdiğiniz toplam çalışan sayısı (${n}), Aşama 1'de seçtiğiniz aralıkla (${bandText} çalışan) uyuşmuyor. Sayılar doğruysa devam edebilirsiniz; değilse "Önceki soru" ile düzeltin.`
    : `The total headcount you entered (${n}) does not match the range chosen in Stage 1 (${bandText} employees). If the numbers are right you can continue; otherwise go back with "Previous question" to fix them.`;
}

// Scope 3 rows that look inconsistent with what the user said elsewhere —
// pointed out only; nothing is excluded or recalculated here.
//  - K3C2-1: a capital good bought in another year than this inventory's
//    (the question's own helper says such rows are left out).
//  - K3C4-2: a mode that already states its load ("tam dolu", "%50 dolu")
//    with a different load factor typed in; and the 50 % default note for
//    rows without one.
const MODE_LOAD_PCT = { 'TM-01': 100, 'TM-02': 50 };
export function scope3RowWarning(question, value, answers, lang = 'en') {
  const tr = lang === 'tr';
  const rows = Array.isArray(value?.items) ? value.items : Array.isArray(value) ? value : [];
  if (question?.id === 'K3C2-1') {
    const year = String(readAnswerValue(answers || {}, 'A4') || '').trim();
    if (!/^\d{4}$/.test(year)) return null;
    const other = rows.filter(r => /^\d{4}$/.test(String(r?.purchase_year || '').trim()) && String(r.purchase_year).trim() !== year);
    if (!other.length) return null;
    const years = [...new Set(other.map(r => String(r.purchase_year).trim()))].join(', ');
    return tr
      ? `${years} yılında alınan varlık girdiniz; bu envanter ${year} yılı içindir. Kategori 2 kuralına göre başka yılda alınan varlıklar bu envantere dahil edilmez. Yıl yanlışsa "Düzenle" ile düzeltin.`
      : `You entered an asset bought in ${years}; this inventory is for ${year}. Under the Category 2 rule, assets bought in another year are not included. If the year is wrong, correct it with "Edit".`;
  }
  if (question?.id === '6A-1a') {
    // An excluded site that still has Scope 1/2 data entered for it: the two
    // answers contradict each other (nothing is removed here).
    const a = answers || {};
    const norm = (x) => String(x || '').trim().toLocaleLowerCase('tr-TR');
    const sites = readAnswerValue(a, '2A-2') || {};
    const used = new Set();
    for (const sid of ['3A-2', '3B-3', '3C-2', '3D-2']) {
      const v = readAnswerValue(a, sid);
      if (v && typeof v === 'object') Object.values(v).forEach(r => { if (r && typeof r === 'object' && r.site) used.add(norm(r.site)); });
    }
    const elec = readAnswerValue(a, '4A-1');
    if (elec && typeof elec === 'object') {
      Object.entries(elec).forEach(([k, v]) => {
        const n = parseLocalizedNumber(String(v || '').trim().split(/\s+/)[0]);
        if (Number.isFinite(n) && n > 0 && sites[k]?.name) used.add(norm(sites[k].name));
      });
    }
    const hit = rows.map(r => String(r?.source || '').trim()).filter(src => src && used.has(norm(src)));
    if (!hit.length) return null;
    return tr
      ? `Hariç tuttuğunuz ${hit.join(', ')} için Kapsam 1 veya 2'de veri girdiniz (ekipman/araç tesisi veya elektrik tüketimi). Hariç tutma doğruysa o verileri gözden geçirin; değilse bu satırı kaldırın.`
      : `You excluded ${hit.join(', ')} but entered Scope 1 or 2 data for it (equipment/vehicle site or electricity use). If the exclusion is right, review that data; otherwise remove this row.`;
  }
  if (question?.id === 'K3C7-5') {
    // EV users among car commuters: more than the car commuters themselves
    // (office + hybrid staff × car share from 95c) cannot be right.
    const ev = parseLocalizedNumber(value);
    const heads = readAnswerValue(answers || {}, 'K3C7-1') || {};
    const split = readAnswerValue(answers || {}, 'K3C7-3') || {};
    const staff = (parseLocalizedNumber(heads.fulltime_count) || 0) + (parseLocalizedNumber(heads.hybrid_count) || 0);
    const carPct = parseLocalizedNumber(split.car_pct);
    if (!Number.isFinite(ev) || !Number.isFinite(carPct) || !staff) return null;
    const carUsers = Math.round(staff * carPct / 100);
    if (ev <= carUsers) return null;
    const n = (x) => x.toLocaleString(tr ? 'tr-TR' : 'en-US');
    return tr
      ? `Elektrikli araç kullanan ${n(ev)} çalışan girdiniz; ama girdiklerinize göre özel araçla gelen yaklaşık ${n(carUsers)} kişi var (${n(staff)} ofis/hibrit çalışan × %${n(carPct)}). Sayılardan biri yanlışsa düzeltin.`
      : `You entered ${n(ev)} EV users, but your answers give about ${n(carUsers)} car commuters (${n(staff)} office/hybrid staff × ${n(carPct)}%). Correct whichever number is wrong.`;
  }
  if (question?.id === 'K3C7-6' && value === 'company_owned') {
    // Company shuttles belong in Scope 1 — only useful if one was entered there.
    const vehicles = readAnswerValue(answers || {}, '3B-1');
    const list = Array.isArray(vehicles) ? vehicles : [];
    if (list.includes('EQ-3B-02') || list.includes('EQ-3B-03')) return null;
    return tr
      ? 'Kapsam 1\'de (Soru 49) minibüs veya otobüs/servis aracı girmediniz. Şirkete ait servisin yakıtı orada sayılır; eklemezseniz bu servis hiçbir yerde sayılmaz.'
      : 'You did not enter a minibus or bus/shuttle in Scope 1 (Question 49). A company-owned shuttle\'s fuel is counted there; if you do not add it, the shuttle is not counted anywhere.';
  }
  if (question?.id === 'K3C4-2') {
    const notes = [];
    const clash = rows.filter(r => {
      const stated = MODE_LOAD_PCT[r?.transport_mode];
      const typed = parseLocalizedNumber(r?.load_factor_pct);
      return stated !== undefined && String(r?.load_factor_pct ?? '').trim() !== '' && Number.isFinite(typed) && typed !== stated;
    });
    if (clash.length) {
      notes.push(tr
        ? 'Seçtiğiniz taşıma modu doluluğu zaten belirtiyor ("tam dolu" = %100, "%50 dolu" = %50), ama farklı bir doluluk oranı girdiniz. Hangisi doğruysa modu veya oranı düzeltin.'
        : 'The transport mode you chose already states its load ("full load" = 100%, "50% load" = 50%), but you entered a different load factor. Correct the mode or the factor, whichever is wrong.');
    }
    if (rows.some(r => String(r?.load_factor_pct ?? '').trim() === '')) {
      notes.push(tr
        ? 'Doluluk oranı girilmeyen satırlar için GLEC Tier 1 %50 varsayılanı uygulanır — bu bir Tip A kabul kaydı oluşturur.'
        : 'For rows without a load factor the GLEC Tier 1 50% default is applied — this creates a Type A assumption record.');
    }
    return notes.length ? notes.join('\n\n') : null;
  }
  return null;
}

// Soru 114 asks whether all exclusions together stay under 5%, right after
// Soru 112 recorded the excluded source's own share. Saying "under 5%" when
// 112 alone was 5% or more is a contradiction the user should see — this
// only points it out; nothing is recalculated.
const EXCLUSION_BANDS_OVER_5 = { '5_10': ['%5–10', '5–10%'], '10_20': ['%10–20', '10–20%'], gt20: ['>%20', '>20%'] };
export function exclusionShareWarning(question, value, answers, lang = 'en') {
  if (question?.id !== '6A-6' || value !== 'ok') return null;
  // Shares now sit on each 109a row; an older inventory may still have the
  // single Q112 answer.
  const rows = readAnswerValue(answers || {}, '6A-1a');
  const list = Array.isArray(rows?.items) ? rows.items : Array.isArray(rows) ? rows : [];
  const over = list.filter(r => EXCLUSION_BANDS_OVER_5[r?.share]);
  if (over.length) {
    const names = over.map(r => `${String(r.source || '').trim()} (${EXCLUSION_BANDS_OVER_5[r.share][lang === 'tr' ? 0 : 1]})`).join(', ');
    return lang === 'tr'
      ? `Soru 109a'da şu kaynakların payını tek başına %5'in üzerinde belirttiniz: ${names}. Bu yanıt doğruysa devam edebilirsiniz; değilse "Önceki soru" ile düzeltin.`
      : `In question 109a you gave these sources a share above 5% on their own: ${names}. If this is right you can continue; otherwise go back with "Previous question" to fix it.`;
  }
  const band = EXCLUSION_BANDS_OVER_5[readAnswerValue(answers || {}, '6A-4')];
  if (!band || list.length) return null;
  return lang === 'tr'
    ? `Soru 112'de hariç tutulan kaynağın payını ${band[0]} olarak belirttiniz; bu tek başına %5 eşiğinin üzerinde. Bu yanıt doğruysa devam edebilirsiniz; değilse "Önceki soru" ile düzeltin.`
    : `In question 112 you gave the excluded source's share as ${band[1]}, which on its own is above the 5% threshold. If this answer is right you can continue; otherwise go back with "Previous question" to fix it.`;
}

export function getQuestionWarning(question, value, lang = 'en') {
  if (!question?.warning?.when) return null;
  const eq = question.warning.when.equals;
  // multi_select answers are arrays — check inclusion, not reference equality.
  const matches = Array.isArray(value) ? value.includes(eq) : eq === value;
  if (matches) return question.warning.text?.[lang] || null;
  return null;
}

/**
 * Returns the contextual system message (if any) for a given answer.
 *
 * Keys in `question.systemMessages` are option values (for single_select /
 * year_select) or one of the first selected values (for multi_select).
 * A special sentinel key `'selected'` fires for ANY non-empty selection on
 * single_select / year_select questions — used when the same message applies
 * regardless of which option is picked (e.g. A7a baseline-year confirmation).
 * Returns a resolved string in the correct language, or null.
 */
export function getSystemMessage(question, value, lang = 'en') {
  if (!question?.systemMessages) return null;
  const msgs = question.systemMessages;

  // Single-select and year_select: key = selected option value.
  // Sentinel key 'selected' fires for any non-empty value (covers questions like
  // A7a where the same contextual message applies regardless of which year is chosen).
  if (
    question.type === 'single_select' ||
    question.type === 'year_select' ||
    question.type === 'equipment_loop' ||
    question.type === 'fuel_loop'
  ) {
    const msg = msgs[value] ?? (value != null && value !== '' ? msgs['selected'] : undefined);
    if (!msg) return null;
    return typeof msg === 'object' ? (msg[lang] || msg.en || null) : String(msg);
  }

  // Compound: a sub-field's value can key a message directly (e.g. 3D-2's
  // gas_type field driving SF6/R404A-specific warnings, same convention as
  // single_select) — checked before the 'selected' sentinel, which fires
  // once any sub-field has been filled in, for compounds with no per-value
  // messages of their own.
  if (question.type === 'compound') {
    const values = value && typeof value === 'object' ? Object.values(value) : [];
    const hasValue = values.some(v => v !== '' && v != null);
    const keyedMsg = values.map(v => msgs[v]).find(m => m !== undefined);
    const msg = keyedMsg ?? (hasValue ? msgs['selected'] : undefined);
    if (!msg) return null;
    return typeof msg === 'object' ? (msg[lang] || msg.en || null) : String(msg);
  }

  // An amount question answered with 0 ("0 kWh"): its zeroWarning, if any
  // (4A-1 — a site with no electricity use is rare enough to double-check).
  if ((question.type === 'text' || question.type === 'equipment_loop' || question.type === 'fuel_loop') && msgs.zeroWarning && typeof value === 'string') {
    const amount = parseLocalizedNumber(value.trim().split(/\s+/)[0]);
    if (amount === 0) {
      const msg = msgs.zeroWarning;
      return typeof msg === 'object' ? (msg[lang] || msg.en || null) : String(msg);
    }
  }

  // Country/city: key = selected country code (e.g. 'TR', 'GB', 'OTHER').
  // Sentinel 'selected' fires for any non-empty country selection.
  if (question.type === 'country_city') {
    const countryCode = value?.country;
    if (!countryCode) return null;
    const msg = msgs[countryCode] ?? msgs['selected'] ?? null;
    if (!msg) return null;
    return typeof msg === 'object' ? (msg[lang] || msg.en || null) : String(msg);
  }

  // Multi-select: show the message for the first matched selected value.
  // Also checks option.infoKey — some options map to a named key in systemMessages
  // (e.g. A6 legal_obligation → infoKey: 'legalInfo' → systemMessages.legalInfo).
  // Every matching message is shown (K3C1-1 picks both SC-08 and SC-10, each
  // with its own double-counting warning), not only the first.
  if (question.type === 'multi_select' && Array.isArray(value)) {
    const out = [];
    for (const v of value) {
      const opt = (question.options || []).find(o => o.value === v);
      const msg = msgs[v] || (opt?.infoKey ? msgs[opt.infoKey] : undefined);
      if (!msg) continue;
      const text = typeof msg === 'object' ? (msg[lang] || msg.en || null) : String(msg);
      if (text && !out.includes(text)) out.push(text);
    }
    return out.length ? out.join('\n\n') : null;
  }

  return null;
}

// An answer shows up in two different shapes depending on where it's read from:
// live local state stores the raw widget value, but a report hydrated from the
// backend stores whatever was PATCHed as `data` — which for most questions is
// mapAnswerForBackend's default case, { answer: value }. This normalises either
// shape to the raw value so callers can compare against option values directly.
// Object-valued answers that carry no `answer` key (country_city's
// {country, city}, compound's field map) are returned untouched.
//
// Shared across InventoryWorkflow.jsx (hydrating a resumed report) and
// CarbonAIPage.jsx (conditionalShow checks, display formatting, goBack/edit) —
// lives here rather than in either component so both can import it without a
// circular dependency (CarbonAIPage already imports from InventoryWorkflow).
// The facility names answered in 2A-2, in order, without duplicates.
export function facilityNameOptions(answersMap) {
  const raw = readAnswerValue(answersMap || {}, '2A-2');
  if (!raw || typeof raw !== 'object') return [];
  const order = (k) => (/^\d+$/.test(k) ? [0, Number(k)] : [1, k]);
  const keys = Object.keys(raw).sort((a, b) => {
    const [ga, va] = order(a); const [gb, vb] = order(b);
    return ga - gb || (va < vb ? -1 : va > vb ? 1 : 0);
  });
  const seen = new Set();
  const out = [];
  for (const k of keys) {
    const name = String(raw[k]?.name || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ value: name, label: { tr: name, en: name } });
  }
  return out;
}

// Compound fields marked optionsFrom: 'facilities' become a select of the
// facilities defined in 2A-2, so equipment is tied to a real facility
// instead of a free-typed name. With no facilities answered yet they stay
// a text input.
export function resolveFieldOptions(fields, answersMap) {
  if (!Array.isArray(fields) || !fields.some(f => f.optionsFrom)) return fields || [];
  return fields.map(f => {
    if (!f.optionsFrom) return f;
    let options = [];
    if (f.optionsFrom === 'facilities') {
      options = facilityNameOptions(answersMap);
    } else if (f.optionsFrom === 'facility_countries') {
      // The company's and its facilities' countries first, then every other.
      const first = [];
      const hq = readAnswerValue(answersMap || {}, 'A3');
      if (hq && typeof hq === 'object' && hq.country) first.push(String(hq.country).toUpperCase());
      const sites = readAnswerValue(answersMap || {}, '2A-2');
      if (sites && typeof sites === 'object') {
        for (const v of Object.values(sites)) if (v?.country) first.push(String(v.country).toUpperCase());
      }
      const lead = [...new Set(first)].map(code => COUNTRY_SELECT_OPTIONS.find(o => o.value === code)).filter(Boolean);
      options = [...lead, ...COUNTRY_SELECT_OPTIONS.filter(o => !lead.includes(o))];
    } else if (typeof f.optionsFrom === 'string' && f.optionsFrom.startsWith('answer:')) {
      // 'answer:K3C1-1': the options the user picked in that question, with
      // their labels (K3C1-4a's category of each supplier declaration).
      const srcId = f.optionsFrom.slice('answer:'.length);
      const src = CARBONIQ_QUESTIONS.find(q => q.id === srcId);
      const picked = readAnswerValue(answersMap || {}, srcId);
      const values = Array.isArray(picked) ? picked : [];
      options = values.map(v => {
        const o = (src?.options || []).find(x => x.value === v);
        const strip = (t) => String(t || v).replace(/^[A-Z0-9-]+ — /, '').replace(/\s*\(⚠[^)]*\)/g, '').replace(/\s*\(NACE[^)]*\)/g, '').trim();
        return { value: v, label: { tr: strip(o?.label?.tr), en: strip(o?.label?.en) } };
      });
    }
    return options.length ? { ...f, type: 'select', renderAs: 'native_select', options } : f;
  });
}

export function readAnswerValue(answersMap, questionId) {
  const v = answersMap?.[questionId];
  if (v && typeof v === 'object' && !Array.isArray(v) && 'answer' in v) return v.answer;
  return v;
}

// Inverse of mapAnswerForBackend (CarbonAIPage.jsx), for the "reuse previous
// Company Profile?" flow and for hydrating a resumed report — reconstructs the
// raw local-state value shape (what submitAnswer would have stored) from a
// Phase-1 answer fetched from the backend. Phase-1 (A1-D4) questions are saved
// with named backend fields (e.g. { legal_name: value }) instead of the
// generic { answer: value } wrapper every other question uses, so
// readAnswerValue alone can't unwrap them — this needs the field name too.
// Returns undefined for anything it doesn't recognise (including all
// non-Phase-1 question ids), so callers can safely fall back to their own default.
export function unmapPhase1Answer(questionId, backendAnswer) {
  if (!backendAnswer || typeof backendAnswer !== 'object') return undefined;
  switch (questionId) {
    case 'A1': return backendAnswer.legal_name;
    case 'A2': return backendAnswer.tax_id;
    case 'A3': return { country: backendAnswer.country || '', city: backendAnswer.city || '' };
    case 'A4': return backendAnswer.reporting_year != null ? String(backendAnswer.reporting_year) : undefined;
    case 'A5': return backendAnswer.prepared_by;
    case 'A6': {
      const reverseMap = { internal: 'internal_strategy', legal: 'legal_obligation', voluntary: 'voluntary_disclosure', client: 'customer_request' };
      return Array.isArray(backendAnswer.purposes) ? backendAnswer.purposes.map(v => reverseMap[v] || v) : [];
    }
    case 'A7': {
      const hp = backendAnswer.has_previous_report;
      if (hp === true) return 'yes';
      if (hp === false) return 'no';
      return 'skip'; // null — distinct from a real 'no', see mapAnswerForBackend
    }
    case 'A7a': return backendAnswer.baseline_year != null ? String(backendAnswer.baseline_year) : undefined;
    case 'B1': return backendAnswer.nace_code ? `NACE_${backendAnswer.nace_code}` : undefined;
    case 'B2': return backendAnswer.activity_description || '';
    case 'B3': {
      const reverseMap = { '1-50': '1_50', '51-250': '51_250', '251-1000': '251_1000', '1001-5000': '1001_5000', '5000+': '5000_plus' };
      return reverseMap[backendAnswer.employee_band] || backendAnswer.employee_band;
    }
    case 'B4': return backendAnswer.number_of_facilities != null ? String(backendAnswer.number_of_facilities) : undefined;
    case 'B5': return Array.isArray(backendAnswer.facility_types) ? backendAnswer.facility_types : [];
    case 'B6': {
      const reverseMap = { '<1M': 'under_1m', '1-10M': '1m_10m', '10-100M': '10m_100m', '100M-1B': '100m_1b', '1B+': 'over_1b' };
      return reverseMap[backendAnswer.revenue_band] || backendAnswer.revenue_band;
    }
    case 'C1': return backendAnswer.has_subsidiaries ? 'yes' : 'no';
    case 'C2': return backendAnswer.has_international ? 'yes' : 'no';
    case 'C3': return backendAnswer.has_jv_franchise ? 'yes' : 'no';
    case 'D1': return backendAnswer.ef_database || undefined;
    case 'D3': return backendAnswer.boundary_approach || undefined;
    case 'D4': return backendAnswer.scope3_approach || undefined;
    default: return undefined;
  }
}

export function getTriggeredAssumptions(question, value) {
  if (!question?.assumptions) return [];
  return question.assumptions
    .filter((assumption) => {
      const eq = assumption.when?.equals;
      if (eq === undefined) return false;
      // multi_select answers are arrays — check inclusion, not reference equality,
      // so assumptions fire correctly when the trigger value is one of many selections.
      return Array.isArray(value) ? value.includes(eq) : eq === value;
    })
    .map((assumption) => ({
      questionId: question.id,
      type: assumption.type,
      trigger: assumption.trigger,
      // Store full bilingual object so the display layer resolves the right language
      // at render time — a language switch after submission shows the correct text.
      text: assumption.text,
      impact: assumption.impact,
    }));
}
