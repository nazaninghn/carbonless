"""Fixes of the stage 10 review (audit/stage10): amounts that were counted more than once.

1. Several supplier declarations per kg (or per unit) in one purchase category each took the whole
   quantity of the category.
4. A Workspace amount stayed in the totals after its field was cleared or changed to something
   that has no factor.
"""
from emissions.models import EmissionEntry

from .models import ReportField
from .step_entries import owned_entries, uncalculated_notes
from . import tests as _questionnaire_tests
from .workspace_views import _write_workspace_entries


class _Case(_questionnaire_tests.TestCase):
    """The fixture and helpers of tests.StepEntriesTests, without inheriting its tests. The base is the
    project's TestCase, which empties the cache before every test: the step endpoint's rate limit
    (60 saves a minute per user) is counted there, and a plain django TestCase leaked these tests'
    saves into the tests that follow on a fast run."""
    setUp = _questionnaire_tests.StepEntriesTests.setUp
    _factor = _questionnaire_tests.StepEntriesTests._factor
    _step = _questionnaire_tests.StepEntriesTests._step
    _entries = _questionnaire_tests.StepEntriesTests._entries
    _by_step = _questionnaire_tests.InventoryCalculationTests._by_step


def _declaration(supplier, value, unit='kgCO2e_kg', category='SC-01', year='2025'):
    return {'category': category, 'supplier': supplier, 'value': value, 'unit': unit, 'year': year}


class SharedQuantityDeclarationTests(_Case):
    def setUp(self):
        super().setUp()
        self._factor('plastic', 'kg', 3.1, country='turkey')
        self._step('K3C1-3a', {'SC-01': '10000 kg'})
        self._step('K3C1-3m', {'SC-01': 'plastic'})

    def _notes(self):
        answers = {s.step_id: s.answer for s in self.report.steps.all()}
        return [n for n in uncalculated_notes(answers, 2025, self.company) if n['step_id'] == 'K3C1-4a']

    def test_one_declaration_per_kg_takes_the_quantity(self):
        self._step('K3C1-4a', {'items': [_declaration('A', '2')]})
        got = self._by_step()
        self.assertEqual(got['K3C1-4a'], [('calculated-scope3-purchased_goods', 20000.0, 20000.0)])
        self.assertNotIn('K3C1-3a', got)
        self.assertEqual(self._notes(), [])

    def test_two_declarations_per_kg_do_not_each_take_the_whole_quantity(self):
        # 10,000 kg with 2.0 and 3.0 kg CO2e/kg was 20,000 + 30,000 = 50,000 kg CO2e.
        self._step('K3C1-4a', {'items': [_declaration('A', '2'), _declaration('B', '3')]})
        got = self._by_step()
        self.assertNotIn('K3C1-4a', got)
        # The quantity is not lost: it is calculated as it is without a declaration.
        self.assertEqual(got['K3C1-3a'], [('plastic', 10000.0, 31000.0)])
        notes = self._notes()
        self.assertEqual(len(notes), 2)
        for note in notes:
            self.assertEqual(note['kind'], 'not_calculated')
            self.assertIn('more than one declaration', note['en'])
            self.assertIn('birden fazla beyan', note['tr'])

    def test_totals_are_each_counted_and_a_per_kg_declaration_beside_them_is_not(self):
        self._step('K3C1-4a', {'items': [_declaration('A', '4', unit='tCO2e_total'),
                                          _declaration('B', '5', unit='tCO2e_total'),
                                          _declaration('C', '3')]})
        got = self._by_step()
        self.assertEqual(sorted(got['K3C1-4a']), [('calculated-scope3-purchased_goods', 4000.0, 4000.0),
                                                  ('calculated-scope3-purchased_goods', 5000.0, 5000.0)])
        self.assertNotIn('K3C1-3a', got)          # the totals stand for the category
        self.assertEqual([n['en'].split(':')[0] for n in self._notes()], ['C'])

    def test_declarations_of_different_categories_do_not_touch_each_other(self):
        self._step('K3C1-3a', {'SC-01': '10000 kg', 'SC-02': '500 kg'})
        self._step('K3C1-4a', {'items': [_declaration('A', '2'), _declaration('B', '3', category='SC-02')]})
        self.assertEqual(sorted(self._by_step()['K3C1-4a']),
                         [('calculated-scope3-purchased_goods', 1500.0, 1500.0),
                          ('calculated-scope3-purchased_goods', 20000.0, 20000.0)])
        self.assertEqual(self._notes(), [])


