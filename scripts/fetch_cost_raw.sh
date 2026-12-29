#!/usr/bin/env bash
# Fetch the raw files behind public/data/cost.json (scripts/build_cost.py, scripts/verify_cost.py). raw/cost is not stored in git.
#  - USGS Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T (ScienceBase item 69837e43b66b01367d7ec7c7), CC0 1.0
#  - U.S. Census Bureau FT-900A Supplement, U.S. Imports for Consumption of Steel Products, final report for December 2025 (CB 26-33):
#    the exhibit spreadsheets (zip, read by the builder) and the printed report (pdf, read by the verifier); archived release URLs
#  - Federal Reserve H.10 series DEXINUS (rupees per U.S. dollar, daily) from FRED, with a fixed end date so that the file is reproducible
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p raw/cost/usgs_mcs2026 raw/cost/fred raw/cost/census_ft900a
cd raw/cost
SB="https://www.sciencebase.gov/catalog/file/get/69837e43b66b01367d7ec7c7"
[ -f usgs_mcs2026/MCS2026_Commodities_Data.csv ] || curl -L -o usgs_mcs2026/MCS2026_Commodities_Data.csv "$SB?f=__disk__d3%2Fac%2F84%2Fd3ac8466552946c5e8caa2c2c6338d9e1aff655d"
[ -f usgs_mcs2026/MCS2026_Commodities_Data.xml ] || curl -L -o usgs_mcs2026/MCS2026_Commodities_Data.xml "$SB?f=__disk__59%2F9f%2F78%2F599f78dcdae6cfc820ec8410e8a0e684c28be9d2"
[ -f fred/DEXINUS_2025-01-01_2026-12-24.csv ] || curl -L -o fred/DEXINUS_2025-01-01_2026-12-24.csv "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXINUS&cosd=2025-01-01&coed=2026-12-24"
CB="https://www.census.gov/foreign-trade/Press-Release/steel"
[ -f census_ft900a/steelf-excel_2512.zip ] || curl -L -o census_ft900a/steelf-excel_2512.zip "$CB/steelf-excel_2512.zip"
[ -f census_ft900a/steelf_2512.pdf ] || curl -L -o census_ft900a/steelf_2512.pdf "$CB/steelf_2512.pdf"
sha256sum -c <<'SUMS'
ceb038fb4dc9173e610665b498db3796759811783235a7f92898a3fe129d55ce  census_ft900a/steelf-excel_2512.zip
8184c28cad27dd02c84f807733aee0506966f27c046359abe485ddfcc07d6832  census_ft900a/steelf_2512.pdf
582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5  usgs_mcs2026/MCS2026_Commodities_Data.csv
0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a  usgs_mcs2026/MCS2026_Commodities_Data.xml
fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c  fred/DEXINUS_2025-01-01_2026-12-24.csv
SUMS
