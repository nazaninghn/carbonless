"""An inventory is calculated on the factor standard it chose in D1.

* no standard (or a database name from before the standards) -> the platform catalogue, numbers unchanged;
* DEFRA -> the DEFRA edition of the inventory year (latest earlier edition when that year has none);
* a source the standard does not publish -> not calculated, except grid electricity (national factor);
* mix -> each question on the standard chosen for it, nothing calculated while it is not chosen.
"""
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.management import call_command

from companies.models import Company, CompanyMembership
from emissions.factor_lookup import pick_factor, use_standard
from emissions.models import EmissionEntry, EmissionFactor
from questionnaire import tests as _base
from questionnaire.models import CarbonReport, ReportStep
from questionnaire.step_entries import inventory_standard, sync_step_entries
from questionnaire.test_calc_baseline import make_factors, post_scenario


def defra(slug, year, value, unit='m3', category='x', scope='scope1'):
    EmissionFactor.objects.update_or_create(
        slug=slug, country='global', year=year, standard='defra',
        defaults=dict(name=slug, scope=scope, category=category, unit=unit, factor_kg_co2e=value,
                      source='defra', is_active=True, is_default=False))


class PickFactorStandardTests(_base.TestCase):
    def setUp(self):
        make_factors()
        defra('natural-gas-m3', 2020, Decimal('2.02266'))
        defra('natural-gas-m3', 2026, Decimal('2.02633'))

    def test_catalogue_source_takes_the_official_row_of_the_year(self):
        # Owner's decision, 2026-12-03 (audit/stage9): a catalogue source an official source publishes is
        # calculated with the official factor of the inventory year, else the latest earlier one.
        self.assertEqual(pick_factor('natural-gas-m3', 'global', 2025).factor_kg_co2e, Decimal('2.02266'))   # edition 2020
        self.assertEqual(pick_factor('natural-gas-m3', 'global', 2026).factor_kg_co2e, Decimal('2.02633'))
        self.assertEqual(pick_factor('natural-gas-m3', 'global').year, 2026)                                # no year: the latest
        # No official row at or before the year: the catalogue value stays, the amount never disappears.
        self.assertEqual(pick_factor('natural-gas-m3', 'global', 2019).factor_kg_co2e, Decimal('2.02'))
        self.assertEqual(pick_factor('natural-gas-m3', 'global', 2019).standard, '')

    def test_catalogue_value_stays_where_nothing_official_stands_for_it(self):
        from emissions.factor_lookup import catalogue_official
        # A row of another standard than the one the list names is not taken (the gas row follows DEFRA).
        EmissionFactor.objects.filter(slug='natural-gas-m3', standard='defra').update(standard='ipcc')
        self.assertEqual(pick_factor('natural-gas-m3', 'global', 2025).factor_kg_co2e, Decimal('2.02'))
        EmissionFactor.objects.filter(slug='natural-gas-m3', standard='ipcc').update(standard='defra')
        # Another unit is another quantity; a withheld (inactive) row is never taken; grid electricity is not listed.
        gas = EmissionFactor.objects.get(slug='natural-gas-m3', country='global', standard='')
        EmissionFactor.objects.filter(slug='natural-gas-m3', standard='defra').update(unit='kwh')
        self.assertIsNone(catalogue_official(gas, 2025))
        EmissionFactor.objects.filter(slug='natural-gas-m3', standard='defra').update(unit='m3', is_active=False)
        self.assertIsNone(catalogue_official(gas, 2025))
        from emissions.factor_lookup import _catalogue_official_map
        self.assertFalse([k for k in _catalogue_official_map() if 'grid' in k])

    def test_the_list_of_catalogue_rows_is_the_generated_one(self):
        import importlib.util, json
        from pathlib import Path
        import emissions
        data = Path(emissions.__file__).resolve().parent / 'data'
        spec = importlib.util.spec_from_file_location('build_catalogue_official', data / 'build_catalogue_official.py')
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertEqual(json.loads((data / 'catalogue_official.json').read_text(encoding='utf-8'))['rows'], mod.build())

    def test_standard_uses_the_edition_of_the_year(self):
        with use_standard('defra'):
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2020).factor_kg_co2e, Decimal('2.02266'))
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2024).factor_kg_co2e, Decimal('2.02266'))
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2026).factor_kg_co2e, Decimal('2.02633'))
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2030).factor_kg_co2e, Decimal('2.02633'))

    def test_standard_never_takes_a_later_edition(self):
        # Owner's decision, 2026-12-02: the edition of the inventory year or the latest earlier one. A year
        # before the standard first publishes the source has no factor (not calculated), never a later year's.
        with use_standard('defra'):
            self.assertIsNone(pick_factor('natural-gas-m3', 'global', 2019))
            self.assertIsNone(pick_factor('natural-gas-m3', 'global', 2015))
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2021).year, 2020)

    def test_a_source_the_standard_holds_in_one_row_is_not_dated(self):
        # The IPCC 2006 defaults per GJ and the GWPs are one row (edition 2006): they hold for every year.
        defra('undated-source', 2006, Decimal('1.5'))
        with use_standard('defra'):
            self.assertEqual(pick_factor('undated-source', 'global', 2000).factor_kg_co2e, Decimal('1.5'))
            self.assertEqual(pick_factor('undated-source', 'global', 2025).factor_kg_co2e, Decimal('1.5'))

    def test_source_the_standard_does_not_publish_has_no_factor(self):
        with use_standard('defra'):
            self.assertIsNone(pick_factor('diesel', 'global', 2025))        # catalogue only
        with use_standard('ipcc'):
            self.assertIsNone(pick_factor('natural-gas-m3', 'global', 2025))  # DEFRA rows are not IPCC's

    def test_grid_electricity_keeps_the_national_factor(self):
        EmissionFactor.objects.update_or_create(
            slug='some-grid', country='turkey', year=2023, standard='',
            defaults=dict(name='grid', scope='scope2', category='electricity', unit='kwh',
                          factor_kg_co2e=Decimal('0.469'), source='turkey_grid', is_active=True, is_default=True))
        with use_standard('defra'):
            self.assertEqual(pick_factor('some-grid', 'turkey', 2025).factor_kg_co2e, Decimal('0.469'))


