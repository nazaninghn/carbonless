# Stage 8: factor values checked against their sources, year by year (2026-12-02)

Task from the owner: check that the emission factors are right for every year, against the data in the
project folder and the five sources the client named (gov.uk conversion factors collection, the ETKB grid
form, TUR_NID_2024, the GHG Protocol GWP document, the IPCC EFDB).

The check itself changed nothing. Findings 1, 2 and 3 were then corrected on the owner's approval, the same
day; see "Changes made" below.

## Result

Every stored value of the three standards equals its source. What is wrong is what is **missing**: one grid
form, and 27 sources whose DEFRA row exists in some editions under a slightly different name and was not
loaded, so those years are calculated with another year's value.

| What | Rows / values | Checked against | Result |
|---|---|---|---|
| DEFRA rows, all 13 editions 2014–2026 | 1,729 (1,820 after the correction) | the gov.uk flat file of each edition | all equal |
| IPCC + GHG Protocol rows, all years | 360 | recomputed from the constants below | 360 equal |
| Fuel densities, 2014–2019, 2021–2024, 2026 | 66 | "Fuel properties" sheet of each edition | all equal |
| Fuel densities, 2020 and 2025 | 12 | derived from the flat files (per litre ÷ per tonne) | consistent, indirect |
| GWPs of the IPCC (AR5) and GHG Protocol (AR6) standards | 20 | GHG Protocol GWP document v2.0, Aug 2024 | all equal |
| IPCC 2006 defaults: NCV (Table 1.2), stationary (Table 2.3) | 24 | the two chapter PDFs in `audit/stage4/evidence` | all equal |
| IPCC 2006 defaults: road and off-road (Tables 3.2.1, 3.2.2, 3.3.1) | 18 | Vol. 2 Ch. 3, read from the IPCC site | all equal |
| Turkish grid electricity, 2020 / 2022 / 2023 | 6 | the three ETKB forms in `audit/stage4/evidence` | all equal |
| Turkish grid electricity, 2021 | 2 | the ministry's page, read today | **finding 1** |
| Sources with no DEFRA row in some year | 49 sources | each edition's flat file | **findings 2 and 3** |
| Platform catalogue (`seed_data.py`, 240 rows) | — | — | not in this check (audited in stages 4–5) |

How the checks were made:

* Evidence in `audit/stage4/evidence` was verified against its `SHA256SUMS.txt` (13 of 13 match). The GWP and
  ETKB values were read from those local copies.
* The flat file and the full set of 2014–2019, 2021, 2022 and 2026 were downloaded from the gov.uk collection
  on 2026-12-02 into `audit/stage8/evidence` (hashes in its `SHA256SUMS.txt`). Old `.xls` workbooks that the
  Python reader refuses were saved as `.xlsx` with Excel, macros disabled, into `evidence/conv`. The 2026
  flat file is the revised one of July 2026; the platform's 2026 rows equal it.
* For a DEFRA row "equal" means: the row named in `defra_row` exists in that edition's flat file, names one
  value, that value is the stored `defra_value`, the scaling to the platform unit is right (tonnes → kg,
  kWh net → GJ), and the CO₂ / CH₄ / N₂O split equals the edition's. The checker shares no code with
  `build_defra_factors.py`.
* The IPCC / GHG Protocol recomputation uses constants typed from the source tables. It takes the
  slug → fuel / table / density-row assignment from the build script, so it confirms the constants and the
  arithmetic, not that assignment.
* The year rule (the edition of the inventory year, else the latest earlier one, else the earliest) is
  `factor_lookup._by_year`; it is covered by `test_standard_uses_the_edition_of_the_year`,
  `test_defra_inventory_uses_the_edition_of_its_year`,
  `test_a_2022_inventory_uses_the_2022_form_and_a_2025_inventory_the_2023_edition` and
  `test_each_inventory_year_gets_the_ministrys_form_of_that_year_or_the_latest_earlier_one`.
* Tests run: `questionnaire.test_factor_standards`, `emissions.test_factor_provenance`,
  `emissions.test_label_only_release` — 88 tests pass, 10 expected failures. The 10 are the known open
  decisions of the frozen catalogue (DR-01, 02, 03, 04, 11, 12, 13, 14 in `audit/stage5`), not new.

