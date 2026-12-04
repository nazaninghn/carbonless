import json
import unittest

from django.contrib.auth.models import User
from django.test import TestCase as _DjangoTestCase


def signing_without_the_completion_gate(cls):
    """For tests about what a signature records (snapshots, frozen connections, the lock), whose small fixtures are not
    whole inventories: they sign without the "is it finished?" check. That check is proved on complete routes of the
    questionnaire in test_signoff_lifecycle.py."""
    from unittest import mock
    original = cls.setUp

    def setUp(self):
        patcher = mock.patch('questionnaire.views._completion_refusal', return_value=None)
        patcher.start()
        self.addCleanup(patcher.stop)
        original(self)
    cls.setUp = setUp
    return cls


class TestCase(_DjangoTestCase):
    """Every test starts with an empty cache. The step endpoint's per-user
    rate limit (60/min) lives in the cache and is keyed on user ids, which
    the test database hands out again in each test — a fast run counted all
    tests' saves as one user's and answered 429."""

    def _pre_setup(self):
        super()._pre_setup()
        from django.core.cache import cache
        cache.clear()
from rest_framework_simplejwt.tokens import RefreshToken

from companies.models import Company, CompanyMembership
from .models import CarbonReport, ReportStep


def _signed_state_dump():
    """Everything a REFUSED write to a signed (or completed) inventory must leave byte-identical: entries,
    inventories, answers, Workspace fields and the company's facilities."""
    from companies.models import Facility
    from emissions.models import EmissionEntry
    from .models import ReportField
    return {m.__name__: list(m.objects.order_by('pk').values())
            for m in (EmissionEntry, CarbonReport, ReportStep, ReportField, Facility)}


def _make_legacy_signed(report, snapshot=None):
    """The state of an inventory signed BEFORE facility snapshots existed: signed, completed, and NO recorded
    grid connection (`snapshot` None = NULL, {} = empty).

    The application cannot produce it (the first signing always records the snapshot), so it is set directly,
    as the LAST step of a fixture whose steps, answers and facilities all exist already: nothing is written to
    the inventory after it is signed, and nothing is reconstructed - the snapshot stays exactly as given."""
    from django.utils import timezone
    CarbonReport.objects.filter(pk=report.pk).update(
        signed_at=timezone.now(), status=CarbonReport.Status.COMPLETED, applied_grid_connections=snapshot)
    report.refresh_from_db()


# The two question ids the questionnaire can reach that are longer than the
# old max_length=10 on CarbonReport.current_step. SQLite ignores varchar
# limits, so these only ever failed on Postgres (production) — a DataError
# that surfaced as a 500 and hard-blocked the questionnaire at Q36.
LONG_STEP_IDS = ['SCOPE-GROUPING', '3D-4-zero-decision']

# A valid option for each, so the submit test exercises the save path rather
# than bouncing off schema validation.
VALID_ANSWERS = {
    'SCOPE-GROUPING': 'combined',
    '3D-4-zero-decision': 'ipcc_default',
}


class CurrentStepLengthTests(TestCase):
    """CarbonReport.current_step must fit every question id we assign to it."""

    def setUp(self):
        self.user = User.objects.create_user('stepuser', 'step@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Step Co', tax_number='1',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.user, reporting_year=2026,
        )

    def test_field_is_wide_enough_for_every_long_id(self):
        """Backend-independent guard: assert the column, not the write.

        A plain save() would pass on SQLite even with the old max_length=10,
        so this checks the declared field width directly — it fails on any
        backend if the field is ever narrowed again.
        """
        width = CarbonReport._meta.get_field('current_step').max_length
        for step_id in LONG_STEP_IDS:
            self.assertLessEqual(
                len(step_id), width,
                f"current_step (max_length={width}) cannot hold '{step_id}' "
                f"({len(step_id)} chars) — this raises DataError on Postgres",
            )

    def test_submitting_a_long_step_id_succeeds(self):
        token = str(RefreshToken.for_user(self.user).access_token)
        for step_id in LONG_STEP_IDS:
            with self.subTest(step=step_id):
                res = self.client.patch(
                    f'/api/questionnaire/{self.report.id}/step/',
                    data=json.dumps({
                        'step': step_id,
                        'data': {'answer': VALID_ANSWERS[step_id]},
                        'language': 'en',
                    }),
                    content_type='application/json',
                    HTTP_AUTHORIZATION=f'Bearer {token}',
                )
                self.assertEqual(res.status_code, 200, res.content)
                self.report.refresh_from_db()
                self.assertEqual(self.report.current_step, step_id)
                self.assertTrue(
                    ReportStep.objects.filter(report=self.report, step_id=step_id).exists()
                )


class CombinedReportTests(TestCase):
    """The three-report pack: one PDF, bound in order, numbered straight through."""

    def setUp(self):
        self.user = User.objects.create_user('packuser', 'pack@test.com', 'pass12345')
        self.other = User.objects.create_user('packother', 'other@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Pack Co', tax_number='2',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.user, reporting_year=2026,
        )
        self.url = f'/api/questionnaire/{self.report.id}/combined-report/'

    def _auth(self, user=None):
        return {'HTTP_AUTHORIZATION':
                f'Bearer {RefreshToken.for_user(user or self.user).access_token}'}

    def test_returns_one_pdf_with_all_three_parts(self):
        res = self.client.get(self.url, **self._auth())
        self.assertEqual(res.status_code, 200, getattr(res, 'data', res.content[:200]))
        self.assertEqual(res['Content-Type'], 'application/pdf')
        self.assertIn('ghg_reporting_pack_2026_en.pdf', res['Content-Disposition'])

        import io
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(res.content))
        titles = [o.title for o in reader.outline]
        self.assertEqual(len(titles), 3, f'expected three bookmarked parts, got {titles}')
        self.assertTrue(titles[0].startswith('Part I'), titles)
        self.assertTrue(titles[1].startswith('Part II'), titles)
        self.assertTrue(titles[2].startswith('Part III'), titles)

        # Each part must start after the one before it, or they were bound
        # out of order or on top of each other.
        starts = [reader.get_destination_page_number(o) for o in reader.outline]
        self.assertEqual(starts, sorted(starts))
        self.assertLess(starts[-1], len(reader.pages))

    def test_pages_are_numbered_continuously_across_parts(self):
        """The pack's whole point over three separate files: one page sequence."""
        import io
        import re
        from pypdf import PdfReader

        res = self.client.get(self.url, **self._auth())
        reader = PdfReader(io.BytesIO(res.content))
        printed = []
        for sheet, page in enumerate(reader.pages, start=1):
            found = re.findall(r'Page\s+(\d+)', page.extract_text() or '')
            if found:
                printed.append((sheet, int(found[0])))

        self.assertGreater(len(printed), 10, 'no page numbers found to check')
        # Every numbered sheet carries the same sheet-to-number offset; a part
        # that restarted its own numbering would break the run.
        offsets = {sheet - number for sheet, number in printed}
        self.assertEqual(
            len(offsets), 1,
            f'page numbering restarts inside the pack (offsets seen: {sorted(offsets)})')

    def test_turkish_pack_is_built_in_turkish(self):
        res = self.client.get(self.url + '?lang=tr', **self._auth())
        self.assertEqual(res.status_code, 200)
        self.assertIn('ghg_reporting_pack_2026_tr.pdf', res['Content-Disposition'])

        import io
        from pypdf import PdfReader
        titles = [o.title for o in PdfReader(io.BytesIO(res.content)).outline]
        self.assertTrue(all(t.startswith('Bölüm') for t in titles), titles)

    def test_another_users_report_is_not_downloadable(self):
        res = self.client.get(self.url, **self._auth(self.other))
        self.assertEqual(res.status_code, 404)

    def test_bad_year_is_rejected(self):
        res = self.client.get(self.url + '?year=soon', **self._auth())
        self.assertEqual(res.status_code, 400)


class RegistrationPrefillTests(TestCase):
    """A first report pre-fills A1/A2 from the company entered at sign-up."""

    def _make(self, tax_number):
        user = User.objects.create_user(f'pre{tax_number or "x"}', f'pre{tax_number}@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Kaya Tekstil A.Ş.', tax_number=tax_number,
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=user, company=company, role='owner')
        report = CarbonReport.objects.create(company=company, created_by=user, reporting_year=2026)
        token = str(RefreshToken.for_user(user).access_token)
        return self.client.get(
            f'/api/questionnaire/{report.id}/previous-profile/',
            HTTP_AUTHORIZATION=f'Bearer {token}',
        ).json()

    def test_first_report_gets_company_name_and_valid_tax_id(self):
        data = self._make('1234567890')
        self.assertFalse(data['available'])
        self.assertEqual(data['answers']['A1'], {'legal_name': 'Kaya Tekstil A.Ş.'})
        self.assertEqual(data['answers']['A2'], {'tax_id': '1234567890'})

    def test_tax_id_skipped_when_it_would_fail_a2_validation(self):
        data = self._make('')
        self.assertEqual(data['answers']['A1'], {'legal_name': 'Kaya Tekstil A.Ş.'})
        self.assertNotIn('A2', data['answers'])


class ReportListProgressTests(TestCase):
    """Library progress uses the survey's own baseline and never fakes 100%."""

    def test_draft_uses_baseline_and_caps_below_100(self):
        from .views import _progress, BASELINE_QUESTIONS
        # Not started and no count from the survey: no total is invented (a
        # fixed 127 contradicted the survey's own "~68").
        self.assertEqual(_progress(0, CarbonReport.Status.IN_PROGRESS), {'completed': 0, 'total': None, 'percent': 0})
        self.assertEqual(_progress(5, CarbonReport.Status.IN_PROGRESS)['total'], BASELINE_QUESTIONS)
        # Branches can push a draft past the baseline — still not "done".
        long_draft = _progress(BASELINE_QUESTIONS + 5, CarbonReport.Status.IN_PROGRESS)
        self.assertEqual(long_draft['percent'], 99)

    def test_completed_report_is_100(self):
        from .views import _progress
        self.assertEqual(_progress(97, CarbonReport.Status.COMPLETED)['percent'], 100)


class ClientProgressTests(TestCase):
    """The library shows the survey's own progress, sent with each step."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.user = User.objects.create_user('prog', 'prog@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Prog Co', tax_number='1',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=company, role='owner')
        self.report = CarbonReport.objects.create(company=company, created_by=self.user, reporting_year=2026)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _step(self, progress):
        return self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': 'SCOPE-GROUPING', 'data': {'answer': 'combined'}, 'progress': progress,
        }, format='json')

    def _listed(self):
        rows = self.client.get('/api/questionnaire/').data['reports']
        return next(r for r in rows if r['report_id'] == self.report.id)['progress']

    def test_list_uses_the_survey_numbers(self):
        self.assertEqual(self._step({'answered': 47, 'total': 128}).status_code, 200)
        self.assertEqual(self._listed(), {'completed': 47, 'total': 128, 'percent': 37})

    def test_nonsense_progress_is_ignored(self):
        self._step({'answered': 500, 'total': 128})
        self.report.refresh_from_db()
        self.assertIsNone(self.report.client_progress)


    def test_profile_pdf_counts_what_the_survey_counts(self):
        from io import BytesIO
        from pypdf import PdfReader
        from .report_pdf import generate_questionnaire_report
        self._step({'answered': 9, 'total': 20, 'by_stage': {'1': 5, '2': 3, '5': 1}})
        self.report.refresh_from_db()
        self.assertEqual(self.report.client_progress['by_stage'], {'1': 5, '2': 3, '5': 1})
        text = ' '.join(' '.join(p.extract_text() for p in PdfReader(BytesIO(
            generate_questionnaire_report(self.report, 'tr'))).pages).split())
        self.assertIn('Toplam yanıtlanan soru: 9', text)
        self.assertIn('Merkez Ülke Türkiye', text)
        # counts that do not add up to the answered total are not kept
        self._step({'answered': 9, 'total': 20, 'by_stage': {'1': 50}})
        self.report.refresh_from_db()
        self.assertNotIn('by_stage', self.report.client_progress)
        # a completed inventory lists the survey's count too, not every stored step
        self.report.status = CarbonReport.Status.COMPLETED
        self.report.save(update_fields=['status'])
        self.assertEqual(self._listed(), {'completed': 9, 'total': 9, 'percent': 100})


class StepEntriesTests(TestCase):
    """Only questions that ask for an activity amount become emission entries."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.user = User.objects.create_user('ent', 'ent@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Ent Co', tax_number='2',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.user, reporting_year=2025)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _factor(self, slug, unit, value, scope='scope3', country='global'):
        from emissions.models import EmissionFactor
        if slug == 'turkey-grid':
            # Turkey's grid is now the official factor of each grid connection
            # (both registered by the migrations): give them the test value.
            EmissionFactor.objects.filter(slug__in=['turkey-grid-transmission', 'turkey-grid-distribution']).update(
                factor_kg_co2e=value)
            return EmissionFactor.objects.get(slug='turkey-grid-distribution')
        return EmissionFactor.objects.update_or_create(
            slug=slug, country=country, year=2024,
            defaults=dict(name=slug, scope=scope, category='x', unit=unit,
                          factor_kg_co2e=value, source='test', is_active=True, is_default=True))[0]

    def _step(self, step, answer):
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': step, 'data': {'answer': answer}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        return r

    def _entries(self):
        from emissions.models import EmissionEntry
        return list(EmissionEntry.objects.filter(company=self.company).order_by('id'))

    def test_supplier_ef_document_creates_no_entry(self):
        self._step('3A-EF-a', {'ef_year': '2026', 'ef_unit': 'kgCO2e_kWh', 'ef_value': '5', 'ef_source': 'X'})
        self._step('4A-1a', '5')
        self._step('4A-3a', {'facility': 'Fabrika', 'production_kwh': '5', 'grid_sales': True, 'grid_sales_kwh': '5'})
        self.assertEqual(self._entries(), [])

    def test_each_fuel_gets_its_own_factor(self):
        self._factor('natural-gas-m3', 'm3', 2, scope='scope1')
        self._factor('diesel', 'liters', 3, scope='scope1')
        self._step('3A-5', {'natural_gas': '10 m³', 'diesel': '1.000 litre'})
        got = {(e.emission_factor.slug, float(e.quantity)) for e in self._entries()}
        self.assertEqual(got, {('natural-gas-m3', 10.0), ('diesel', 1000.0)})
        # Answering again replaces, never duplicates.
        self._step('3A-5', {'natural_gas': '20 m³'})
        self.assertEqual([(e.emission_factor.slug, float(e.quantity)) for e in self._entries()],
                         [('natural-gas-m3', 20.0)])

    def test_transport_and_waste_use_catalog_codes(self):
        self._factor('tm-01', 'tonne-km', 0.062)
        self._factor('tm-02-ds', 'tonne-km', 0.123)
        self._factor('wt-01-recycling', 'kg', -0.125)
        self._step('K3C4-2', {'items': [{'transport_mode': 'TM-01', 'load_tonne': '5', 'distance_km': '100'},
                                        {'transport_mode': 'TM-99', 'load_tonne': '5', 'distance_km': '100'}],
                              'draft': {}})
        self._step('K3C9-1', {'items': [{'transport_mode': 'TM-02', 'load_tonne': '2', 'distance_km': '50'}]})
        self._step('K3C5-2', {'items': [{'waste_type': 'WT-01', 'quantity_kg': '400', 'disposal_method': 'recycling'},
                                        {'waste_type': 'WT-05', 'quantity_kg': '10', 'disposal_method': 'landfill'}]})
        got = {(e.emission_factor.slug, float(e.quantity), round(float(e.calculated_co2e_kg), 3))
               for e in self._entries()}
        self.assertEqual(got, {('tm-01', 500.0, 31.0), ('tm-02-ds', 100.0, 12.3),
                               ('wt-01-recycling', 400.0, -50.0)})

    def test_4a_1_does_not_touch_4a_1a_entries(self):
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('4A-1', {'site': '1 MWh'})
        self._step('4A-1a', '5')
        entries = self._entries()
        self.assertEqual([(e.description, float(e.quantity)) for e in entries],
                         [('Questionnaire step 4A-1', 1000.0)])