class _InventoryCase(_base.TestCase):
    def setUp(self):
        from rest_framework.test import APIClient
        self.user = User.objects.create_user('fs', 'fs@test.com', 'pass12345')
        self.company = Company.objects.create(
            legal_entity_name='Std Co', tax_number='8', country_of_headquarters='TR',
            countries_of_operation='TR', nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x', number_of_facilities=1)
        CompanyMembership.objects.create(user=self.user, company=self.company, role='owner')
        self.report = CarbonReport.objects.create(company=self.company, created_by=self.user, reporting_year=2025)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        make_factors()
        defra('natural-gas-m3', 2024, Decimal('2.04542'))
        defra('natural-gas-m3', 2025, Decimal('2.06672'))

    def choose(self, value):
        ReportStep.objects.update_or_create(report=self.report, step_id='D1', defaults={'answer': {'ef_database': value}})

    def gas_kg(self):
        return [e.calculated_co2e_kg for e in EmissionEntry.objects.filter(
            inventory=self.report, emission_factor__slug='natural-gas-m3')]


class InventoryStandardTests(_InventoryCase):
    def test_choice_values(self):
        self.assertEqual(inventory_standard({'D1': {'ef_database': 'std_defra'}}), 'defra')
        self.assertEqual(inventory_standard({'D1': {'answer': 'std_mix'}}), 'mix')
        for legacy in ('DEFRA', 'DEFRA_TUIK', 'IPCC_AR6', 'EPA', 'custom', ''):
            self.assertEqual(inventory_standard({'D1': {'ef_database': legacy}}), '')
        self.assertEqual(inventory_standard({}), '')

    def test_d1_step_accepts_the_standards(self):
        for value in ('std_ghg', 'std_ipcc', 'std_defra', 'std_mix'):
            r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                  {'step': 'D1', 'data': {'ef_database': value}}, format='json')
            self.assertEqual(r.status_code, 200, r.content)
        self.report.refresh_from_db()
        self.assertEqual(self.report.ef_database, 'std_mix')

    def test_no_standard_uses_the_official_factor_of_the_year(self):
        # A catalogue inventory (2025): natural gas on the DEFRA 2025 row, 10 000 m3 x 2.06672 (was x 2.02 until
        # the owner's decision of 2026-12-03); grid electricity unchanged, 50 000 kWh x 0.4199.
        self.choose('DEFRA_TUIK')
        post_scenario(self.client, self.report)
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])
        kwh = EmissionEntry.objects.filter(inventory=self.report, emission_factor__category='electricity')
        self.assertEqual([e.calculated_co2e_kg for e in kwh], [Decimal('20995.0000')])

    def test_defra_inventory_uses_the_edition_of_its_year(self):
        self.choose('std_defra')
        post_scenario(self.client, self.report)
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])            # 10 000 m3 x DEFRA 2025
        entry = EmissionEntry.objects.get(inventory=self.report, emission_factor__slug='natural-gas-m3')
        self.assertEqual(entry.emission_factor.standard, 'defra')
        self.assertEqual(entry.emission_factor.year, 2025)
        # Diesel has no DEFRA row here: not calculated, never the catalogue's 3.0.
        self.assertFalse(EmissionEntry.objects.filter(inventory=self.report, emission_factor__slug='diesel').exists())
        # Grid electricity keeps the national factor: 50 000 kWh x 0.4199.
        kwh = EmissionEntry.objects.filter(inventory=self.report, emission_factor__category='electricity')
        self.assertEqual([e.calculated_co2e_kg for e in kwh], [Decimal('20995.0000')])

    def test_changing_the_standard_recalculates(self):
        post_scenario(self.client, self.report)
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])             # the catalogue: DEFRA 2025 for this source
        self.choose('std_defra')
        sync_step_entries(self.user, self.company, self.report, 'D1')
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])

    def test_mix_calculates_a_question_on_its_own_standard(self):
        post_scenario(self.client, self.report)                              # answered before "mix" was chosen
        self.choose('std_mix')
        sync_step_entries(self.user, self.company, self.report, 'D1')
        self.assertEqual(self.gas_kg(), [])                                  # standard of 3A-5 not chosen yet
        step = ReportStep.objects.get(report=self.report, step_id='3A-5')
        step.answer = {**step.answer, 'factor_standard': 'defra'}
        step.save()
        sync_step_entries(self.user, self.company, self.report, '3A-5')
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])


