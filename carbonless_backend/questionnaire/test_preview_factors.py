"""The browser's preview factors (frontend src/lib/carboniq/emission-factors.js) against what a save calculates.

Stage 10, finding 10: the Workspace panels and the chat estimate showed amounts from a table that had kept the
catalogue values of an earlier stage (truck freight 0.823 kg per tonne-km where a save gives 0.102). The table
now holds what the backend calculates for one unit in a 2025 inventory of a company in Türkiye on the platform
catalogue; this test fails when one of those lines stops being true.
"""
import re
from decimal import Decimal
from pathlib import Path
from unittest import skipUnless

from django.core.management import call_command

from companies.models import Company
from emissions.factor_lookup import resolve_factor_and_amount

from .tests import TestCase

TABLE = (Path(__file__).resolve().parents[2] / 'nexus_insights-saas-neon_nextjs' / 'src' / 'lib' / 'carboniq'
         / 'emission-factors.js')

# preview type, preview unit key -> the activity and unit the Workspace sync resolves (workspace_views.py)
SAVED = [
    ('natural_gas', 'm3', 'natural_gas', 'm3'), ('natural_gas', 'm³', 'natural_gas', 'm3'),
    ('natural_gas', 'kwh', 'natural_gas', 'kwh'), ('natural_gas', 'gj', 'natural_gas', 'gj'),
    ('diesel', 'litre', 'diesel', 'litre'), ('diesel', 'liter', 'diesel', 'litre'), ('diesel', 'l', 'diesel', 'l'),
    ('diesel', 'kwh', 'diesel', 'kwh'),
    ('lpg', 'litre', 'lpg', 'litre'), ('lpg', 'liter', 'lpg', 'litre'),
    ('fuel_oil', 'litre', 'fuel_oil', 'litre'),
    ('coal', 'kg', 'coal', 'kg'), ('coal', 'tonne', 'coal', 'tonne'),
    ('electricity', 'kwh', 'electricity', 'kwh'), ('electricity', 'mwh', 'electricity', 'mwh'),
    ('flight_domestic', 'km', 'flight_domestic', 'km'), ('flight_domestic', 'pkm', 'flight_domestic', 'km'),
    ('flight_short_haul', 'km', 'flight_short_haul', 'km'), ('flight_short_haul', 'pkm', 'flight_short_haul', 'km'),
    ('flight_long_haul', 'km', 'flight_long_haul', 'km'), ('flight_long_haul', 'pkm', 'flight_long_haul', 'km'),
    ('rail_travel', 'km', 'train', 'km'), ('rail_travel', 'pkm', 'train', 'km'),
    ('car_rental', 'km', 'car_rental', 'km'), ('car_rental', 'vkm', 'car_rental', 'km'),
    ('road_hgv', 'tkm', 'truck_freight', 'tonne-km'), ('road_lgv', 'tkm', 'truck_freight', 'tonne-km'),
    ('sea_bulk', 'tkm', 'sea_freight', 'tonne-km'), ('rail_freight', 'tkm', 'rail_freight', 'tonne-km'),
    ('air_freight', 'tkm', 'air_freight', 'tonne-km'),
]


def preview_table():
    """{type: {unit key: Decimal}} read from the EMISSION_FACTORS literal of the frontend module."""
    text = TABLE.read_text(encoding='utf-8')
    body = text[text.index('export const EMISSION_FACTORS = {'):text.index('export const EF_SOURCE')]
    body = re.sub(r'//[^\n]*', '', body)
    table = {}
    for name, block in re.findall(r'^\s{2}(\w+):\s*\{(.*?)\}', body, flags=re.S | re.M):
        table[name] = {key.strip("'"): Decimal(value)
                       for key, value in re.findall(r"('[^']+'|\w+):\s*([0-9.]+)", block)}
    return table


@skipUnless(TABLE.exists(), 'the frontend is not in this checkout')
class PreviewFactorTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        for command in ('seed_factors', 'seed_defra_factors', 'seed_ipcc_ghg_factors'):
            call_command(command, verbosity=0, stdout=open(__import__('os').devnull, 'w'))
        cls.company = Company.objects.create(
            legal_entity_name='Preview Co', tax_number='1', country_of_headquarters='TR', countries_of_operation='TR',
            nace_code='', main_activity_description='x', number_of_employees='1-10', annual_turnover_range='x',
            number_of_facilities=1)

    def test_the_table_is_read(self):
        table = preview_table()
        self.assertEqual(table['electricity'], {'kwh': Decimal('0.469'), 'mwh': Decimal('469')})
        self.assertEqual(len(table), 17)

    def test_every_preview_factor_that_is_saved_equals_the_saved_amount_of_one_unit(self):
        table = preview_table()
        wrong = []
        for kind, key, activity, unit in SAVED:
            factor, _qty, kg, error = resolve_factor_and_amount(activity, 1, unit, self.company, year=2025)
            if error or factor is None:
                wrong.append(f'{kind}.{key}: the backend calculates nothing for {activity} in {unit}')
            elif Decimal(str(kg)).normalize() != table[kind][key].normalize():
                wrong.append(f'{kind}.{key}: preview {table[kind][key]}, saved {kg} ({factor.slug} {factor.year})')
        self.assertEqual(wrong, [])

    def test_the_retired_grid_factor_is_not_shown_as_the_value_in_use(self):
        src = TABLE.parents[2]
        for name in ('components/workspace/panels/ElectricityPanel.jsx', 'components/workspace/ChatWorkspace.jsx'):
            self.assertNotIn('0.4199', (src / name).read_text(encoding='utf-8'), name)