class WorkspaceStaleRowTests(_Case):
    def setUp(self):
        super().setUp()
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2')

    def _set(self, **fields):
        for field_id, value in fields.items():
            field_id = field_id.replace('__', '.')
            if value is None:
                ReportField.objects.filter(report=self.report, field_id=field_id).delete()
            else:
                ReportField.objects.update_or_create(report=self.report, field_id=field_id, defaults={'value': value})
        _write_workspace_entries(self.report, self.user)

    def _rows(self):
        return sorted((e.description.split(' (report')[0], float(e.quantity), float(e.calculated_co2e_kg))
                      for e in owned_entries(self.report).filter(description__startswith='Workspace '))

    def test_a_cleared_field_leaves_no_amount_behind(self):
        self._set(rf__4a__consumption_kwh=1000)
        self.assertEqual(self._rows(), [('Workspace 4A', 1000.0, 400.0)])
        self._set(rf__4a__consumption_kwh=None)
        self.assertEqual(self._rows(), [])

    def test_an_amount_changed_to_something_without_a_factor_leaves_no_amount_behind(self):
        self._set(rf__4a__consumption_kwh=1000)
        self._set(rf__3a__fuel_type='electricity', rf__3a__consumption=500, rf__3a__unit='kwh')
        self.assertEqual(self._rows(), [('Workspace 3A', 500.0, 200.0), ('Workspace 4A', 1000.0, 400.0)])
        self._set(rf__3a__unit='parsec')                       # no factor in that unit: not calculated
        self.assertEqual(self._rows(), [('Workspace 4A', 1000.0, 400.0)])

    def test_a_changed_amount_is_updated_in_place_and_other_rows_stay(self):
        self._set(rf__4a__consumption_kwh=1000)
        pk = owned_entries(self.report).get(description__startswith='Workspace 4A').pk
        questionnaire = EmissionEntry.objects.create(
            user=self.user, company=self.company, inventory=self.report, year=2025, month=1, quantity=1,
            emission_factor=self._factor('turkey-grid', 'kwh', 0.4, scope='scope2'), calculated_co2e_kg=1,
            description='Questionnaire step 4A-1', status='approved')
        self._set(rf__4a__consumption_kwh=2000)
        self.assertEqual(self._rows(), [('Workspace 4A', 2000.0, 800.0)])
        self.assertEqual(owned_entries(self.report).get(description__startswith='Workspace 4A').pk, pk)
        self.assertTrue(EmissionEntry.objects.filter(pk=questionnaire.pk).exists())   # only Workspace rows are swept


