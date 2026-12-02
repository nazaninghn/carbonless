"""Builds catalogue_official.json: which platform-catalogue rows take the official factor of the inventory year.

Run:  python emissions/data/build_catalogue_official.py      (writes the JSON next to this file)

Owner's decision, 2026-12-03 (audit/stage9): a catalogue source that an official source publishes is calculated
with the official factor of the inventory year, by the rule of the standards (the edition of the year, else the
latest earlier one). The catalogue rows themselves (seed_data.EMISSION_FACTORS) stay as they are; this file only
names, for each catalogue row "slug|country", the standard whose row replaces it at lookup
(factor_lookup.catalogue_official):

* "ghg"   — a row labelled IPCC that the IPCC / GHG Protocol data file holds: the IPCC 2006 defaults with the AR6
            GWPs, the basis the catalogue's own references state;
* "defra" — any other row whose source the DEFRA data file maps, unless that DEFRA mapping is withheld
            (withheld_factors.json: wrong for a site outside the UK), in which case the catalogue value stays.

A row in neither file is not listed and keeps its catalogue value. Grid electricity is never listed: it keeps the
national factor. Nothing is estimated here; the values are those of defra_factors.json and ipcc_ghg_factors.json.
"""
import importlib.util
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def build():
    spec = importlib.util.spec_from_file_location('seed_data', HERE.parent / 'seed_data.py')
    seed = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(seed)
    defra = {r['slug'] for r in json.load(open(HERE / 'defra_factors.json', encoding='utf-8'))['factors']}
    ghg = {r['slug'] for r in json.load(open(HERE / 'ipcc_ghg_factors.json', encoding='utf-8'))['factors']
           if r['standard'] == 'ghg'}
    withheld = set(json.load(open(HERE / 'withheld_factors.json', encoding='utf-8'))['defra'])
    out = {}
    for f in seed.EMISSION_FACTORS:
        slug, key = f['slug'], f"{f['slug']}|{f.get('country', 'global')}"
        if f.get('category') == 'electricity':
            continue
        if f['source'].startswith('ipcc') and slug in ghg:
            out[key] = 'ghg'
        elif slug in defra and slug not in withheld:
            out[key] = 'defra'
    return dict(sorted(out.items()))


if __name__ == '__main__':
    rows = build()
    target = HERE / 'catalogue_official.json'
    target.write_text(json.dumps({'about': __doc__.strip().splitlines()[0], 'rows': rows}, ensure_ascii=False, indent=1) + '\n',
                      encoding='utf-8')
    print(f'{len(rows)} catalogue rows -> {target.name}: '
          f"{sum(v == 'defra' for v in rows.values())} defra, {sum(v == 'ghg' for v in rows.values())} ghg")