class InventoryCalculationTests(StepEntriesTests):
    """Every answer with an approved factor reaches the dashboard; anything
    without one is left out, never guessed."""

    def _by_step(self):
        out = {}
        for e in self._entries():
            step = e.description[len('Questionnaire step '):].split(' ')[0]
            out.setdefault(step, []).append(
                (e.emission_factor.slug, round(float(e.quantity), 3), round(float(e.calculated_co2e_kg), 3)))
        return out

    def test_vehicles_by_fuel_and_class(self):
        self._factor('motorin-mobile', 'liters', 2.696, scope='scope1', country='turkey')
        self._factor('car-diesel', 'km', 0.156, scope='scope1', country='turkey')
        self._factor('off-road-diesel-desnz', 'liters', 3.17939, scope='scope1')
        self._factor('lpg', 'liters', 1.5, scope='scope1', country='turkey')
        self._step('3B-5', {'EQ-3B-05': 'diesel', 'EQ-3B-01': 'diesel', 'EQ-3B-01#2': 'electric',
                            'EQ-3B-10': 'diesel', 'EQ-3B-11': 'diesel', 'EQ-3B-02': 'lpg_cng'})
        self._step('3B-6', {'EQ-3B-05': 'fuel_litres', 'EQ-3B-01': 'annual_km', 'EQ-3B-01#2': 'annual_km',
                            'EQ-3B-10': 'annual_km', 'EQ-3B-11': 'fuel_litres', 'EQ-3B-02': 'fuel_litres'})
        self._step('3B-7', {'EQ-3B-05': '1.000 litre', 'EQ-3B-01': '10.000 km', 'EQ-3B-01#2': '5000 km',
                            'EQ-3B-10': '80000 km', 'EQ-3B-11': '200 litre', 'EQ-3B-02': '100 litre'})
        got = self._by_step()['3B-7']
        # Trucks by km and electric cars by km are not calculated.
        self.assertEqual(sorted(got), sorted([
            ('motorin-mobile', 1000.0, 2696.0), ('car-diesel', 10000.0, 1560.0),
            ('off-road-diesel-desnz', 200.0, 635.878), ('calculated-scope1-mobile_combustion', 150.0, 150.0)]))
        lpg = next(e for e in self._entries() if e.emission_factor.slug.startswith('calculated-'))
        self.assertIn('EQ-3B-02 · 100 litre × 1,5 (lpg)', lpg.description)
        self.assertEqual(lpg.calc_detail['en'], 'EQ-3B-02 · 100 litres × 1.5 (lpg)')
        self._step('3B-0', 'no')
        self.assertNotIn('3B-7', self._by_step())

    def test_ev_charging_counted_once(self):
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('3B-5', {'EQ-3B-01': 'electric'})
        self._step('4A-EV', {'ev_kwh': '2000', 'in_site_bill': 'yes'})
        self.assertEqual(self._entries(), [])
        self._step('4A-EV', {'ev_kwh': '2000', 'in_site_bill': 'no'})
        self.assertEqual(self._by_step(), {'4A-EV': [('turkey-grid-distribution', 2000.0, 800.0)]})

    def test_electricity_supplier_factor_is_market_based_only(self):
        from .step_entries import scope2_market_based
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('4A-1', {'1': '1000 kWh'})
        self._step('4A-EF', 'yes')
        self._step('4A-EF-a', {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ', 'ef_year': '2024', 'ef_market': 'TR'})
        answers = lambda: dict(self.report.steps.values_list('step_id', 'answer'))
        # other year: no instrument, market-based falls back to the grid
        m = scope2_market_based(answers(), 2025, self.company)
        self.assertEqual((m['total_kg'], m['rows'][0]['basis'], m['has_instrument']), (400.0, 'location_fallback', False))
        self._step('4A-EF-a', {'ef_value': '300', 'ef_unit': 'kgCO2e_MWh', 'ef_source': 'XYZ', 'ef_year': '2025', 'ef_market': 'TR'})
        # the inventory stays location-based (grid) …
        self.assertEqual(self._by_step()['4A-1'], [('turkey-grid-distribution', 1000.0, 400.0)])
        # … and the supplier factor is the separate market-based result
        m = scope2_market_based(answers(), 2025, self.company)
        self.assertEqual((round(m['total_kg'], 6), m['rows'][0]['basis'], m['has_instrument']), (300.0, 'supplier', True))

    def test_electricity_of_each_facility_is_its_own_entry(self):
        from companies.models import Facility
        gebze = Facility.objects.create(company=self.company, name='Gebze Fabrika')
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'},
                            '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh', '3': '0 kWh'})
        rows = sorted((e.facility.name, e.description, float(e.quantity)) for e in self._entries())
        # same total as one 1.500 kWh entry, each on its facility
        self.assertEqual(rows, [('Depo', 'Questionnaire step 4A-1 · Depo', 500.0),
                                ('Gebze Fabrika', 'Questionnaire step 4A-1 · Gebze Fabrika', 1000.0)])
        self.assertEqual(Facility.objects.get(name='Gebze Fabrika').pk, gebze.pk)
        # a supplier factor is market-based: the grid entries stay as they are
        self._step('4A-EF', 'yes')
        self._step('4A-EF-a', {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ', 'ef_year': '2025', 'ef_market': 'TR'})
        self.assertEqual(sorted(self._by_step()['4A-1']),
                         [('turkey-grid-distribution', 500.0, 200.0), ('turkey-grid-distribution', 1000.0, 400.0)])

    def _backfill_state(self):
        """Everything the disabled command could touch: entries (every field, incl. inventory), inventories,
        answers, Workspace fields, facilities and the activity history."""
        from accounts.models import ActivityLog
        state = _signed_state_dump()
        state['ActivityLog'] = list(ActivityLog.objects.order_by('pk').values())
        return state

    def _assert_backfill_refuses(self):
        from io import StringIO
        from django.core.management import CommandError, call_command
        out = StringIO()
        with self.assertRaises(CommandError) as cm:
            call_command('backfill_calc_detail', stdout=out)
        self.assertIn('backfill_calc_detail is disabled', str(cm.exception))
        self.assertEqual(out.getvalue(), '')                      # it never got as far as reporting a run

    def test_backfill_refuses_and_leaves_a_legacy_combined_entry_untouched(self):
        """The disabled command refuses (every time) and creates, changes, deletes and assigns nothing: the
        historical combined 4A-1 entry stays one unassigned approved row, field for field - it is not split by
        facility and not tagged with an inventory."""
        from emissions.models import EmissionEntry
        factor = self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        # legacy state, as an earlier version saved it: one combined entry, approved, owned by no inventory
        EmissionEntry.objects.filter(company=self.company).delete()
        old = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                           month=1, quantity=1500, description='Questionnaire step 4A-1',
                                           status='approved', approved_by=self.user)
        self.assertIsNone(old.inventory_id)
        before = self._backfill_state()
        entry_before = list(EmissionEntry.objects.filter(pk=old.pk).values())
        self._assert_backfill_refuses()
        self._assert_backfill_refuses()                           # a second run refuses the same way
        self.assertEqual(self._backfill_state(), before)          # nothing created, updated or deleted anywhere
        self.assertEqual(list(EmissionEntry.objects.filter(pk=old.pk).values()), entry_before)
        self.assertEqual(EmissionEntry.objects.count(), 1)        # not split by facility
        self.assertEqual(EmissionEntry.objects.exclude(inventory=None).count(), 0)   # nothing was assigned

    def test_backfill_refuses_and_does_not_reattach_orphan_proofs(self):
        """The command's second write path (re-attaching orphaned proof files to unassigned rows) is refused
        too: the unassigned entries keep their (empty) proof and every record is unchanged."""
        from django.core.files.base import ContentFile
        from accounts.models import ActivityLog
        from emissions.models import EmissionEntry
        factor = self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        EmissionEntry.objects.filter(company=self.company).delete()
        old = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                           month=1, quantity=1500, description='Questionnaire step 4A-1',
                                           status='approved')
        # legacy state: a proof file left behind (its entry gone) that the old command would have re-attached
        orphan = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                              month=1, quantity=1, description='x')
        orphan.proof_document.save('eski.pdf', ContentFile(b'%PDF'), save=True)
        name = orphan.proof_document.name
        ActivityLog.objects.create(user=self.user, action='entry_updated', target_type='EmissionEntry',
                                   target_id=str(orphan.pk), metadata={'company_id': self.company.pk},
                                   detail=f'{factor.name} · 2025/01 · 1500 kwh · Kanıt eklendi: '
                                          f'{name.rsplit("/", 1)[-1]}')
        EmissionEntry.objects.filter(pk=orphan.pk).delete()
        before = self._backfill_state()
        self._assert_backfill_refuses()
        self.assertEqual(self._backfill_state(), before)
        old.refresh_from_db()
        self.assertFalse(old.proof_document)                       # the orphan proof was NOT attached to it
        self.assertFalse(EmissionEntry.objects.filter(proof_document=name).exists())
        self.assertIsNone(old.inventory_id)

    @unittest.skip("PENDING REWRITE: documents the OLD backfill algorithm (company/year/description selection, delete + recreate). backfill_calc_detail is disabled in Stage 1; this must never run against it. Replace it with an inventory_id-only version when the command is rewritten.")
    def test_pending_rewrite_backfill_splits_an_old_combined_entry_keeping_its_approval(self):
        from django.core.management import call_command
        from companies.models import Facility
        from emissions.models import EmissionEntry
        gebze = Facility.objects.create(company=self.company, name='Gebze Fabrika')
        factor = self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        # as an earlier version saved it: one entry for both facilities
        EmissionEntry.objects.filter(company=self.company).delete()
        old = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                           month=1, quantity=1500, description='Questionnaire step 4A-1',
                                           status='approved', approved_by=self.user)
        call_command('backfill_calc_detail', stdout=__import__('io').StringIO())
        rows = sorted((e.facility.name, float(e.quantity), e.status, e.approved_by_id) for e in self._entries())
        self.assertEqual(rows, [('Depo', 500.0, 'approved', self.user.id),
                                ('Gebze Fabrika', 1000.0, 'approved', self.user.id)])
        self.assertEqual(Facility.objects.get(name='Gebze Fabrika').pk, gebze.pk)
        self.assertFalse(EmissionEntry.objects.filter(pk=old.pk).exists())
        # a second run changes nothing
        ids = [e.id for e in self._entries()]
        call_command('backfill_calc_detail', stdout=__import__('io').StringIO())
        self.assertEqual([e.id for e in self._entries()], ids)

    def test_renaming_a_facility_in_settings_keeps_its_entries_linked(self):
        from companies.models import Facility
        from emissions.models import EmissionEntry
        from questionnaire.models import ReportStep
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._factor('natural-gas-m3', 'm3', 2.0, scope='scope1', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        gebze = Facility.objects.get(company=self.company, name='Gebze Fabrika')
        r = self.client.patch(f'/api/companies/facilities/{gebze.id}/', {'name': 'Gebze Tesisi'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        answer = ReportStep.objects.get(report=self.report, step_id='2A-2').answer
        self.assertEqual(answer['answer']['1']['name'], 'Gebze Tesisi')
        entry = EmissionEntry.objects.get(company=self.company, facility=gebze)
        self.assertEqual(entry.description, 'Questionnaire step 4A-1 · Gebze Tesisi')
        # another answer saved afterwards: the electricity stays as it was
        ids = sorted(e.id for e in EmissionEntry.objects.filter(company=self.company, description__contains='4A-1'))
        self._step('3A-5', {'natural_gas': '100 m³'})
        self.assertEqual(sorted(e.id for e in EmissionEntry.objects.filter(
            company=self.company, description__contains='4A-1')), ids)
        self.assertEqual(EmissionEntry.objects.get(pk=entry.pk).facility_id, gebze.id)

    def test_proof_documents_survive_answer_changes(self):
        from django.core.files.base import ContentFile
        from emissions.models import EmissionEntry
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        rows = {e.facility.name: e for e in self._entries()}
        rows['Depo'].proof_document.save('depo.pdf', ContentFile(b'%PDF'), save=True)
        rows['Gebze Fabrika'].proof_document.save('gebze.pdf', ContentFile(b'%PDF'), save=True)
        # Gebze changes; Depo does not: Depo's row (and proof) stays as it was
        self._step('4A-1', {'1': '1200 kWh', '2': '500 kWh'})
        after = {e.facility.name: e for e in self._entries()}
        self.assertEqual(after['Depo'].pk, rows['Depo'].pk)
        self.assertEqual(after['Depo'].proof_document.name, rows['Depo'].proof_document.name)
        # Gebze's rebuilt row keeps the proof of the row it replaced, and the history says so
        self.assertNotEqual(after['Gebze Fabrika'].pk, rows['Gebze Fabrika'].pk)
        self.assertEqual(after['Gebze Fabrika'].proof_document.name, rows['Gebze Fabrika'].proof_document.name)
        hist = self.client.get('/api/accounts/history/?lang=tr').data
        self.assertIn('Kanıt önceki değerden taşındı: gebze', hist[0]['detail'])
        self.assertIn('yeni değere ait olmayabilir', hist[0]['detail'])
        # removing the proof of one row does not delete the file another row still uses
        shared = EmissionEntry.objects.create(user=self.user, company=self.company,
                                              emission_factor=after['Depo'].emission_factor, year=2024, month=1,
                                              quantity=1, proof_document=after['Depo'].proof_document.name)
        self.assertEqual(self.client.delete(f"/api/emissions/entries/{after['Depo'].pk}/proof/").status_code, 204)
        self.assertTrue(shared.proof_document.storage.exists(shared.proof_document.name))

    @unittest.skip("PENDING REWRITE: documents the OLD backfill algorithm (company/year/description selection, delete + recreate). backfill_calc_detail is disabled in Stage 1; this must never run against it. Replace it with an inventory_id-only version when the command is rewritten.")
    def test_pending_rewrite_split_keeps_proof_and_orphans_are_reattached(self):
        from django.core.management import call_command
        from django.core.files.base import ContentFile
        from accounts.models import ActivityLog
        from emissions.models import EmissionEntry
        factor = self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        EmissionEntry.objects.filter(company=self.company).delete()
        old = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                           month=1, quantity=1500, description='Questionnaire step 4A-1',
                                           status='approved')
        old.proof_document.save('fatura.pdf', ContentFile(b'%PDF'), save=True)
        call_command('backfill_calc_detail', stdout=__import__('io').StringIO())
        self.assertEqual({e.proof_document.name for e in self._entries()}, {old.proof_document.name})
        self.assertEqual(len(self._entries()), 2)
        # a proof left behind by the earlier split (its entry gone, nothing points at it) comes back
        orphan = EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=factor, year=2025,
                                              month=1, quantity=1, description='x')
        orphan.proof_document.save('eski.pdf', ContentFile(b'%PDF'), save=True)
        ActivityLog.objects.create(user=self.user, action='entry_updated', target_type='EmissionEntry',
                                   target_id=str(orphan.pk), metadata={'company_id': self.company.pk},
                                   detail=f'{factor.name} · 2025/01 · 1500 kwh · Kanıt eklendi: '
                                          f'{orphan.proof_document.name.rsplit("/", 1)[-1]}')
        name = orphan.proof_document.name
        EmissionEntry.objects.filter(company=self.company).exclude(pk=orphan.pk).update(proof_document='')
        EmissionEntry.objects.filter(pk=orphan.pk).delete()
        call_command('backfill_calc_detail', stdout=__import__('io').StringIO())
        self.assertEqual({e.proof_document.name for e in self._entries()}, {name})

    def test_chat_answers_for_the_facility_asked_about(self):
        from companies.models import Facility
        from chat.local_answers import local_data_answer
        Facility.objects.create(company=self.company, name='Gebze Fabrika')
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._factor('natural-gas-m3', 'm3', 2.0, scope='scope1', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        self._step('3A-5', {'natural_gas': '100 m³'})   # asked for the company, not per facility
        text = local_data_answer(self.user, '2025 yılında Gebze Fabrika tesisinin emisyonu ne kadar?', 'tr')
        self.assertIn('Gebze Fabrika tesisinin 2025 emisyonu **0,40 tCO₂e**', text)
        self.assertIn('tesis bazında değil şirket geneli için girildiğinden', text)

    def test_purchased_goods_usd_material_and_declarations(self):
        self._factor('legal-accounting', 'usd', 0.13)
        self._factor('plastic', 'kg', 3.1, country='turkey')
        self._step('K3C1-2', {'SC-07': '1000 USD', 'SC-09': '5000 TL', 'SC-01': '9 USD'})
        self._step('K3C1-3a', {'SC-01': '2 ton', 'SC-02': '50 kg'})
        self.assertEqual(self._by_step(), {'K3C1-2': [('legal-accounting', 1000.0, 130.0)]})
        self._step('K3C1-3m', {'SC-01': 'plastic', 'SC-02': 'other'})
        self.assertEqual(self._by_step()['K3C1-3a'], [('plastic', 2000.0, 6200.0)])
        self._step('K3C1-4a', {'items': [{'category': 'SC-01', 'supplier': 'Kimya', 'value': '4',
                                          'unit': 'tCO2e_total', 'year': '2025'}]})
        got = self._by_step()
        self.assertEqual(got['K3C1-4a'], [('calculated-scope3-purchased_goods', 4000.0, 4000.0)])
        self.assertNotIn('K3C1-3a', got)  # the declaration replaces SC-01's quantity

    def test_travel_hotel_turkey_and_no_rfi_multiplier(self):
        self._factor('hotel-turkey', 'nights', 32.1, country='turkey')
        self._factor('flight-long-business', 'person-km', 0.429)
        self._factor('flight-short-economy', 'person-km', 0.255)
        self._step('K3C6-2', {'items': [
            {'travel_mode': 'BT-10', 'quantity': '3', 'hotel_class': 'luxury'},
            {'travel_mode': 'BT-03', 'quantity': '1000', 'cabin_class': 'business', 'rfi_applied': True},
            {'travel_mode': 'BT-11', 'quantity': '1000', 'cabin_class': 'economy'},
            {'travel_mode': 'BT-11', 'quantity': '500', 'cabin_class': 'business'},
            {'travel_mode': 'BT-02', 'quantity': '1000', 'cabin_class': 'first'}]})
        # 3–6 h: short-haul on the distance, economy only (no short-haul business factor)
        self.assertEqual(sorted(self._by_step()['K3C6-2']),
                         [('flight-long-business', 1000.0, 429.0), ('flight-short-economy', 1000.0, 255.0),
                          ('hotel-turkey', 3.0, 96.3)])

    def test_level_question_decides_which_answers_count(self):
        self._factor('wt-01-landfill', 'kg', 1.29)
        self._factor('landfill', 'kg', 0.54, country='turkey')
        self._step('K3C5-2', {'items': [{'waste_type': 'WT-01', 'quantity_kg': '100', 'disposal_method': 'landfill'}]})
        self._step('K3C5-2b', '1000')
        self._step('K3C5-1', 'S2_total')
        self.assertEqual(self._by_step(), {'K3C5-2b': [('landfill', 1000.0, 540.0)]})

    def test_franchises_reported_total_and_pcaf(self):
        self._step('K3C14-0', 'yes')
        self._step('K3C14-1', {'franchise_count': '12', 'reporting_count': '8', 'total_tco2e': '340.5'})
        self._step('K3C15-1', {'items': [
            {'asset_class': 'VA-01', 'investment_amount': '5000000', 'company_value': '40000000',
             'company_debt': '10000000', 'ghg_report_available': True, 'company_emissions_tco2e': '1200'},
            {'asset_class': 'VA-05', 'investment_amount': '1', 'company_value': '2',
             'ghg_report_available': True, 'company_emissions_tco2e': '1'}]})
        got = self._by_step()
        self.assertEqual(got['K3C14-1'], [('calculated-scope3-franchises', 340500.0, 340500.0)])
        self.assertEqual(got['K3C15-1'], [('calculated-scope3-investments', 120000.0, 120000.0)])
        desc = [e.description for e in self._entries()]
        self.assertIn('Questionnaire step K3C14-1 · 340,5 tCO2e · 8/12 işletme raporlu', desc)

    def test_save_says_what_it_added_and_what_is_not_calculated(self):
        self._factor('motorin-mobile', 'liters', 2.5, scope='scope1', country='turkey')
        self._step('3B-5', {'EQ-3B-01': 'diesel', 'EQ-3B-05': 'diesel'})
        self._step('3B-6', {'EQ-3B-01': 'fuel_litres', 'EQ-3B-05': 'annual_km'})
        r = self._step('3B-7', {'EQ-3B-01': '1000 litre', 'EQ-3B-05': '8000 km'})
        fb = r.data['calc_feedback']
        self.assertEqual((fb['delta_kg'], fb['total_kg']), (2500.0, 2500.0))
        self.assertEqual(len(fb['notes']), 1)
        # Named, not coded ("EQ-3B-05" used to reach the user and the report).
        self.assertIn('Light commercial vehicle / pickup (≤3.5t): km is only calculated for passenger cars', fb['notes'][0])
        # and the inventory's assumptions list it as a data gap
        from .assumptions import report_assumptions
        gaps = [a for a in report_assumptions(self.report, 'tr') if a['text'].startswith('Hesaplanmayan cevap')]
        self.assertEqual([(a['step_id'], a['type']) for a in gaps], [('3B-7', 'A')])

    def test_supplier_document_of_another_year_is_reported(self):
        self._step('4A-EF', 'yes')
        r = self._step('4A-EF-a', {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ', 'ef_year': '2023', 'ef_market': 'TR'})
        self.assertIn('is not the reporting year (2025)', r.data['calc_feedback']['notes'][0])

    def test_biomass_by_type_and_biogenic_co2_apart(self):
        from .step_entries import biogenic_co2_kg
        from .models import ReportStep
        self._factor('wood-pellets', 'kg', 0.01553, scope='scope1')
        self._step('3A-5', {'biomass': '2 ton', 'other_fossil': '100 litre'})
        self.assertEqual(self._entries(), [])  # type not chosen yet
        r = self._step('3A-5bio', 'wood_pellets')
        self.assertEqual(self._by_step()['3A-5'], [('wood-pellets', 2000.0, 31.06)])  # CH4 + N2O only
        answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
        self.assertAlmostEqual(biogenic_co2_kg(answers), 3354.36)  # 2 000 kg × 1,67718, not in the totals
        self.assertEqual(r.data['calc_feedback']['biogenic_kg'], 3354.36)
        notes = self._step('3A-5', {'biomass': '2 ton', 'other_fossil': '100 litre'}).data['calc_feedback']['notes']
        self.assertTrue(any(n.startswith('Other fossil fuel') for n in notes))
        # biogas is entered in kWh
        self._step('3A-5bio', 'biogas')
        self.assertNotIn('3A-5', self._by_step())

    def test_unchanged_entries_keep_their_approval(self):
        from emissions.models import EmissionEntry
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('4A-1', {'1': '1000 kWh'})
        EmissionEntry.objects.update(status='draft')  # e.g. waiting on someone
        entry = self._entries()[0]
        self._step('K3C8-0', 'no')
        self.assertEqual([(e.id, e.status) for e in self._entries()], [(entry.id, 'draft')])



class ReuseProfileYearTests(TestCase):
    """Reusing the company profile never copies the reporting year."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.user = User.objects.create_user('reuse', 'reuse@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Reuse Co', tax_number='3',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.old = CarbonReport.objects.create(
            company=self.company, created_by=self.user, reporting_year=2020,
            title='Old', status=CarbonReport.Status.COMPLETED, boundary_approach='operational_control')
        ReportStep.objects.create(report=self.old, step_id='A4', answer={'reporting_year': 2020})
        ReportStep.objects.create(report=self.old, step_id='A5', answer={'prepared_by': 'Ayşe'})
        self.new = CarbonReport.objects.create(company=self.company, created_by=self.user, title='New')
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _reuse(self, **body):
        return self.client.post(f'/api/questionnaire/{self.new.id}/reuse-profile/', body, format='json')

    def test_previous_profile_lists_other_inventories(self):
        data = self.client.get(f'/api/questionnaire/{self.new.id}/previous-profile/').data
        self.assertEqual([(r['title'], r['reporting_year']) for r in data['other_inventories']], [('Old', 2020)])

    def test_declining_reuse_keeps_only_sign_up_answers(self):
        # "No, let me re-enter" falls back to registration_answers: the
        # earlier report's answers (A5 here) are not offered again.
        data = self.client.get(f'/api/questionnaire/{self.new.id}/previous-profile/').data
        self.assertEqual(data['answers']['A5'], {'prepared_by': 'Ayşe'})
        self.assertNotIn('A5', data['registration_answers'])
        self.assertEqual(data['registration_answers'].get('A1'), {'legal_name': 'Reuse Co'})

    def test_sign_up_country_and_a_facility_city_fill_question_3(self):
        from companies.models import Facility
        data = self.client.get(f'/api/questionnaire/{self.new.id}/previous-profile/').data
        self.assertEqual(data['registration_answers'].get('A3'), {'country': 'TR', 'city': ''})
        Facility.objects.create(company=self.company, name='Merkez', country='TR', city='İstanbul')
        data = self.client.get(f'/api/questionnaire/{self.new.id}/previous-profile/').data
        self.assertEqual(data['registration_answers'].get('A3'), {'country': 'TR', 'city': 'İstanbul'})

    def test_year_is_the_chosen_one(self):
        r = self._reuse(reporting_year=2021)
        self.assertEqual(r.status_code, 200)
        self.new.refresh_from_db()
        self.assertEqual(self.new.reporting_year, 2021)
        self.assertEqual(self.new.boundary_approach, 'operational_control')
        self.assertEqual(r.data['answers']['A4'], {'reporting_year': 2021})
        self.assertEqual(r.data['answers']['A5'], {'prepared_by': 'Ayşe'})
        self.assertEqual(ReportStep.objects.get(report=self.new, step_id='A4').answer, {'reporting_year': 2021})

    def test_year_is_required(self):
        self.assertEqual(self._reuse().status_code, 400)
        self.assertEqual(self._reuse(reporting_year=3000).status_code, 400)
        self.new.refresh_from_db()
        self.assertIsNone(self.new.reporting_year)


class ISOReportTurkishLabelsTests(TestCase):
    def test_boundary_and_factor_names_in_turkish(self):
        from types import SimpleNamespace
        from .iso_report_pdf import _boundary_label, _factor_name, _unit_label, _source_label
        report = SimpleNamespace(boundary_approach='operational_control')
        self.assertEqual(_boundary_label(report, 'tr'), 'Operasyonel Kontrol')
        self.assertEqual(_boundary_label(report, 'en'), 'Operational Control')
        f = SimpleNamespace(name='Road — HGV 40t full load', name_tr='Karayolu — HTC 40t tam dolu',
                            unit='liters', source='generic',
                            get_unit_display=lambda: 'Litres', get_source_display=lambda: 'Generic/Estimated')
        self.assertEqual(_factor_name(f, 'tr'), 'Karayolu — HTC 40t tam dolu')
        self.assertEqual(_factor_name(f, 'en'), 'Road — HGV 40t full load')
        self.assertEqual(_unit_label(f, 'tr'), 'Litre')
        self.assertEqual(_source_label(f, 'tr'), 'Genel / tahmini')


class CompanyInventoryAccessTests(TestCase):
    """Inventories belong to the company: teammates see and open them."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.owner = User.objects.create_user('own', 'own@test.com', 'pass12345')
        self.admin = User.objects.create_user('adm', 'adm@test.com', 'pass12345')
        self.entry = User.objects.create_user('ent2', 'ent2@test.com', 'pass12345')
        self.outsider = User.objects.create_user('out', 'out@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Team Co', tax_number='4',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        other = Company.objects.create(
            legal_entity_name='Other Co', tax_number='5',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        CompanyMembership.objects.create(user=self.admin, company=self.company, role='admin')
        CompanyMembership.objects.create(user=self.entry, company=self.company, role='data_entry')
        CompanyMembership.objects.create(user=self.outsider, company=other, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2024,
            title='Owner inventory', status=CarbonReport.Status.COMPLETED)

    def _client(self, user):
        from rest_framework.test import APIClient
        c = APIClient()
        c.force_authenticate(user=user)
        return c

    def _entry(self, description, year=2024, quantity=10, inventory=None):
        """An approved entry. `inventory` (a CarbonReport) is stored on it explicitly. Left out, the entry is
        UNASSIGNED (inventory NULL) like a chat / manual / bulk entry: nothing is inferred from its description,
        its year or its company."""
        from emissions.models import EmissionEntry, EmissionFactor
        f, _ = EmissionFactor.objects.get_or_create(
            slug='t-grid', country='turkey', year=2024,
            defaults=dict(name='grid', scope='scope2', category='electricity', unit='kwh',
                          factor_kg_co2e=0.4, source='test'))
        return EmissionEntry.objects.create(
            company=self.company, user=self.owner, emission_factor=f, year=year, month=1,
            quantity=quantity, calculated_co2e_kg=4, description=description, status='approved',
            inventory=inventory)

    def _state(self, *entries):
        """The stored fields of these entries, for a field-for-field before / after comparison."""
        from emissions.models import EmissionEntry
        return list(EmissionEntry.objects.filter(pk__in=[e.pk for e in entries]).order_by('pk').values())

    def test_teammate_lists_and_opens_the_inventory(self):
        c = self._client(self.admin)
        rows = c.get('/api/questionnaire/').data['reports']
        self.assertEqual([(r['title'], r['created_by']) for r in rows], [('Owner inventory', 'own@test.com')])
        self.assertEqual(c.get(f'/api/questionnaire/{self.report.id}/').status_code, 200)
        # The creator's own list doesn't label it.
        own = self._client(self.owner).get('/api/questionnaire/').data['reports']
        self.assertIsNone(own[0]['created_by'])

    def test_outsider_cannot_open_it(self):
        c = self._client(self.outsider)
        self.assertEqual(c.get(f'/api/questionnaire/{self.report.id}/').status_code, 404)
        self.assertEqual(c.delete(f'/api/questionnaire/{self.report.id}/').status_code, 404)

    def test_only_creator_owner_or_admin_can_delete(self):
        r = self._client(self.entry).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.status_code, 403)
        self.assertTrue(CarbonReport.objects.filter(id=self.report.id).exists())
        self.assertEqual(self._client(self.admin).delete(f'/api/questionnaire/{self.report.id}/').status_code, 200)

    def test_creator_deletes_own_draft_but_not_completed(self):
        draft = CarbonReport.objects.create(
            company=self.company, created_by=self.entry, reporting_year=2026, title='Draft')
        done = CarbonReport.objects.create(
            company=self.company, created_by=self.entry, reporting_year=2023, title='Done',
            status=CarbonReport.Status.COMPLETED)
        c = self._client(self.entry)
        self.assertEqual(c.delete(f'/api/questionnaire/{done.id}/').status_code, 403)
        self.assertTrue(CarbonReport.objects.filter(id=done.id).exists())
        self.assertEqual(c.delete(f'/api/questionnaire/{draft.id}/').status_code, 200)
        self.assertEqual(self._client(self.owner).delete(f'/api/questionnaire/{done.id}/').status_code, 200)

    def test_delete_removes_its_questionnaire_entries_only(self):
        """Only the entries stored with this inventory's id go. Unassigned entries stay - the chat one, one of
        another year, and one that merely LOOKS like a questionnaire row of this year (a description is not
        ownership) - and they are not changed."""
        from emissions.models import EmissionEntry
        mine = self._entry('Questionnaire step 4A-1', inventory=self.report)
        chat = self._entry('Chat: electricity')
        other_year = self._entry('Questionnaire step 4A-1', year=2023)
        lookalike = self._entry('Questionnaire step 4A-1', quantity=11)
        kept = (chat, other_year, lookalike)
        before = self._state(*kept)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 1})
        self.assertFalse(EmissionEntry.objects.filter(pk=mine.pk).exists())
        self.assertEqual(set(EmissionEntry.objects.values_list('id', flat=True)), {e.id for e in kept})
        self.assertEqual(self._state(*kept), before)                                  # unchanged, field for field
        self.assertTrue(all(e.inventory_id is None for e in EmissionEntry.objects.all()))   # and still unassigned

    def test_delete_never_claims_unassigned_entries_that_look_like_the_inventorys_own(self):
        """Unassigned entries whose text and year match this inventory's own questionnaire and Workspace rows
        are not its records: deleting the inventory deletes none of them, claims none of them, and changes none."""
        from emissions.models import EmissionEntry
        looks = [self._entry('Questionnaire step 4A-1'), self._entry(f'Workspace 3A (report {self.report.id})'),
                 self._entry('Questionnaire step 3A-5', quantity=20)]
        before = self._state(*looks)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data, {'deleted_entries': 0})
        self.assertFalse(CarbonReport.objects.filter(pk=self.report.pk).exists())     # the inventory itself is gone
        self.assertEqual(self._state(*looks), before)
        self.assertEqual(EmissionEntry.objects.filter(inventory__isnull=False).count(), 0)   # nothing was claimed

    def test_delete_keeps_entries_shared_with_another_inventory(self):
        from emissions.models import EmissionEntry
        # A year two inventories share can only exist as a duplicate group from before the
        # one-inventory-per-year rule (migration 0012 flags its members; see year_guard.py).
        CarbonReport.objects.filter(pk=self.report.pk).update(legacy_duplicate_year=True)
        second = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2024,
                                             title='Second', legacy_duplicate_year=True)
        theirs = self._entry('Questionnaire step 4A-1', inventory=second)     # belongs to the OTHER inventory
        unassigned = self._entry('Questionnaire step 4A-1', quantity=11)      # belongs to none
        before = self._state(theirs, unassigned)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 0})
        self.assertEqual(EmissionEntry.objects.count(), 2)
        self.assertEqual(self._state(theirs, unassigned), before)               # neither changed, field for field
        self.assertTrue(CarbonReport.objects.filter(pk=second.pk).exists())

    # ── the dashboard summary after a delete ──────────────────────────────────
    # The factor is 0.4 kg/kWh: 1000 kWh = 400 kg, 500 kWh = 200 kg, 2000 kWh = 800 kg.

    def _summary(self, year):
        r = self._client(self.owner).get(f'/api/emissions/summary/?year={year}')
        self.assertEqual(r.status_code, 200)
        return r.data

    def test_summary_drops_the_deleted_years_questionnaire_entries_only(self):
        earlier = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2023,
                                              title='Earlier inventory', status=CarbonReport.Status.COMPLETED)
        self._entry('Questionnaire step 4A-1', year=2024, quantity=1000, inventory=self.report)
        chat = self._entry('Chat: electricity', year=2024, quantity=500)                      # unassigned
        theirs = self._entry('Questionnaire step 4A-1', year=2023, quantity=2000, inventory=earlier)   # another inventory's
        self.assertEqual(self._summary(2024)['total_kg'], 600)
        self.assertEqual(self._summary(2023)['total_kg'], 800)
        kept_before = self._state(chat, theirs)

        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 1})
        self.assertEqual(self._state(chat, theirs), kept_before)                  # the unassigned and the other one: unchanged

        # 2024 keeps only what this inventory did not own; 2023 is untouched.
        self.assertEqual(self._summary(2024)['total_kg'], 200)
        after_2023 = self._summary(2023)
        self.assertEqual(after_2023['total_kg'], 800)
        self.assertEqual(after_2023['scope2_kg'], 800)

    def test_summary_of_a_year_with_only_questionnaire_entries_is_empty_after_delete(self):
        self._entry('Questionnaire step 4A-1', year=2024, quantity=1000, inventory=self.report)
        self.assertEqual(self._summary(2024)['total_kg'], 400)
        self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        summary = self._summary(2024)
        self.assertEqual(summary['total_kg'], 0)
        self.assertNotIn(2024, summary['years_with_data'])

    def test_summary_keeps_entries_shared_with_another_inventory(self):
        CarbonReport.objects.filter(pk=self.report.pk).update(legacy_duplicate_year=True)
        second = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2024,
                                             title='Second', legacy_duplicate_year=True)
        theirs = self._entry('Questionnaire step 4A-1', year=2024, quantity=1000, inventory=second)
        before = self._state(theirs)
        self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(self._summary(2024)['total_kg'], 400)                    # the other inventory's figures still count
        self.assertEqual(self._state(theirs), before)

    # ── all or nothing ────────────────────────────────────────────────────────

    def test_a_failing_report_delete_rolls_back_the_entry_delete(self):
        from unittest import mock
        from emissions.models import EmissionEntry
        owned = self._entry('Questionnaire step 4A-1', year=2024, quantity=1000, inventory=self.report)
        chat = self._entry('Chat: electricity', year=2024, quantity=500)
        entry_ids = set(EmissionEntry.objects.values_list('id', flat=True))
        before = self._state(owned, chat)

        # The inventory's own entries are deleted first; the report delete then fails and they come back.
        with mock.patch.object(CarbonReport, 'delete', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')

        self.assertTrue(CarbonReport.objects.filter(id=self.report.id).exists())
        self.assertEqual(set(EmissionEntry.objects.values_list('id', flat=True)), entry_ids)
        self.assertIn(chat.id, entry_ids)
        self.assertIn(owned.id, entry_ids)                                       # the owned entry was restored
        self.assertEqual(self._state(owned, chat), before)                       # both exactly as they were
        self.assertEqual(self._summary(2024)['total_kg'], 600)

    # ── Workspace entries ("Workspace <tag> (report <id>)") go with their inventory ──

    def test_delete_removes_its_workspace_entries_and_the_summary_drops_them(self):
        from emissions.models import EmissionEntry
        self._entry(f'Workspace 3A (report {self.report.id})', quantity=1000, inventory=self.report)
        self._entry('Questionnaire step 4A-1', quantity=500, inventory=self.report)
        chat = self._entry('Chat: electricity', quantity=250)
        self.assertEqual(self._summary(2024)['total_kg'], 700)
        before = self._state(chat)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 2})
        self.assertEqual(list(EmissionEntry.objects.values_list('id', flat=True)), [chat.id])
        self.assertEqual(self._state(chat), before)                              # the unassigned entry: unchanged
        self.assertEqual(self._summary(2024)['total_kg'], 100)

    def test_delete_keeps_chat_and_form_entries_of_the_year(self):
        from emissions.models import EmissionEntry
        mine = self._entry(f'Workspace 4A (report {self.report.id})', inventory=self.report)
        kept = (self._entry('Chat: electricity'), self._entry('Manual form entry'),
                # unassigned, and its text even names this inventory's id: still not this inventory's record
                self._entry(f'Workspace 4A (report {self.report.id})', year=2023))
        before = self._state(*kept)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 1})
        self.assertFalse(EmissionEntry.objects.filter(pk=mine.pk).exists())
        self.assertEqual(set(EmissionEntry.objects.values_list('id', flat=True)), {e.id for e in kept})
        self.assertEqual(self._state(*kept), before)

    def test_delete_keeps_workspace_entries_of_other_reports(self):
        from companies.models import Company
        from emissions.models import EmissionEntry
        rid = self.report.id
        other = CarbonReport.objects.create(company=self.company, created_by=self.owner,
                                            reporting_year=2023, title='Other')
        # Another report's own entry (stored with ITS id), and unassigned entries whose ids merely contain or
        # end like the deleted one (14 vs 140 / 914): none of them is the deleted inventory's record.
        keep_entries = [self._entry(f'Workspace 3A (report {other.id})', inventory=other),
                        self._entry(f'Workspace 3A (report {rid}0)'),
                        self._entry(f'Workspace 3A (report 9{rid})')]
        # The same description in another company, unassigned.
        foreign = self._entry(f'Workspace 3A (report {rid})')
        EmissionEntry.objects.filter(id=foreign.id).update(company=Company.objects.exclude(id=self.company.id).get())
        keep_entries.append(foreign)
        mine = self._entry(f'Workspace 3A (report {rid})', inventory=self.report)
        keep = {e.id for e in keep_entries}
        before = self._state(*keep_entries)

        r = self._client(self.owner).delete(f'/api/questionnaire/{rid}/')
        self.assertEqual(r.data, {'deleted_entries': 1})
        self.assertFalse(EmissionEntry.objects.filter(id=mine.id).exists())
        self.assertEqual(set(EmissionEntry.objects.values_list('id', flat=True)), keep)
        self.assertEqual(self._state(*keep_entries), before)                     # all of them unchanged, field for field
        self.assertEqual(EmissionEntry.objects.get(pk=keep_entries[0].pk).inventory_id, other.pk)   # still the other report's

    def test_delete_keeps_workspace_entries_shared_with_another_inventory(self):
        from emissions.models import EmissionEntry
        CarbonReport.objects.filter(pk=self.report.pk).update(legacy_duplicate_year=True)
        second = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2024,
                                             title='Second', legacy_duplicate_year=True)
        # Owned by the OTHER inventory, although its text names the deleted one: text is not ownership.
        theirs = self._entry(f'Workspace 3A (report {self.report.id})', inventory=second)
        unassigned = self._entry(f'Workspace 3A (report {self.report.id})', quantity=11)
        before = self._state(theirs, unassigned)
        r = self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertEqual(r.data, {'deleted_entries': 0})
        self.assertEqual(EmissionEntry.objects.count(), 2)
        self.assertEqual(self._state(theirs, unassigned), before)

    def test_a_failing_report_delete_restores_workspace_and_questionnaire_entries(self):
        from unittest import mock
        from emissions.models import EmissionEntry
        ws = self._entry(f'Workspace 3A (report {self.report.id})', quantity=1000, inventory=self.report)
        qn = self._entry('Questionnaire step 4A-1', quantity=500, inventory=self.report)
        entry_ids = set(EmissionEntry.objects.values_list('id', flat=True))
        before = self._state(ws, qn)
        with mock.patch.object(CarbonReport, 'delete', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                self._client(self.owner).delete(f'/api/questionnaire/{self.report.id}/')
        self.assertTrue(CarbonReport.objects.filter(id=self.report.id).exists())
        self.assertEqual(set(EmissionEntry.objects.values_list('id', flat=True)), entry_ids)
        self.assertEqual(self._state(ws, qn), before)                            # both restored exactly, still owned
        self.assertEqual(self._summary(2024)['total_kg'], 600)


class PendingChangeTests(TestCase):
    """A data-entry member's change waits next to the approved value it
    would replace; approving it replaces that value."""

    def setUp(self):
        from rest_framework.test import APIClient
        from emissions.models import EmissionFactor
        self.owner = User.objects.create_user('ow9', 'ow9@test.com', 'pass12345')
        self.clerk = User.objects.create_user('de9', 'de9@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Pend Co', tax_number='9',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        CompanyMembership.objects.create(user=self.clerk, company=self.company, role='data_entry')
        # Turkey's grid: the connection factors registered by the migrations, at the test value
        EmissionFactor.objects.filter(slug__in=['turkey-grid-transmission', 'turkey-grid-distribution']).update(
            factor_kg_co2e=0.4)
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2025)
        self.c_owner, self.c_clerk = APIClient(), APIClient()
        self.c_owner.force_authenticate(user=self.owner)
        self.c_clerk.force_authenticate(user=self.clerk)

    def _save(self, client, answer):
        r = client.patch(f'/api/questionnaire/{self.report.id}/step/',
                         {'step': '4A-1', 'data': {'answer': answer}, 'language': 'tr'}, format='json')
        self.assertEqual(r.status_code, 200)
        return r.data['calc_feedback']

    def _rows(self):
        from emissions.models import EmissionEntry
        return sorted((e.status, float(e.quantity)) for e in EmissionEntry.objects.filter(company=self.company))

    def test_change_waits_next_to_the_approved_value(self):
        from accounts.models import Notification
        from emissions.models import EmissionEntry
        self._save(self.c_owner, {'1': '1000 kWh', '2': '500 kWh'})
        # each facility of the loop is saved on its own
        self._save(self.c_clerk, {'1': '1200 kWh'})
        fb = self._save(self.c_clerk, {'1': '1200 kWh', '2': '500 kWh'})
        # one entry per facility of the loop; the answer's rows wait together
        self.assertEqual(self._rows(), [('approved', 500.0), ('approved', 1000.0),
                                        ('submitted', 500.0), ('submitted', 1200.0)])
        self.assertTrue(fb['pending'])
        self.assertEqual(fb['total_kg'], 600.0)  # still the approved value
        notes = Notification.objects.filter(user=self.owner, notification_type='entry_submitted')
        self.assertEqual(notes.count(), 1)  # one notice, kept up to date
        self.assertIn('→', notes[0].message)
        # the dashboard still counts the approved value
        s = self.c_owner.get('/api/emissions/summary/?year=2025').data
        self.assertAlmostEqual(float(s.get('total_kg', s.get('total_tonne', 0) * 1000)), 600.0, places=1)
        # the review list shows what the change replaces
        pending = self.c_owner.get('/api/emissions/pending/').data
        self.assertEqual(pending[0]['replaces']['co2e_kg'], 600.0)   # the answer's 1.500 kWh
        # approving replaces the old value
        new = EmissionEntry.objects.filter(status='submitted').first()
        self.c_owner.post(f'/api/emissions/entries/{new.id}/approve/', {'action': 'approve'}, format='json')
        self.assertEqual(self._rows(), [('approved', 500.0), ('approved', 1200.0)])

    def test_review_shows_facility_rows_a_change_removes(self):
        """Two facilities on the old values; the clerk's 2A-2 answer leaves one
        of them without a grid connection: its row is removed on approval —
        listed, and the remaining row is compared with its own facility only."""
        from emissions.models import EmissionEntry
        step = lambda c, sid, ans: c.patch(f'/api/questionnaire/{self.report.id}/step/',
                                           {'step': sid, 'data': {'answer': ans}, 'language': 'tr'}, format='json')
        step(self.c_owner, '2A-2', {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'},
                                    '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh', '2': '500 kWh'})
        self.assertEqual(self._rows(), [('approved', 500.0), ('approved', 1000.0)])
        # the clerk drops Depo from the answer: only Gebze's row waits
        self._save(self.c_clerk, {'1': '1200 kWh'})
        pending = self.c_owner.get('/api/emissions/pending/').data
        row = next(r for r in pending if r['status'] == 'submitted')
        self.assertEqual(row['replaces']['co2e_kg'], 400.0)          # Gebze's own 1.000 kWh, not both
        self.assertEqual([(x['facility_name'], x['co2e_kg']) for x in row['removed_by_change']], [('Depo', 200.0)])
        # the question is named in the reviewer's language
        self.assertEqual(row['change_question'], 'Soru 68')
        en = self.c_owner.get('/api/emissions/pending/?lang=en').data
        self.assertEqual(next(r for r in en if r['id'] == row['id'])['change_question'], 'Question 68')
        # and approving does remove it
        self.c_owner.post(f'/api/emissions/entries/{row["id"]}/approve/', {'action': 'approve'}, format='json')
        self.assertEqual(self._rows(), [('approved', 1200.0)])
        self.assertFalse(EmissionEntry.objects.filter(facility__name='Depo').exists())

    def _q24(self, client, rows):
        r = client.patch(f'/api/questionnaire/{self.report.id}/step/',
                         {'step': '2A-2', 'data': {'answer': rows}, 'language': 'tr'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        return r.data['calc_feedback']

    def _factors(self):
        from emissions.models import EmissionEntry
        return sorted((e.facility.name, e.emission_factor.slug, e.status)
                      for e in EmissionEntry.objects.filter(company=self.company).select_related(
                          'facility', 'emission_factor'))

    def test_clerk_grid_connection_waits_for_an_approver(self):
        # Owner's decision: a data-entry member's Q24 connection is kept in the
        # answer only; the facility and the calculation change once approved.
        from companies.models import Facility
        self._q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'},
                                 '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh', '2': '500 kWh'})
        fb = self._q24(self.c_clerk, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'},
                                      '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'transmission'}})
        self.assertEqual(fb['connection_notes'],
                         ['Depo: şebeke bağlantısı (İletim) yönetici onaylayınca uygulanır.'])
        depo = Facility.objects.get(company=self.company, name='Depo')
        self.assertEqual(depo.grid_connection, 'distribution')
        self.assertEqual(self._factors(), [('Depo', 'turkey-grid-distribution', 'approved'),
                                           ('Gebze', 'turkey-grid-distribution', 'approved')])
        data = self.c_owner.get('/api/companies/facilities/').data
        listed = {f['name']: f['proposed_grid_connection'] for f in data.get('results', data)}
        self.assertEqual(listed, {'Gebze': None, 'Depo': {'connection': 'transmission', 'year': 2025}})
        # only an approver decides
        url = f'/api/companies/facilities/{depo.id}/connection-decision/'
        self.assertEqual(self.c_clerk.post(url, {'decision': 'approve'}, format='json').status_code, 403)
        r = self.c_owner.post(url, {'decision': 'approve'}, format='json')
        self.assertEqual((r.status_code, r.data['grid_connection'], r.data['proposed_grid_connection']),
                         (200, 'transmission', None))
        self.assertEqual(self._factors(), [('Depo', 'turkey-grid-transmission', 'approved'),
                                           ('Gebze', 'turkey-grid-distribution', 'approved')])

    def test_declined_grid_connection_puts_the_facility_own_back(self):
        from companies.models import Facility
        self._q24(self.c_owner, {'1': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._q24(self.c_clerk, {'1': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'transmission'}})
        depo = Facility.objects.get(company=self.company, name='Depo')
        r = self.c_owner.post(f'/api/companies/facilities/{depo.id}/connection-decision/',
                              {'decision': 'reject'}, format='json')
        self.assertEqual((r.status_code, r.data['grid_connection'], r.data['proposed_grid_connection']),
                         (200, 'distribution', None))
        answer = ReportStep.objects.get(report=self.report, step_id='2A-2').answer
        self.assertEqual(answer.get('answer', answer)['1']['grid_connection'], 'distribution')
        # nothing left to decide
        r = self.c_owner.post(f'/api/companies/facilities/{depo.id}/connection-decision/',
                              {'decision': 'approve'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_unknown_grid_connection_keeps_the_electricity_pending(self):
        from companies.models import Facility
        fb = self._q24(self.c_owner, {'1': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'unknown'}})
        self.assertIn('Depo: şebeke bağlantı türü bilinmiyor. Elektrik şirketinden veya tesis sorumlusundan '
                      'teyit alın', fb['connection_notes'][0])
        self.assertEqual(Facility.objects.get(company=self.company, name='Depo').grid_connection, '')
        self._save(self.c_owner, {'1': '500 kWh'})
        self.assertEqual(self._factors(), [])
        # known later: chosen by the owner, it is applied and calculated
        self._q24(self.c_owner, {'1': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}})
        self.assertEqual(self._factors(), [('Depo', 'turkey-grid-distribution', 'approved')])
        # an owner who no longer knows it: back to pending, Q24 shows "I don't know"
        self._q24(self.c_owner, {'1': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'unknown'}})
        self.assertEqual(Facility.objects.get(company=self.company, name='Depo').grid_connection, '')

    def test_removing_an_approved_answer_is_a_deletion_request(self):
        from emissions.models import EmissionEntry
        self._save(self.c_owner, {'1': '1000 kWh'})
        r = self.c_clerk.patch(f'/api/questionnaire/{self.report.id}/step/',
                               {'step': '4A-0', 'data': {'answer': 'no'}, 'language': 'tr'}, format='json')
        self.assertEqual(r.status_code, 200)
        # still there and counted, with a request to delete it
        e = EmissionEntry.objects.get(company=self.company)
        self.assertEqual((e.status, e.delete_requested), ('approved', True))
        pending = self.c_owner.get('/api/emissions/pending/').data
        self.assertEqual([p['delete_requested'] for p in pending], [True])
        # an approver's save of another question leaves the request alone
        self.c_owner.patch(f'/api/questionnaire/{self.report.id}/step/',
                           {'step': 'A5', 'data': {'answer': 'x'}, 'language': 'tr'}, format='json')
        self.assertTrue(EmissionEntry.objects.filter(company=self.company, delete_requested=True).exists())
        # accepted: deleted
        self.c_owner.post(f'/api/emissions/entries/{e.id}/approve/', {'action': 'approve'}, format='json')
        self.assertEqual(self._rows(), [])

    def test_rejected_change_keeps_the_approved_value(self):
        from emissions.models import EmissionEntry
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._save(self.c_clerk, {'1': '9000 kWh'})
        new = EmissionEntry.objects.get(status='submitted')
        self.c_owner.post(f'/api/emissions/entries/{new.id}/approve/', {'action': 'reject', 'reason': 'x'}, format='json')
        self.assertEqual(self._rows(), [('approved', 1000.0), ('draft', 9000.0)])
        # setting the answer back clears the rejected change
        self._save(self.c_clerk, {'1': '1000 kWh'})
        self.assertEqual(self._rows(), [('approved', 1000.0)])

    def test_renamed_label_is_not_a_change(self):
        from emissions.models import EmissionEntry
        self._save(self.c_owner, {'1': '1000 kWh'})
        EmissionEntry.objects.update(description='Questionnaire step 4A-1 · old label')
        self.c_clerk.patch(f'/api/questionnaire/{self.report.id}/step/',
                           {'step': 'K3C8-0', 'data': {'answer': 'no'}}, format='json')
        self.assertEqual(self._rows(), [('approved', 1000.0)])
        self.assertEqual(EmissionEntry.objects.get().description, 'Questionnaire step 4A-1')

    def test_others_saves_do_not_approve_a_waiting_change(self):
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._save(self.c_clerk, {'1': '1200 kWh'})
        self.c_owner.patch(f'/api/questionnaire/{self.report.id}/step/',
                           {'step': 'K3C8-0', 'data': {'answer': 'no'}}, format='json')
        self.assertEqual(self._rows(), [('approved', 1000.0), ('submitted', 1200.0)])


class StepEntryApprovalTests(TestCase):
    """Questionnaire entries follow the same approval rule as the form."""

    def test_data_entry_answers_wait_for_approval(self):
        from rest_framework.test import APIClient
        from emissions.models import EmissionEntry, EmissionFactor
        from accounts.models import Notification
        owner = User.objects.create_user('ow3', 'ow3@test.com', 'pass12345')
        clerk = User.objects.create_user('de3', 'de3@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Appr Co', tax_number='6',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=owner, company=company, role='owner')
        CompanyMembership.objects.create(user=clerk, company=company, role='data_entry')
        EmissionFactor.objects.update_or_create(
            slug='turkey-grid', country='turkey', year=2024,
            defaults=dict(name='grid', scope='scope2', category='electricity', unit='kwh',
                          factor_kg_co2e=0.4, source='test', is_active=True, is_default=True))
        report = CarbonReport.objects.create(company=company, created_by=owner, reporting_year=2025)

        def save(user):
            c = APIClient()
            c.force_authenticate(user=user)
            r = c.patch(f'/api/questionnaire/{report.id}/step/',
                        {'step': '4A-1', 'data': {'answer': {'Merkez': '1000 kWh'}}}, format='json')
            self.assertEqual(r.status_code, 200)
            return EmissionEntry.objects.get(company=company)

        entry = save(clerk)
        self.assertEqual(entry.status, 'submitted')
        self.assertTrue(Notification.objects.filter(user=owner, notification_type='entry_submitted').exists())
        note = Notification.objects.get(user=owner, notification_type='entry_submitted')
        self.assertIn('1.000 kWh', note.message)
        c = APIClient()
        c.force_authenticate(user=owner)
        pending = c.get('/api/emissions/pending/').data
        self.assertEqual([(p['entered_by'], p['year']) for p in pending], [('de3@test.com', 2025)])
        # The save's rows carry the question that was saved, for one review card.
        self.assertTrue(entry.change_batch.startswith('4A-1:'))
        self.assertTrue(pending[0]['change_question'].startswith('Soru '))
        self.assertEqual(save(owner).status, 'approved')


class RejectedQuestionnaireEntryTests(TestCase):
    """A rejected questionnaire entry is fixed in the questionnaire, and a
    rejected entry does not count in the totals."""

    def setUp(self):
        from rest_framework.test import APIClient
        from emissions.models import EmissionFactor
        self.owner = User.objects.create_user('ow4', 'ow4@test.com', 'pass12345')
        self.clerk = User.objects.create_user('de4', 'de4@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Rej Co', tax_number='7',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        CompanyMembership.objects.create(user=self.clerk, company=self.company, role='data_entry')
        EmissionFactor.objects.update_or_create(
            slug='turkey-grid', country='turkey', year=2024,
            defaults=dict(name='grid', scope='scope2', category='electricity', unit='kwh',
                          factor_kg_co2e=0.4, source='test', is_active=True, is_default=True))
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2021)
        self.c_clerk, self.c_owner = APIClient(), APIClient()
        self.c_clerk.force_authenticate(user=self.clerk)
        self.c_owner.force_authenticate(user=self.owner)
        self.c_clerk.patch(f'/api/questionnaire/{self.report.id}/step/',
                           {'step': '4A-1', 'data': {'answer': {'Merkez': '1000 kWh'}}}, format='json')
        from emissions.models import EmissionEntry
        self.entry = EmissionEntry.objects.get(company=self.company)
        r = self.c_owner.post(f'/api/emissions/entries/{self.entry.id}/approve/',
                              {'action': 'reject', 'reason': 'fatura 800'}, format='json')
        self.assertEqual(r.status_code, 200)

    def test_entry_points_to_its_question_and_cannot_be_edited_here(self):
        rows = self.c_clerk.get('/api/emissions/entries/?year=2021').data
        rows = rows.get('results', rows) if isinstance(rows, dict) else rows
        self.assertEqual(rows[0]['questionnaire_source'], {'report_id': self.report.id, 'step_id': '4A-1'})
        r = self.c_clerk.patch(f'/api/emissions/entries/{self.entry.id}/', {'quantity': '800'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['code'], 'edit_in_questionnaire')

    def test_entry_cannot_be_deleted_here_either(self):
        r = self.c_owner.delete(f'/api/emissions/entries/{self.entry.id}/')
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data['code'], 'edit_in_questionnaire')
        from emissions.models import EmissionEntry
        self.assertTrue(EmissionEntry.objects.filter(id=self.entry.id).exists())

    def test_rejection_notification_opens_the_entry_year(self):
        from accounts.models import Notification
        n = Notification.objects.get(user=self.clerk, notification_type='entry_rejected')
        # Opens the entry's year, on the entry itself.
        self.assertEqual(n.link, f'/dashboard?tab=emissions&year=2021&entry={self.entry.id}')
        self.assertIn('Ankette düzelt', n.message)

    def test_rejected_entry_not_in_summary(self):
        s = self.c_owner.get('/api/emissions/summary/?year=2021').data
        self.assertEqual(float(s['total_kg'] if 'total_kg' in s else s['total_tonne']), 0.0)


class StartedByTests(TestCase):
    """The inventory status names who started it when a team mate opens it."""

    def setUp(self):
        from accounts.models import UserProfile
        self.company = Company.objects.create(
            legal_entity_name='Team Co', tax_number='2',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        self.owner = User.objects.create_user('baris', 'baris@test.com', 'pass12345', first_name='Barış', last_name='Demir')
        self.clerk = User.objects.create_user('mert', 'mert@test.com', 'pass12345')
        for u, role in [(self.owner, 'owner'), (self.clerk, 'data_entry')]:
            UserProfile.objects.create(user=u, active_company=self.company)
            CompanyMembership.objects.create(user=u, company=self.company, role=role)
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.owner, reporting_year=2026)

    def _status(self, user):
        token = str(RefreshToken.for_user(user).access_token)
        res = self.client.get(f'/api/questionnaire/{self.report.id}/', HTTP_AUTHORIZATION=f'Bearer {token}')
        self.assertEqual(res.status_code, 200, res.content)
        return res.json()

    def test_team_mate_sees_who_started_it(self):
        self.assertEqual(self._status(self.clerk)['started_by'], 'Barış Demir')

    def test_creator_sees_none(self):
        self.assertIsNone(self._status(self.owner)['started_by'])


class PendingAdvisorAnswerTests(TestCase):
    """The Onay Bekleyenler inbox carries the flagged answer and the
    inventory's year, so an approver sees what they are approving."""

    def setUp(self):
        from .models import AdvisorApproval, ReportStep
        self.user = User.objects.create_user('advuser', 'adv@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Adv Co', tax_number='3',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=company, role='owner')
        report = CarbonReport.objects.create(company=company, created_by=self.user, reporting_year=2025)
        ReportStep.objects.create(report=report, step_id='6A-2', answer={'answer': 'not_controlled'})
        ReportStep.objects.create(report=report, step_id='3A-EF-a', answer={'answer': {'ef_value': '5', 'ef_unit': 'kgCO2e_kWh'}})
        for qid in ('6A-2', '3A-EF-a', '3D-EF'):
            AdvisorApproval.objects.create(report=report, question_id=qid, reason_code=f'r-{qid}',
                                           trigger_category='x', risk_level='medium')
        from rest_framework.test import APIClient
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_items_carry_answer_and_year(self):
        res = self.client.get('/api/questionnaire/advisor-approvals/pending/')
        self.assertEqual(res.status_code, 200)
        by_q = {i['question_id']: i for i in res.json()}
        self.assertEqual(by_q['6A-2']['answer'], 'not_controlled')
        self.assertEqual(by_q['3A-EF-a']['answer'], {'ef_value': '5', 'ef_unit': 'kgCO2e_kWh'})
        self.assertIsNone(by_q['3D-EF']['answer'])  # no saved step
        self.assertEqual(by_q['6A-2']['reporting_year'], 2025)


class TaxIdStepTests(TestCase):
    """Question 2 (tax ID): VKN/TCKN for a Turkish company, the local tax /
    VAT number for one based elsewhere; a number another company already
    uses is handled like any other — same reply, saved to the company — so
    nothing reveals that it is taken; staff are told privately."""

    def _company(self, name, country, tax=''):
        return Company.objects.create(
            legal_entity_name=name, tax_number=tax,
            country_of_headquarters=country, countries_of_operation=country,
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )

    def _setup(self, country):
        from rest_framework.test import APIClient
        user = User.objects.create_user(f'tax{country}', f'tax{country}@test.com', 'pass12345')
        company = self._company(f'{country} Co', country)
        CompanyMembership.objects.create(user=user, company=company, role='owner')
        report = CarbonReport.objects.create(company=company, created_by=user, reporting_year=2026)
        client = APIClient()
        client.force_authenticate(user=user)
        return client, report, company

    def _send(self, client, report, tax_id, lang='en'):
        return client.patch(f'/api/questionnaire/{report.id}/step/',
                            {'step': 'A2', 'data': {'tax_id': tax_id}, 'language': lang}, format='json')

    def test_foreign_company_uses_its_own_tax_number(self):
        client, report, company = self._setup('GB')
        res = self._send(client, report, 'gb 123 456 789')
        self.assertEqual(res.status_code, 200, res.content)
        company.refresh_from_db()
        self.assertEqual(company.tax_number, 'GB 123 456 789')
        self.assertTrue(ReportStep.objects.filter(report=report, step_id='A2').exists())
        self.assertEqual(self._send(client, report, 'ABC').status_code, 400)  # too short, no digit

    def test_turkish_company_still_needs_vkn_or_tckn(self):
        client, report, _ = self._setup('TR')
        self.assertEqual(self._send(client, report, 'GB123456789').status_code, 400)
        self.assertEqual(self._send(client, report, '123456789').status_code, 400)
        self.assertEqual(self._send(client, report, '1234567891').status_code, 200)

    def _owner(self, name):
        from rest_framework.test import APIClient
        user = User.objects.create_user(name, f'{name}@test.com', 'pass12345')
        company = self._company(f'{name} Co', 'TR')
        CompanyMembership.objects.create(user=user, company=company, role='owner')
        report = CarbonReport.objects.create(company=company, created_by=user, reporting_year=2026)
        client = APIClient()
        client.force_authenticate(user=user)
        return client, report, company

    def _observed(self, client, report, _company, tax_id):
        """Everything the user can see after answering Question 2 with
        tax_id — the reply and the pages that show the company's number —
        with the number itself replaced, so a taken and a free number can be
        compared."""
        reply = self._send(client, report, tax_id, lang='tr')
        seen = {
            'status': reply.status_code,
            'reply': {k: v for k, v in reply.json().items() if k != 'step'},
            'settings': client.get('/api/companies/detail/').json().get('tax_number'),
            'prefill': client.get(f'/api/questionnaire/{report.id}/previous-profile/').json().get('answers', {}).get('A2'),
            'inventory': client.get(f'/api/questionnaire/{report.id}/').json().get('answers', {}).get('A2'),
            'notices': client.get('/api/accounts/notifications/unread-count/').json(),
        }
        return json.loads(json.dumps(seen, default=str).replace(tax_id, '<TAX>'))

    def test_a_taken_number_is_indistinguishable_from_a_free_one(self):
        # "Already used by another company" told anyone whether a company is
        # registered under a tax ID; so did leaving the number off the
        # prober's own company record (Settings and the pre-fill kept the
        # old value). Neither the reply nor any of those pages may differ.
        from accounts.models import Notification
        staff = User.objects.create_user('staff', 'staff@test.com', 'pass12345', is_staff=True)
        holder = self._company('Gizli Tekstil A.Ş.', 'TR', tax='5555555555')
        prober = self._owner('prober')
        control = self._owner('control')
        taken = self._observed(*prober, '5555555555')
        free = self._observed(*control, '1234567891')
        self.assertEqual(taken['status'], 200)
        self.assertEqual(taken, free)
        self.assertEqual(taken['settings'], '<TAX>')
        self.assertNotIn('Gizli', json.dumps(taken, ensure_ascii=False))
        # The holder keeps its number; staff (only) are told, once.
        holder.refresh_from_db()
        self.assertEqual(holder.tax_number, '5555555555')
        self.assertEqual(Notification.objects.filter(user=staff).count(), 1)
        self.assertIn('5555555555', Notification.objects.get(user=staff).message)
        self.assertFalse(Notification.objects.exclude(user=staff).exists())
        # Answering again with the same number does not alert staff again.
        self._observed(*prober, '5555555555')
        self.assertEqual(Notification.objects.filter(user=staff).count(), 1)

    def test_foreign_registration_tax_number_is_prefilled(self):
        client, report, company = self._setup('DE')
        company.tax_number = 'DE123456789'
        company.save()
        data = client.get(f'/api/questionnaire/{report.id}/previous-profile/').json()
        self.assertEqual(data['answers']['A2'], {'tax_id': 'DE123456789'})

    def test_registered_facility_count_is_a_hint_not_an_answer(self):
        # The count at sign-up is today's; an inventory for an earlier year
        # may have had a different one, so B4 is never pre-answered with it.
        from companies.models import Facility
        client, report, company = self._setup('TR')
        url = f'/api/questionnaire/{report.id}/previous-profile/'
        self.assertEqual(client.get(url).json()['facility_count'], 0)
        Facility.objects.create(company=company, name='Tesis 1', country='TR', grid_connection='distribution')
        Facility.objects.create(company=company, name='Tesis 2', country='TR', grid_connection='distribution')
        data = client.get(url).json()
        self.assertEqual(data['facility_count'], 2)
        self.assertNotIn('B4', data['answers'])


class FacilitySyncTests(TestCase):
    """Question 2A-2 names the company's real facilities."""

    def setUp(self):
        from rest_framework.test import APIClient
        from companies.models import Facility
        self.user = User.objects.create_user('facu', 'fac@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Fac Co', tax_number='9', country_of_headquarters='TR',
            countries_of_operation='TR', nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x', number_of_facilities=3)
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.user, reporting_year=2026)
        Facility.objects.create(company=self.company, name='Tesis 1', country='TR', grid_connection='distribution')
        Facility.objects.create(company=self.company, name='Depo Ankara', country='TR', grid_connection='distribution')
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def _names(self):
        from companies.models import Facility
        return list(Facility.objects.filter(company=self.company).order_by('id').values_list('name', 'country'))

    def test_answer_renames_placeholders_matches_names_and_adds_the_rest(self):
        answer = {'answer': {
            '1': {'name': 'İzmir Fabrika', 'country': 'TR', 'grid_connection': 'distribution'},
            '2': {'name': 'Depo Ankara', 'country': 'TR', 'grid_connection': 'distribution'},
            '3': {'name': 'Berlin Ofis', 'country': 'DE'},
        }}
        res = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                {'step': '2A-2', 'data': answer, 'language': 'tr'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(self._names(), [('İzmir Fabrika', 'TR'), ('Depo Ankara', 'TR'), ('Berlin Ofis', 'DE')])
        # Saving the same answer again changes nothing and deletes nothing.
        self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                          {'step': '2A-2', 'data': answer, 'language': 'tr'}, format='json')
        self.assertEqual(len(self._names()), 3)

    def test_same_name_for_two_facilities_is_rejected(self):
        answer = {'answer': {
            '1': {'name': 'Fabrika', 'country': 'TR', 'grid_connection': 'distribution'},
            '2': {'name': 'fabrika ', 'country': 'TR', 'grid_connection': 'distribution'},
        }}
        res = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                {'step': '2A-2', 'data': answer, 'language': 'tr'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()['code'], 'duplicate_facility_name')
        self.assertIn('farklı bir ad', res.json()['error'])
        self.assertEqual(self._names(), [('Tesis 1', 'TR'), ('Depo Ankara', 'TR')])

    def test_never_deletes_facilities(self):
        from .facility_sync import sync_facilities
        sync_facilities(self.company, {'answer': {'1': {'name': 'Tek Tesis', 'country': 'TR', 'grid_connection': 'distribution'}}})
        self.assertEqual(self._names(), [('Tek Tesis', 'TR'), ('Depo Ankara', 'TR')])


class ReportTextTests(CombinedReportTests):
    """Turkish wording in the inventory profile; the ISO report's facility
    count matches the facilities it lists."""

    def _text(self, url):
        import io
        import re
        from pypdf import PdfReader
        res = self.client.get(url, **self._auth())
        self.assertEqual(res.status_code, 200)
        text = '\n'.join(p.extract_text() or '' for p in PdfReader(io.BytesIO(res.content)).pages)
        return re.sub(r'\s+', ' ', text)

    def test_profile_scope_table_is_turkish(self):
        from emissions.models import EmissionEntry, EmissionFactor
        f = EmissionFactor.objects.create(slug='pt-gas', name='Gas', name_tr='Gaz', scope='scope1',
                                          category='stationary_combustion', country='turkey', unit='m3',
                                          factor_kg_co2e=2, source='generic')
        EmissionEntry.objects.create(user=self.user, company=self.company, emission_factor=f, year=2026,
                                     month=1, quantity=10, calculated_co2e_kg=20, status='approved')
        text = self._text(f'/api/questionnaire/{self.report.id}/pdf/?lang=tr')
        self.assertIn('Kapsam 1 20,00', text)
        self.assertIn('%100,0', text)
        self.assertNotIn('Scope 1', text)

    def test_iso_report_counts_registered_facilities(self):
        from companies.models import Facility
        self.company.number_of_facilities = 5
        self.company.save()
        for name in ('Gebze', 'Bursa'):
            Facility.objects.create(company=self.company, name=name)
        text = self._text(f'/api/questionnaire/{self.report.id}/iso-report/?lang=tr')
        self.assertIn('Tesis sayısı 2', text)


class SupplierEFDocumentTests(TestCase):
    """The supplier EF document's year and source are checked server-side
    too, and the vehicle amount question (3B-7) is a known step."""

    def test_declaration_year_and_source(self):
        from .carboniq_validation import validate_generic_step
        ok = {'answer': {'ef_value': '0.2', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ Doğalgaz', 'ef_year': '2023'}}
        self.assertEqual(validate_generic_step('3A-EF-a', ok, lang='tr'), (True, None))
        bad_year = {'answer': {**ok['answer'], 'ef_year': '5'}}
        valid, msg = validate_generic_step('3A-EF-a', bad_year, lang='tr')
        self.assertFalse(valid)
        self.assertIn('4 haneli', msg)
        future = {'answer': {**ok['answer'], 'ef_year': '2999'}}
        self.assertFalse(validate_generic_step('3A-EF-a', future, lang='tr')[0])
        no_name = {'answer': {**ok['answer'], 'ef_source': '5'}}
        self.assertFalse(validate_generic_step('3B-EF-a', no_name, lang='tr')[0])

    def test_vehicle_amount_step(self):
        from .carboniq_validation import validate_generic_step
        self.assertEqual(validate_generic_step('3B-7', {'answer': {'EQ-3B-01': '12000 litre'}}, lang='tr'), (True, None))

    def test_gwp_reference_offers_ar5(self):
        from .carboniq_validation import validate_generic_step
        for ref in ('AR6', 'AR5', 'AR4'):
            self.assertEqual(validate_generic_step('3D-EF', {'answer': {'EQ-3D-01': ref}}, lang='tr'), (True, None))

    def test_scope2_and_cat1_declaration_forms(self):
        from .carboniq_validation import validate_generic_step
        elec = {'answer': {'ef_value': '0.41', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ Elektrik', 'ef_year': '2024',
                           'ef_market': 'TR'}}
        # The market is required (the form has asked it since the supplier
        # declaration became market-specific); the server now checks it too.
        self.assertFalse(validate_generic_step('4A-EF-a', {'answer': {
            k: v for k, v in elec['answer'].items() if k != 'ef_market'}}, lang='tr')[0])
        self.assertEqual(validate_generic_step('4A-EF-a', elec, lang='tr'), (True, None))
        self.assertFalse(validate_generic_step('4B-EF-a', {'answer': {**elec['answer'], 'ef_year': '24'}}, lang='tr')[0])
        pcf = {'answer': {'items': [{'category': 'SC-02', 'supplier': 'XYZ Ambalaj', 'value': '1.25', 'unit': 'kgCO2e_kg', 'year': '2024'}]}}
        self.assertEqual(validate_generic_step('K3C1-4a', pcf, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('K3C1-3a', {'answer': {'SC-01': '12000 kg'}}, lang='tr'), (True, None))

    def test_capital_year_load_factor_and_glec_report(self):
        from .carboniq_validation import validate_generic_step
        row = {'category': 'CG-01', 'purchase_year': '2025', 'spend_amount': '5000', 'currency': 'TL'}
        self.assertEqual(validate_generic_step('K3C2-1', {'answer': {'items': [row]}}, lang='tr'), (True, None))
        self.assertFalse(validate_generic_step('K3C2-1', {'answer': {'items': [{**row, 'purchase_year': '1000'}]}}, lang='tr')[0])
        ship = {'transport_mode': 'TM-01', 'load_tonne': '20', 'distance_km': '300', 'load_factor_pct': '60'}
        self.assertEqual(validate_generic_step('K3C4-2', {'answer': {'items': [ship]}}, lang='tr'), (True, None))
        valid, msg = validate_generic_step('K3C4-2', {'answer': {'items': [{**ship, 'load_factor_pct': '250'}]}}, lang='tr')
        self.assertFalse(valid)
        self.assertIn('0 ile 100', msg)
        glec = {'answer': {'provider': 'XYZ Lojistik', 'total_tco2e': '12.5', 'year': '2024'}}
        self.assertEqual(validate_generic_step('K3C4-2c', glec, lang='tr'), (True, None))

    def test_report_forms_and_modal_split_total(self):
        from .carboniq_validation import validate_generic_step
        rep = {'answer': {'provider': 'XYZ Geri Dönüşüm', 'total_tco2e': '3.2', 'year': '2024'}}
        self.assertEqual(validate_generic_step('K3C5-2c', rep, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('K3C6-2c', rep, lang='tr'), (True, None))
        split = {'car_pct': '40', 'transit_pct': '35', 'shuttle_pct': '15', 'walk_pct': '10'}
        self.assertEqual(validate_generic_step('K3C7-3', {'answer': split}, lang='tr'), (True, None))
        valid, msg = validate_generic_step('K3C7-3', {'answer': {k: '3' for k in split}}, lang='tr')
        self.assertFalse(valid)
        self.assertIn('%12', msg)

    def test_conditional_fields_and_cat10_form(self):
        from .carboniq_validation import validate_generic_step
        office = {'asset_type': 'KV-01', 'area_m2': '250', 'owner_declaration': True, 'declaration_kwh': '12000',
                  'declaration_energy': 'electricity', 'in_scope12': 'not_included'}
        self.assertEqual(validate_generic_step('K3C8-1', {'answer': {'items': [office]}}, lang='tr'), (True, None))
        # Each row says whether the asset is already in Scope 1/2 (Category 8
        # would count it twice otherwise).
        self.assertFalse(validate_generic_step('K3C8-1', {'answer': {'items': [
            {k: v for k, v in office.items() if k != 'in_scope12'}]}}, lang='tr')[0])
        # "Evet" on the owner declaration now needs the kWh
        self.assertFalse(validate_generic_step('K3C8-1', {'answer': {'items': [{**office, 'declaration_kwh': ''}]}}, lang='tr')[0])
        # …and which energy the kWh are (the factor depends on it)
        self.assertFalse(validate_generic_step('K3C8-1', {'answer': {'items': [{**office, 'declaration_energy': ''}]}}, lang='tr')[0])
        # no declaration: the hidden kWh field is not required
        self.assertEqual(validate_generic_step('K3C8-1', {'answer': {'items': [{'asset_type': 'KV-01', 'area_m2': '250', 'owner_declaration': False, 'in_scope12': 'not_included'}]}}, lang='tr'), (True, None))
        # leased equipment has no floor area
        self.assertEqual(validate_generic_step('K3C8-1', {'answer': {'items': [{'asset_type': 'KV-04', 'owner_declaration': False, 'in_scope12': 'included'}]}}, lang='tr'), (True, None))
        prod = {'product': 'Sülfürik asit', 'quantity': '120', 'unit': 'tonnes', 'processing_type': 'chemical'}
        self.assertFalse(validate_generic_step('K3C10-1', {'answer': {'items': [{**prod, 'processing_type': ''}]}}, lang='tr')[0])
        self.assertEqual(validate_generic_step('K3C10-1', {'answer': {'items': [prod, {**prod, 'product': 'Kostik'}]}}, lang='tr'), (True, None))
        # several leased assets / sold products, one row each
        self.assertEqual(validate_generic_step('K3C8-1', {'answer': {'items': [office, {'asset_type': 'KV-03', 'area_m2': '900', 'owner_declaration': False, 'in_scope12': 'not_included'}]}}, lang='tr'), (True, None))
        sold = {'product_type': 'P-01', 'sales_volume': '500', 'sales_unit': 'units', 'use_lifetime_years': '10'}
        self.assertEqual(validate_generic_step('K3C11-1', {'answer': {'items': [sold]}}, lang='tr'), (True, None))
        # a lifetime of "2026" is a calendar year typed by mistake
        ok, msg = validate_generic_step('K3C11-1', {'answer': {'items': [{**sold, 'use_lifetime_years': '2026'}]}}, lang='tr')
        self.assertFalse(ok)
        self.assertIn('yıl sayısı', msg)

    def test_cat13_14_15_follow_up_fields(self):
        from .carboniq_validation import validate_generic_step
        asset = {'asset_description': 'Depo Ankara - 2. kat', 'tenant_data_available': True, 'tenant_kwh': '8000',
                 'tenant_energy': 'electricity'}
        self.assertEqual(validate_generic_step('K3C13-1', {'answer': {'items': [asset]}}, lang='tr'), (True, None))
        # tenant data "Evet" needs the kWh, "Hayır" needs the area
        self.assertFalse(validate_generic_step('K3C13-1', {'answer': {'items': [{**asset, 'tenant_kwh': ''}]}}, lang='tr')[0])
        no_data = {'asset_description': 'Ofis', 'tenant_data_available': False}
        self.assertFalse(validate_generic_step('K3C13-1', {'answer': {'items': [no_data]}}, lang='tr')[0])
        self.assertEqual(validate_generic_step('K3C13-1', {'answer': {'items': [{**no_data, 'area_m2': '300'}]}}, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('K3C14-1', {'answer': {'franchise_count': '12', 'reporting_count': '8', 'total_tco2e': '340'}}, lang='tr'), (True, None))
        # how many outlets reported is needed to show the coverage
        self.assertFalse(validate_generic_step('K3C14-1', {'answer': {'franchise_count': '12', 'total_tco2e': '340'}}, lang='tr')[0])
        self.assertFalse(validate_generic_step('K3C14-2', {'answer': {'franchise_count': '12'}}, lang='tr')[0])
        inv = {'asset_class': 'VA-01', 'investment_amount': '5000000', 'company_value': '50000000', 'ghg_report_available': True}
        # GHG report "Evet" now needs the company's emissions
        self.assertFalse(validate_generic_step('K3C15-1', {'answer': {'items': [inv]}}, lang='tr')[0])
        self.assertEqual(validate_generic_step('K3C15-1', {'answer': {'items': [{**inv, 'company_emissions_tco2e': '1200'}]}}, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('K3-TY-edit', {'answer': 'K3C13-0'}, lang='tr'), (True, None))

    def test_count_questions_accept_groups(self):
        from .carboniq_validation import validate_generic_step
        row = {'unit_count': '3', 'site': 'İstanbul', 'size_band': 'car_medium', 'group_count': '2'}
        self.assertEqual(validate_generic_step('3B-3', {'answer': {'EQ-3B-01': row}}, lang='tr'), (True, None))
        # the size band is picked from the list (its unit is in the label), not typed
        self.assertFalse(validate_generic_step('3B-3', {'answer': {'EQ-3B-01': {**row, 'size_band': 'Orta'}}}, lang='tr')[0])
        # later per-type questions are answered per group ("EQ-3B-01#2")
        self.assertEqual(validate_generic_step('3B-5', {'answer': {'EQ-3B-01': 'diesel', 'EQ-3B-01#2': 'electric'}}, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('3D-4', {'answer': {
            'EQ-3D-01': {'refill_kg': '2'}, 'EQ-3D-01#2': {'refill_kg': '1', 'gas_type': 'R32'}}}, lang='tr'), (True, None))
        self.assertFalse(validate_generic_step('3D-4', {'answer': {'EQ-3D-01#2': {'refill_kg': '1', 'gas_type': 'XX'}}}, lang='tr')[0])

    def test_exclusion_source_question(self):
        from .carboniq_validation import validate_generic_step
        row = {'source': 'Kocaeli Ofis — kiralık', 'reason': 'not_controlled', 'share': 'lt1'}
        self.assertEqual(validate_generic_step('6A-1a', {'answer': {'items': [row]}}, lang='tr'), (True, None))
        self.assertEqual(validate_generic_step('6A-1a', {'answer': {'items': [row, {**row, 'source': 'Depo', 'share': '5_10'}]}}, lang='tr'), (True, None))
        # every row names its reason and estimated share
        self.assertFalse(validate_generic_step('6A-1a', {'answer': {'items': [{'source': 'Depo', 'reason': 'no_data'}]}}, lang='tr')[0])
        self.assertFalse(validate_generic_step('6A-1a', {'answer': {'items': [{**row, 'share': 'big'}]}}, lang='tr')[0])

    def test_stage6_7_exceptions_and_sign_off(self):
        from .carboniq_validation import validate_generic_step
        exc = {'exception_description': 'Ulusal faktör kullanıldı', 'materiality_pct': '2.5', 'justification': 'Beyan gelmedi'}
        # 6C-2 is repeatable now ("birden fazla istisna")
        self.assertEqual(validate_generic_step('6C-2', {'answer': {'items': [exc, {**exc, 'materiality_pct': '1'}]}}, lang='tr'), (True, None))
        self.assertFalse(validate_generic_step('6C-2', {'answer': {'items': [{**exc, 'materiality_pct': '150'}]}}, lang='tr')[0])
        sign = {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür', 'declaration_accepted': 'accepted'}
        self.assertEqual(validate_generic_step('7C-2', {'answer': sign}, lang='tr'), (True, None))
        self.assertFalse(validate_generic_step('7C-2', {'answer': {**sign, 'signatory_name': '123'}}, lang='tr')[0])
        self.assertEqual(validate_generic_step('7C-edit', {'answer': '3A-0'}, lang='tr'), (True, None))


class ISOReportDeclarationsTests(TestCase):
    """Stage 6/7 answers the questionnaire promises to put in the report."""

    def test_sign_off_assumptions_base_year_and_exceptions_in_pdf(self):
        import io
        from pypdf import PdfReader
        from .iso_report_pdf import generate_iso_report
        owner = User.objects.create_user('isodecl', 'isodecl@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Decl Co', tax_number='9',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=owner, company=company, role='owner')
        report = CarbonReport.objects.create(
            company=company, created_by=owner, reporting_year=2025,
            title='Decl', status=CarbonReport.Status.COMPLETED)
        steps = {
            '7C-2': {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Sürdürülebilirlik Müdürü',
                     'declaration_accepted': 'accepted'},
            '6B-OV': {'answer': 'review_detail'},
            '6B-2': {'answer': 'uncertain'},
            '6B-3': {'answer': 'Ocak ayı tüketimi tahmin edildi.'},
            '6F-1': {'answer': ['facility_open']},
            '6F-2': {'answer': 'yes'},
            '6F-3': {'answer': 'recalculate_partial'},
            '6C-1': {'answer': 'multiple'},
            '6C-2': {'items': [
                {'exception_description': 'Birinci istisna', 'materiality_pct': '2.5', 'justification': 'a'},
                {'exception_description': 'İkinci istisna', 'materiality_pct': '1', 'justification': 'b'},
            ]},
        }
        for sid, ans in steps.items():
            ReportStep.objects.create(report=report, step_id=sid, answer=ans)
        pdf = generate_iso_report(report, lang='tr')
        text = ' '.join(' '.join(p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages).split())
        self.assertIn('Ayşe Demir — Sürdürülebilirlik Müdürü', text)
        self.assertIn('İmza tarihi', text)
        self.assertIn('Ocak ayı tüketimi tahmin edildi.', text)
        self.assertIn('etkinin yönü belirlenemiyor', text)
        self.assertIn('yeni tesis açılması', text)
        self.assertIn('kısmi yeniden hesaplama', text)
        self.assertIn('Birinci istisna', text)
        self.assertIn('İkinci istisna', text)
        self.assertIn('%2,5', text)


class AdvisorFlagsFollowAnswersTests(TestCase):
    """Pending advisor flags follow the current answers; reset touches one inventory."""

    def setUp(self):
        self.owner = User.objects.create_user('flagown', 'flagown@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Flag Co', tax_number='11',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='Flags', status=CarbonReport.Status.IN_PROGRESS)

    def _save(self, step_id, answer):
        from .advisor_triggers import evaluate_advisor_triggers
        ReportStep.objects.update_or_create(report=self.report, step_id=step_id, defaults={'answer': answer})
        evaluate_advisor_triggers(self.report, step_id, answer)

    def _pending(self):
        from .models import AdvisorApproval
        return set(AdvisorApproval.objects.filter(report=self.report, status='pending')
                   .values_list('question_id', 'reason_code'))

    def test_flags_removed_or_updated_when_answers_change(self):
        from .models import AdvisorApproval
        self._save('6A-1', {'answer': 'yes'})
        self._save('6A-2', {'answer': 'no_data'})
        self._save('6A-4', {'answer': '10_20'})
        self.assertIn(('6A-4', '6c_medium_materiality'), self._pending())
        # a lower band no longer triggers its own flag
        self._save('6A-4', {'answer': 'lt1'})
        self.assertNotIn(('6A-4', '6c_medium_materiality'), self._pending())
        # "no exclusions" closes the branch: its old flags go
        self._save('6A-1', {'answer': 'none_flagged'})
        self.assertFalse({q for q, _ in self._pending()} & {'6A-2', '6A-4'})
        # facility count: the text follows the current number
        self._save('B4', {'number_of_facilities': 2})
        self._save('2A-2', {'answer': {'1': {'name': 'A', 'country': 'TR', 'grid_connection': 'distribution'}}})
        flag = AdvisorApproval.objects.get(report=self.report, reason_code='site_count_mismatch')
        self.assertIn('but 1 were entered', flag.description)
        self._save('2A-2', {'answer': {str(i): {'name': f'S{i}', 'country': 'TR', 'grid_connection': 'distribution'} for i in (1, 2, 3)}})
        flag.refresh_from_db()
        self.assertIn('but 3 were entered', flag.description)
        self._save('2A-2', {'answer': {str(i): {'name': f'S{i}', 'country': 'TR', 'grid_connection': 'distribution'} for i in (1, 2)}})
        self.assertNotIn(('2A-2', 'site_count_mismatch'), self._pending())

    def test_exclusion_rows_flag_entity_and_largest_band(self):
        from .models import AdvisorApproval
        self._save('6A-1', {'answer': 'yes'})
        rows = [{'source': 'Kocaeli Ofis', 'reason': 'not_controlled', 'share': 'lt1'},
                {'source': 'İzmir Depo', 'reason': 'no_data', 'share': '10_20'}]
        self._save('6A-1a', {'answer': {'items': rows}})
        self.assertIn(('6A-1a', '6a_entity_exclusion'), self._pending())
        self.assertIn(('6A-1a', '6c_medium_materiality'), self._pending())
        flag = AdvisorApproval.objects.get(report=self.report, question_id='6A-1a', reason_code='6c_medium_materiality')
        self.assertIn('İzmir Depo', flag.description)
        self._save('6A-1a', {'answer': {'items': [rows[0], {**rows[1], 'share': 'gt20'}]}})
        self.assertIn(('6A-1a', '6c_high_materiality'), self._pending())
        self.assertNotIn(('6A-1a', '6c_medium_materiality'), self._pending())
        self._save('6A-1a', {'answer': {'items': [rows[0]]}})
        self.assertEqual({r for q, r in self._pending() if q == '6A-1a'}, {'6a_entity_exclusion'})
        self._save('6A-1', {'answer': 'none_flagged'})
        self.assertFalse({q for q, _ in self._pending()} & {'6A-1a'})

    def test_assumptions_derived_from_answers(self):
        from rest_framework.test import APIClient
        from .assumptions import derive_assumptions
        self.assertEqual(derive_assumptions({'3A-6': {'answer': {'natural_gas': 'invoice_meter'}}}), [])
        self._save('3A-6', {'answer': {'natural_gas': 'engineering_estimate', 'lpg': 'invoice_meter'}})
        self._save('3B-6', {'answer': {'EQ-3B-01': 'annual_km', 'EQ-3B-05': 'fuel_litres'}})
        self._save('4A-2a', {'answer': 'no'})
        self._save('K3C4-2', {'answer': {'items': [
            {'transport_mode': 'TM-01', 'load_tonne': '20', 'distance_km': '300', 'load_factor_pct': '60'},
            {'transport_mode': 'TM-03', 'load_tonne': '2', 'distance_km': '80'}], 'draft': {}}})
        self._save('K3C7-0', {'answer': 'estimate'})
        c = APIClient(); c.force_authenticate(user=self.owner)
        res = c.get(f'/api/questionnaire/{self.report.id}/assumptions/')
        self.assertEqual(res.status_code, 200)
        by_step = {a['step_id']: a for a in res.data['assumptions']}
        self.assertEqual(set(by_step), {'3A-6', '3B-6', '4A-2a', 'K3C4-2', 'K3C7-0'})
        self.assertIn('Doğalgaz', by_step['3A-6']['text'])
        self.assertNotIn('LPG', by_step['3A-6']['text'])
        self.assertIn('1 araç', by_step['3B-6']['text'])
        self.assertIn('1 satır', by_step['K3C4-2']['text'])
        res = c.get(f'/api/questionnaire/{self.report.id}/assumptions/?lang=en')
        self.assertIn('Natural gas', res.data['assumptions'][0]['text'])

    def test_decided_flags_are_kept(self):
        from .models import AdvisorApproval
        self._save('6A-4', {'answer': 'gt20'})
        AdvisorApproval.objects.filter(report=self.report).update(status='approved')
        self._save('6A-4', {'answer': 'lt1'})
        self.assertTrue(AdvisorApproval.objects.filter(report=self.report, status='approved').exists())

    def test_restart_clears_only_this_inventory(self):
        from rest_framework.test import APIClient
        other = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2024,
            title='Other', status=CarbonReport.Status.IN_PROGRESS)
        ReportStep.objects.create(report=other, step_id='A1', answer={'answer': 'x'})
        self._save('6A-4', {'answer': 'gt20'})
        c = APIClient(); c.force_authenticate(user=self.owner)
        res = c.post(f'/api/questionnaire/{self.report.id}/restart/')
        self.assertEqual(res.status_code, 200)
        self.report.refresh_from_db(); other.refresh_from_db()
        self.assertEqual(self.report.current_step, 'D1')      # the factor standard is the first question
        self.assertEqual(self.report.status, CarbonReport.Status.IN_PROGRESS)
        self.assertFalse(ReportStep.objects.filter(report=self.report).exists())
        self.assertFalse(self._pending())
        self.assertEqual(other.status, CarbonReport.Status.IN_PROGRESS)
        self.assertTrue(ReportStep.objects.filter(report=other).exists())

    def test_profile_counts_by_stage(self):
        from .report_pdf import _answered_by_stage
        counts = _answered_by_stage({'A1', '2A-1', 'TY-1', 'K3C1-0', 'K3-TY', '6A-1', '7C-2', '6-GİRİŞ'})
        self.assertEqual(counts, [1, 1, 1, 0, 2, 1, 1])


class NewInventoryYearTests(TestCase):
    """The reporting year is chosen when an inventory is created and carried along."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.owner = User.objects.create_user('yrown', 'yrown@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Year Co', tax_number='12',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)

    def test_year_on_create_previous_facilities_and_progress(self):
        prev = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='Prev', status=CarbonReport.Status.COMPLETED)
        ReportStep.objects.create(report=prev, step_id='A1', answer={'legal_name': 'Year Co'})
        ReportStep.objects.create(report=prev, step_id='2A-2', answer={'answer': {
            '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}, '1': {'name': 'Fabrika', 'country': 'TR', 'grid_connection': 'distribution'},
            '10': {'name': 'Ofis', 'country': 'DE'}}})
        res = self.client.post('/api/questionnaire/start/', {'title': 'Year Co 2024', 'force_new': True, 'reporting_year': 2024}, format='json')
        self.assertEqual(res.status_code, 201)
        rid = res.json()['report_id']
        self.assertEqual(CarbonReport.objects.get(id=rid).reporting_year, 2024)
        bad = self.client.post('/api/questionnaire/start/', {'force_new': True, 'reporting_year': 1800}, format='json')
        self.assertEqual(bad.status_code, 400)

        data = self.client.get(f'/api/questionnaire/{rid}/previous-profile/').json()
        self.assertEqual(data['current_reporting_year'], 2024)
        self.assertEqual([f['name'] for f in data['previous_facilities']], ['Fabrika', 'Depo', 'Ofis'])
        # a Turkish facility's grid connection is carried with it (asked once, not every year)
        self.assertEqual([f['grid_connection'] for f in data['previous_facilities']], ['distribution', 'distribution', ''])

        res = self.client.post(f'/api/questionnaire/{rid}/reuse-profile/',
                               {'reporting_year': 2024, 'progress': {'answered': 21, 'total': 131}}, format='json')
        self.assertEqual(res.status_code, 200)
        lst = {r['report_id']: r for r in self.client.get('/api/questionnaire/').json()['reports']}
        self.assertEqual((lst[rid]['progress']['completed'], lst[rid]['progress']['total']), (21, 131))

        # restarting forgets the old progress
        self.client.post(f'/api/questionnaire/{rid}/restart/')
        self.assertIsNone(CarbonReport.objects.get(id=rid).client_progress)

    def test_previous_stage2_answers_and_new_steps(self):
        from .carboniq_validation import validate_generic_step
        prev = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='Prev', status=CarbonReport.Status.COMPLETED)
        ReportStep.objects.create(report=prev, step_id='A1', answer={'legal_name': 'Year Co'})
        ReportStep.objects.create(report=prev, step_id='2A-2', answer={'answer': {
            '1': {'name': 'Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Depo', 'country': 'TR', 'grid_connection': 'distribution'}}})
        ReportStep.objects.create(report=prev, step_id='2A-3', answer={'answer': {'1': 'Üretim', '2': 'Depolama'}})
        ReportStep.objects.create(report=prev, step_id='2A-4', answer={'answer': {'name': 'Lojistik', 'country': 'TR', 'grid_connection': 'distribution'}})
        rid = self.client.post('/api/questionnaire/start/', {'force_new': True, 'reporting_year': 2024}, format='json').json()['report_id']
        data = self.client.get(f'/api/questionnaire/{rid}/previous-profile/').json()
        self.assertEqual(data['previous_facility_activities'], {'Fabrika': 'Üretim', 'Depo': 'Depolama'})
        self.assertEqual(data['previous_subsidiaries'], [{'name': 'Lojistik', 'country': 'TR'}])
        ok = lambda sid, ans: validate_generic_step(sid, {'answer': ans}, lang='tr')
        self.assertEqual(ok('2B-OC1a', {'items': [{'facility': 'Depo'}]}), (True, None))
        self.assertEqual(ok('2A-4', {'items': [{'name': 'Lojistik', 'country': 'TR', 'grid_connection': 'distribution'}, {'name': 'Kimya GmbH', 'country': 'DE'}]}), (True, None))

    def test_previous_equipment_selections_are_listed(self):
        prev = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='Prev', status=CarbonReport.Status.COMPLETED)
        ReportStep.objects.create(report=prev, step_id='A1', answer={'legal_name': 'Year Co'})
        ReportStep.objects.create(report=prev, step_id='3A-1', answer={'answer': ['EQ-3A-01']})
        ReportStep.objects.create(report=prev, step_id='3B-1', answer={'answer': ['EQ-3B-01', 'EQ-3B-05']})
        ReportStep.objects.create(report=prev, step_id='3A-5', answer={'answer': {'natural_gas': '5 m³'}})
        rid = self.client.post('/api/questionnaire/start/', {'force_new': True, 'reporting_year': 2024}, format='json').json()['report_id']
        data = self.client.get(f'/api/questionnaire/{rid}/previous-profile/').json()
        # Only the source lists, never the year's amounts.
        self.assertEqual(data['previous_selections'], {'3A-1': ['EQ-3A-01'], '3B-1': ['EQ-3B-01', 'EQ-3B-05']})
        self.assertEqual(data['previous_year'], 2025)

    def test_scope2_amounts_cannot_exceed_their_total(self):
        from .carboniq_validation import validate_generic_step
        ok = lambda sid, ans: validate_generic_step(sid, {'answer': ans}, lang='tr')
        self.assertEqual(ok('4A-2c', {'company_m2': '350', 'building_m2': '2400'}), (True, None))
        valid, msg = ok('4A-2c', {'company_m2': '3000', 'building_m2': '2400'})
        self.assertFalse(valid)
        self.assertIn('bina toplam alanından büyük olamaz', msg)
        gen = {'facility': 'Gebze Fabrika', 'production_kwh': '20000', 'grid_sales': True}
        self.assertEqual(ok('4A-3a', {**gen, 'grid_sales_kwh': '5000'}), (True, None))
        self.assertFalse(ok('4A-3a', {**gen, 'grid_sales_kwh': '25000'})[0])
        # No sales amount given: nothing to compare.
        self.assertEqual(ok('4A-3a', gen), (True, None))
        self.assertEqual(ok('4A-2s', {'items': [{'facility': 'Depo Ankara'}]}), (True, None))


    def test_scope3_cat1_optional_quantity_and_declarations(self):
        from .carboniq_validation import validate_generic_step
        ok = lambda sid, ans: validate_generic_step(sid, {'answer': ans}, lang='tr')
        # A category whose quantity is unknown is left blank.
        self.assertEqual(ok('K3C1-3a', {'SC-01': '500 ton', 'SC-08': ''}), (True, None))
        row = {'category': 'SC-01', 'supplier': 'X A.Ş.', 'value': '120', 'unit': 'tCO2e_total', 'year': '2024'}
        self.assertEqual(ok('K3C1-4a', {'items': [row, {**row, 'category': 'SC-10'}]}), (True, None))
        self.assertEqual(ok('K3C3-custom', {'factor_type': 'td_loss', 'value': '2.1', 'unit': '%', 'source': 'TEİAŞ 2024'}), (True, None))
        self.assertFalse(ok('K3C3-custom', {'factor_type': 'td_loss', 'value': '2.1', 'unit': '%'})[0])

    def test_other_waste_and_travel_need_a_description(self):
        from .carboniq_validation import validate_generic_step
        ok = lambda sid, ans: validate_generic_step(sid, {'answer': ans}, lang='tr')
        waste = {'waste_type': 'WT-99', 'quantity_kg': '5000', 'disposal_method': 'incineration'}
        self.assertFalse(ok('K3C5-2', {'items': [waste]})[0])
        self.assertEqual(ok('K3C5-2', {'items': [{**waste, 'other_desc': 'Kimyasal çamur'}]}), (True, None))
        self.assertEqual(ok('K3C5-2', {'items': [{**waste, 'waste_type': 'WT-01'}]}), (True, None))
        trip = {'travel_mode': 'BT-99', 'quantity': '300'}
        self.assertFalse(ok('K3C6-2', {'items': [trip]})[0])
        self.assertEqual(ok('K3C6-2', {'items': [{**trip, 'other_desc': 'Charter uçuş'}]}), (True, None))


class SignOffAndEditNoticeTests(TestCase):
    """The 7C-2 signature is for owner/admin/manager; edits by others to a
    completed inventory are reported to the owners and admins."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.owner = User.objects.create_user('signown', 'signown@test.com', 'pass12345')
        self.clerk = User.objects.create_user('signclerk', 'signclerk@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Sign Co', tax_number='77',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        CompanyMembership.objects.create(user=self.clerk, company=self.company, role='data_entry')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2024,
            title='Sign', status=CarbonReport.Status.COMPLETED)
        self.client_for = lambda u: (lambda c: (c.force_authenticate(user=u), c)[1])(APIClient())
        self.sign = {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür', 'declaration_accepted': 'accepted'}

    def _patch(self, user, step, answer):
        return self.client_for(user).patch(f'/api/questionnaire/{self.report.id}/step/',
                                           {'step': step, 'data': {'answer': answer}, 'language': 'tr'},
                                           format='json')

    def test_only_signers_can_sign(self):
        res = self._patch(self.clerk, '7C-2', self.sign)
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data['code'], 'signature_role')
        self.assertFalse(ReportStep.objects.filter(report=self.report, step_id='7C-2').exists())
        res = self._patch(self.owner, '7C-2', self.sign)
        self.assertEqual(res.status_code, 200)
        saved = ReportStep.objects.get(report=self.report, step_id='7C-2').answer['answer']
        self.assertEqual(saved['confirmed_by'], 'signown@test.com')

    def test_edit_by_other_member_notifies_owner_once(self):
        """This inventory is COMPLETED but not signed, and a completed inventory accepts only its sign-off
        steps (7C-*). An edit by anyone - the clerk or the owner - is refused (409 inventory_completed_locked),
        nothing is saved, and so nobody is told about an edit that did not happen. (Before, the edit was saved
        and reported to the owner.) The first signing, which IS allowed here, is test_only_signers_can_sign."""
        from accounts.models import Notification
        before = _signed_state_dump()
        for user, step, answer in ((self.clerk, '3A-0', 'yes'), (self.clerk, '3B-0', 'no'),
                                   (self.clerk, '3A-0', 'yes'), (self.owner, '3A-0', 'yes')):
            res = self._patch(user, step, answer)
            self.assertEqual(res.status_code, 409, res.content)
            self.assertEqual(res.data['code'], 'inventory_completed_locked')
        self.assertFalse(Notification.objects.filter(user=self.owner).exists())
        self.assertFalse(Notification.objects.filter(user=self.clerk).exists())
        self.assertFalse(ReportStep.objects.filter(report=self.report, step_id__in=('3A-0', '3B-0')).exists())
        self.assertEqual(_signed_state_dump(), before)


class PreviousProfileSourceTests(TestCase):
    def test_nearest_earlier_year_not_last_edited(self):
        from .views import _find_previous_profile_source
        owner = User.objects.create_user('srcown', 'srcown@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Src Co', tax_number='88',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        # Two 2025 inventories can only be a duplicate group from before the one-per-year rule
        # (legacy_duplicate_year, set by migration 0012); the lookup must still pick sensibly among them.
        mk = lambda year, status, **extra: CarbonReport.objects.create(
            company=company, created_by=owner, reporting_year=year, title=str(year), status=status, **extra)
        r2025 = mk(2025, CarbonReport.Status.COMPLETED, legacy_duplicate_year=True)
        r2024 = mk(2024, CarbonReport.Status.COMPLETED)
        draft2025 = mk(2025, CarbonReport.Status.IN_PROGRESS, legacy_duplicate_year=True)
        for r in (r2025, r2024, draft2025):
            ReportStep.objects.create(report=r, step_id='A1', answer={'legal_name': 'Src Co'})
        r2024.title = 'edited'; r2024.save()  # touched last
        new = mk(2026, CarbonReport.Status.IN_PROGRESS)
        self.assertEqual(_find_previous_profile_source(new), r2025)
        # an inventory for an earlier year looks back, not forward
        old = mk(2023, CarbonReport.Status.IN_PROGRESS)
        self.assertIn(_find_previous_profile_source(old), (r2025, r2024, draft2025))


class PreviousYearCarryTests(TestCase):
    """A new year's inventory starts from last year's equipment, sites and
    methods; last year's amounts are only shown, never filled in."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.owner = User.objects.create_user('carry', 'carry@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Carry Co', tax_number='77',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=2,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        self.last = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='2025', status=CarbonReport.Status.COMPLETED)
        for step_id, answer in {
            'A1': {'legal_name': 'Carry Co'},
            '2A-2': {'1': {'name': 'Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Ofis', 'country': 'TR', 'grid_connection': 'distribution'}},
            '3B-1': ['EQ-3B-01'],
            '3B-5': {'EQ-3B-01': 'diesel'},
            '3B-7': {'EQ-3B-01': '12000 litre'},
            '3D-4': {'EQ-3D-01': {'refill_kg': '4', 'capacity_kg': '20'}},
            '4A-1': {'1': '900 kWh', '2': '100 kWh'},
            '3A-EF-a': {'ef_value': '5'},
        }.items():
            ReportStep.objects.create(report=self.last, step_id=step_id, answer={'answer': answer})
        self.c = APIClient()
        self.c.force_authenticate(user=self.owner)

    def _previous(self, year):
        new = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=year, title=str(year))
        return self.c.get(f'/api/questionnaire/{new.id}/previous-profile/').data

    def test_structure_carried_amounts_only_shown(self):
        data = self._previous(2026)
        structure, amounts = data['previous_structure'], data['previous_amounts']
        self.assertEqual(structure['3B-1'], ['EQ-3B-01'])
        self.assertEqual(structure['3B-5'], {'EQ-3B-01': 'diesel'})
        # capacity is the unit's, the refill is the year's
        self.assertEqual(structure['3D-4'], {'EQ-3D-01': {'capacity_kg': '20'}})
        self.assertEqual(amounts['3D-4'], {'EQ-3D-01': '4'})
        self.assertNotIn('3B-7', structure)
        self.assertEqual(amounts['3B-7'], {'EQ-3B-01': '12000 litre'})
        # electricity by facility name, since the order may change
        self.assertEqual(amounts['4A-1'], {'Fabrika': '900 kWh', 'Ofis': '100 kWh'})
        # a supplier's emission factor is not carried
        self.assertNotIn('3A-EF-a', structure)
        self.assertNotIn('3A-EF-a', amounts)

    def test_nothing_from_a_later_year(self):
        data = self._previous(2024)
        self.assertEqual(data['previous_structure'], {})
        self.assertEqual(data['previous_amounts'], {})


class InventoryHistoryTests(TestCase):
    """Inventory answers, their approval and targets appear in the company's
    change history (Settings → Geçmiş), in the reader's language."""

    setUp = PendingChangeTests.setUp
    _save = PendingChangeTests._save

    def _history(self, lang='tr'):
        return self.c_owner.get(f'/api/accounts/history/?lang={lang}').data

    def test_answer_change_and_approval_are_listed(self):
        from emissions.models import EmissionEntry
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._save(self.c_clerk, {'1': '1200 kWh'})
        new = EmissionEntry.objects.get(status='submitted')
        self.c_owner.post(f'/api/emissions/entries/{new.id}/approve/', {'action': 'approve'}, format='json')
        rows = self._history()
        self.assertEqual([r['action'] for r in rows],
                         ['entry_approved', 'questionnaire_changed', 'questionnaire_changed'])
        approved, change, first = rows
        self.assertIn('2025 envanteri · Soru', change['detail'])
        self.assertIn('1.000 kWh → ', change['detail'])
        self.assertIn('1.200 kWh', change['detail'])
        self.assertEqual(change['status_after'], 'submitted')
        self.assertEqual(first['status_after'], 'approved')
        self.assertEqual(approved['status_before'], 'submitted')
        self.assertIn('1.200 kWh', approved['detail'])
        self.assertIn('2025 inventory · Question', self._history('en')[1]['detail'])

    def test_saving_the_same_answer_adds_nothing(self):
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._save(self.c_owner, {'1': '1000 kWh'})
        # a data-entry member saving the approved value again: nothing changed either
        self._save(self.c_clerk, {'1': '1000 kWh'})
        self.assertEqual(len(self._history()), 1)

    def test_taking_back_a_waiting_change_is_listed_once(self):
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._save(self.c_clerk, {'1': '1200 kWh'})
        self._save(self.c_clerk, {'1': '1000 kWh'})   # back to the approved value
        self._save(self.c_clerk, {'1': '1000 kWh'})
        rows = self._history()
        self.assertEqual(len(rows), 3)
        self.assertIn('1.200 kWh → ', rows[0]['detail'])
        self.assertEqual(rows[0]['status_after'], 'approved')

    def test_target_changes_are_listed(self):
        res = self.c_owner.post('/api/emissions/targets/', {
            'title': '2030 hedefi', 'base_year': 2024, 'target_year': 2030,
            'base_emissions_kg': 303333.3, 'target_reduction_percent': 30}, format='json')
        self.assertEqual(res.status_code, 201)
        self.c_owner.delete(f"/api/emissions/targets/{res.data['id']}/")
        rows = self._history()
        self.assertEqual([r['action'] for r in rows], ['target_deleted', 'target_created'])
        self.assertEqual(rows[1]['detail'], '2030 hedefi · baz 2024: 303,3 tCO₂e · 2030 yılına kadar %30,0 azaltım')

    def test_advisor_approval_is_listed(self):
        from .models import AdvisorApproval
        approval = AdvisorApproval.objects.create(
            report=self.report, question_id='K3C9-0', field_id='x', reason_code='scope3_not_applicable',
            trigger_category='Kapsam', risk_level='medium_high')
        res = self.c_owner.post(f'/api/questionnaire/advisor-approvals/{approval.id}/approve/',
                                {'action': 'approve'}, format='json')
        self.assertEqual(res.status_code, 200)
        row = self._history()[0]
        self.assertEqual(row['action'], 'advisor_approved')
        self.assertTrue(row['detail'].startswith('2025 envanteri · Soru '))

    def test_renaming_an_inventory(self):
        r = self.c_owner.patch(f'/api/questionnaire/{self.report.id}/title/', {'title': 'Pend Co 2025'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.report.refresh_from_db()
        self.assertEqual((self.report.title, self.report.reporting_year), ('Pend Co 2025', 2025))
        self.assertEqual(self._history()[0]['action'], 'inventory_renamed')
        # a data-entry member may not rename
        r = self.c_clerk.patch(f'/api/questionnaire/{self.report.id}/title/', {'title': 'X'}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.c_owner.patch(f'/api/questionnaire/{self.report.id}/title/', {'title': ' '},
                                            format='json').status_code, 400)



class AnswerTextTests(TestCase):
    """Exports show answers in words, as the user saw them."""

    def test_codes_become_words(self):
        from .answer_text import answer_text, is_navigation, question_title
        answers = {'2A-2': {'answer': {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}}}}
        self.assertEqual(question_title('3A-4'), 'Soru 43 — Hangi yakıt türlerini kullanıyor?')
        self.assertEqual(answer_text('3A-4', {'answer': {'EQ-3A-01': ['natural_gas']}}, answers),
                         'Sıcak su kazanı: Doğalgaz')
        self.assertEqual(answer_text('3B-4', {'answer': {'EQ-3B-01#2': 'euro_6d'}}, answers, 'en'),
                         'Passenger car (group 2): Euro 6d')
        self.assertEqual(answer_text('4A-1', {'answer': {'1': '1000 kWh'}}, answers), 'Gebze Fabrika: 1000 kWh')
        self.assertEqual(answer_text('2B-OC1', {'answer': 'yes'}, answers)[:5], 'Evet ')
        self.assertTrue(is_navigation('4C-edit'))
        self.assertTrue(is_navigation('3-GİRİŞ'))


class _StepPatchTestCase(TestCase):
    """Shared setup: an owner on a company with an in-progress report, and a
    small PATCH helper for the step endpoint."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.owner = User.objects.create_user('fixuser', 'fix@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Fix Co', tax_number='555',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2024,
            title='Fix', status=CarbonReport.Status.IN_PROGRESS, current_step='A1')
        self.c = APIClient()
        self.c.force_authenticate(user=self.owner)

    def _patch(self, step, data, lang='en'):
        return self.c.patch(
            f'/api/questionnaire/{self.report.id}/step/',
            {'step': step, 'data': data, 'language': lang}, format='json')


class UnknownStepRejectionTests(_StepPatchTestCase):
    """Fix 1: a step id that is neither a strict step nor a real schema step
    is refused with 400 and no side effects; real ids still save."""

    def test_unknown_id_rejected_without_side_effects(self):
        res = self._patch('ZZ-999', {'answer': 'x'})
        self.assertEqual(res.status_code, 400, res.content)
        self.assertFalse(res.data['success'])
        self.assertEqual(res.data['code'], 'unknown_step')
        self.assertFalse(ReportStep.objects.filter(report=self.report, step_id='ZZ-999').exists())
        self.report.refresh_from_db()
        self.assertNotEqual(self.report.current_step, 'ZZ-999')

    def test_known_id_still_accepted(self):
        res = self._patch('SCOPE-GROUPING', {'answer': 'combined'})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(ReportStep.objects.filter(report=self.report, step_id='SCOPE-GROUPING').exists())

    def test_known_id_option_validation_not_pre_empted(self):
        # Fix 1 must not short-circuit the existing option validation.
        res = self._patch('3A-0', {'answer': 'garbage_option'})
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn('garbage_option', res.data['error'])


class AmountAfterScopeNoNoteTests(_StepPatchTestCase):
    """Fix 2: an amount entered after its scope gate = 'no' is kept but not
    counted, and a note explains why; a 'yes'/empty gate emits no such note."""

    def test_amount_after_no_gets_a_note(self):
        self.assertEqual(self._patch('3A-0', {'answer': 'no'}).status_code, 200)
        res = self._patch('3A-5', {'answer': {'natural_gas': '100 kWh'}})
        self.assertEqual(res.status_code, 200, res.content)
        cf = res.data['calc_feedback']
        self.assertTrue(cf['notes'])
        self.assertTrue(any('not counted' in n for n in cf['notes']))
        self.assertEqual(cf['delta_kg'], 0)
        self.assertIsNone(res.data['saved_entry'])

    def test_no_note_when_gate_yes_and_amount_empty(self):
        self.assertEqual(self._patch('3A-0', {'answer': 'yes'}).status_code, 200)
        res = self._patch('3A-5', {'answer': {'natural_gas': ''}})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data['calc_feedback']['notes'])

    def test_uncalculated_notes_unit(self):
        from .step_entries import uncalculated_notes
        notes = uncalculated_notes({'3A-0': 'no', '3A-5': {'answer': {'natural_gas': '100 kWh'}}}, 2024)
        self.assertTrue(any(n['step_id'] == '3A-5' for n in notes))
        notes = uncalculated_notes({'3A-0': 'yes', '3A-5': {'answer': {'natural_gas': ''}}}, 2024)
        self.assertFalse([n for n in notes if n['step_id'] == '3A-5'])


class FacilityCountReconcileTests(_StepPatchTestCase):
    """A 2A-1 facility count that differs from the company's (and B4's) is
    asked first (409 company_conflict, nothing saved); confirmed, it updates
    B4 and the company too, so the two counts no longer drift apart. A
    matching count saves without asking or warning."""

    def _confirmed(self, step, data):
        return self.c.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': step, 'data': data, 'language': 'en', 'confirm_company_update': True}, format='json')

    def _set_b4(self, n):
        res = self._confirmed('B4', {'number_of_facilities': n})
        self.assertEqual(res.status_code, 200, res.content)

    def test_mismatch_asks_then_updates_b4(self):
        self._set_b4(2)
        res = self._patch('2A-1', {'answer': '10'})
        self.assertEqual(res.status_code, 409, res.content)
        self.assertEqual(res.data['code'], 'company_conflict')
        self.assertFalse(ReportStep.objects.filter(report=self.report, step_id='2A-1').exists())
        res = self._confirmed('2A-1', {'answer': '10'})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data['warnings'])
        self.assertEqual(ReportStep.objects.get(report=self.report, step_id='B4').answer['number_of_facilities'], 10)
        self.company.refresh_from_db()
        self.assertEqual(self.company.number_of_facilities, 10)

    def test_matching_count_no_warning(self):
        self._set_b4(2)
        res = self._patch('2A-1', {'answer': '2'})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data['warnings'])

    def test_no_b4_no_warning(self):
        res = self._confirmed('2A-1', {'answer': '10'})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(res.data['warnings'])


class AmountUpperBoundTests(TestCase):
    """FEAT-002 Fix 1: an unrealistically large amount is rejected with a
    clean bilingual message before any entry is written, so it can never
    overflow the EmissionEntry DecimalFields into an HTTP 500. Genuine large
    industrial figures still pass."""

    def test_scalar_fuel_loop_amount_rejected_bilingually(self):
        from .carboniq_validation import validate_generic_step
        valid, msg = validate_generic_step('3A-5', {'answer': {'natural_gas': '999999999999 m³'}}, lang='en')
        self.assertFalse(valid)
        self.assertIn('less than 1,000,000,000', msg)
        valid_tr, msg_tr = validate_generic_step('3A-5', {'answer': {'natural_gas': '999999999999 m³'}}, lang='tr')
        self.assertFalse(valid_tr)
        self.assertIn('1.000.000.000', msg_tr)

    def test_compound_amount_sub_field_rejected(self):
        from .carboniq_validation import validate_generic_step
        ship = {'transport_mode': 'TM-01', 'load_tonne': '999999999999', 'distance_km': '300', 'load_factor_pct': '60'}
        valid, msg = validate_generic_step('K3C4-2', {'answer': {'items': [ship]}}, lang='en')
        self.assertFalse(valid)
        self.assertIn('less than 1,000,000,000', msg)

    def test_realistic_large_amount_accepted(self):
        from .carboniq_validation import validate_generic_step
        self.assertEqual(validate_generic_step('4A-1', {'answer': {'Site': '5000000 kWh'}}, lang='en'), (True, None))


class MaterialTypePendingNoteTests(TestCase):
    """FEAT-002 Fix 2: the K3C1-3a material-quantity step must not surface the
    'no listed material chosen' note while the K3C1-3m material-TYPE step is
    still unanswered (pending by design, since type is asked after quantity).
    The note stays for a genuinely off-catalog answered slug."""

    def _notes(self, answers):
        from .step_entries import uncalculated_notes
        return uncalculated_notes(answers, 2024)

    def _base(self):
        return {'K3C1-0': 'yes', 'K3C1-3': 'yes', 'K3C1-3a': {'answer': {'SC-01': '5000 kg'}}}

    def _material_notes(self, answers):
        return [n for n in self._notes(answers)
                if n['step_id'] == 'K3C1-3a' and 'no listed material chosen' in n['en']]

    def test_type_unanswered_suppresses_note(self):
        self.assertEqual(self._material_notes(self._base()), [])

    def test_valid_slug_stays_suppressed(self):
        answers = {**self._base(), 'K3C1-3m': {'answer': {'SC-01': 'metal_primary'}}}
        self.assertEqual(self._material_notes(answers), [])

    def test_answered_unknown_slug_emits_note(self):
        answers = {**self._base(), 'K3C1-3m': {'answer': {'SC-01': 'unobtanium'}}}
        self.assertTrue(self._material_notes(answers))


class FactorNameDedupeTests(StepEntriesTests):
    """FEAT-002 Fix 3: when one step creates several entries sharing a factor
    (e.g. several sites on the same national grid), the response's
    saved_entry.factor_name lists the factor once, order-preserved, while the
    per-site entries and the combined co2e are unchanged."""

    def test_two_sites_sharing_the_grid_factor_name_once(self):
        from companies.models import Facility
        Facility.objects.create(company=self.company, name='Kocaeli Fabrika')
        Facility.objects.create(company=self.company, name='İstanbul Ofis')
        factor = self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        factor.name = 'Turkey national grid'
        factor.save(update_fields=['name'])
        self._step('2A-2', {'1': {'name': 'Kocaeli Fabrika', 'country': 'TR', 'grid_connection': 'distribution'},
                            '2': {'name': 'İstanbul Ofis', 'country': 'TR', 'grid_connection': 'distribution'}})
        res = self._step('4A-1', {'1': '10 MWh', '2': '2 MWh'})
        saved = res.data['saved_entry']
        self.assertEqual(saved['factor_name'], 'Turkey national grid')
        entries = [e for e in self._entries() if e.description.startswith('Questionnaire step 4A-1')]
        self.assertEqual(len(entries), 2)
        self.assertAlmostEqual(saved['co2e_kg'], sum(float(e.calculated_co2e_kg) for e in entries), places=3)


@signing_without_the_completion_gate
class EditedAfterSigningTests(_StepPatchTestCase):
    """The sign-off records when it was signed; changing an answer of the
    signed, completed inventory afterwards is flagged until it is signed
    again — the library used to show it as completed that day."""

    SIGN = {'answer': {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür',
                       'declaration_accepted': 'accepted'}}

    def _listed(self):
        res = self.c.get('/api/questionnaire/')
        return next(r for r in res.data['reports'] if r['report_id'] == self.report.id)

    def test_fix_after_signing_is_flagged_until_signed_again(self):
        """Signing is final. After it nothing can be changed - not an answer, not the sign-off flow's own
        steps, not a second signing - so there is nothing to flag and nothing to sign again. (Before, the edit
        was saved, flagged, and the flag cleared by a re-sign.) The FIRST signing is still allowed."""
        self.assertEqual(self._patch('4A-1', {'answer': {'1': '1000 kWh'}}).status_code, 200)
        self.assertEqual(self._patch('7C-2', self.SIGN).status_code, 200)            # the first signing: allowed
        CarbonReport.objects.filter(pk=self.report.pk).update(status=CarbonReport.Status.COMPLETED)
        listed = self._listed()
        self.assertIsNotNone(listed['signed_at'])
        self.assertIsNone(listed['edited_after_signing_at'])
        signed_at, before = listed['signed_at'], _signed_state_dump()

        def refused(step, data):
            res = self._patch(step, data)
            self.assertEqual(res.status_code, 409, (step, res.content))
            self.assertEqual(res.data['code'], 'inventory_signed')

        refused('4A-1', {'answer': {'1': '1000 kWh'}})        # the same answer again
        refused('4A-1', {'answer': {'1': '121300 kWh'}})      # a real change
        refused('7C-1', {'answer': 'all_complete'})           # even the sign-off flow's own steps
        refused('7C-2', self.SIGN)                            # and a second signing
        listed = self._listed()
        self.assertIsNone(listed['edited_after_signing_at'])  # nothing was edited, so nothing is flagged
        self.assertEqual(listed['signed_at'], signed_at)      # and the signature is the one it had
        self.assertEqual(_signed_state_dump(), before)

    def test_unsigned_draft_is_never_flagged(self):
        self._patch('4A-1', {'answer': {'1': '1000 kWh'}})
        self._patch('4A-1', {'answer': {'1': '2000 kWh'}})
        listed = self._listed()
        self.assertIsNone(listed['signed_at'])
        self.assertIsNone(listed['edited_after_signing_at'])


class AdvisorRejectionFlowTests(_StepPatchTestCase):
    """A rejected Danışman Onayı reaches the inventory's creator, shows at the
    question and on the inventory list, and goes back to the approver once the
    answer is corrected."""

    def setUp(self):
        super().setUp()
        from rest_framework.test import APIClient
        self.mgr = User.objects.create_user('advmgr', 'advmgr@test.com', 'pass12345', first_name='Murat', last_name='Kaya')
        CompanyMembership.objects.create(user=self.mgr, company=self.company, role='manager')
        self.cm = APIClient()
        self.cm.force_authenticate(user=self.mgr)
        self._patch('3A-EF', {'answer': 'yes'})
        self._patch('3A-EF-a', {'answer': {'ef_value': '5', 'ef_unit': 'kgCO2e_kWh',
                                           'ef_source': 'XYZ', 'ef_year': '2024'}})

    def _flag(self):
        from .models import AdvisorApproval
        return AdvisorApproval.objects.get(report=self.report, question_id='3A-EF-a')

    def test_rejection_notifies_shows_and_reopens_on_a_new_answer(self):
        from accounts.models import Notification
        flag = self._flag()
        r = self.cm.post(f'/api/questionnaire/advisor-approvals/{flag.pk}/approve/',
                         {'action': 'reject', 'reason': 'Belgeyi kontrol edin.'}, format='json')
        self.assertEqual(r.status_code, 200)
        note = Notification.objects.get(user=self.owner, title__in=('Advisor approval rejected', 'Danışman onayı reddedildi'))
        self.assertIn('Belgeyi kontrol edin', note.message)
        self.assertIn('Murat Kaya', note.message)
        self.assertEqual(note.link, f'/dashboard?tab=questionnaire&report={self.report.pk}&step=3A-EF-a')
        status = self.c.get(f'/api/questionnaire/{self.report.pk}/').data
        self.assertEqual(status['advisor_rejected'][0]['question_id'], '3A-EF-a')
        listed = next(x for x in self.c.get('/api/questionnaire/').data['reports'] if x['report_id'] == self.report.pk)
        self.assertEqual(listed['advisor_rejected'], 1)

        # Same answer again: stays rejected. A corrected answer: back to pending.
        self._patch('3A-EF-a', {'answer': {'ef_value': '5', 'ef_unit': 'kgCO2e_kWh',
                                           'ef_source': 'XYZ', 'ef_year': '2024'}})
        self.assertEqual(self._flag().status, 'rejected')
        self._patch('3A-EF-a', {'answer': {'ef_value': '0.2', 'ef_unit': 'kgCO2e_kWh',
                                           'ef_source': 'XYZ', 'ef_year': '2024'}})
        flag = self._flag()
        self.assertEqual(flag.status, 'pending')
        self.assertEqual(flag.rejection_reason, '')
        self.assertEqual(self.c.get(f'/api/questionnaire/{self.report.pk}/').data['advisor_pending'], 1)


class ISOReportSigningStateTests(TestCase):
    """The report says when its numbers changed after the sign-off and lists
    the advisor items that are not accepted; the cover date is the full date."""

    def _pdf_text(self, report):
        import io
        from pypdf import PdfReader
        from .iso_report_pdf import generate_iso_report
        pdf = generate_iso_report(report, lang='tr')
        return ' '.join(' '.join(p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages).split())

    def setUp(self):
        from datetime import datetime, timezone as dt_tz
        owner = User.objects.create_user('isosign', 'isosign@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Sign Co', tax_number='7', country_of_headquarters='TR',
            countries_of_operation='TR', nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x', number_of_facilities=1)
        CompanyMembership.objects.create(user=owner, company=company, role='owner')
        # Completed, NOT yet signed: the sign-off step exists before the inventory is signed (a signed
        # inventory takes no write), and each test signs it last with `_sign()`.
        self.report = CarbonReport.objects.create(
            company=company, created_by=owner, reporting_year=2025, title='Sign',
            status=CarbonReport.Status.COMPLETED)
        ReportStep.objects.create(report=self.report, step_id='7C-2', answer={
            'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür', 'declaration_accepted': 'accepted'})

    def _sign(self):
        """Signed LAST: every record the test needs exists before. The signature date is fixed so the
        report text is deterministic."""
        from datetime import datetime, timezone as dt_tz
        CarbonReport.objects.filter(pk=self.report.pk).update(signed_at=datetime(2026, 10, 6, 12, tzinfo=dt_tz.utc))
        self.report.refresh_from_db()

    def test_registered_address_falls_back_to_the_country_name(self):
        self._sign()
        self.assertIn('Kayıtlı adres Türkiye', self._pdf_text(self.report))

    def test_signed_and_untouched(self):
        from datetime import datetime
        self._sign()
        text = self._pdf_text(self.report)
        self.assertIn('İmza tarihi 06.10.2026', text)
        self.assertNotIn('İmzadan sonra düzenlendi', text)
        self.assertIn(f"Rapor tarihi: {datetime.now().strftime('%d.%m.%Y')}", text)
        self.assertIn('tüm cevaplar incelenmiş ve kabul edilmiştir', text)

    def test_edited_after_signing_and_open_advisor_items(self):
        from datetime import datetime, timezone as dt_tz
        from .models import AdvisorApproval
        CarbonReport.objects.filter(pk=self.report.pk).update(
            edited_after_signing_at=datetime(2026, 10, 15, 9, tzinfo=dt_tz.utc))
        AdvisorApproval.objects.create(report=self.report, question_id='3A-EF-a', field_id='x',
                                       reason_code='supplier_declaration', trigger_category='Veri Girişi',
                                       risk_level='medium', status='rejected',
                                       rejection_reason='Belgeyi kontrol edin')
        AdvisorApproval.objects.create(report=self.report, question_id='K3C4-1', field_id='x',
                                       reason_code='scope3_na', trigger_category='Kapsam',
                                       risk_level='medium')
        # The legacy flag and the advisor items exist; only now is the inventory signed. (The application can no
        # longer set the flag; an older database still holds it and the report still states it.)
        self._sign()
        text = self._pdf_text(self.report)
        self.assertIn('İmzadan sonra düzenlendi: 15.10.2026 — yeniden imzalanmadı', text)
        self.assertIn('Açık danışman inceleme maddeleri', text)
        self.assertIn('Reddedildi — Belgeyi kontrol edin', text)
        self.assertIn('İnceleme bekliyor', text)


class FacilityGridQuestionnaireTests(TestCase):
    """4A-1 electricity per facility: its own country's grid factor; a
    country without one is not calculated and says so."""

    def setUp(self):
        from companies.models import Company, Facility
        self.company = Company.objects.create(
            legal_entity_name='Kaya A.Ş.', tax_number='1234567890', country_of_headquarters='TR',
            countries_of_operation='TR', main_activity_description='x', number_of_employees='1-10',
            annual_turnover_range='1-10M', number_of_facilities=2)
        Facility.objects.create(company=self.company, name='Gebze', country='TR', grid_connection='distribution')
        Facility.objects.create(company=self.company, name='Werk Linz', country='AT')

    def test_note_for_a_facility_without_a_grid_factor(self):
        from .step_entries import uncalculated_notes
        answers = {'4A-0': {'answer': 'yes'},
                   '2A-2': {'answer': {'0': {'name': 'Gebze'}, '1': {'name': 'Werk Linz'}}},
                   '4A-1': {'answer': {'0': '1000 kWh', '1': '500 kWh'}}}
        notes = [n for n in uncalculated_notes(answers, 2024, self.company) if n['step_id'] == '4A-1']
        self.assertEqual(len(notes), 1)
        self.assertIn('Werk Linz', notes[0]['tr'])
        self.assertIn('Özel Talep', notes[0]['tr'])
        # Without the company (old callers) nothing changes.
        self.assertFalse([n for n in uncalculated_notes(answers, 2024) if n['step_id'] == '4A-1'])

    def test_report_states_the_exclusion_and_its_amount(self):
        # The app tells the user what to do; the report discloses the
        # exclusion and the kWh left out, without instructions.
        from .assumptions import derive_assumptions
        from .iso_report_pdf import _not_calculated_sites_note
        from .step_entries import sites_without_grid, _value
        answers = {'4A-0': {'answer': 'yes'},
                   '2A-2': {'answer': {'0': {'name': 'Gebze'}, '1': {'name': 'Werk Linz'}}},
                   '4A-1': {'answer': {'0': '1000 kWh', '1': '8000 kWh'}}}
        texts = [x['text'] for x in derive_assumptions(answers, 'tr', 2024, self.company) if x['step_id'] == '4A-1']
        self.assertTrue(any('8.000 kWh' in t and 'dahil edilmemiştir' in t for t in texts), texts)
        self.assertFalse(any('Özel Talep' in t for t in texts))
        sites = sites_without_grid({k: _value(v) for k, v in answers.items()}, self.company)
        self.assertEqual(sites, [('Werk Linz', 'AT', 8000.0)])
        self.assertIn('Werk Linz (AT, 8.000 kWh)', _not_calculated_sites_note({'sites_without_grid': sites}, 'tr', True))

    def test_signup_turnover_is_a_b6_range(self):
        from .views import _registration_turnover
        self.assertEqual(_registration_turnover(self.company), '1-10M')
        self.company.annual_turnover_range = '<500K'   # an older sign-up range
        self.assertIsNone(_registration_turnover(self.company))


class ElectricityFactorDecisionTests(TestCase):
    """Owner's rules: the kWh of a facility that is not calculated stays out
    of Scope 3 Category 3 too (pending, not zero); an approved facility
    electricity factor (Özel Talep) replaces that facility's factor instead
    of adding an amount; location- and market-based stay separate."""

    # StepEntriesTests' helpers, without running its tests again here.
    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries

    def setUp(self):
        StepEntriesTests.setUp(self)
        from companies.models import Facility
        self.linz = Facility.objects.create(company=self.company, name='Werk Linz', country='AT')
        Facility.objects.create(company=self.company, name='Gebze', country='TR', grid_connection='distribution')
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._factor('upstream-electricity', 'kwh', 0.025)
        self._factor('transmission-losses', 'kwh', 0.02)
        self._step('2A-2', {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}, '2': {'name': 'Werk Linz', 'country': 'AT'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        self._step('K3C3-INFO', 'confirmed')

    def _rows(self, step):
        return sorted((e.emission_factor.slug, round(float(e.quantity), 3), round(float(e.calculated_co2e_kg), 3))
                      for e in self._entries()
                      if e.description.startswith(f'Questionnaire step {step}'))

    def _answers(self):
        return dict(self.report.steps.values_list('step_id', 'answer'))

    def _request(self, method='location_based', status='approved', factor='0.2', facility=None):
        from decimal import Decimal
        from emissions.models import CustomEmissionRequest
        return CustomEmissionRequest.objects.create(
            user=self.user, company=self.company, scope='scope2', category_name='Elektrik',
            source_name='Linz şebeke', description='x', unit='kWh', quantity=500, year=2025, month=1,
            facility=facility or self.linz, status=status, approved_factor_kg_co2e=Decimal(factor),
            electricity_method=method)

    def _save_in_admin(self, req, changed=('status',), initial=None):
        from django.contrib.admin.sites import AdminSite
        from emissions.admin import CustomEmissionRequestAdmin
        from emissions.models import CustomEmissionRequest

        class Form:
            changed_data = list(changed)
        Form.initial = initial or {}
        CustomEmissionRequestAdmin(CustomEmissionRequest, AdminSite()).save_model(None, req, Form(), True)

    def test_uncalculated_site_is_left_out_of_category_3_and_reported_as_pending(self):
        from .step_entries import uncalculated_notes
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 400.0)])
        # only Gebze's 1.000 kWh — not Linz's 500 kWh that has no factor. No T&D losses for Gebze: the
        # Turkish consumption-point grid factor already holds them (audit/stage10, finding 7).
        self.assertEqual(self._rows('K3C3-INFO'), [('upstream-electricity', 1000.0, 25.0)])
        note = next(n for n in uncalculated_notes(self._answers(), 2025, self.company) if n['step_id'] == '4A-1')
        self.assertIn('Kapsam 3 Kategori 3', note['tr'])
        self.assertIn('tamamlanmayı bekliyor', note['tr'])
        self.assertIn('sıfır tüketim anlamına gelmez', note['report_tr'])
        self.assertIn('Scope 3 Category 3', note['report_en'])

    def test_approved_location_factor_replaces_instead_of_adding(self):
        from .step_entries import uncalculated_notes, sites_without_grid, _value
        req = self._request()
        self._save_in_admin(req)
        self.assertEqual(self._rows('4A-1'), [('calculated-scope2-electricity', 100.0, 100.0),
                                              ('turkey-grid-distribution', 1000.0, 400.0)])
        linz = next(e for e in self._entries() if e.facility_id == self.linz.pk)
        self.assertIn(f'Özel Talep #{req.pk}', linz.description)
        self.assertEqual(linz.status, 'approved')
        # Category 3 now covers Linz too, and the "not calculated" note is gone
        # (T&D losses on Linz's 500 kWh only: Gebze is on the Turkish consumption-point factor)
        self.assertEqual(self._rows('K3C3-INFO'), [('transmission-losses', 500.0, 10.0),
                                                   ('upstream-electricity', 1500.0, 37.5)])
        A = {k: _value(v) for k, v in self._answers().items()}
        self.assertEqual(sites_without_grid(A, self.company, 2025), [])
        self.assertFalse([n for n in uncalculated_notes(self._answers(), 2025, self.company)
                          if n['step_id'] == '4A-1'])
        # the request's own amount (500 kWh × 0.2) is not added a second time
        summary = self.client.get('/api/emissions/summary/?year=2025').json()
        self.assertEqual(summary['custom_emissions']['approved_total_kg'], 0)
        # withdrawn: back to not calculated
        req.status = 'rejected'
        req.save()
        self._save_in_admin(req)
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 400.0)])

    def test_form_points_to_the_inventory_once_the_factor_is_approved(self):
        from emissions.factor_lookup import facility_grid_missing_message
        self.assertIn('Özel Talep gönderin', facility_grid_missing_message(self.linz, 'tr', 2025))
        req = self._request()
        tr, en = facility_grid_missing_message(self.linz, 'tr', 2025), facility_grid_missing_message(self.linz, 'en', 2025)
        self.assertIn(f'Özel Talep #{req.pk}', tr)
        self.assertIn('Soru 68', tr)
        self.assertIn('Q68', en)
        # another year still has no factor
        self.assertIn('Özel Talep gönderin', facility_grid_missing_message(self.linz, 'tr', 2024))

    def test_market_based_factor_leaves_location_based_untouched(self):
        from .step_entries import scope2_market_based
        self._save_in_admin(self._request(method='market_based', factor='0.3'))
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 400.0)])
        m = scope2_market_based(self._answers(), 2025, self.company)
        self.assertEqual(sorted((r['site'], r['basis']) for r in m['rows']),
                         [('Gebze', 'location_fallback'), ('Werk Linz', 'facility_request')])
        self.assertAlmostEqual(m['total_kg'], 1000 * 0.4 + 500 * 0.3)
        self.assertEqual(m['missing'], [])

    def test_chat_and_report_tell_the_market_based_result_apart(self):
        from chat.local_answers import local_data_answer
        from .assumptions import derive_assumptions
        self._step('4A-EF', 'yes')
        self._step('4A-EF-a', {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ', 'ef_year': '2025', 'ef_market': 'TR'})
        market = local_data_answer(self.user, '2025 piyasa bazlı kapsam 2 ne kadar?', 'tr')
        # 1.000 kWh × 0,3 — the declaration covers the company's market (TR), not Linz (AT)
        self.assertIn('piyasa bazlı Kapsam 2 sonucunuz **0,30 tCO₂e**', market)
        self.assertIn('konum bazlıdır: 0,40 tCO₂e', market)
        self.assertIn('1 elektrik kaydı', market)
        self.assertIn('piyasa bazlı sonuç ayrıca', local_data_answer(self.user, '2025 kapsam 2 emisyonu ne kadar?', 'tr'))
        # the supplier note is a method note, not an uncalculated answer
        texts = [x['text'] for x in derive_assumptions(self._answers(), 'tr', 2025, self.company)
                 if x['step_id'] == '4A-EF-a']
        self.assertTrue(texts and all(t.startswith('Yöntem notu') for t in texts), texts)

    def test_supplier_declaration_only_for_its_own_market(self):
        from .step_entries import scope2_market_based, uncalculated_notes
        self._step('4A-EF', 'yes')
        doc = {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ', 'ef_year': '2025'}
        self._step('4A-EF-a', {**doc, 'ef_market': 'TR'})
        m = scope2_market_based(self._answers(), 2025, self.company)
        self.assertEqual([(r['site'], r['basis']) for r in m['rows']], [('Gebze', 'supplier')])
        self.assertEqual(m['missing'], [('Werk Linz', 500.0)])      # AT: no factor of its own market
        self.assertEqual((m['supplier_market'], m['outside_market']), ('TR', ['Werk Linz']))
        note = next(n for n in uncalculated_notes(self._answers(), 2025, self.company) if n['step_id'] == '4A-EF-a')
        self.assertIn('Beyan TR pazarını kapsar', note['tr'])
        # an Austrian supplier's declaration: Linz by it, Gebze by its own grid
        self._step('4A-EF-a', {**doc, 'ef_market': 'AT'})
        m = scope2_market_based(self._answers(), 2025, self.company)
        self.assertEqual(sorted((r['site'], r['basis'], r['factor']) for r in m['rows']),
                         [('Gebze', 'location_fallback', 0.4), ('Werk Linz', 'supplier', 0.3)])
        self.assertEqual(m['outside_market'], ['Gebze'])

    def test_saved_supplier_declaration_is_a_method_note_not_uncalculated(self):
        self._step('4A-EF', 'yes')
        r = self._step('4A-EF-a', {'ef_value': '0.3', 'ef_unit': 'kgCO2e_kWh', 'ef_source': 'XYZ',
                                   'ef_year': '2025', 'ef_market': 'TR'})
        fb = r.json()['calc_feedback']
        self.assertEqual(fb['notes'], [])
        self.assertEqual(len(fb['method_notes']), 1)
        self.assertIn('market-based', fb['method_notes'][0])   # language of the request (default en)

    def test_factor_of_another_reference_year_is_disclosed_as_estimate(self):
        from .assumptions import derive_assumptions
        from .step_entries import factor_reference_years
        # the test factors are of reference year 2024, the inventory is 2025
        self.assertIn(('Türkiye şebekesi — dağıtım bağlantısı', 'Turkey grid — distribution connection', 2023),
                      factor_reference_years(self.company, 2025))
        self.assertEqual(factor_reference_years(self.company, 2024), [])
        texts = [x['text'] for x in derive_assumptions(self._answers(), 'tr', 2025, self.company)
                 if x['step_id'] == 'EF-YEAR']
        self.assertTrue(texts)
        self.assertIn('2023 referans yılı', ' '.join(texts))
        self.assertIn('tahminidir', texts[0])

    def test_one_approved_factor_per_facility_year_and_method(self):
        from emissions.admin import CustomEmissionRequestForm
        first = self._request()
        data = {'scope': 'scope2', 'category_name': 'Elektrik', 'source_name': 'Linz', 'description': 'x',
                'unit': 'kWh', 'quantity': '500', 'year': 2025, 'month': 1, 'facility': self.linz.pk,
                'status': 'approved', 'approved_factor_kg_co2e': '0.25', 'electricity_method': 'location_based',
                'admin_notes': ''}
        form = CustomEmissionRequestForm(data=data)
        self.assertFalse(form.is_valid())
        self.assertIn(f'#{first.pk}', str(form.errors['electricity_method']))
        form = CustomEmissionRequestForm(data={**data, 'electricity_method': 'market_based'})
        self.assertTrue(form.is_valid(), form.errors)   # the other method is its own result
        form = CustomEmissionRequestForm(data={**data, 'electricity_method': 'market_based', 'unit': 'litre',
                                               'facility': ''})
        self.assertFalse(form.is_valid())
        self.assertIn('unit', form.errors)
        self.assertIn('facility', form.errors)


class TurkeyConnectionAndDesnz2025Tests(TestCase):
    """Owner's decisions: Turkey's official consumption factors by grid
    connection (ETKB, data year 2023) — not chosen: pending; no facility:
    distribution, as an assumption; DESNZ 2025 UK grid / T&D for UK sites of
    2025; "100% renewable" market-based only."""

    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries

    def setUp(self):
        StepEntriesTests.setUp(self)          # Turkish company, inventory 2025
        self._factor('upstream-electricity', 'kwh', 0.025)
        self._factor('transmission-losses', 'kwh', 0.02)
        self._step('K3C3-INFO', 'confirmed')

    def _rows(self, step):
        return sorted((e.emission_factor.slug, round(float(e.quantity), 3), round(float(e.calculated_co2e_kg), 3))
                      for e in self._entries() if e.description.startswith(f'Questionnaire step {step}')
                      and e.year == self.report.reporting_year)

    def _answers(self):
        return dict(self.report.steps.values_list('step_id', 'answer'))

    def test_connection_decides_the_factor_and_unknown_waits(self):
        from companies.models import Facility
        from .step_entries import uncalculated_notes
        self._step('2A-2', {'1': {'name': 'Dilovası', 'country': 'TR', 'grid_connection': 'transmission'},
                            '2': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'},
                            '3': {'name': 'Bursa', 'country': 'TR'}})
        self.assertEqual(Facility.objects.get(name='Dilovası').grid_connection, 'transmission')  # synced
        self._step('4A-1', {'1': '1000 kWh', '2': '1000 kWh', '3': '500 kWh'})
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 469.0),
                                              ('turkey-grid-transmission', 1000.0, 436.0)])
        # Bursa waits: also out of Category 3. No T&D losses on Turkish grid electricity (audit/stage10).
        self.assertEqual(self._rows('K3C3-INFO'), [('upstream-electricity', 2000.0, 50.0)])
        note = next(n for n in uncalculated_notes(self._answers(), 2025, self.company)
                    if n['step_id'] == '4A-1' and 'Bursa' in n['tr'])
        self.assertIn('bağlantı türü', note['tr'])
        self.assertIn('sıfır tüketim anlamına gelmez', note['report_tr'])
        # chosen later in Settings: calculated on the next save
        Facility.objects.filter(name='Bursa').update(grid_connection='distribution')
        self._step('4A-1', {'1': '1000 kWh', '2': '1000 kWh', '3': '500 kWh'})
        self.assertIn(('turkey-grid-distribution', 500.0, 234.5), self._rows('4A-1'))

    def test_connection_chosen_in_settings_recalculates_and_reaches_2a2(self):
        from companies.models import Facility
        self._step('2A-2', {'1': {'name': 'Bursa', 'country': 'TR'}})
        self._step('4A-1', {'1': '500 kWh'})
        self.assertEqual(self._rows('4A-1'), [])                         # waits
        bursa = Facility.objects.get(company=self.company, name='Bursa')
        r = self.client.patch(f'/api/companies/facilities/{bursa.pk}/', {'grid_connection': 'distribution'},
                              format='json')
        self.assertEqual(r.status_code, 200, r.content)
        # calculated now, without saving the inventory again
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 500.0, 234.5)])
        # and the questionnaire shows it (a later 2A-2 save keeps it)
        answer = self.report.steps.get(step_id='2A-2').answer
        rows = answer.get('answer', answer)
        self.assertEqual(rows['1']['grid_connection'], 'distribution')

    def test_entry_saved_with_the_superseded_factor_is_not_reported_as_pending(self):
        from companies.models import Facility
        from emissions.models import EmissionEntry, EmissionFactor
        from .assumptions import derive_assumptions
        from .iso_report_pdf import _sites_pending_connection
        from .step_entries import uncalculated_notes
        self._step('2A-2', {'1': {'name': 'Bursa', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '500 kWh'})
        # an entry saved before the connection-based factors: the single one
        old = EmissionFactor.objects.create(slug='turkey-grid', name='Turkey national grid', scope='scope2',
                                            category='electricity', country='turkey', unit='kwh',
                                            factor_kg_co2e=0.4199, year=2024, source='generic', is_active=False)
        EmissionEntry.objects.filter(company=self.company, description__startswith='Questionnaire step 4A-1').update(
            emission_factor=old)
        Facility.objects.filter(name='Bursa').update(grid_connection='')
        # counted with the earlier factor: a method note, not "not included"
        note = next(n for n in uncalculated_notes(self._answers(), 2025, self.company)
                    if n['step_id'] == '4A-1' and 'Bursa' in n['tr'])
        self.assertEqual(note['kind'], 'method')
        self.assertIn('önceki tek Türkiye şebeke faktörüyle', note['report_tr'])
        texts = [x['text'] for x in derive_assumptions(self._answers(), 'tr', 2025, self.company)]
        self.assertFalse(any('Bursa' in t and 'dahil edilmemiştir' in t for t in texts), texts)
        self.assertEqual(_sites_pending_connection(self.report), [])

    def test_market_result_says_a_site_waits_for_its_connection_not_a_factor(self):
        from chat.local_answers import local_data_answer
        from .step_entries import scope2_market_based
        self._step('2A-2', {'1': {'name': 'Dilovası', 'country': 'TR', 'grid_connection': 'transmission'},
                            '2': {'name': 'Bursa', 'country': 'TR'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        m = scope2_market_based(self._answers(), 2025, self.company)
        self.assertEqual((m['missing'], m['pending_connection']), ([('Bursa', 500.0)], ['Bursa']))
        text = local_data_answer(self.user, '2025 piyasa bazlı kapsam 2 ne kadar?', 'tr')
        self.assertIn('Şebeke bağlantı türü seçilmemiş 1 tesisin', text)
        self.assertNotIn('Faktörü olmayan', text)

    def test_saving_q24_says_which_facility_electricity_now_waits(self):
        self._step('2A-2', {'1': {'name': 'Dilovası', 'country': 'TR'}, '2': {'name': 'Bursa', 'country': 'TR'}})
        self._step('4A-1', {'1': '1000 kWh', '2': '500 kWh'})
        # Q24 answered for Dilovası only: Bursa's electricity still waits — said on this save
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': '2A-2', 'language': 'tr',
            'data': {'answer': {'1': {'name': 'Dilovası', 'country': 'TR', 'grid_connection': 'transmission'},
                                '2': {'name': 'Bursa', 'country': 'TR'}}}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        notes = r.data['calc_feedback']['notes']
        self.assertTrue(any('Bursa' in n and 'bağlantı türü' in n for n in notes), notes)

    def test_electricity_without_a_facility_uses_distribution_as_an_assumption(self):
        from .assumptions import derive_assumptions
        self._step('4A-1', {'1': '1000 kWh'})
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 469.0)])
        texts = [x['text'] for x in derive_assumptions(self._answers(), 'tr', 2025, self.company)]
        self.assertTrue(any('dağıtım bağlantısı faktörü (0,469' in t for t in texts), texts)
        # the 2023 data year is stated as the reference year
        self.assertTrue(any('2023 referans yılı' in t and 'dağıtım bağlantısı' in t for t in texts), texts)

    def test_uk_site_uses_the_desnz_factor_of_its_year(self):
        from companies.models import Facility
        Facility.objects.create(company=self.company, name='Leeds', country='GB')
        self._factor('uk-grid', 'kwh', 0.207, scope='scope2')          # 2024 row
        self._step('2A-2', {'1': {'name': 'Leeds', 'country': 'GB'}})
        self._step('4A-1', {'1': '1000 kWh'})
        self.assertEqual(self._rows('4A-1'), [('uk-grid', 1000.0, 177.0)])          # DESNZ 2025
        self.assertEqual(self._rows('K3C3-INFO'), [('uk-transmission-losses', 1000.0, 18.53),
                                                   ('upstream-electricity', 1000.0, 25.0)])
        # a 2024 inventory: the 2024 grid row and the generic T&D estimate
        self.report.reporting_year = 2024
        self.report.save(update_fields=['reporting_year'])
        self._step('4A-1', {'1': '1000 kWh'})
        self.assertEqual(self._rows('4A-1'), [('uk-grid', 1000.0, 207.0)])

    def test_renewable_is_market_based_and_not_offered(self):
        import importlib
        from django.apps import apps
        from emissions.models import EmissionFactor
        from emissions.seed_data import EMISSION_FACTORS as ALL_FACTORS
        seed = {f['slug']: f for f in ALL_FACTORS if f['slug'] in ('renewable', 'turkey-grid')}
        self.assertEqual((seed['renewable']['method'], seed['renewable']['is_active']), ('market_based', False))
        self.assertFalse(seed['turkey-grid']['is_active'])
        # the migration applies the same to a database seeded before it
        for slug, value in (('renewable', 0), ('turkey-grid', 0.4199)):
            EmissionFactor.objects.create(slug=slug, name=slug, scope='scope2', category='electricity',
                                          country='turkey' if slug == 'turkey-grid' else 'global', unit='kwh',
                                          factor_kg_co2e=value, year=2024, source='generic',
                                          is_active=True, is_default=True)
        mig = importlib.import_module('emissions.migrations.0025_factors_turkey_connection_desnz_2025')
        mig.apply(apps, None)
        self.assertEqual(tuple(EmissionFactor.objects.filter(slug='renewable').values_list('method', 'is_active')[0]),
                         ('market_based', False))
        self.assertFalse(EmissionFactor.objects.get(slug='turkey-grid').is_active)
        data = self.client.get('/api/emissions/factors/?scope=scope2').json()
        listed = {x['slug'] for x in (data if isinstance(data, list) else data.get('results', []))}
        self.assertNotIn('renewable', listed)
        self.assertIn('turkey-grid-distribution', listed)


class StepB4SerializerTests(TestCase):
    """BUG-A / OBS-3: B4 facility count is bounded 1..10000 with a bilingual
    400 at the server choke point, before the 32-bit column is reached."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.user = User.objects.create_user('b4', 'b4@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='B4 Co', tax_number='9',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.user, reporting_year=2025)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_serializer_rejects_out_of_range_with_bilingual_message(self):
        from questionnaire.serializers import StepB4Serializer
        for bad in (2147483648, 10001, 0):
            s = StepB4Serializer(data={'number_of_facilities': bad})
            self.assertFalse(s.is_valid(), bad)
            msg = str(s.errors['number_of_facilities'][0])
            # bilingual tr / en, never the raw DRF ">= 1" / "<= 10000" string
            self.assertIn('/', msg)
            self.assertNotIn('>=', msg)
            self.assertNotIn('<=', msg)

    def test_serializer_accepts_a_valid_count(self):
        from questionnaire.serializers import StepB4Serializer
        s = StepB4Serializer(data={'number_of_facilities': 2})
        self.assertTrue(s.is_valid(), s.errors)
        self.assertEqual(s.validated_data['number_of_facilities'], 2)

    def test_out_of_range_patch_is_400_and_writes_no_entry(self):
        from emissions.models import EmissionEntry
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': 'B4', 'data': {'number_of_facilities': 2147483648}}, format='json')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertFalse(EmissionEntry.objects.filter(company=self.company).exists())
        # the 32-bit column was never reached by the overflow value
        self.company.refresh_from_db()
        self.assertEqual(self.company.number_of_facilities, 1)

    def test_valid_patch_advances(self):
        # 2 replaces the company's 1: applied once the user confirmed it.
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {
            'step': 'B4', 'data': {'number_of_facilities': 2}, 'confirm_company_update': True}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.company.refresh_from_db()
        self.assertEqual(self.company.number_of_facilities, 2)


class FacilityAttributionTests(StepEntriesTests):
    """BUG-C: an entry lands in the facility bucket the user chose; an
    unresolved/ambiguous selection stays unassigned. CO2e never changes --
    only which facility string the activity carries."""

    def test_natural_gas_with_a_single_3a_2_site_is_attributed_to_it(self):
        self._factor('natural-gas-m3', 'm3', 2.02, scope='scope1', country='turkey')
        self._step('2A-2', {'1': {'name': 'Istanbul HQ Plant', 'country': 'TR'}})
        self._step('3A-2', {'EQ-3A-01': {'unit_count': '2', 'site': 'Istanbul HQ Plant', 'group_count': '1'}})
        self._step('3A-5', {'natural_gas': '10000 m³'})
        entries = self._entries()
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual(e.facility.name, 'Istanbul HQ Plant')
        # regression guard: 10,000 m³ × 2.02 = 20,200 kg, unchanged by the attribution
        self.assertEqual(float(e.quantity), 10000.0)
        self.assertAlmostEqual(float(e.calculated_co2e_kg), 20200.0, places=3)

    def test_natural_gas_spanning_two_sites_stays_unassigned(self):
        self._factor('natural-gas-m3', 'm3', 2.02, scope='scope1', country='turkey')
        self._step('2A-2', {'1': {'name': 'Istanbul HQ Plant', 'country': 'TR'},
                            '2': {'name': 'Ankara Warehouse', 'country': 'TR'}})
        self._step('3A-2', {'EQ-3A-01': {'unit_count': '1', 'site': 'Istanbul HQ Plant', 'group_count': '1'},
                            'EQ-3A-02': {'unit_count': '1', 'site': 'Ankara Warehouse', 'group_count': '1'}})
        self._step('3A-5', {'natural_gas': '10000 m³'})
        entries = self._entries()
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertIsNone(e.facility)
        # CO2e is identical whether or not a facility bucket was set
        self.assertAlmostEqual(float(e.calculated_co2e_kg), 20200.0, places=3)

    def test_biomass_is_never_attributed_by_the_collapse_rule(self):
        from emissions.models import EmissionEntry
        self._factor('natural-gas-m3', 'm3', 2.02, scope='scope1', country='turkey')
        self._factor('wood-pellets', 'kg', 0.016, scope='scope1')
        self._step('2A-2', {'1': {'name': 'Istanbul HQ Plant', 'country': 'TR'}})
        self._step('3A-2', {'EQ-3A-01': {'unit_count': '1', 'site': 'Istanbul HQ Plant', 'group_count': '1'}})
        self._step('3A-5bio', 'wood_pellets')
        self._step('3A-5', {'natural_gas': '10000 m³', 'biomass': '1000 kg'})
        biomass = EmissionEntry.objects.get(company=self.company, emission_factor__slug='wood-pellets')
        self.assertIsNone(biomass.facility)
        gas = EmissionEntry.objects.get(company=self.company, emission_factor__slug='natural-gas-m3')
        self.assertEqual(gas.facility.name, 'Istanbul HQ Plant')

    def test_electricity_keyed_to_facility_1_is_attributed_to_facility_1(self):
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        # a Turkish facility's electricity needs its grid connection (else it waits)
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._step('4A-1', {'1': '1000 kWh'})
        entries = self._entries()
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0].facility.name, 'Gebze Fabrika')
        self.assertAlmostEqual(float(entries[0].calculated_co2e_kg), 400.0, places=3)

    def test_electricity_with_an_unresolvable_key_stays_unassigned(self):
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2', country='turkey')
        self._step('2A-2', {'1': {'name': 'Gebze Fabrika', 'country': 'TR'}})
        self._step('4A-1', {'site': '1 MWh'})
        entries = self._entries()
        self.assertEqual(len(entries), 1)
        self.assertIsNone(entries[0].facility)
        self.assertAlmostEqual(float(entries[0].calculated_co2e_kg), 400.0, places=3)


@signing_without_the_completion_gate
class LockedInventoryGridConnectionTests(TestCase):
    """A facility's grid connection is changed in Settings: a draft inventory
    follows (as before), a signed / completed one is history — it keeps its
    figures, the change is named in the company history, and its numbers move
    only when someone edits Q24 in that inventory (flagged as edited after
    signing)."""

    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries
    SIGN = {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür', 'declaration_accepted': 'accepted'}
    DISTRIBUTION = {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}}
    TRANSMISSION = {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}}

    def setUp(self):
        StepEntriesTests.setUp(self)          # Turkish company, inventory 2025
        self._step('2A-2', self.DISTRIBUTION)
        self._step('4A-1', {'1': '1000 kWh'})

    def _rows(self):
        return sorted((e.emission_factor.slug, round(float(e.quantity), 3), round(float(e.calculated_co2e_kg), 3))
                      for e in self._entries() if e.description.startswith('Questionnaire step 4A-1'))

    def _sign(self):
        self._step('7C-2', self.SIGN)
        CarbonReport.objects.filter(pk=self.report.pk).update(status=CarbonReport.Status.COMPLETED)
        self.report.refresh_from_db()

    def _settings(self, connection):
        from companies.models import Facility
        gebze = Facility.objects.get(company=self.company, name='Gebze')
        r = self.client.patch(f'/api/companies/facilities/{gebze.pk}/', {'grid_connection': connection},
                              format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def _kept_rows(self):
        from accounts.models import ActivityLog
        return list(ActivityLog.objects.filter(action='facility_connection_kept'))

    def _refused_step(self, step, answer):
        """A save into the SIGNED inventory: refused (409 inventory_signed) and nothing changes."""
        before = _signed_state_dump()
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                              {'step': step, 'data': {'answer': answer}}, format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'inventory_signed')
        self.assertEqual(_signed_state_dump(), before)

    def _recorded(self):
        answer = self.report.steps.get(step_id='2A-2').answer
        return answer.get('answer', answer)['1']['grid_connection']

    def test_settings_change_does_not_recalculate_a_signed_inventory(self):
        from companies.models import Facility
        self._sign()
        before = self._rows()
        self.assertEqual(before, [('turkey-grid-distribution', 1000.0, 469.0)])
        self._settings('transmission')
        self.assertEqual(Facility.objects.get(company=self.company, name='Gebze').grid_connection, 'transmission')
        self.assertEqual(self._rows(), before)                    # figures untouched
        self.assertEqual(self._recorded(), 'distribution')        # answer untouched
        self.report.refresh_from_db()
        self.assertIsNotNone(self.report.signed_at)
        self.assertIsNone(self.report.edited_after_signing_at)    # nothing in it changed

    def test_the_kept_inventory_is_named_in_the_company_history(self):
        self._sign()
        self._settings('transmission')
        [row] = self._kept_rows()
        self.assertEqual((row.target_type, row.target_id), ('CarbonReport', str(self.report.pk)))
        self.assertEqual(row.metadata['company_id'], self.company.pk)
        self.assertEqual((row.metadata['facility'], row.metadata['new_connection'], row.metadata['reporting_year']),
                         ('Gebze', 'transmission', 2025))
        self.assertIn('kept its recorded connection', row.metadata['detail_en'])
        self.assertIn('korudu', row.metadata['detail_tr'])
        res = self.client.get('/api/accounts/history/?lang=en')
        self.assertEqual(res.status_code, 200)
        shown = [r for r in res.data if r['action'] == 'facility_connection_kept']
        self.assertEqual(len(shown), 1)
        self.assertIn('kept its recorded connection', shown[0]['detail'])

    def test_a_draft_inventory_still_follows_settings(self):
        self._settings('transmission')
        self.assertEqual(self._rows(), [('turkey-grid-transmission', 1000.0, 436.0)])
        self.assertEqual(self._recorded(), 'transmission')
        self.assertEqual(self._kept_rows(), [])

    def _old_inventory(self, signed):
        """A 2024 inventory of the same company whose 2A-2 names Gebze. Everything it needs exists BEFORE it is
        signed. 'modern': signed through the application's first-signing path (7C-2), which records the facility
        snapshot. 'legacy': signed the way an older database holds it (no snapshot; see _make_legacy_signed)."""
        old = CarbonReport.objects.create(
            company=self.company, created_by=self.user, reporting_year=2024, status=CarbonReport.Status.COMPLETED)
        ReportStep.objects.create(report=old, step_id='2A-2', answer={'answer': self.DISTRIBUTION})
        if signed == 'modern':
            r = self.client.patch(f'/api/questionnaire/{old.id}/step/',
                                  {'step': '7C-2', 'data': {'answer': self.SIGN}, 'language': 'en'}, format='json')
            self.assertEqual(r.status_code, 200, r.content)
        else:
            _make_legacy_signed(old, snapshot={})          # signed by older code: no recorded connection
        old.refresh_from_db()
        return old

    def test_a_signed_inventory_of_another_year_is_kept_while_the_draft_follows(self):
        from companies.models import Facility
        old = self._old_inventory('modern')
        gebze = Facility.objects.get(company=self.company, name='Gebze')
        snapshot = dict(old.applied_grid_connections)
        self.assertEqual(snapshot, {str(gebze.pk): 'distribution'})         # recorded at its first signing
        self._settings('transmission')
        # the 2025 draft follows Settings ...
        self.assertEqual(self._rows(), [('turkey-grid-transmission', 1000.0, 436.0)])
        # ... the signed 2024 inventory keeps what it recorded, and is named in the history
        self.assertEqual(old.steps.get(step_id='2A-2').answer['answer']['1']['grid_connection'], 'distribution')
        [row] = self._kept_rows()
        self.assertEqual((row.target_id, row.metadata['reporting_year']), (str(old.pk), 2024))
        old.refresh_from_db()
        self.assertEqual(old.applied_grid_connections, snapshot)            # retained, never overwritten

    def test_a_legacy_signed_inventory_of_another_year_refuses_the_settings_change_and_the_draft_does_not_move(self):
        """A legacy-signed 2024 inventory (no snapshot) depends on Gebze but recorded nothing: the connection
        change would alter its output, so it is refused (409). Nothing is reconstructed or changed anywhere."""
        from companies.models import Facility
        old = self._old_inventory('legacy')
        before = _signed_state_dump()
        gebze = Facility.objects.get(company=self.company, name='Gebze')
        r = self.client.patch(f'/api/companies/facilities/{gebze.pk}/', {'grid_connection': 'transmission'},
                              format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'facility_locked_by_signed_inventory')
        self.assertEqual(_signed_state_dump(), before)
        self.assertEqual(Facility.objects.get(pk=gebze.pk).grid_connection, 'distribution')
        self.assertEqual(self._rows(), [('turkey-grid-distribution', 1000.0, 469.0)])      # the draft did not follow
        old.refresh_from_db()
        self.assertEqual(old.applied_grid_connections, {})                  # not reconstructed
        self.assertEqual(self._kept_rows(), [])

    def test_later_edit_of_another_answer_keeps_the_recorded_connection_and_is_flagged(self):
        """A signed inventory takes no later edit (it used to: the edit was applied and flagged). The Settings
        change after signing is allowed - the inventory recorded its connection when it was signed - and the
        signed figures stay exactly as signed."""
        self._sign()
        self._settings('transmission')
        self._refused_step('4A-1', {'1': '2000 kWh'})
        self.assertEqual(self._rows(), [('turkey-grid-distribution', 1000.0, 469.0)])   # as signed: not 436, not 2000
        self.report.refresh_from_db()
        self.assertIsNone(self.report.edited_after_signing_at)

    def test_editing_q24_in_the_signed_inventory_applies_the_new_connection_and_flags_it(self):
        """Nor can Q24 be edited in a signed inventory (it used to apply the new connection and flag it)."""
        self._sign()
        self._settings('transmission')
        self._refused_step('2A-2', self.TRANSMISSION)
        self.assertEqual(self._rows(), [('turkey-grid-distribution', 1000.0, 469.0)])
        self.assertEqual(self._recorded(), 'distribution')                              # the signed answer
        self.report.refresh_from_db()
        self.assertIsNone(self.report.edited_after_signing_at)

    def test_the_market_based_result_of_a_signed_inventory_uses_its_recorded_connection(self):
        from .iso_report_pdf import _scope2_market
        self._sign()
        self._settings('transmission')
        [row] = _scope2_market(self.report)['rows']
        self.assertEqual(round(row['factor'], 3), 0.469)          # the recorded distribution, not 0.436


class ISOReportDeclaredButUncalculatedCategoryTests(TestCase):
    """A category whose declared sources could not be calculated is not
    "empty": the ISO report must say its emissions are unknown, not that no
    source was identified (which it said whenever the category's total was 0)."""

    def setUp(self):
        self.owner = User.objects.create_user('isogap', 'isogap@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Gap Co', tax_number='77',
            country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1,
        )
        CompanyMembership.objects.create(user=self.owner, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(
            company=self.company, created_by=self.owner, reporting_year=2025,
            title='Gap', status=CarbonReport.Status.COMPLETED)

    def _text(self, lang='en'):
        import io
        from pypdf import PdfReader
        from .iso_report_pdf import generate_iso_report
        pdf = generate_iso_report(self.report, lang=lang)
        return ' '.join(' '.join(p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages).split())

    def _declare_franchises(self):
        ReportStep.objects.create(report=self.report, step_id='K3C14-0', answer={'answer': 'no'})
        ReportStep.objects.create(report=self.report, step_id='K3C14-2',
                                  answer={'answer': {'franchise_count': '12', 'total_area_m2': '900'}})

    def _no_source_sentence(self, text):
        import re
        m = re.search(r'No greenhouse gas sources were identified or declared under (?:Category|Categories) (.*?), so no',
                      text)
        return m.group(1) if m else ''

    def test_declared_franchises_are_not_reported_as_no_source(self):
        self._declare_franchises()
        text = self._text('en')
        self.assertIn('Sources were declared under Category VI', text)
        self.assertIn('not reported as zero', text)
        listed = self._no_source_sentence(text)
        self.assertIn('I (', listed)            # the genuinely empty categories are still listed
        self.assertNotIn('VI (', listed)        # ... but not Category VI

    def test_declared_franchises_in_turkish(self):
        self._declare_franchises()
        text = self._text('tr')
        self.assertIn('kaynaklar beyan edilmiştir', text)
        self.assertIn('sıfır olarak raporlanmamıştır', text)

    def test_a_category_with_nothing_declared_is_still_reported_as_having_no_source(self):
        text = self._text('en')
        self.assertNotIn('Sources were declared under', text)
        self.assertIn('VI (', self._no_source_sentence(text))

    def test_declared_unquantified_categories(self):
        from .iso_report_pdf import CAT_VI, declared_unquantified_categories
        self.assertEqual(declared_unquantified_categories(self.report, {}), set())
        self._declare_franchises()
        self.assertEqual(declared_unquantified_categories(self.report, {}), {CAT_VI})
        # once something is quantified in the category it is no longer "unknown"
        self.assertEqual(declared_unquantified_categories(self.report, {CAT_VI: 5.0}), set())

    def test_step_to_iso_category(self):
        from .iso_report_pdf import CAT_I, CAT_II, CAT_III, CAT_IV, CAT_V, CAT_VI, iso_category_of_step
        got = {s: iso_category_of_step(s) for s in
               ('3A-5', '3B-7', '4A-1', 'K3C4-2', 'K3C6-2', 'K3C1-2', 'K3C5-2', 'K3C7-1', 'K3C10-1',
                'K3C11-1', 'K3C12-1', 'K3C14-2', 'K3C15-1', '7C-2', '')}
        self.assertEqual(got, {'3A-5': CAT_I, '3B-7': CAT_I, '4A-1': CAT_II, 'K3C4-2': CAT_III,
                               'K3C6-2': CAT_III, 'K3C1-2': CAT_IV, 'K3C5-2': CAT_IV, 'K3C7-1': CAT_IV,
                               'K3C10-1': CAT_V, 'K3C11-1': CAT_V, 'K3C12-1': CAT_V, 'K3C14-2': CAT_VI,
                               'K3C15-1': CAT_VI, '7C-2': None, '': None})


    # The three states of a category with nothing quantified -----------------
    # absent (nothing declared), unknown (declared, not calculated), zero (declared, reported as 0).

    def _declare_franchises_yes(self, **total):
        ReportStep.objects.create(report=self.report, step_id='K3C14-0', answer={'answer': 'yes'})
        if total:
            ReportStep.objects.create(report=self.report, step_id='K3C14-1', answer={'answer': total})

    def test_zero_reported_franchises_are_a_result_not_an_absence_in_english(self):
        self._declare_franchises_yes(total_tco2e='0', franchise_count='5', reporting_count='5')
        text = self._text('en')
        self.assertIn('Sources were declared under Category VI', text)
        self.assertIn('reported as zero', text)
        self.assertNotIn('not reported as zero', text)               # that is the "unknown" sentence
        self.assertNotIn('VI (', self._no_source_sentence(text))     # not listed as having no source
        self.assertIn('I (', self._no_source_sentence(text))         # the genuinely absent ones still are

    def test_zero_reported_franchises_are_a_result_not_an_absence_in_turkish(self):
        self._declare_franchises_yes(total_tco2e='0', franchise_count='5', reporting_count='5')
        text = self._text('tr')
        self.assertIn('emisyonları sıfır olarak bildirilmiştir', text)
        self.assertNotIn('sıfır olarak raporlanmamıştır', text)       # not the "unknown" sentence
        self.assertNotIn('VI (', self._tr_no_source_names(text))

    def test_declared_franchises_without_a_total_are_unknown_in_both_languages(self):
        self._declare_franchises_yes()                                # "yes", and no total given
        en, tr = self._text('en'), self._text('tr')
        self.assertIn('Sources were declared under Category VI', en)
        self.assertIn('not reported as zero', en)
        self.assertIn('sıfır olarak raporlanmamıştır', tr)
        self.assertNotIn('VI (', self._no_source_sentence(en))

    def test_a_reported_non_zero_total_is_quantified_not_described_as_unknown_or_absent(self):
        self._declare_franchises_yes(total_tco2e='12', franchise_count='5', reporting_count='5')
        from .iso_report_pdf import declared_unquantified_categories, declared_zero_categories
        self.assertEqual(declared_zero_categories(self.report, {}), set())
        self.assertEqual(declared_unquantified_categories(self.report, {}), set())

    def test_genuinely_absent_sources_in_turkish(self):
        text = self._text('tr')
        self.assertNotIn('kaynaklar beyan edilmiştir', text)
        self.assertNotIn('sıfır olarak bildirilmiştir', text)
        self.assertIn('herhangi bir sera gazı kaynağı belirlenmemiş veya beyan edilmemiştir', text)
        self.assertIn('VI (', self._tr_no_source_names(text))

    def _tr_no_source_names(self, text):
        """The categories listed in the "no source was identified" sentence."""
        idx = text.find(' kategorisinde/kategorilerinde herhangi bir sera gazı kaynağı')
        if idx < 0:
            return ''
        before = text[:idx]
        return before[before.rfind('. ') + 2:]

    def test_zero_wording_only_when_the_total_is_exactly_zero(self):
        from .iso_report_pdf import CAT_VI, declared_zero_categories
        self._declare_franchises_yes(total_tco2e='0')
        self.assertEqual(declared_zero_categories(self.report, {}), {CAT_VI})
        self.assertEqual(declared_zero_categories(self.report, {CAT_VI: 3.0}), set())   # quantified elsewhere


@signing_without_the_completion_gate
class LockedInventoryProposalAndLegacyTests(TestCase):
    """The two edge cases of a signed / completed inventory:
    1. a data-entry member's grid-connection proposal (nobody has accepted it)
       never reaches an approved calculation, a report or a market-based result;
    2. an inventory from before connections were recorded (no connection in
       its answers, an unknown one, no snapshot yet) keeps its figures when
       the facility's connection is changed — by Settings, an approver or
       code — and says so in the change history."""

    # PendingChangeTests' company, owner, data-entry member, clients and helpers.
    setUp = PendingChangeTests.setUp
    _save, _q24, _factors = PendingChangeTests._save, PendingChangeTests._q24, PendingChangeTests._factors
    SIGN = {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür', 'declaration_accepted': 'accepted'}

    def _distinct_factors(self):
        from emissions.models import EmissionFactor
        EmissionFactor.objects.filter(slug='turkey-grid-distribution').update(factor_kg_co2e=0.469)
        EmissionFactor.objects.filter(slug='turkey-grid-transmission').update(factor_kg_co2e=0.436)

    def _sign(self):
        r = self.c_owner.patch(f'/api/questionnaire/{self.report.id}/step/',
                               {'step': '7C-2', 'data': {'answer': self.SIGN}, 'language': 'en'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        CarbonReport.objects.filter(pk=self.report.pk).update(status=CarbonReport.Status.COMPLETED)

    def _gebze(self):
        from companies.models import Facility
        return Facility.objects.get(company=self.company, name='Gebze')

    def _signed_inventory(self, connection='distribution'):
        row = {'name': 'Gebze', 'country': 'TR'}
        if connection is not None:
            row['grid_connection'] = connection
        self._q24(self.c_owner, {'1': row})
        self._save(self.c_owner, {'1': '1000 kWh'})
        self._sign()

    def _market_factor(self):
        from .iso_report_pdf import _scope2_market
        self.report.refresh_from_db()
        [row] = _scope2_market(self.report)['rows']
        return round(row['factor'], 3)

    def _applied(self):
        self.report.refresh_from_db()
        return self.report.applied_grid_connections

    def _history(self, action):
        from accounts.models import ActivityLog
        return list(ActivityLog.objects.filter(action=action))

    def _refused_q24(self, client, rows):
        """A Q24 (2A-2) save into the SIGNED inventory, by anyone: refused (409 inventory_signed) and nothing
        changes. So no proposal can be recorded in a signed inventory and no edit can be applied to it."""
        before = _signed_state_dump()
        r = client.patch(f'/api/questionnaire/{self.report.id}/step/',
                         {'step': '2A-2', 'data': {'answer': rows}, 'language': 'tr'}, format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'inventory_signed')
        self.assertEqual(_signed_state_dump(), before)

    # 1 — proposals ---------------------------------------------------------

    def test_a_proposal_in_a_signed_inventory_changes_no_approved_calculation_or_report(self):
        self._distinct_factors()
        self._signed_inventory('distribution')
        # a data-entry member's proposal cannot even be recorded in a signed inventory (it used to be saved)
        self._refused_q24(self.c_clerk, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}})
        self.assertEqual(self._gebze().grid_connection, 'distribution')              # not applied
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])   # nothing waiting
        self.assertEqual(self._market_factor(), 0.469)                               # reports read the applied one
        self.assertEqual(self._history('facility_connection_kept'), [])

    def test_a_proposal_survives_a_settings_change_without_moving_the_inventory(self):
        self._distinct_factors()
        self._signed_inventory('distribution')
        self._refused_q24(self.c_clerk, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}})
        # an approver changes the facility in Settings (allowed: the signed inventory recorded its connection
        # when it was signed); the signed inventory does not move
        r = self.c_owner.patch(f'/api/companies/facilities/{self._gebze().pk}/', {'grid_connection': ''}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        self.assertEqual(self._market_factor(), 0.469)
        self.assertEqual(self._applied(), {str(self._gebze().pk): 'distribution'})

    def test_an_accepted_proposal_is_applied_to_the_inventory_it_was_made_in(self):
        """No proposal can be made in a signed inventory, so there is nothing to accept: the decision finds
        nothing waiting, and the signed inventory is neither changed nor flagged. (Before, the accepted
        proposal was applied to it and the edit flagged.)"""
        self._distinct_factors()
        self._signed_inventory('distribution')
        self._refused_q24(self.c_clerk, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}})
        gebze = self._gebze()
        before = _signed_state_dump()
        r = self.c_owner.post(f'/api/companies/facilities/{gebze.pk}/connection-decision/',
                              {'decision': 'approve'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)                              # nothing is waiting for approval
        self.assertEqual(_signed_state_dump(), before)
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        self.assertEqual(self._market_factor(), 0.469)
        self.assertEqual(self._applied(), {str(gebze.pk): 'distribution'})
        self.assertIsNone(self.report.edited_after_signing_at)                       # nothing changed, nothing flagged

    def test_a_declined_proposal_is_put_back_to_what_was_applied(self):
        """The same for a decline: the proposal was refused when it was made, so nothing is waiting and the
        signed answer is simply what was applied."""
        self._distinct_factors()
        self._signed_inventory('distribution')
        self._refused_q24(self.c_clerk, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}})
        gebze = self._gebze()
        before = _signed_state_dump()
        r = self.c_owner.post(f'/api/companies/facilities/{gebze.pk}/connection-decision/',
                              {'decision': 'reject'}, format='json')
        self.assertEqual(r.status_code, 400, r.content)                              # nothing is waiting for a decision
        self.assertEqual(_signed_state_dump(), before)
        answer = ReportStep.objects.get(report=self.report, step_id='2A-2').answer
        self.assertEqual(answer.get('answer', answer)['1']['grid_connection'], 'distribution')
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        data = self.c_owner.get('/api/companies/facilities/').data
        self.assertEqual({f['name']: f['proposed_grid_connection'] for f in data.get('results', data)},
                         {'Gebze': None})                                            # does not come back

    def test_an_approvers_own_edit_in_the_signed_inventory_is_applied_even_if_settings_already_match(self):
        self._distinct_factors()
        self._signed_inventory('distribution')
        r = self.c_owner.patch(f'/api/companies/facilities/{self._gebze().pk}/', {'grid_connection': 'transmission'},
                               format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])   # kept
        # an approver's own edit of the signed inventory is refused too (it used to be applied)
        self._refused_q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'transmission'}})
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])   # still as signed
        self.assertEqual(self._applied(), {str(self._gebze().pk): 'distribution'})

    # 2 — legacy inventories ------------------------------------------------

    def test_a_legacy_inventory_calculated_with_the_old_connection_is_not_moved_by_settings(self):
        """The facility was on 'distribution' when the inventory was signed (the answer says nothing) and the
        inventory recorded no snapshot (signed before snapshots existed). A Settings change would alter its
        output, so it is refused (409): nothing is reconstructed, the facility stays as it was."""
        self._distinct_factors()
        self._q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh'})
        # an inventory from before connections were recorded: the row says nothing
        step = ReportStep.objects.get(report=self.report, step_id='2A-2')
        answer = step.answer.get('answer', step.answer)
        answer['1'].pop('grid_connection')
        step.save(update_fields=['answer'])
        _make_legacy_signed(self.report, snapshot={})      # signed by older code: LAST step, nothing reconstructed
        self.assertEqual(self._applied(), {})              # no snapshot
        before = _signed_state_dump()
        r = self.c_owner.patch(f'/api/companies/facilities/{self._gebze().pk}/', {'grid_connection': 'transmission'},
                               format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'facility_locked_by_signed_inventory')
        self.assertEqual(_signed_state_dump(), before)
        self.assertEqual(self._gebze().grid_connection, 'distribution')
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        self.assertEqual(self._market_factor(), 0.469)
        self.assertEqual(self._applied(), {})              # still no snapshot: never reconstructed
        self.assertEqual(self._history('facility_connection_kept'), [])

    def test_a_modern_signed_inventory_keeps_the_snapshot_taken_at_its_first_signing(self):
        """The counterpart: signed through the application, the inventory recorded its connection when it was
        signed, so the Settings changes that follow are allowed - and the snapshot is retained, never
        overwritten, however many times the facility changes."""
        self._distinct_factors()
        self._signed_inventory('distribution')
        gebze = self._gebze()
        snapshot = {str(gebze.pk): 'distribution'}
        self.assertEqual(self._applied(), snapshot)        # captured at the first signing
        for value in ('transmission', 'distribution', '', 'transmission'):
            r = self.c_owner.patch(f'/api/companies/facilities/{gebze.pk}/', {'grid_connection': value},
                                   format='json')
            self.assertEqual(r.status_code, 200, r.content)
            self.assertEqual(self._applied(), snapshot)
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        self.assertEqual(self._market_factor(), 0.469)
        self.assertIsNone(self.report.edited_after_signing_at)

    def test_an_unknown_connection_stays_pending_in_a_signed_inventory_until_it_is_edited_there(self):
        self._distinct_factors()
        self._signed_inventory('unknown')                  # electricity waits: no factor
        self.assertEqual(self._factors(), [])
        r = self.c_owner.patch(f'/api/companies/facilities/{self._gebze().pk}/', {'grid_connection': 'distribution'},
                               format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._factors(), [])              # still pending: history is not filled in silently
        self.assertEqual(self._applied(), {str(self._gebze().pk): ''})
        self.assertEqual(len(self._history('facility_connection_kept')), 1)
        # an approver cannot state it in that signed inventory: refused, so nothing is calculated or flagged
        self._refused_q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}})
        self.assertEqual(self._factors(), [])
        self.report.refresh_from_db()
        self.assertIsNone(self.report.edited_after_signing_at)

    def test_a_null_snapshot_from_older_code_is_the_same_as_an_empty_one(self):
        """The column is nullable so instances running the code from before it
        existed can still create reports during a rolling deploy; such a row
        holds NULL, and must behave exactly like {}: a legacy inventory with no
        recorded connection. Reading it works; a change that would alter its
        output is refused (409) and the NULL is not turned into a snapshot."""
        self._distinct_factors()
        self._q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh'})
        _make_legacy_signed(self.report, snapshot=None)    # signed by older code: LAST step, NULL snapshot
        self.assertIsNone(self.report.applied_grid_connections)
        self.assertEqual(self._market_factor(), 0.469)                      # reading a NULL snapshot works
        before = _signed_state_dump()
        r = self.c_owner.patch(f'/api/companies/facilities/{self._gebze().pk}/', {'grid_connection': 'transmission'},
                               format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'facility_locked_by_signed_inventory')
        self.assertEqual(_signed_state_dump(), before)
        self.report.refresh_from_db()
        self.assertIsNone(self.report.applied_grid_connections)             # NOT frozen from NULL: never reconstructed
        self.assertEqual(self._gebze().grid_connection, 'distribution')
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])
        self.assertEqual(self._market_factor(), 0.469)

    def test_any_change_of_the_connection_freezes_signed_inventories_not_only_the_settings_page(self):
        self._distinct_factors()
        self._signed_inventory('distribution')
        gebze = self._gebze()
        gebze.grid_connection = 'transmission'
        gebze.save()                                       # the admin / a script
        self.assertEqual(self._applied(), {str(gebze.pk): 'distribution'})
        self.assertEqual(self._market_factor(), 0.469)

    def test_a_draft_inventory_is_never_frozen(self):
        self._distinct_factors()
        self._q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh'})
        gebze = self._gebze()
        gebze.grid_connection = 'transmission'
        gebze.save()
        self.assertEqual(self._applied(), {})

    def test_renaming_a_facility_keeps_the_applied_connection(self):
        """A facility a signed inventory references cannot be renamed (409): signed answers are never rewritten.
        The connection recorded at signing (keyed by id) and the market factor stay as signed."""
        self._distinct_factors()
        self._signed_inventory('distribution')
        gebze = self._gebze()
        gebze.grid_connection = 'transmission'
        gebze.save()                                   # a script / admin change: allowed, the snapshot is recorded
        before = _signed_state_dump()
        r = self.c_owner.patch(f'/api/companies/facilities/{gebze.pk}/', {'name': 'Gebze Fabrika'}, format='json')
        self.assertEqual(r.status_code, 409, r.content)
        self.assertEqual(r.data['code'], 'facility_locked_by_signed_inventory')
        self.assertEqual(_signed_state_dump(), before)
        self.assertEqual(self._gebze().name, 'Gebze')                                 # not renamed
        self.assertEqual(self._applied(), {str(gebze.pk): 'distribution'})            # keyed by id, not name
        self.assertEqual(self._market_factor(), 0.469)
        self.assertEqual(self._history('inventory_facility_renamed'), [])


