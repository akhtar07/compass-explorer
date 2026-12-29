#!/usr/bin/env bash
# Fetch the two raw files behind public/data/cost.json (scripts/build_cost.py, scripts/verify_cost.py). raw/cost is not stored in git.
#  - USGS Mineral Commodity Summaries 2026 data release, doi:10.5066/P1WKQ63T (ScienceBase item 69837e43b66b01367d7ec7c7), CC0 1.0
#  - Federal Reserve H.10 series DEXINUS (rupees per U.S. dollar, daily) from FRED, with a fixed end date so that the file is reproducible
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p raw/cost/usgs_mcs2026 raw/cost/fred
cd raw/cost
SB="https://www.sciencebase.gov/catalog/file/get/69837e43b66b01367d7ec7c7"
[ -f usgs_mcs2026/MCS2026_Commodities_Data.csv ] || curl -L -o usgs_mcs2026/MCS2026_Commodities_Data.csv "$SB?f=__disk__d3%2Fac%2F84%2Fd3ac8466552946c5e8caa2c2c6338d9e1aff655d"
[ -f usgs_mcs2026/MCS2026_Commodities_Data.xml ] || curl -L -o usgs_mcs2026/MCS2026_Commodities_Data.xml "$SB?f=__disk__59%2F9f%2F78%2F599f78dcdae6cfc820ec8410e8a0e684c28be9d2"
[ -f fred/DEXINUS_2025-01-01_2026-12-24.csv ] || curl -L -o fred/DEXINUS_2025-01-01_2026-12-24.csv "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXINUS&cosd=2025-01-01&coed=2026-12-24"
sha256sum -c <<'SUMS'
582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5  usgs_mcs2026/MCS2026_Commodities_Data.csv
0588a74c5257484630cd41dbb60cbd9ef4862bd24b6660a762d1aecf3c73e15a  usgs_mcs2026/MCS2026_Commodities_Data.xml
fbcb9e7008537141215440e7d92e18ec4d45dab9c8f8adf3fc13bdd4f958490c  fred/DEXINUS_2025-01-01_2026-12-24.csv
SUMS