class UpstreamEnergyTests(_Case):
    """Findings 6 and 7: the upstream of each fuel on its own row; no T&D losses on top of the Turkish
    consumption-point grid factor."""

    def setUp(self):
        super().setUp()                              # Turkish company, inventory 2025, on the platform catalogue
        from emissions.models import EmissionFactor
        self._factor('fuel-extraction', 'liters', 0.6)
        self._factor('upstream-electricity', 'kwh', 0.025)
        self._factor('transmission-losses', 'kwh', 0.02)
        self._factor('turkey-grid', 'kwh', 0.4, scope='scope2')
        for slug, value in (('diesel', 2.68), ('lpg', 1.5), ('fuel-oil', 3.18)):
            self._factor(slug, 'liters', value, scope='scope1', country='turkey')
        for slug, value in (('fuel-extraction-lpg', '0.18551'), ('fuel-extraction-fuel-oil', '0.69539')):
            EmissionFactor.objects.create(
                slug=slug, country='global', year=2024, standard='defra', name=slug, scope='scope3',
                category='fuel_energy', unit='liters', factor_kg_co2e=value, source='defra',
                is_active=True, is_default=False)

    def _k3c3(self):
        return sorted((e.emission_factor.slug, round(float(e.quantity), 3), round(float(e.calculated_co2e_kg), 3))
                      for e in self._entries() if e.description.startswith('Questionnaire step K3C3-INFO'))

    def _method_notes(self, step):
        answers = dict(self.report.steps.values_list('step_id', 'answer'))
        return [n for n in uncalculated_notes(answers, 2025, self.company)
                if n['step_id'] == step and n['kind'] == 'method']

    def test_each_fuel_goes_on_the_upstream_row_of_that_fuel(self):
        # 10,000 L of LPG was 10,000 x 0.6 (the diesel row) = 6,000 kg; DEFRA's LPG row gives 1,855.1 kg.
        self._step('3A-5', {'diesel': '500 litre', 'lpg': '10000 litre', 'fuel_oil': '100 litre'})
        self._step('K3C3-INFO', 'confirmed')
        self.assertEqual(self._k3c3(), [('fuel-extraction', 500.0, 300.0),
                                        ('fuel-extraction-fuel-oil', 100.0, 69.539),
                                        ('fuel-extraction-lpg', 10000.0, 1855.1)])

    def test_a_fuel_without_an_official_row_for_the_year_stays_on_the_catalogue_source(self):
        from emissions.models import EmissionFactor
        # First published after 2025, in two editions (a source with one row is not dated by edition).
        row = EmissionFactor.objects.get(slug='fuel-extraction-lpg')
        EmissionFactor.objects.filter(pk=row.pk).update(year=2026)
        row.pk, row.year = None, 2027
        row.save()
        self._step('3A-5', {'diesel': '500 litre', 'lpg': '1000 litre'})
        self._step('K3C3-INFO', 'confirmed')
        self.assertEqual(self._k3c3(), [('fuel-extraction', 1500.0, 900.0)])

    def test_no_losses_are_added_on_turkish_grid_electricity(self):
        # 50,000 kWh was given 1,000 kg of T&D losses on top of a factor that already holds them.
        self._step('4A-1', '50000 kWh')
        self._step('K3C3-INFO', 'confirmed')
        self.assertEqual(self._k3c3(), [('upstream-electricity', 50000.0, 1250.0)])
        notes = self._method_notes('K3C3-INFO')
        self.assertEqual(len(notes), 1)
        self.assertIn('already includes those losses', notes[0]['en'])
        self.assertIn('zaten içerir', notes[0]['tr'])
        self.assertIn('50,000', notes[0]['en'])

    def test_lpg_or_natural_gas_vehicle_says_it_is_calculated_as_lpg(self):
        self._step('3B-5', {'EQ-3B-01': 'lpg_cng'})
        notes = self._method_notes('3B-7')
        self.assertEqual(len(notes), 1)
        self.assertIn('LPG factor', notes[0]['en'])
        self.assertIn('LPG faktörüyle', notes[0]['tr'])


class GasColumnTests(_Case):
    """Finding 12: a fugitive row without a per-gas split is placed by the gas it names."""

    def test_methane_nitrous_oxide_and_carbon_dioxide_have_their_own_columns(self):
        from .iso_report_pdf import gas_column_for
        row = lambda name: {'category': 'fugitive_emissions', 'name': name}
        self.assertEqual(gas_column_for(row('Methane (CH4)')), 'CH₄')
        self.assertEqual(gas_column_for(row('Metan (CH4)')), 'CH₄')
        self.assertEqual(gas_column_for(row('Nitrous Oxide (N2O)')), 'N₂O')
        self.assertEqual(gas_column_for(row('Azot Oksit (N2O)')), 'N₂O')
        self.assertEqual(gas_column_for(row('CO2 fire suppression')), 'CO₂')
        self.assertEqual(gas_column_for(row('CO2 yangın söndürme')), 'CO₂')
        # unchanged
        self.assertEqual(gas_column_for(row('R-410A')), 'HFC')
        self.assertEqual(gas_column_for(row('R-134a (HFC-134a)')), 'HFC')
        self.assertEqual(gas_column_for(row('SF6 (Sulphur hexafluoride)')), 'SF₆')
        self.assertEqual(gas_column_for({'category': 'electricity', 'name': 'Methane (CH4)'}), 'CO₂')