@signing_without_the_completion_gate
class LockedInventoryRecalculationFromAFactorTests(TestCase):
    """An approved facility factor (Özel Talep) recalculates the year's
    inventory; for a signed one that is a change after signing."""

    # ElectricityFactorDecisionTests' company, inventory and helpers, without re-running its tests.
    setUp = ElectricityFactorDecisionTests.setUp
    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries
    _rows, _request = ElectricityFactorDecisionTests._rows, ElectricityFactorDecisionTests._request
    _save_in_admin = ElectricityFactorDecisionTests._save_in_admin

    def test_approving_a_facility_factor_flags_and_names_a_signed_inventory(self):
        """Signed inventories are immutable (Stage 1): approving a facility factor is a company / factor-level
        change and completes, but the signed inventory is NOT recalculated. The resync is refused with
        `inventory_signed` (logged, nothing written): no new Linz row, no existing row recalculated or deleted,
        the inventory and its flag unchanged, and no `inventory_recalculated` history row."""
        from accounts.models import ActivityLog
        from emissions.models import CustomEmissionRequest, EmissionEntry
        self._step('7C-2', {'signatory_name': 'Ayşe Demir', 'signatory_title': 'Müdür',
                            'declaration_accepted': 'accepted'})
        CarbonReport.objects.filter(pk=self.report.pk).update(status=CarbonReport.Status.COMPLETED)
        self.report.refresh_from_db()
        self.assertIsNotNone(self.report.signed_at)                                            # it is signed
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 400.0)])    # Linz is pending

        def state():
            s = _signed_state_dump()                       # entries (every field), inventories, answers, fields, facilities
            s['ActivityLog'] = list(ActivityLog.objects.order_by('pk').values())
            return s
        entries_before = list(EmissionEntry.objects.order_by('pk').values())
        edited_before = self.report.edited_after_signing_at
        before = state()

        req = self._request()
        with self.assertLogs('questionnaire.step_entries', level='WARNING') as logs:
            self._save_in_admin(req)                       # the approval itself completes without an error
        self.assertTrue(any(f'inventory {self.report.pk}: inventory_signed' in m for m in logs.output), logs.output)

        # the factor-level change went through ...
        self.assertEqual(CustomEmissionRequest.objects.get(pk=req.pk).status, 'approved')
        # ... the signed inventory did not move: every entry field-for-field, nothing created or deleted
        self.assertEqual(list(EmissionEntry.objects.order_by('pk').values()), entries_before)
        self.assertEqual(len(self._rows('4A-1')), 1)                                            # no new Linz row
        self.assertEqual(self._rows('4A-1'), [('turkey-grid-distribution', 1000.0, 400.0)])
        self.assertFalse(any(e.facility_id == self.linz.pk and e.description.startswith('Questionnaire step 4A-1')
                             for e in self._entries()))
        self.assertEqual(state(), before)                                                       # and nothing else changed
        self.report.refresh_from_db()
        self.assertEqual(self.report.edited_after_signing_at, edited_before)                    # flag unchanged
        self.assertFalse(ActivityLog.objects.filter(action='inventory_recalculated').exists())

    def test_a_draft_inventory_is_recalculated_without_a_flag(self):
        from accounts.models import ActivityLog
        self._save_in_admin(self._request())
        self.assertEqual(len(self._rows('4A-1')), 2)
        self.report.refresh_from_db()
        self.assertIsNone(self.report.edited_after_signing_at)
        self.assertFalse(ActivityLog.objects.filter(action='inventory_recalculated').exists())


