"""Fixes of the stage 10 review (audit/stage10): amounts that were counted more than once.

1. Several supplier declarations per kg (or per unit) in one purchase category each took the whole
   quantity of the category.
4. A Workspace amount stayed in the totals after its field was cleared or changed to something
   that has no factor.
"""
from emissions.models import EmissionEntry

from .models import ReportField
from .step_entries import owned_entries, uncalculated_notes
from django.test import TestCase

from . import tests as _questionnaire_tests
from .workspace_views import _write_workspace_entries


class _Case(TestCase):
    """The fixture and helpers of tests.StepEntriesTests, without inheriting its tests."""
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
