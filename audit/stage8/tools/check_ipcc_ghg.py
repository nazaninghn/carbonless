"""Independent recomputation of ipcc_ghg_factors.json.

Constants below were typed from the source documents (audit/stage4/evidence), not imported from the build
script: IPCC 2006 Vol.2 Table 1.2 (NCV), Table 2.3 (stationary), Tables 3.2.1/3.2.2/3.3.1 (mobile),
GHG Protocol GWP values v2.0 Aug 2024 (AR5, AR6). Densities are read from the build script (they are
checked against the DEFRA "Fuel properties" sheets by check_density.py).
Usage: python check_ipcc_ghg.py <repo root> <out csv>
"""
import csv, json, sys, importlib.util
from pathlib import Path
root = Path(sys.argv[1]); out = sys.argv[2]
data = root / 'carbonless_backend/emissions/data'
spec = importlib.util.spec_from_file_location('b', data / 'build_ipcc_ghg_factors.py'); b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)
NCV = {'natural_gas': 48.0, 'gas_diesel_oil': 43.0, 'motor_gasoline': 44.3, 'residual_fuel_oil': 40.4, 'lpg': 47.3, 'other_bituminous_coal': 25.8}
EF = {'stationary': {'natural_gas': (56100, 1, 0.1), 'gas_diesel_oil': (74100, 3, 0.6), 'motor_gasoline': (69300, 3, 0.6),
                     'residual_fuel_oil': (77400, 3, 0.6), 'lpg': (63100, 1, 0.1), 'other_bituminous_coal': (94600, 10, 1.5)},
      'road': {'gas_diesel_oil': (74100, 3.9, 3.9), 'motor_gasoline': (69300, 3.8, 5.7), 'natural_gas': (56100, 92, 3), 'lpg': (63100, 62, 0.2)},
      'off_road': {'gas_diesel_oil': (74100, 4.15, 28.6), 'motor_gasoline': (69300, 50, 2)}}
GWP = {'ipcc': {'ch4': 28, 'n2o': 265}, 'ghg': {'ch4': 27.0, 'n2o': 273}}
PURE = {'ipcc': {'HFC-32': 677, 'HFC-125': 3170, 'HFC-134a': 1300, 'HFC-143a': 4800, 'HFC-227ea': 3350, 'HCFC-22': 1760, 'SF6': 23500, 'CH4_fossil': 30, 'N2O': 265, 'CO2': 1},
        'ghg': {'HFC-32': 771, 'HFC-125': 3740, 'HFC-134a': 1530, 'HFC-143a': 5810, 'HFC-227ea': 3600, 'HCFC-22': 1960, 'SF6': 24300, 'CH4_fossil': 29.8, 'N2O': 273, 'CO2': 1}}
BLEND = {'R-410A': {'HFC-32': .5, 'HFC-125': .5}, 'R-404A': {'HFC-125': .44, 'HFC-143a': .52, 'HFC-134a': .04}, 'R-407C': {'HFC-32': .23, 'HFC-125': .25, 'HFC-134a': .52}}
rows = json.load(open(data / 'ipcc_ghg_factors.json', encoding='utf-8'))['factors']
res = []; bad = 0
for r in rows:
    s, slug, y = r['standard'], r['slug'], r['year']
    if slug in b.COMBUSTION:
        table, fuel, basis = b.COMBUSTION[slug][:3]
        co2, ch4, n2o = EF[table][fuel]
        if basis == 'gj': gj = 1
        elif basis == 'kg': gj = NCV[fuel] / 1000
        else:
            df, unit = b.VOLUME[basis]; dens = float(b.DENSITY[y][b.DENSITY_FUELS.index(df)])
            gj = NCV[fuel] * dens / 1000 / (1 if unit == 'm3' else 1000)
        exp = (co2 + ch4 * GWP[s]['ch4'] + n2o * GWP[s]['n2o']) * gj / 1000
    else:
        g = b.FUGITIVE[slug][0]
        exp = sum(sh * PURE[s][k] for k, sh in BLEND[g].items()) if g in BLEND else PURE[s][g]
    got = float(r['factor_kg_co2e']); ok = abs(got - exp) <= 1.5e-6
    bad += not ok
    res.append([s, slug, y, r['unit'], got, round(exp, 6), round(got - exp, 7), 'OK' if ok else 'MISMATCH'])
csv.writer(open(out, 'w', newline='', encoding='utf-8')).writerows([['standard', 'slug', 'year', 'unit', 'platform', 'recomputed', 'diff', 'status']] + res)
print(len(res), 'rows;', bad, 'mismatch')
for x in res:
    if x[-1] != 'OK': print(x)