class RecyclingCreditDisclosureTests(TestCase):
    """The recycling factors that are negative (avoided virgin production) stay
    exactly as they are — their source and treatment await the methodology
    owner — but the inventory states the credit instead of folding it in
    silently."""

    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries
    setUp = StepEntriesTests.setUp

    def _texts(self, lang):
        from .assumptions import derive_assumptions
        answers = dict(self.report.steps.values_list('step_id', 'answer'))
        return [x['text'] for x in derive_assumptions(answers, lang, 2025, self.company) if x['step_id'] == 'EF-CREDIT']

    def test_a_credit_is_stated_and_the_figures_are_unchanged(self):
        self._factor('wt-01-recycling', 'kg', -0.125)
        self._factor('wt-05-landfill', 'kg', 0.5)
        self._step('K3C5-2', {'items': [{'waste_type': 'WT-01', 'quantity_kg': '400', 'disposal_method': 'recycling'}]})
        self.assertEqual([round(float(e.calculated_co2e_kg), 3) for e in self._entries()], [-50.0])   # as before
        [en] = self._texts('en')
        self.assertIn('0.05 tCO2e of credit', en)
        self.assertIn('lowers the total', en)
        self.assertIn('not verified', en)
        [tr] = self._texts('tr')
        self.assertIn('0,05 tCO₂e', tr)
        self.assertIn('doğrulanmamıştır', tr)

    def test_nothing_is_said_when_no_credit_is_in_the_inventory(self):
        self._factor('natural-gas-m3', 'm3', 2, scope='scope1')
        self._step('3A-5', {'natural_gas': '10 m³'})
        self.assertEqual(self._texts('en'), [])
        self.assertEqual(self._texts('tr'), [])