class UncertaintyCountsWhatTheTotalCountsTests(_Case):
    """Finding 11: the uncertainty is of the inventory total, so it counts what the total counts."""

    def setUp(self):
        super().setUp()
        self.grid = self._factor('turkey-grid', 'kwh', 1, scope='scope2')     # 1 kg per kWh: the amount is the quantity

    def _entry(self, description, kg, status='approved', factor=None, **extra):
        return EmissionEntry.objects.create(
            user=self.user, company=self.company, inventory=self.report, year=self.report.reporting_year, month=1,
            quantity=kg, emission_factor=factor or self.grid, calculated_co2e_kg=kg, description=description,
            status=status, **extra)

    def _uncertainty(self):
        from .uncertainty import inventory_uncertainty
        return inventory_uncertainty(self.report)

    def test_only_approved_entries_are_counted(self):
        approved = self._entry('Questionnaire step 4A-1', 400)
        self._entry('Questionnaire step 4A-1', 900, status='submitted', replaces_entry=approved)   # a change that waits
        self._entry('Questionnaire step 3A-5', 700, status='submitted')
        self._entry('Questionnaire step 3A-5', 50, status='draft')
        u = self._uncertainty()
        self.assertEqual([(r['step_id'], r['co2e_kg']) for r in u['rows']], [('4A-1', 400.0)])
        self.assertEqual(u['total_kg'], 400.0)

    def test_an_entry_outside_the_questionnaire_is_counted_as_an_estimate(self):
        from emissions.inventory import approved_year_total_kg
        self._entry('Questionnaire step 4A-1', 400)
        self._entry(f'Workspace 4A (report {self.report.id})', 100)
        self._entry('typed in the entry form', 60)
        u = self._uncertainty()
        self.assertEqual(u['total_kg'], 560.0)
        self.assertEqual(u['total_kg'], approved_year_total_kg(self.company, self.report.reporting_year, self.report))
        outside = [r for r in u['rows'] if not r['step_id']]
        self.assertEqual(len(outside), 2)
        for row in outside:
            self.assertEqual((row['source'], row['source_state'], row['activity_percent']), ('estimate', 'outside', 20.0))
            self.assertEqual(row['label_en'], 'Entry outside the questionnaire')
            self.assertEqual(row['label_tr'], 'Anket dışı kayıt')
            self.assertEqual(row['factor_base_percent'], 15.0)                  # the fixture's factor: Turkish official source
            self.assertEqual(row['row_percent'], 25.0)                          # sqrt(20² + 15²)
        self.assertEqual((u['outside_rows'], u['outside_share']), (2, 28.57))   # 160 of 560
        self.assertTrue(u['covers_inventory_total'])
        # An outside row is no question: it is not a share of one and nothing is asked about it.
        self.assertEqual(set(u['step_share_percent']), {'4A-1'})
        self.assertEqual(u['unspecified_steps'], ['4A-1'])

    def test_an_approved_custom_request_is_counted_with_the_base_of_an_own_factor(self):
        from emissions.models import CustomEmissionRequest
        self._entry('Questionnaire step 4A-1', 400)
        CustomEmissionRequest.objects.create(
            user=self.user, company=self.company, inventory=self.report, scope='scope3', category_name='c',
            source_name='Courier', description='d', unit='tonne-km', quantity=10, year=self.report.reporting_year,
            month=1, status='approved', approved_factor_kg_co2e=5, calculated_co2e_kg=50)
        CustomEmissionRequest.objects.create(
            user=self.user, company=self.company, inventory=self.report, scope='scope3', category_name='c',
            source_name='Waiting', description='d', unit='kg', quantity=10, year=self.report.reporting_year,
            month=1, status='pending', calculated_co2e_kg=999)
        u = self._uncertainty()
        self.assertEqual(u['total_kg'], 450.0)
        row = next(r for r in u['rows'] if r['factor'] == 'Courier')
        self.assertEqual((row['label_en'], row['source_state']), ('Approved custom request', 'outside'))
        self.assertEqual((row['factor_base_percent'], row['factor_addon_percent']), (30.0, 15.0))
        self.assertEqual(row['row_percent'], 39.05)                             # sqrt(20² + 30² + 15²)

    def test_an_outside_row_raises_nothing_for_the_advisor(self):
        from .models import AdvisorApproval
        from .uncertainty import sync_data_quality_approvals
        from emissions.models import EmissionFactor
        wide = EmissionFactor.objects.create(
            slug='wide', country='global', year=2025, name='wide', scope='scope3', category='business_travel',
            unit='km', factor_kg_co2e=1, source='generic', uncertainty_percent=80)
        self._entry('typed in the entry form', 100, factor=wide)
        u = self._uncertainty()
        self.assertEqual([r['flagged'] for r in u['rows']], [True])              # sqrt(20² + 80²) is above 60 %
        sync_data_quality_approvals(self.report)
        self.assertFalse(AdvisorApproval.objects.filter(report=self.report).exists())