class SeedDefraFactorsTests(_base.TestCase):
    def test_seed_loads_every_edition_and_is_idempotent(self):
        call_command('seed_defra_factors', verbosity=0)
        n = EmissionFactor.objects.filter(standard='defra').count()
        self.assertGreater(n, 1500)
        call_command('seed_defra_factors', verbosity=0)
        self.assertEqual(EmissionFactor.objects.filter(standard='defra').count(), n)
        gas = EmissionFactor.objects.get(slug='natural-gas-m3', standard='defra', year=2026)
        self.assertEqual(gas.factor_kg_co2e, Decimal('2.026330'))
        self.assertEqual(gas.gas_split_basis, 'published')
        self.assertEqual(sum(gas.gas_split().values()), gas.factor_kg_co2e)
        self.assertFalse(EmissionFactor.objects.filter(standard='defra', is_default=True).exists())
        for f in EmissionFactor.objects.filter(standard='defra').exclude(gas_split_basis=''):
            f.clean()                                                        # every published split adds up


class MixQuestionStandardTests(_InventoryCase):
    """The standard of a "mix" inventory's question travels with its answer."""

    def save(self, answer, **extra):
        return self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                 {'step': '3A-5', 'data': {'answer': answer, **extra}, 'language': 'tr'}, format='json')

    def test_mix_refuses_a_calculating_answer_without_its_standard(self):
        self.choose('std_mix')
        r = self.save({'natural_gas': '10000 m³'})
        self.assertEqual(r.status_code, 400, r.content)
        self.assertEqual(r.data['code'], 'factor_standard')
        self.assertIn('standardını', r.data['error'])                         # Turkish, as asked
        self.assertFalse(ReportStep.objects.filter(report=self.report, step_id='3A-5').exists())

    def test_mix_saves_and_calculates_with_the_chosen_standard(self):
        self.choose('std_mix')
        r = self.save({'natural_gas': '10000 m³'}, factor_standard='defra')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(ReportStep.objects.get(report=self.report, step_id='3A-5').answer['factor_standard'], 'defra')
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])
        # A later save of the same question that does not repeat the standard keeps it.
        r = self.save({'natural_gas': '5000 m³'})
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.gas_kg(), [Decimal('10333.6000')])

    def test_an_unknown_standard_is_refused_in_any_inventory(self):
        r = self.save({'natural_gas': '10000 m³'}, factor_standard='epa')
        self.assertEqual(r.status_code, 400, r.content)
        self.assertEqual(r.data['code'], 'factor_standard')

    def test_a_single_standard_inventory_needs_no_choice_per_question(self):
        self.choose('std_defra')
        self.assertEqual(self.save({'natural_gas': '10000 m³'}).status_code, 200)
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])

    def test_frontend_step_list_is_the_servers(self):
        import re
        from pathlib import Path
        from questionnaire.step_entries import ENTRY_STEPS
        src = (Path(__file__).resolve().parents[2] / 'nexus_insights-saas-neon_nextjs' / 'src' / 'lib'
               / 'carboniq' / 'factorStandard.js').read_text(encoding='utf-8')
        block = src[src.index('FACTOR_STANDARD_STEPS = new Set(['):src.index(']);')]
        self.assertEqual(sorted(re.findall(r"'([^']+)'", block)), sorted(ENTRY_STEPS))


class StandardIsAskedFirstTests(_InventoryCase):
    def test_a_new_inventory_starts_at_the_standard(self):
        self.assertEqual(CarbonReport._meta.get_field('current_step').default, 'D1')
        from questionnaire.step_handlers import STEP_FLOW, STRICT_STEP_ORDER
        self.assertEqual(STRICT_STEP_ORDER[:2], ['D1', 'A1'])
        self.assertEqual((STEP_FLOW['D1'], STEP_FLOW['C3']), ('A1', 'D3'))

    def test_answering_the_standard_leads_to_the_company_name(self):
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                              {'step': 'D1', 'data': {'ef_database': 'std_defra'}}, format='json')
        self.assertEqual((r.status_code, r.data['next_step']), (200, 'A1'))

    def test_a_country_suggestion_never_replaces_the_chosen_standard(self):
        from questionnaire.step_handlers import handle_A3
        self.report.ef_database = 'std_ipcc'
        self.report.save()
        handle_A3(self.report, {'country': 'TR', 'city': 'Istanbul'})
        self.report.refresh_from_db()
        self.assertEqual(self.report.ef_database, 'std_ipcc')

    def test_the_copied_company_profile_leaves_the_standard_out(self):
        from questionnaire.views import PHASE1_REPORT_FIELDS, PHASE1_STEP_IDS
        self.assertNotIn('D1', PHASE1_STEP_IDS)
        self.assertNotIn('ef_database', PHASE1_REPORT_FIELDS)