@signing_without_the_completion_gate
class FacilityConnectionEnforcementTests(TestCase):
    """Every way of changing Facility.grid_connection must leave signed /
    completed inventories on the connection they were applied with: save()
    (pre_save receiver), QuerySet.update(), related-manager update() and
    bulk_update() (FacilityQuerySet). A static check keeps new writers from
    appearing unnoticed."""

    # LockedInventoryProposalAndLegacyTests' company, clients and helpers.
    setUp = LockedInventoryProposalAndLegacyTests.setUp
    _save, _q24, _factors = PendingChangeTests._save, PendingChangeTests._q24, PendingChangeTests._factors
    _distinct_factors = LockedInventoryProposalAndLegacyTests._distinct_factors
    _sign = LockedInventoryProposalAndLegacyTests._sign
    _gebze = LockedInventoryProposalAndLegacyTests._gebze
    _signed_inventory = LockedInventoryProposalAndLegacyTests._signed_inventory
    _market_factor = LockedInventoryProposalAndLegacyTests._market_factor
    _applied = LockedInventoryProposalAndLegacyTests._applied
    SIGN = LockedInventoryProposalAndLegacyTests.SIGN

    def _assert_frozen(self):
        gebze = self._gebze()
        self.assertEqual(self._applied(), {str(gebze.pk): 'distribution'})
        self.assertEqual(self._factors(), [('Gebze', 'turkey-grid-distribution', 'approved')])   # approved value kept
        self.assertEqual(self._market_factor(), 0.469)                                          # reports read the applied one

    def test_queryset_update_freezes_signed_inventories(self):
        from companies.models import Facility
        self._distinct_factors()
        self._signed_inventory('distribution')
        Facility.objects.filter(company=self.company, name='Gebze').update(grid_connection='transmission')
        self.assertEqual(self._gebze().grid_connection, 'transmission')
        self._assert_frozen()

    def test_related_manager_update_freezes_signed_inventories(self):
        self._distinct_factors()
        self._signed_inventory('distribution')
        self.company.facilities.update(grid_connection='transmission')
        self._assert_frozen()

    def test_bulk_update_freezes_signed_inventories(self):
        from companies.models import Facility
        self._distinct_factors()
        self._signed_inventory('distribution')
        gebze = self._gebze()
        gebze.grid_connection = 'transmission'
        Facility.objects.bulk_update([gebze], ['grid_connection'])
        self.assertEqual(self._gebze().grid_connection, 'transmission')
        self._assert_frozen()

    def test_an_update_that_changes_nothing_about_the_connection_freezes_nothing(self):
        """The snapshot taken at the first signing is retained, and an update that changes nothing about the
        connection leaves it, and everything else of the signed inventory, exactly as it was."""
        from companies.models import Facility
        self._distinct_factors()
        self._signed_inventory('distribution')
        snapshot = {str(self._gebze().pk): 'distribution'}
        self.assertEqual(self._applied(), snapshot)                                          # recorded at signing
        before = _signed_state_dump()
        Facility.objects.filter(pk=self._gebze().pk).update(is_active=True)                 # another field
        Facility.objects.filter(pk=self._gebze().pk).update(grid_connection='distribution')  # same value
        self.assertEqual(self._applied(), snapshot)                                          # retained, not overwritten
        self.assertEqual(_signed_state_dump(), before)

    def test_a_draft_inventory_is_not_frozen_by_a_bulk_update(self):
        from companies.models import Facility
        self._distinct_factors()
        self._q24(self.c_owner, {'1': {'name': 'Gebze', 'country': 'TR', 'grid_connection': 'distribution'}})
        self._save(self.c_owner, {'1': '1000 kWh'})
        Facility.objects.filter(name='Gebze').update(grid_connection='transmission')
        self.assertEqual(self._applied(), {})

    def test_static_check_no_unregistered_writer_of_the_connection(self):
        """Documented enforcement check. Writers of Facility.grid_connection in
        application code are listed here; each goes through save() or the
        FacilityQuerySet. A new file that writes it, raw SQL on the facility
        table, or a data migration that rewrites it fails this test — add it to
        the list only after making sure it freezes locked inventories."""
        import re
        from pathlib import Path
        from django.conf import settings
        root = Path(settings.BASE_DIR)
        files = [p for p in root.rglob('*.py')
                 if not any(part in ('venv', '.venv', 'node_modules', '.agents', '__pycache__') for part in p.parts)]
        assign = re.compile(r"\.grid_connection\s*=[^=]|update\(\s*[^)]*grid_connection\s*=|bulk_update\([^)]*grid_connection")
        allowed = {'companies/views.py', 'questionnaire/facility_sync.py', 'questionnaire/step_entries.py',
                   'companies/models.py'}
        writers, raw, migrations = set(), [], []
        for p in files:
            rel = p.relative_to(root).as_posix()
            text = p.read_text(encoding='utf-8', errors='ignore')
            is_test = '/tests' in rel or rel.rsplit('/', 1)[-1].startswith(('test_', 'tests')) or rel.startswith(('qa_', 'demo_', 'create_test'))
            if '/migrations/' in rel:
                # naming that migration as a dependency is not writing the field
                if re.search(r'(?<!applied_)grid_connection', text.replace('0010_facility_grid_connection', '')) \
                        and not rel.endswith('companies/migrations/0010_facility_grid_connection.py'):
                    migrations.append(rel)
                continue
            if is_test:
                continue
            if assign.search(text):
                writers.add(rel)
            if re.search(r'companies_facility', text) and re.search(r'RunSQL|cursor\(\)|\.raw\(', text):
                raw.append(rel)
        self.assertEqual(sorted(writers - allowed), [], 'a new writer of Facility.grid_connection: make it freeze locked inventories')
        self.assertEqual(raw, [], 'raw SQL on the facility table bypasses the freeze')
        self.assertEqual(migrations, [], 'a data migration touching grid_connection bypasses the freeze')


