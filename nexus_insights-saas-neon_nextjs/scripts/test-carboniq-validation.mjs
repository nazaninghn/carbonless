#!/usr/bin/env node
// Regression tests for the questionnaire's own validation (questions.js) and
// number parsing (numbers.js) — the rules the server mirrors in
// carbonless_backend/questionnaire/carboniq_validation.py. Plain Node, no
// test framework:   npm run test:unit
//
// questions.js imports "@/" modules, which plain Node ESM can't resolve, so
// they are copied into a temp dir with the imports rewritten (same approach
// as extract-carboniq-schema.mjs).
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'carboniq-test-'));
const deps = {
  '@/lib/data/countries': 'src/lib/data/countries.js',
  '@/lib/utils/numbers': 'src/lib/utils/numbers.js',
  '@/lib/companyFields': 'src/lib/companyFields.js',
};

let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failed += 1;
    console.error(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`);
  }
}

try {
  let src = readFileSync(join(repoRoot, 'src/lib/carboniq/questions.js'), 'utf-8');
  for (const [alias, file] of Object.entries(deps)) {
    const local = `./${alias.split('/').pop()}.mjs`;
    src = src.replace(`'${alias}'`, `'${local}'`);
    writeFileSync(join(scratch, local), readFileSync(join(repoRoot, file), 'utf-8'));
  }
  writeFileSync(join(scratch, 'questions.mjs'), src);
  const Q = await import(pathToFileURL(join(scratch, 'questions.mjs')));
  const N = await import(pathToFileURL(join(scratch, 'numbers.mjs')));
  const { parseLocalizedNumber } = N;
  const q = (id) => Q.getQuestionById(id);
  const check = (id, value, answers = {}) => Q.validateCarbonIQAnswer(q(id), value, answers, 'en');

  test('0.825 is a decimal, 15.000 is fifteen thousand', () => {
    assert.equal(parseLocalizedNumber('0.825'), 0.825);
    assert.equal(parseLocalizedNumber('0,469'), 0.469);
    assert.equal(parseLocalizedNumber('15.000'), 15000);
    assert.equal(parseLocalizedNumber('1.234.567,89'), 1234567.89);
  });

  test('an amount that reads two ways is refused, with what to type instead', () => {
    const { isAmbiguousNumber, ambiguousNumberMessage, ambiguousAmongst } = N;
    for (const s of ['2,500', '2.500', '15.000', '15,000', '125.500', ' 2,500 ']) assert.equal(isAmbiguousNumber(s), true, s);
    for (const s of ['2500', '2,5', '2.5', '2,5000', '2.1250', '0.825', '0,469', '1.250,5', '1.250.000', '1250.500', '', 'abc', '12']) {
      assert.equal(isAmbiguousNumber(s), false, s);
    }
    assert.match(ambiguousNumberMessage('2,500', 'en'), /"2,500" can be read two ways\. For 2500, .*: 2500\. For a decimal number, type 2\.5000\./);
    assert.match(ambiguousNumberMessage('2,500', 'tr'), /iki şekilde okunabilir.*2500.*2,5000/);
    assert.equal(ambiguousAmongst(['12', '', null, '3,5'], 'en'), '');
    assert.match(ambiguousAmongst(['12', '15.000'], 'en'), /15000/);
    // what the message asks for is read as meant
    assert.equal(parseLocalizedNumber('2500'), 2500);
    assert.equal(parseLocalizedNumber('2,5000'), 2.5);
    assert.equal(parseLocalizedNumber('2.5000'), 2.5);
  });

  test('the questionnaire refuses an ambiguous amount, in a plain and in a compound question', () => {
    const plain = check('4A-1', '15.000 kWh');
    assert.equal(plain.ok, false);
    assert.match(plain.message, /can be read two ways/);
    assert.equal(check('4A-1', '15000 kWh').ok, true);
    const refill = check('3D-4', { refill_kg: '2,500', capacity_kg: '8000' });
    assert.equal(refill.ok, false);
    assert.equal(refill.field, 'refill_kg');
    assert.match(refill.message, /2500.*2\.5000/);
    assert.equal(check('3D-4', { refill_kg: '2,5', capacity_kg: '8' }).ok, true);
    assert.match(Q.validateCarbonIQAnswer(q('4A-1'), '15.000 kWh', {}, 'tr').message, /iki şekilde okunabilir/);
  });

  test('a three-decimal amount is sent in a form the server reads as the decimal', () => {
    assert.equal(Q.normalizeCarbonIQNumbers(q('4A-1'), '2,1250 kWh'), '2.1250 kWh');
    assert.equal(Q.normalizeCarbonIQNumbers(q('4A-1'), '1.250,5 kWh'), '1250.5 kWh');
    assert.equal(Q.normalizeCarbonIQNumbers(q('4A-1'), '15000 kWh'), '15000 kWh');
    assert.deepEqual(Q.normalizeCarbonIQNumbers(q('3D-4'), { refill_kg: '2,1250', capacity_kg: '8' }), { refill_kg: '2.1250', capacity_kg: '8' });
  });

  test('office days per week 0–7', () => {
    assert.equal(check('K3C7-2', '40').ok, false);
    assert.match(check('K3C7-2', '40').message, /between 0 and 7/);
    assert.equal(check('K3C7-2', '3').ok, true);
  });

  test('one-way commute at most 300 km', () => {
    assert.equal(check('K3C7-4', '15000').ok, false);
    assert.equal(check('K3C7-4', '18').ok, true);
  });

  test('EV commuters at most office + hybrid staff', () => {
    const answers = { 'K3C7-1': { fulltime_count: '40', hybrid_count: '40', remote_count: '40' } };
    const r = check('K3C7-5', '120000', answers);
    assert.equal(r.ok, false);
    assert.match(r.message, /\(80, Question 95a\)/);
    assert.equal(check('K3C7-5', '80', answers).ok, true);
    assert.equal(check('K3C7-5', '120000').ok, true, 'skipped while 95a is unanswered');
  });

  test('group count at most 20', () => {
    const r = check('3A-2', { unit_count: '8000', site: 'Fabrika', group_count: '8000' });
    assert.equal(r.ok, false);
    assert.match(r.message, /At most 20/);
    assert.equal(check('3A-2', { unit_count: '8000', site: 'Fabrika', group_count: '20' }).ok, true);
  });

  test('refill not above capacity', () => {
    assert.equal(check('3D-4', { refill_kg: '50000', capacity_kg: '8' }).ok, false);
    assert.equal(check('3D-4', { refill_kg: '2.5', capacity_kg: '8' }).ok, true);
    assert.equal(check('3D-4', { refill_kg: '2.5' }).ok, true);
  });

  test('the same exception twice is refused', () => {
    const row = { exception_description: 'Gas factor', materiality_pct: '2', justification: 'Invoice' };
    assert.equal(check('6C-2', { items: [row, { ...row, justification: ' invoice ' }] }).ok, false);
    assert.equal(check('6C-2', { items: [row, { ...row, exception_description: 'Canteen' }] }).ok, true);
  });

  test('supplier / facility factor in a unit no amount uses is refused', () => {
    const doc = { ef_value: '0.825', ef_unit: 'kgCO2e_m3', ef_source: 'Plant lab', ef_year: '2025' };
    const answers = { '3C-2': { 'EQ-3C-01': { quantity: '50000', method: 'cems_tier3' } } };
    const r = check('3C-EF-a', doc, answers);
    assert.equal(r.ok, false);
    assert.match(r.message, /could not be used/);
    assert.equal(check('3C-EF-a', { ...doc, ef_unit: 'kgCO2e_tonne_product', ef_value: '510' }, answers).ok, true);
    const gas = { '3A-5': { natural_gas: '50000 m³' } };
    assert.equal(check('3A-EF-a', { ...doc, ef_unit: 'kgCO2e_litre' }, gas).ok, false);
    assert.equal(check('3A-EF-a', { ...doc, ef_unit: 'kgCO2e_m3', ef_value: '2.05' }, gas).ok, true);
  });

  test('a generator lists diesel and natural gas first', () => {
    assert.deepEqual(Q.suggestedOptionValues(q('3A-4'), 'EQ-3A-07'), ['diesel', 'natural_gas']);
    assert.deepEqual(Q.suggestedOptionValues(q('3A-4'), 'EQ-3A-08#2'), ['natural_gas']);
    assert.deepEqual(Q.suggestedOptionValues(q('3A-5'), 'EQ-3A-07'), []);
  });

  test('no Euro standard or road band for a locomotive', () => {
    const euro = q('3B-4').options;
    const forItem = (item) => euro.filter(o => !o.onlyForItems || o.onlyForItems.includes(item)).map(o => o.value);
    assert.deepEqual(forItem('EQ-3B-22'), ['not_applicable']);
    assert.ok(forItem('EQ-3B-01').includes('euro_6d') && !forItem('EQ-3B-01').includes('not_applicable'));
    const band = q('3B-3').fields.find(f => f.id === 'size_band');
    assert.deepEqual(band.optionsByItem['EQ-3B-22'], ['not_road']);
  });

  test('a gas pipeline offers methane, not refrigerants', () => {
    const gas = q('3D-2').fields.find(f => f.id === 'gas_type');
    assert.deepEqual(gas.optionsByItem['EQ-3D-08'], ['CH4', 'unknown']);
    assert.ok(gas.options.some(o => o.value === 'CH4'));
    assert.deepEqual(gas.optionsByItem['EQ-3D-11'], ['SF6', 'unknown']);
  });

  test('a field error names its field, so the form can scroll to it', () => {
    const r = check('A7b', { telephone: 'QA test answer' });
    assert.equal(r.ok, false);
    assert.equal(r.field, 'telephone');
  });

  writeFileSync(join(scratch, 'activeYear.mjs'), readFileSync(join(repoRoot, 'src/lib/activeYear.js'), 'utf-8'));
  const Y = await import(pathToFileURL(join(scratch, 'activeYear.mjs')));
  test('the dashboard year: remembered per user, else the latest inventory', () => {
    const now = new Date('2026-10-19T12:00:00Z');
    assert.equal(Y.defaultReportingYear([{ reporting_year: 2025 }, { reporting_year: 2023 }], now), 2025);
    assert.equal(Y.defaultReportingYear([], now), 2026);
    assert.equal(Y.defaultReportingYear([{ reporting_year: 2031 }, { reporting_year: 2024 }], now), 2024);
    const store = new Map();
    const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    Y.rememberYear('3', 2024, storage);
    assert.equal(Y.rememberedYear('3', storage), 2024);
    assert.equal(Y.rememberedYear('4', storage), null, 'another user does not get this year');
    const payload = Buffer.from(JSON.stringify({ user_id: 3 })).toString('base64url');
    store.set('_ca', `h.${payload}.s`);
    assert.equal(Y.tokenUserId(storage), '3');
  });

  test('a leased asset says whether it is already in Scope 1/2', () => {
    const row = { asset_type: 'KV-01', area_m2: '2500', owner_declaration: false };
    assert.equal(check('K3C8-1', { items: [row] }).ok, false, 'the in_scope12 answer is required');
    assert.equal(check('K3C8-1', { items: [{ ...row, in_scope12: 'included' }] }).ok, true);
    const field = q('K3C8-1').fields.find(f => f.id === 'in_scope12');
    assert.deepEqual(field.options.map(o => o.value), ['included', 'not_included']);
  });

  test('the franchise "no data" answer promises no estimate', () => {
    const no = q('K3C14-0').options.find(o => o.value === 'no');
    assert.doesNotMatch(no.label.en, /estimate/i);
    assert.doesNotMatch(no.label.tr, /tahmin/i);
    assert.doesNotMatch(q('K3C14-2').helper.en, /The estimate uses/);
    assert.ok(q('K3C14-2').notCalculated?.en);
  });

  writeFileSync(join(scratch, 'advisorReasons.mjs'), readFileSync(join(repoRoot, 'src/lib/advisorReasons.js'), 'utf-8')
    .replace("'@/lib/carboniq/questions'", "'./questions.mjs'"));
  const R = await import(pathToFileURL(join(scratch, 'advisorReasons.mjs')));
  test('Review page: a franchise "no data" answer is not "not applicable"', () => {
    const flag = (reason, description) => R.advisorReasonText({ question_id: 'K3C14-0', reason_code: reason, description }, false).text;
    // A flag the earlier code filed for "No — no emission data".
    assert.match(flag('k3_category_no', 'K3C14-0: Scope 3 category marked not applicable ("No").'), /applies but was not calculated/);
    assert.match(flag('k3_category_no_data', 'x'), /applies but was not calculated/);
    // The current code's flag for the real "Not applicable" answer.
    assert.match(flag('k3_category_no', 'K3C14-0: Scope 3 category marked not applicable ("Not applicable").'), /marked as not applicable/);
    // Other categories' "No" is unchanged.
    assert.match(R.advisorReasonText({ question_id: 'K3C15-0', reason_code: 'k3_category_no', description: '' }, false).text, /marked as not applicable/);
  });

  test('options without a factor say so', () => {
    const loco = q('3B-1').options.find(o => o.value === 'EQ-3B-22');
    assert.equal(loco.notCalculated, true);
    assert.match(loco.label.en, /recorded, not calculated yet/);
    assert.ok(q('K3C7-0').notCalculated?.en);
  });
  test('question 39 offers one generator; the retired natural gas and portable generators stay valid', () => {
    const opts = q('3A-1').options;
    const offered = Q.selectableOptions(opts, []).map(o => o.value);
    assert.ok(offered.includes('EQ-3A-07'));
    assert.ok(!offered.includes('EQ-3A-08'));
    assert.ok(!offered.includes('EQ-3A-09'));
    assert.equal(opts.find(o => o.value === 'EQ-3A-07').label.en, 'EQ-3A-07 — Generator');
    assert.equal(opts.find(o => o.value === 'EQ-3A-07').label.tr, 'EQ-3A-07 — Jeneratör');
    // An inventory that chose it before still sees it, and the answer validates.
    assert.ok(Q.selectableOptions(opts, ['EQ-3A-08']).some(o => o.value === 'EQ-3A-08'));
    assert.equal(check('3A-1', ['EQ-3A-08']).ok, true);
    assert.ok(Q.selectableOptions(opts, ['EQ-3A-09']).some(o => o.value === 'EQ-3A-09'));
    assert.equal(check('3A-1', ['EQ-3A-09']).ok, true);
  });
  // The server validates with a JSON extract of questions.js; a rule added
  // here but not extracted is enforced in the browser only (ef_market was
  // required in the form for days while the server accepted it missing).
  test('the server schema and labels are regenerated from questions.js', () => {
    const backendData = join(repoRoot, '..', 'carbonless_backend', 'questionnaire', 'data');
    for (const [flag, file] of [[[], 'carboniq_schema.json'], [['--labels'], 'carboniq_labels.json']]) {
      const fresh = execFileSync(process.execPath, [join(repoRoot, 'scripts', 'extract-carboniq-schema.mjs'), ...flag],
        { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
      const committed = readFileSync(join(backendData, file), 'utf-8');
      assert.deepEqual(JSON.parse(committed), JSON.parse(fresh),
        `${file} is stale — run: node scripts/extract-carboniq-schema.mjs ${flag.join(' ')} > ../carbonless_backend/questionnaire/data/${file}`);
    }
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