class IpccGhgFactorTests(_InventoryCase):
    """The IPCC and GHG Protocol standards: IPCC 2006 defaults on AR5 / AR6 GWPs."""

    def setUp(self):
        super().setUp()
        call_command('seed_ipcc_ghg_factors', verbosity=0)

    def test_seed_is_idempotent_and_every_split_adds_up(self):
        n = EmissionFactor.objects.filter(standard__in=('ipcc', 'ghg')).count()
        self.assertEqual(n, 360)      # 23 per-GJ / per-kg / fugitive slugs + 12 per-litre / per-m3 slugs x 13 years, x 2 standards
        call_command('seed_ipcc_ghg_factors', verbosity=0)
        self.assertEqual(EmissionFactor.objects.filter(standard__in=('ipcc', 'ghg')).count(), n)
        for f in EmissionFactor.objects.filter(standard__in=('ipcc', 'ghg')):
            f.clean()
            self.assertFalse(f.is_default)

    def test_values_are_the_published_defaults_on_each_gwp_set(self):
        def get(standard, slug):
            return EmissionFactor.objects.get(standard=standard, slug=slug)
        # Natural gas, per GJ: 56 100 kg CO2 + 1 kg CH4 + 0.1 kg N2O per TJ (IPCC 2006 Table 2.3).
        self.assertEqual(get('ipcc', 'natural-gas').factor_kg_co2e, Decimal('56.154500'))    # AR5: CH4 28, N2O 265
        self.assertEqual(get('ghg', 'natural-gas').factor_kg_co2e, Decimal('56.154300'))     # AR6: CH4 27.0, N2O 273
        self.assertEqual(get('ipcc', 'natural-gas').factor_co2_kg_co2e, Decimal('56.100000'))
        # Coal per kg: (94 600 + 10 x 28 + 1.5 x 265) kg/TJ x 25.8 TJ/Gg.
        self.assertEqual(get('ipcc', 'coal').factor_kg_co2e, Decimal('2.458160'))
        # Fluorinated gases are the GWP itself; a blend is its composition.
        self.assertEqual((get('ipcc', 'sf6').factor_kg_co2e, get('ghg', 'sf6').factor_kg_co2e), (23500, 24300))
        self.assertEqual((get('ipcc', 'r410a').factor_kg_co2e, get('ghg', 'r410a').factor_kg_co2e),
                         (Decimal('1923.5'), Decimal('2255.5')))
        self.assertEqual(get('ghg', 'r134a').factor_hfc_kg_co2e, 1530)

    def test_per_litre_and_per_m3_rows_follow_the_inventory_year(self):
        """IPCC factor per TJ x IPCC NCV (Table 1.2) x the density DEFRA published for the year: the method of the
        client's own calculation documents. One row per year 2014-2026; every row is selectable."""
        def value(standard, slug, year):
            with use_standard(standard):
                return pick_factor(slug, 'global', year)
        self.assertEqual(EmissionFactor.objects.filter(standard__in=('ipcc', 'ghg'), is_active=False).count(), 0)
        self.assertEqual(EmissionFactor.objects.filter(standard='ipcc', slug='diesel').count(), 13)
        self.assertEqual(EmissionFactor.objects.filter(standard='ipcc', slug='natural-gas').count(), 1)     # per GJ: no year
        # Natural gas per m3, 2023: (56 100 + 1 x 28 + 0.1 x 265) kg/TJ x 48.0 TJ/Gg x 0.795 kg/m3.
        self.assertEqual(value('ipcc', 'natural-gas-m3', 2023).factor_kg_co2e, Decimal('2.142856'))
        self.assertEqual(value('ghg', 'natural-gas-m3', 2024).factor_kg_co2e, Decimal('2.145543'))
        # LPG per litre, 2023: 531.098 kg/m3 — the client's 2023 calculation document has 1.5865 kg CO2e/L.
        self.assertEqual(value('ghg', 'lpg', 2023).factor_kg_co2e, Decimal('1.586495'))
        # Road diesel per litre, 2024: (74 100 + 3.9 x 27.0 + 3.9 x 273) x 43.0 x 830.565e-9.
        self.assertEqual(value('ghg', 'motorin-mobile', 2024).factor_kg_co2e, Decimal('2.688215'))
        self.assertEqual(value('ghg', 'gasoline-generic', 2024).factor_kg_co2e, Decimal('2.345875'))
        for slug in ('diesel', 'natural-gas-m3', 'lpg', 'fuel-oil', 'gasoline-generic'):
            self.assertEqual(value('ipcc', slug, 2019).year, 2019)
            self.assertEqual(value('ipcc', slug, 2030).year, 2026)          # later: the latest edition
            self.assertIsNone(value('ipcc', slug, 2010))                    # earlier: no density of that year, not calculated
            self.assertIn('Fuel properties', value('ipcc', slug, 2024).reference)

    def test_a_row_the_data_file_no_longer_holds_is_retired_not_deleted(self):
        old = EmissionFactor.objects.create(
            slug='natural-gas-m3', country='global', year=2006, standard='ipcc', name='x', scope='scope1',
            category='stationary_combustion', unit='m3', factor_kg_co2e=Decimal('1.939576'), source='ipcc_2006',
            is_active=True, is_default=False)
        call_command('seed_ipcc_ghg_factors', verbosity=0)
        old.refresh_from_db()
        self.assertFalse(old.is_active)
        with use_standard('ipcc'):
            self.assertIsNone(pick_factor('natural-gas-m3', 'global', 2010))        # never the retired 2006 row
            self.assertEqual(pick_factor('natural-gas-m3', 'global', 2015).year, 2015)

    def test_an_ipcc_inventory_calculates_fuel_by_volume_and_keeps_national_electricity(self):
        from questionnaire.step_entries import uncalculated_notes
        for choice, gas, diesel in (('std_ipcc', '21617.2400', '2655.1080'), ('std_ghg', '21617.1600', '2655.1720')):
            EmissionEntry.objects.filter(inventory=self.report).delete()
            ReportStep.objects.filter(report=self.report).delete()
            self.choose(choice)
            post_scenario(self.client, self.report)                          # 2025: gas in m3, 1,000 litres of diesel
            self.assertEqual(self.gas_kg(), [Decimal(gas)])
            self.assertEqual([e.calculated_co2e_kg for e in EmissionEntry.objects.filter(
                inventory=self.report, emission_factor__slug='diesel')], [Decimal(diesel)])
            kwh = EmissionEntry.objects.filter(inventory=self.report, emission_factor__category='electricity')
            self.assertEqual([e.calculated_co2e_kg for e in kwh], [Decimal('20995.0000')])
            answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
            self.assertEqual([n for n in uncalculated_notes(answers, 2025, self.company, self.report)
                              if n['step_id'] == '3A-5'], [])

    def test_every_row_records_the_gwp_basis_it_was_built_with(self):
        self.assertFalse(EmissionFactor.objects.filter(standard__in=('ipcc', 'ghg'), gwp_basis='').exists())
        self.assertIn('AR5', EmissionFactor.objects.get(standard='ipcc', slug='sf6').gwp_basis)
        self.assertIn('AR6', EmissionFactor.objects.get(standard='ghg', slug='sf6').gwp_basis)
        self.assertEqual(EmissionFactor.objects.filter(standard='').exclude(gwp_basis='').count(), 0)   # catalogue untouched

    def test_a_source_the_standard_does_not_publish_is_noted_not_dropped_silently(self):
        from questionnaire.step_entries import uncalculated_notes
        self.choose('std_ipcc')
        post_scenario(self.client, self.report)                              # includes a freight row (Scope 3)
        self.assertFalse(EmissionEntry.objects.filter(inventory=self.report, emission_factor__slug='tm-01').exists())
        answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
        notes = [n for n in uncalculated_notes(answers, 2025, self.company, self.report) if n['step_id'] == 'K3C4-2']
        self.assertEqual(len(notes), 1)
        self.assertIn('the chosen standard (IPCC) publishes no factor for this source', notes[0]['en'])
        self.assertIn('seçilen standart (IPCC) bu kaynak için faktör yayımlamıyor', notes[0]['tr'])
        # What IS calculated carries no such note.
        self.assertFalse([n for n in uncalculated_notes(answers, 2025, self.company, self.report)
                          if n['step_id'] == '3A-5' and 'standard' in n['en']])