## Findings

### 1. The ministry publishes a 2021 grid form; the platform has none

The ministry's page (`enerji.gov.tr/evced-cevre-ve-iklim-elektrik-uretim-tuketim-emisyon-faktorleri`,
updated 31.12.2025) lists four periods: 2020, 2021, 2022, 2023. The 2021 form (ETKB-EVÇED-FRM-042,
calculation published 18.03.2024) gives:

| Consumption point | 2021 form | Platform for a 2021 inventory (2020 form) | Difference |
|---|---|---|---|
| Transmission | 0.445 t CO₂e/MWh | 0.427 | −4.0 % |
| Distribution | 0.479 t CO₂e/MWh | 0.462 | −3.5 % |

`CLAUDE.md` and `audit/stage7` state that no 2021 form exists (checked 2026-11-22). It does. No 2024-period
form is listed.

### 2. DEFRA rows that exist in an edition under another name and were not loaded (27 sources)

The build script takes a row only when its names match exactly. When an edition words a level, a column or a
unit differently, the source gets no row for that year and the inventory is calculated with another year's
value (the latest earlier edition, else the earliest).

| Sources | Years missed | How the edition names it | Value used instead |
|---|---|---|---|
| `incineration`, `product-incineration` | 2025 | column "Incineration with energy recovery": 4.68568 kg/t | 2024: 6.41061 (+37 %) |
| `electrical-large` | 2014–2020 | "WEEE - large": 537.24 kg/t | 2021: 3,267 (six times) |
| `electrical-small` | 2014–2020 | "WEEE - small": 1,760.5 kg/t | 2021: 5,647.9 (three times) |
| `electrical-fridges` | 2014–2020 | "WEEE - fridges and freezers": 3,814.4 kg/t | 2021: 4,363.3 (+14 %) |
| `metal-recycled` | 2014–2017 | column "Closed loop source" (no hyphen): 865 kg/t in 2014 | 2018: 1,781.8 (twice) |
| `sf6` | 2014, 2015 | "Kyoto protocol - standard / Sulphur hexafluoride": 23,900 | 2016: 22,800 (−4.6 %) |
| the 11 energy-basis fuel rows (`natural-gas`, `natural-gas-kwh`, `gas-diesel-oil-energy`, `diesel-kwh`, `motor-gasoline`, `on-road-diesel`, `on-road-gasoline`, `on-road-lpg`, `on-road-natural-gas`, `off-road-ipcc`, `product-gas-use`) | 2014, 2015 | unit "kWh" with column "Energy - Net CV" / "Energy - Gross CV" | 2016, within about 1 % (natural gas 0.20553 against 0.20444 kg/kWh net) |
| `wt-01-recycling`, `wt-03-recycling`, `wt-04-recycling`, `product-recycling`, `recyclable`, `wt-07-licensed` | 2014–2017 | column "Closed loop" / "Open loop" (no hyphen): 21 kg/t | 2018: 21.38 (+2 %) |
| `fuel-extraction-lpg` | 2014–2021 | Level 2 "WTT- gaseous fuels": 0.1889 kg/L in 2014 | 2022: 0.18383 (−3 %) |
| `flight-domestic` | 2014 | Level 3 "Domestic": 0.29316 | 2015: 0.29795 (+2 %) |
| `biodiesel` (withheld) | 2014–2020 | "Biodiesel" | not calculated (withheld) |

### 3. Sources DEFRA does not publish in some years, calculated with another year's value (24 sources)

| Sources | Years without a row | Value used |
|---|---|---|
| `product-recycling`, `recyclable` (commercial and industrial waste, closed-loop) | 2022–2025 | 2021: 21.29 kg/t; the 2026 row is 4.65 |
| `product-landfill`, `wt-10-landfill` (household residual waste) | 2014–2019 | 2020 |
| `propane` | 2014–2020 | 2021 |
| `electrical-it` | 2014–2020 (only "WEEE - mixed" exists) | 2021 |
| `r432a` | 2014–2021 | 2022 |
| `hotel-turkey`, `hotel-uk` | 2014–2016 | 2017 |
| 13 non-UK international flight and air-freight rows | 2014 (only domestic, short-haul, long-haul) | 2015 |
| `fuel-oil`, `fuel-extraction-fuel-oil` (per litre) | 2014, 2015 | 2016 |