class Finding5Tests(_Case):
    """Finding 5: catalogue rows whose unit did not fit what they were used for (owner's decisions 2026-12-08)."""

    def _notes(self, step):
        answers = dict(self.report.steps.values_list('step_id', 'answer'))
        return [n for n in uncalculated_notes(answers, 2025, self.company) if n['step_id'] == step]

    def test_waste_per_employee_is_a_waste_mass_with_the_landfill_factor(self):
        # 10 people x 115 kg of waste = 1,150 kg, with the landfill factor (0.52): 598 kg, not 10 x 115 = 1,150 kg CO2e.
        self._factor('landfill', 'kg', 0.52, country='turkey')
        self._step('K3C7-1', {'fulltime_count': '6', 'hybrid_count': '3', 'remote_count': '1'})
        self._step('K3C5-1', 'S3')
        self.assertEqual(self._by_step()['K3C5-1'], [('landfill', 1150.0, 598.0)])
        notes = self._notes('K3C5-1')
        self.assertEqual([n['kind'] for n in notes], ['method'])
        self.assertIn('10 employees × 115 kg of waste', notes[0]['en'])
        self.assertIn('10 çalışan', notes[0]['tr'])

    def test_a_leased_building_given_only_by_its_area_is_not_calculated(self):
        self._step('K3C8-0', 'yes')
        self._step('K3C8-1', {'items': [
            {'asset_type': 'KV-01', 'area_m2': '250', 'owner_declaration': False, 'in_scope12': 'not_included'},
            {'asset_type': 'KV-03', 'area_m2': '900', 'owner_declaration': False, 'in_scope12': 'not_included'}]})
        self.assertNotIn('K3C8-1', self._by_step())
        notes = [n for n in self._notes('K3C8-1') if n['kind'] == 'not_calculated']
        self.assertEqual(len(notes), 2)
        self.assertIn('Leased office building (250 m²): not calculated — no published factor per m²', notes[0]['en'])
        self.assertIn('hesaplanmadı', notes[0]['tr'])

    def test_a_building_leased_out_given_only_by_its_area_is_not_calculated(self):
        self._step('K3C13-0', 'yes')
        self._step('K3C13-1', {'items': [{'asset_description': 'Depo', 'tenant_data_available': False, 'area_m2': '300'}]})
        self.assertNotIn('K3C13-1', self._by_step())
        notes = self._notes('K3C13-1')
        self.assertEqual(len(notes), 1)
        self.assertIn('Depo (300 m²): not calculated', notes[0]['en'])

    def test_the_five_rows_are_no_longer_offered(self):
        from django.core.management import call_command
        from emissions.models import EmissionFactor
        call_command('seed_factors', verbosity=0)
        retired = ['waste-per-employee-default', 'office-space', 'warehouse', 'leased-building-downstream',
                   'hotel-standard', 'hotel-luxury-5star', 'hotel-global-avg', 'hotel-luxury']
        self.assertFalse(EmissionFactor.objects.filter(slug__in=retired, is_active=True).exists())
        self.assertEqual(EmissionFactor.objects.filter(slug__in=retired).count(), 8)   # kept: entries may point at them
        listed = {r['slug'] for r in self.client.get('/api/emissions/factors/?entry_year=2025').json()}
        self.assertFalse(listed & set(retired))
        self.assertTrue({'hotel-turkey', 'hotel-uk'} <= listed)          # the DEFRA hotel rows stay