class MixNotesAndStandardChangeTests(_InventoryCase):
    def setUp(self):
        super().setUp()
        call_command('seed_ipcc_ghg_factors', verbosity=0)
        post_scenario(self.client, self.report)                              # answered on the catalogue
        self.choose('std_mix')
        sync_step_entries(self.user, self.company, self.report, 'D1')

    def notes(self, step):
        from questionnaire.step_entries import uncalculated_notes
        answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
        return [n['en'] for n in uncalculated_notes(answers, 2025, self.company, self.report) if n['step_id'] == step]

    def change(self, step, standard, **extra):
        return self.client.post(f'/api/questionnaire/{self.report.id}/step-standard/',
                                {'step': step, 'factor_standard': standard, **extra}, format='json')

    def test_notes_follow_the_standard_of_each_question(self):
        self.assertTrue(any('standard of this question is not chosen' in n for n in self.notes('3A-5')))
        self.assertEqual(self.change('3A-5', 'defra').status_code, 200)
        self.assertFalse(any('m³' in n or 'Natural' in n for n in self.notes('3A-5')))   # gas is calculated: nothing to say
        self.assertEqual(self.change('3A-5', 'ipcc').status_code, 200)
        self.assertEqual(self.notes('3A-5'), [])                             # gas and diesel are calculated on IPCC too
        self.assertTrue(any('standard of this question is not chosen' in n for n in self.notes('K3C4-2')))
        self.assertEqual(self.change('K3C4-2', 'ipcc').status_code, 200)
        self.assertTrue(any('(IPCC) publishes no factor' in n for n in self.notes('K3C4-2')))

    def test_changing_the_standard_of_an_answered_question_recalculates_at_once(self):
        r = self.change('3A-5', 'defra')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])             # DEFRA 2025
        self.assertEqual(r.data['calc_feedback']['delta_kg'], 20667.2)
        r = self.change('3A-5', 'ipcc')
        self.assertEqual(self.gas_kg(), [Decimal('21617.2400')])             # IPCC, 2025 density
        self.assertEqual(ReportStep.objects.get(report=self.report, step_id='3A-5').answer['factor_standard'], 'ipcc')
        self.assertEqual(ReportStep.objects.get(report=self.report, step_id='3A-5').answer['answer']['natural_gas'], '10000 m³')

    def test_the_change_is_refused_where_it_does_not_apply(self):
        self.assertEqual(self.change('3A-5', 'epa').data['code'], 'factor_standard')
        self.assertEqual(self.change('A1', 'defra').data['code'], 'not_a_calculating_step')
        r = self.change('4B-2', 'defra', language='tr')                      # never answered
        self.assertEqual((r.status_code, r.data['code']), (409, 'not_answered'))
        self.assertIn('yanıtlanmadı', r.data['error'])
        self.choose('std_defra')
        r = self.change('3A-5', 'ipcc')
        self.assertEqual((r.status_code, r.data['code']), (409, 'not_mix'))


class ChatEntryStandardTests(_InventoryCase):
    """An entry made outside the questionnaire uses the standard of the inventory it joins."""

    def create(self, inventory):
        from emissions.factor_lookup import create_entry_from_activity
        return create_entry_from_activity(self.user, self.company, 'natural_gas', 100, 'm3', 2025, 3, inventory=inventory)

    def test_company_level_entry_is_on_the_catalogue_with_the_official_factor_of_its_year(self):
        entry, err = self.create(None)
        self.assertIsNone(err)
        self.assertEqual(entry.calculated_co2e_kg, Decimal('206.6720'))      # 100 m3 x DEFRA 2025

    def test_entry_joining_a_defra_inventory_uses_defra(self):
        self.choose('std_defra')
        entry, err = self.create(self.report)
        self.assertIsNone(err)
        self.assertEqual((entry.emission_factor.standard, entry.calculated_co2e_kg), ('defra', Decimal('206.6720')))

    def test_a_standard_without_the_factor_says_so_and_creates_nothing(self):
        self.choose('std_ipcc')                                              # IPCC rows are not seeded here
        entry, err = self.create(self.report)
        self.assertIsNone(entry)
        self.assertIn('(IPCC) publishes no factor', err)
        self.assertIn('faktör yayımlamıyor', err)

    def test_a_mix_inventory_sends_the_amount_to_the_questionnaire(self):
        self.choose('std_mix')
        entry, err = self.create(self.report)
        self.assertIsNone(entry)
        self.assertIn('enter this amount in the questionnaire', err)
        self.assertIn('ankette girin', err)