`CLAUDE.md` says a source the standard does not publish is "not calculated", and that the edition is "the
inventory year's, else the latest earlier one". Here the value came from a **later** year. Corrected: see
"Year rule" under "Changes made". Every source and year is in `defra_year_gaps.csv`.

## Changes made (2026-12-02, approved by the owner)

Branch `fix/factor-year-gaps`. No existing factor row changed value; rows were added.

**Grid, 2021.** `seed_data.TURKEY_GRID_2021` (0.445 transmission, 0.479 distribution) added to
`EDITION_FACTORS`, as the 2020 and 2022 forms were. A 2021 inventory now uses the 2021 form; 2020 and earlier
keep the 2020 form. The values were read from the ministry's PDF through the web on 2026-12-02; the PDF is
not yet in an evidence folder with a hash, unlike the other three forms.

**DEFRA, renamed rows.** `build_defra_factors.py` gained `ALSO`: the wording other editions use for the same
row, tried only when the `MAP` entry finds nothing in an edition. The data file was rebuilt from the 13 flat
files: the 1,729 existing records are identical, 91 records were added (1,820), exactly the source-years
classified "published under another name" in `defra_year_gaps.csv`, and all 1,820 pass `check_defra.py`.
Before the change the unmodified script was run on the same files and reproduced the committed file exactly.

The wordings treated as the same row — each is a judgment that the item is the same:

| Sources | Editions | Wording accepted |
|---|---|---|
| the 9 net-CV fuel rows; `natural-gas-kwh`, `diesel-kwh` | 2014, 2015 | unit "kWh" with column "Energy - Net CV" / "Energy - Gross CV" |
| `electrical-large`, `electrical-small`, `electrical-fridges` | 2014–2020 | "WEEE - large", "WEEE - small", "WEEE - fridges and freezers" |
| `recyclable`, `product-recycling`, `wt-01-`, `wt-03-`, `wt-04-recycling` | 2014–2017 | column "Closed loop" |
| `metal-recycled`; `wt-07-licensed` | 2014–2017 | column "Closed loop source"; "Open loop" |
| `incineration`, `product-incineration` | 2025 | column "Incineration with energy recovery" |
| `fuel-extraction-lpg` | 2014–2021 | Level 2 "WTT- gaseous fuels" |
| `sf6` | 2014, 2015 | "Kyoto protocol - standard" / "Sulphur hexafluoride" |
| `flight-domestic` | 2014 | Level 3 "Domestic" |
| `biodiesel` (stays withheld) | 2014–2020 | "Biodiesel" |

`biodiesel` and `diesel-kwh` are withheld sources: their new rows are loaded inactive like the others.

**Year rule (finding 3).** The owner decided: the factor of the inventory year, or of an earlier year, never
of a later one. `factor_lookup.pick_factor` no longer gives a standard's earliest row to an inventory of an
earlier year: such a source is "not calculated" with the existing note "the chosen standard publishes no
factor for this source". A source the standard holds in a single row (the IPCC 2006 defaults per GJ and per
kg, the GWPs) is not dated and still applies to every year. Effect:

* DEFRA: propane before 2021, IT equipment before 2021, R432A before 2022, hotel nights before 2017,
  household waste to landfill before 2020, the non-UK flight and air-freight rows in 2014, fuel oil per litre
  before 2016 are not calculated in those years. Any DEFRA source in an inventory before 2014 is not
  calculated.
* IPCC and GHG Protocol: fuel per litre or per m³ in an inventory before 2014 is not calculated (no density
  of that year is loaded); per GJ, per kg and the fugitive gases are unaffected.
* Unchanged: a year after a source's last edition keeps the latest earlier one (commercial and industrial
  waste, closed-loop, 2022–2025 uses 2021). The platform catalogue and the national grid forms are unchanged
  (an inventory before 2020 still uses the 2020 grid form).

The wording of the note does not say "for this year"; it reads as if the standard never publishes the source.

**Client documents.** The owner decided that the platform follows the official sources where the client's
calculation documents differ; nothing was changed for those ten differences.