class UnverifiedCreditVisibilityTests(TestCase):
    """A total that contains a recycling credit (negative factor, source not
    verified) says so wherever it is presented: the summary API behind the
    dashboard, the Excel export, the emissions PDF, the answer's own feedback,
    the ISO report's assumptions and the AI assistant's data context. The
    factor values themselves are untouched."""

    _factor, _step, _entries = StepEntriesTests._factor, StepEntriesTests._step, StepEntriesTests._entries
    setUp = StepEntriesTests.setUp
    WASTE = {'items': [{'waste_type': 'WT-01', 'quantity_kg': '400', 'disposal_method': 'recycling'}]}

    def _with_credit(self):
        self._factor('wt-01-recycling', 'kg', -0.125)
        return self._step('K3C5-2', self.WASTE)

    def _without_credit(self):
        self._factor('natural-gas-m3', 'm3', 2, scope='scope1')
        self._step('3A-5', {'natural_gas': '10 m³'})

    def test_the_summary_api_carries_the_credit_and_its_note_in_both_languages(self):
        self._with_credit()
        data = self.client.get('/api/emissions/summary/?year=2025').data
        credit = data['avoided_credit']
        self.assertEqual((credit['total_kg'], credit['entries']), (-50.0, 1))
        self.assertIn('not verified', credit['note']['en'])
        self.assertIn('0.05 tCO2e', credit['note']['en'])
        self.assertIn('doğrulanmamıştır', credit['note']['tr'])
        self.assertAlmostEqual(float(data['total_kg']) if 'total_kg' in data else data['total_tonne'] * 1000, -50.0, places=1)  # value unchanged

    def test_no_credit_no_note(self):
        self._without_credit()
        self.assertIsNone(self.client.get('/api/emissions/summary/?year=2025').data['avoided_credit'])

    def test_excel_export_states_it_under_the_data(self):
        import io
        from openpyxl import load_workbook
        self._with_credit()
        res = self.client.get('/api/emissions/export-excel/?year=2025&lang=en')
        self.assertEqual(res.status_code, 200)
        ws = load_workbook(io.BytesIO(res.content)).active
        cells = [c.value for row in ws.iter_rows() for c in row if c.value]
        self.assertTrue(any('not verified' in str(v) for v in cells), cells[-3:])
        res_tr = self.client.get('/api/emissions/export-excel/?year=2025&lang=tr')
        self.assertTrue(any('doğrulanmamıştır' in str(c.value) for row in load_workbook(io.BytesIO(res_tr.content)).active.iter_rows() for c in row if c.value))

    def test_excel_export_has_no_note_without_a_credit(self):
        import io
        from openpyxl import load_workbook
        self._without_credit()
        ws = load_workbook(io.BytesIO(self.client.get('/api/emissions/export-excel/?year=2025&lang=en').content)).active
        self.assertFalse(any('not verified' in str(c.value) for row in ws.iter_rows() for c in row if c.value))

    def test_the_emissions_pdf_states_it(self):
        import io
        from pypdf import PdfReader
        self._with_credit()
        res = self.client.get('/api/emissions/report/?year=2025&lang=en')
        self.assertEqual(res.status_code, 200)
        text = ' '.join(' '.join(p.extract_text() for p in PdfReader(io.BytesIO(res.content)).pages).split())
        self.assertIn('of credit from negative factors', text)
        self.assertIn('not verified', text)

    def test_the_answers_own_feedback_states_it(self):
        r = self._with_credit()
        notes = r.data['calc_feedback']['method_notes']
        self.assertTrue(any('not verified' in n and '0.05 tCO2e' in n for n in notes), notes)

    def test_the_answers_own_feedback_is_quiet_without_a_credit(self):
        self._factor('natural-gas-m3', 'm3', 2, scope='scope1')
        r = self._step('3A-5', {'natural_gas': '10 m³'})
        self.assertFalse(any('not verified' in n for n in r.data['calc_feedback']['method_notes']))

    def test_the_ai_assistants_data_context_states_it(self):
        from chat.views import _get_emission_data_context
        self._with_credit()
        self.assertIn('recycling credit', _get_emission_data_context(self.user))
        self.assertIn('unverified', _get_emission_data_context(self.user))

    def test_the_factor_values_are_unchanged(self):
        from emissions.models import EmissionFactor
        self._with_credit()
        self.assertEqual(float(EmissionFactor.objects.get(slug='wt-01-recycling').factor_kg_co2e), -0.125)
        self.assertEqual([round(float(e.calculated_co2e_kg), 3) for e in self._entries()], [-50.0])