class WithheldDefraMappingTests(_InventoryCase):
    """The unresolved DEFRA mappings are loaded but never selected (emissions/data/withheld_factors.json)."""

    def setUp(self):
        super().setUp()
        call_command('seed_defra_factors', verbosity=0)

    def test_the_list_of_withheld_rows(self):
        from emissions.withheld import withheld
        self.assertEqual({k: len(v) for k, v in withheld().items()}, {'defra': 13, 'ipcc': 0, 'ghg': 0})
        for standard, slugs in withheld().items():
            for slug, why in slugs.items():
                self.assertTrue(why['reason'].strip(), (standard, slug))

    def test_withheld_rows_are_inactive_in_every_edition_and_the_rest_stay_active(self):
        from emissions.withheld import withheld
        slugs = set(withheld()['defra'])
        rows = EmissionFactor.objects.filter(standard='defra')
        self.assertFalse(rows.filter(slug__in=slugs, is_active=True).exists())
        self.assertFalse(rows.exclude(slug__in=slugs).filter(is_active=False).exists())
        self.assertEqual(rows.exclude(slug__in=slugs).values('slug').distinct().count(), 132)      # 145 slugs - 13 withheld
        self.assertFalse(rows.filter(gwp_basis='').exists())

    def test_a_withheld_mapping_is_never_selected(self):
        with use_standard('defra'):
            for slug in ('coal', 'district-heating', 'steam', 'train', 'metro', 'transmission-losses', 'tm-08'):
                self.assertIsNone(pick_factor(slug, 'global', 2025), slug)
            self.assertIsNotNone(pick_factor('natural-gas-m3', 'global', 2025))          # an exact match stays

    def test_flights_ships_and_consumer_waste_use_the_rows_defra_publishes_for_them(self):
        def value(slug, year=2026):
            return EmissionFactor.objects.get(standard='defra', slug=slug, year=year, is_active=True)
        # A flight between non-UK countries: "International, to/from non-UK", by cabin class, with RF.
        self.assertEqual(value('flight-long-economy').factor_kg_co2e, Decimal('0.109160'))
        self.assertEqual(value('flight-short-economy').factor_kg_co2e, Decimal('0.109160'))
        self.assertEqual(value('flight-long-business').factor_kg_co2e, Decimal('0.316560'))
        self.assertEqual(value('flight-long-first').factor_kg_co2e, Decimal('0.436630'))
        self.assertIn('International, to/from non-UK', value('flight-long-economy').reference)
        # Container ships by the size class the item names; municipal / consumer waste as household residual.
        self.assertEqual(value('tm-04').factor_kg_co2e, Decimal('0.012660'))            # 8000+ TEU
        self.assertEqual(value('tm-05').factor_kg_co2e, Decimal('0.016810'))            # 5000-7999 TEU
        self.assertEqual(value('wt-10-landfill').factor_kg_co2e, Decimal('0.497290'))
        self.assertIn('Household residual waste', value('product-landfill').reference)

    def test_a_row_that_left_the_dataset_is_retired_not_deleted(self):
        stale = EmissionFactor.objects.create(
            slug='wt-10-landfill', country='global', year=2014, standard='defra', name='x', scope='scope3', category='waste',
            unit='kg', factor_kg_co2e=Decimal('0.5'), source='defra', is_active=True, is_default=False)
        call_command('seed_defra_factors', verbosity=0)
        stale.refresh_from_db()
        self.assertFalse(stale.is_active)

    def test_reseeding_withholds_rows_that_were_active_before(self):
        EmissionFactor.objects.filter(standard='defra', slug='coal').update(is_active=True)   # as PR #149 loaded them
        call_command('seed_defra_factors', verbosity=0)
        self.assertFalse(EmissionFactor.objects.filter(standard='defra', slug='coal', is_active=True).exists())

    def test_the_inventory_says_under_review_and_puts_no_number(self):
        from questionnaire.step_entries import uncalculated_notes
        EmissionFactor.objects.update_or_create(
            slug='coal', country='global', year=2024, standard='',
            defaults=dict(name='Coal', name_tr='Kömür', scope='scope1', category='stationary_combustion', unit='kg',
                          factor_kg_co2e=Decimal('2.42'), source='test', is_active=True, is_default=True))
        self.choose('std_defra')
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                              {'step': '3A-5', 'data': {'answer': {'coal': '1000 kg', 'natural_gas': '10000 m³'}}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(EmissionEntry.objects.filter(inventory=self.report, emission_factor__slug='coal').exists())
        self.assertEqual(self.gas_kg(), [Decimal('20667.2000')])                          # the exact match is calculated
        answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
        notes = [n for n in uncalculated_notes(answers, 2025, self.company, self.report) if n['step_id'] == '3A-5']
        self.assertEqual(len(notes), 1)
        self.assertIn('the DEFRA factor for this source is under review', notes[0]['en'])
        self.assertIn('DEFRA faktörü incelemede', notes[0]['tr'])


class ReportGwpBasisTests(_InventoryCase):
    """The ISO report states the GWP basis the inventory's factors actually carry."""

    def test_a_standard_inventory_report_is_generated_in_both_languages(self):
        from questionnaire.iso_report_pdf import generate_iso_report
        call_command('seed_defra_factors', verbosity=0)
        self.choose('std_defra')
        post_scenario(self.client, self.report)
        used = EmissionEntry.objects.filter(inventory=self.report).exclude(emission_factor__standard='')
        self.assertTrue(used.exists())
        self.assertTrue(all('DEFRA/DESNZ 2025 edition' in e.emission_factor.gwp_basis for e in used))
        for lang in ('en', 'tr'):
            self.assertTrue(generate_iso_report(self.report, lang, draft=True).startswith(b'%PDF'))



class GridEditionByInventoryYearTests(_base.TestCase):
    """The official Turkish grid factor follows the inventory year: the ETKB 2022 form for an inventory of
    2022 or earlier, the 2023 edition from 2023 on."""

    def test_a_2022_inventory_uses_the_2022_form_and_a_2025_inventory_the_2023_edition(self):
        from django.core.management import call_command
        from rest_framework.test import APIClient
        from .test_calc_baseline import SITES
        call_command('seed_factors', verbosity=0)
        user = User.objects.create_user('grid', 'grid@test.com', 'pass12345')
        company = Company.objects.create(
            legal_entity_name='Grid Co', tax_number='9', country_of_headquarters='TR',
            countries_of_operation='TR', nace_code='', main_activity_description='x',
            number_of_employees='1-10', annual_turnover_range='x', number_of_facilities=1)
        CompanyMembership.objects.create(user=user, company=company, role='owner')
        client = APIClient()
        client.force_authenticate(user=user)
        for year, kg, data_year in ((2022, Decimal('478.0000'), 2022), (2025, Decimal('469.0000'), 2023)):
            report = CarbonReport.objects.create(company=company, created_by=user, reporting_year=year)
            for step, answer in (('2A-2', SITES), ('4A-1', {'1': '1000 kWh'})):
                r = client.patch(f'/api/questionnaire/{report.id}/step/',
                                 {'step': step, 'data': {'answer': answer}}, format='json')
                self.assertEqual(r.status_code, 200, r.content)
            rows = [(e.emission_factor.slug, e.emission_factor.year, e.calculated_co2e_kg)
                    for e in EmissionEntry.objects.filter(inventory=report, emission_factor__category='electricity')]
            self.assertEqual(rows, [('turkey-grid-distribution', data_year, kg)], year)


class RefrigerantLeakTests(_InventoryCase):
    """Fugitive gases (question 62, step 3D-4): the annual refill x the gas's GWP of the inventory's standard.
    An inventory on the platform catalogue keeps its earlier treatment (not calculated, said so)."""

    def setUp(self):
        super().setUp()
        call_command('seed_ipcc_ghg_factors', verbosity=0)
        defra('r410a', 2025, Decimal('1924'))

    def _post(self, gas='R410A', refill='2', site='Gebze', standard=None):
        from .test_calc_baseline import SITES

        def step(step_id, answer, **extra):
            return self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                     {'step': step_id, 'data': {'answer': answer, **extra}}, format='json')
        for step_id, answer in (('2A-2', SITES), ('3D-0', ['EQ-3D-01']),
                                ('3D-2', {'EQ-3D-01': {'unit_count': '2', 'site': site, 'gas_type': gas}})):
            r = step(step_id, answer)
            self.assertEqual(r.status_code, 200, r.content)
        extra = {'factor_standard': standard} if standard else {}
        return step('3D-4', {'EQ-3D-01': {'refill_kg': refill, 'capacity_kg': '8'}}, **extra)

    def _rows(self):
        return [(e.emission_factor.slug, e.emission_factor.standard, e.calculated_co2e_kg,
                 e.facility.name if e.facility_id else None)
                for e in EmissionEntry.objects.filter(inventory=self.report, emission_factor__slug__in=('r410a', 'r32'))]

    def _notes(self):
        from questionnaire.step_entries import uncalculated_notes
        answers = dict(ReportStep.objects.filter(report=self.report).values_list('step_id', 'answer'))
        return [n for n in uncalculated_notes(answers, 2025, self.company, self.report) if n['step_id'] == '3D-4']

    def test_each_standard_applies_its_own_gwp(self):
        for choice, standard, kg in (('std_ghg', 'ghg', '4511.0000'), ('std_ipcc', 'ipcc', '3847.0000'),
                                     ('std_defra', 'defra', '3848.0000')):
            EmissionEntry.objects.filter(inventory=self.report).delete()
            ReportStep.objects.filter(report=self.report).delete()
            self.choose(choice)
            r = self._post()
            self.assertEqual(r.status_code, 200, r.content)
            self.assertEqual(self._rows(), [('r410a', standard, Decimal(kg), 'Gebze')], choice)   # 2 kg x GWP
            self.assertEqual(self._notes(), [])

    def test_the_catalogue_inventory_is_unchanged(self):
        self.assertEqual(self._post().status_code, 200)
        self.assertEqual(self._rows(), [])
        self.assertIn('not calculated until the GWP values are unified', self._notes()[0]['en'])

    def test_a_site_that_is_not_a_facility_stays_unassigned(self):
        self.choose('std_ghg')
        self.assertEqual(self._post(site='somewhere else').status_code, 200)
        self.assertEqual(self._rows(), [('r410a', 'ghg', Decimal('4511.0000'), None)])

    def test_a_gas_without_a_factor_or_a_missing_refill_is_said_not_counted_as_zero(self):
        self.choose('std_ghg')
        self.assertEqual(self._post(gas='R1234yf').status_code, 200)
        self.assertEqual(self._rows(), [])
        notes = self._notes()
        self.assertEqual(len(notes), 1)
        self.assertIn('no emission factor for R1234yf', notes[0]['en'])
        self.assertIn('R1234yf gazı için emisyon faktörü yok', notes[0]['tr'])
        self.assertEqual(self._post(gas='R410A', refill='0').status_code, 200)
        self.assertEqual(self._rows(), [])
        self.assertIn('no annual refill amount is given', self._notes()[0]['en'])
        self.assertIn('dolum miktarı girilmediği', self._notes()[0]['tr'])

    def test_a_mix_inventory_needs_the_standard_of_the_question(self):
        self.choose('std_mix')
        r = self._post()
        self.assertEqual((r.status_code, r.data.get('code')), (400, 'factor_standard'))
        self.assertEqual(self._post(standard='ghg').status_code, 200)
        self.assertEqual(self._rows(), [('r410a', 'ghg', Decimal('4511.0000'), 'Gebze')])

    def test_changing_the_gas_of_the_equipment_recalculates(self):
        self.choose('std_ghg')
        self.assertEqual(self._post().status_code, 200)
        r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/', {'step': '3D-2', 'data': {'answer': {
            'EQ-3D-01': {'unit_count': '2', 'site': 'Gebze', 'gas_type': 'R32'}}}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self._rows(), [('r32', 'ghg', Decimal('1542.0000'), 'Gebze')])       # 2 kg x 771