**Not checked:** whether inventories already calculated for 2021, or on the DEFRA standard for an affected
source and year, change when they are next recalculated. They will take the corrected rows; no stored entry
was touched by this change.

Also updated: the test that pins the grid year rule (`test_factor_provenance`), the grid help text of the
facility settings (both languages), `CLAUDE.md`.

## Client documents

Read: the 2024 inventory report (Tables 8–20) and three sheets of the 2023 calculation workbook
(`1.1 SBT. YANMA`, `1.2 HAR. YANMA`, `2 İTHAL ENERJİ`) plus the T&D block of `Ktg6 DİĞER`. Not opened: the
second 2023 workbook, the uncertainty workbook, the other sheets.

Confirmed equal to the platform's DEFRA 2024 rows: paper 1,339.32, cardboard 1,193.97, average plastics
3,164.78, household waste to landfill 497.045, water supply 0.153, water treatment 0.186, hotel night in
Türkiye 32. The fuel method (IPCC factor × IPCC NCV × DEFRA density of the year) is the platform's; the
2023 workbook gives natural gas 2.14288 kg/m³ and LPG 1.58652 kg/L against the platform's 2.142848 and
1.586495 (the gap is the CH₄ GWP, difference 3 of the stage-7 list).

The eight differences listed in `audit/stage7/CLIENT_DOCUMENTS_2026-11-22.md` are still open. Two more were
seen in the 2023 workbook and are not on that list:

* **Diesel density, 2023.** The workbook uses 832.836 kg/m³, the 2023 "Diesel (average biofuel blend)" row;
  the platform uses 829.876, "Diesel (100% mineral diesel)", as the 2024 report does. Effect 0.36 %.
* **Electricity, 2023.** The workbook uses 0.4199 kg CO₂e/kWh (0.4183 + 0.0001 + 0.0015, cited to the IEA),
  the catalogue's `turkey-grid` value. A 2023 inventory on a factor standard uses the ministry's 2023 form
  (0.436 transmission, 0.469 distribution).

## Smaller points

* **Row labels.** `defra_row` of `truck-freight` and `truck-delivery` reads "All HGVs"; the 2026 edition
  names the row "Average non-refrigerated HGVs". The value is right, the label is the older wording. The
  same holds for the Level 2 heading "HGV (all diesel)" (72 rows) and for refrigerant rows of editions that
  have no Kyoto / non-Kyoto column text (94 rows).
* **2014 and 2015 densities** are those of the single "Diesel" and "Petrol" rows; those editions do not
  split mineral fuel from the biofuel blend.
* **Densities of 2020 and 2025** were not read from a "Fuel properties" sheet (those two full sets are not in
  the project); they agree with the flat files to 0.02 % or better.
* **Documents out of step with the code.** `audit/stage7/README.md` says 15 rows are withheld;
  `withheld_factors.json` holds 13. `RE_REVIEW_2026-11-22_new_sources_govern.md` says the ETKB 2022 grid
  rows were not added; they are in `seed_data.EDITION_FACTORS`.
* **Mappings are not value checks.** 1,020 of the 1,729 DEFRA rows are marked "nearest item" and 122
  "different method". Equal to the source row means copied correctly, not that the row is the right one for
  the activity; that review is `audit/stage7`.
* **TUR_NID_2024 and the IPCC EFDB** supply no number the platform uses directly; the natural-gas energy
  content question stays open as recorded in stage 7.

## Files

| File | What it is |
|---|---|
| `source_constants_check.csv` | grid, GWP and IPCC default values against their source |
| `ipcc_ghg_recomputation.csv` | the 360 IPCC / GHG Protocol rows, platform value against recomputed value |
| `defra_check.csv` | the DEFRA rows (1,820, after the correction) against the flat file of their edition |
| `density_check.csv` | the densities of 11 years against the "Fuel properties" sheets |
| `defra_year_gaps.csv` | the 49 sources with no DEFRA row in some year, as found before the correction: classification, what the edition has, edition used instead |
| `tools/check_ipcc_ghg.py`, `tools/check_defra.py`, `tools/check_density.py` | the three checkers |
| `evidence/SOURCES.md`, `evidence/SHA256SUMS.txt` | where the gov.uk workbooks of this check were downloaded from, and their hashes (the workbooks, 35 MB, are not committed) |