class DefraRowsByItemTests(_InventoryCase):
    """Sources DEFRA publishes a row of their own for: cardboard and paper apart, the upstream of each fuel on
    its own row, and domestic flights."""

    def setUp(self):
        super().setUp()
        call_command('seed_defra_factors', verbosity=0)

    def _pick(self, slug, year=2024):
        with use_standard('defra'):
            return pick_factor(slug, 'global', year)

    def test_cardboard_and_paper_are_their_own_rows(self):
        # UK Government conversion factors 2024, Material use, primary production, per tonne / 1000:
        # board 1 193.97, paper 1 339.32 — the values of the client's 2024 report.
        self.assertEqual(self._pick('carton').factor_kg_co2e, Decimal('1.193966'))
        self.assertEqual(self._pick('paper-mixed').factor_kg_co2e, Decimal('1.339318'))
        self.assertEqual((self._pick('paper-mixed').name, self._pick('carton').name_tr), ('Paper', 'Karton'))

    def test_domestic_flights_are_selectable(self):
        self.assertTrue(self._pick('flight-domestic').is_active)
        self.assertEqual(self._pick('flight-domestic').factor_kg_co2e, Decimal('0.272570'))

    def test_upstream_fuel_goes_on_the_row_of_each_fuel(self):
        self.choose('std_defra')

        def step(step_id, answer):
            r = self.client.patch(f'/api/questionnaire/{self.report.id}/step/',
                                  {'step': step_id, 'data': {'answer': answer}}, format='json')
            self.assertEqual(r.status_code, 200, r.content)
        step('3A-0', 'yes')
        step('3A-5', {'diesel': '1.000 litre', 'fuel_oil': '500 litre', 'lpg': '200 litre'})
        step('K3C3-INFO', 'confirmed')
        rows = {e.emission_factor.slug: (e.quantity, e.calculated_co2e_kg) for e in EmissionEntry.objects.filter(
            inventory=self.report, emission_factor__slug__startswith='fuel-extraction')}
        expected = {}
        for slug, litres in (('fuel-extraction', 1000), ('fuel-extraction-fuel-oil', 500), ('fuel-extraction-lpg', 200)):
            factor = self._pick(slug, 2025)
            self.assertEqual(factor.standard, 'defra')
            expected[slug] = (Decimal(litres), (Decimal(litres) * factor.factor_kg_co2e).quantize(Decimal('0.0001')))
        self.assertEqual({k: (q, kg.quantize(Decimal('0.0001'))) for k, (q, kg) in rows.items()}, expected)
        self.assertEqual(self._pick('fuel-extraction', 2025).factor_kg_co2e, Decimal('0.611010'))        # diesel
        self.assertEqual(self._pick('fuel-extraction-fuel-oil', 2025).factor_kg_co2e, Decimal('0.695390'))
        self.assertEqual(self._pick('fuel-extraction-lpg', 2025).factor_kg_co2e, Decimal('0.185510'))

    def test_only_defra_and_the_catalogue_split_the_upstream_by_fuel(self):
        # The catalogue takes the official (DEFRA) row of each fuel since audit/stage10, finding 6.
        from questionnaire.step_entries import activities_for_report
        answers = {'3A-0': {'answer': 'yes'}, '3A-5': {'answer': {'diesel': '1.000 litre', 'fuel_oil': '500 litre'}},
                   'K3C3-INFO': {'answer': 'confirmed'}}
        for d1, slugs in (('std_defra', ['fuel-extraction', 'fuel-extraction-fuel-oil']), ('std_ipcc', ['fuel-extraction']),
                          (None, ['fuel-extraction-fuel-oil', 'fuel-extraction'])):
            a = {**answers, **({'D1': {'ef_database': d1}} if d1 else {})}
            got = [x['slug'] for x in activities_for_report(a, 2025, self.company)['K3C3-INFO']]
            self.assertEqual(got, slugs, d1)
