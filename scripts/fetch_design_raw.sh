#!/usr/bin/env bash
# Fetch the PDFs that build_engmat.py / verify_engmat.py read but that are not stored in git.
# The scripts check the sha256 of each file before reading it.  The other raw files are in raw/design/.
set -euo pipefail
cd "$(dirname "$0")/../raw/design"
UA="Mozilla/5.0 research-client"
mkdir -p milhdbk5j wood_handbook nist_jres nist_rm8456 arl_tr_8187
[ -f milhdbk5j/MIL_HDBK_5J.pdf ] || curl -L -A "$UA" -o milhdbk5j/MIL_HDBK_5J.pdf \
  "https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/download.php?spec=MIL_HDBK_5J.139.pdf"
# the Forest Products Laboratory site, or the Wayback snapshot used for the pinned copy
[ -f wood_handbook/chapter_05_fpl_gtr282.pdf ] || curl -L -A "$UA" -o wood_handbook/chapter_05_fpl_gtr282.pdf \
  "https://web.archive.org/web/20240213203805id_/https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_05_fpl_gtr282.pdf"
[ -f wood_handbook/front_matter_fpl_gtr282.pdf ] || curl -L -A "$UA" -o wood_handbook/front_matter_fpl_gtr282.pdf \
  "https://web.archive.org/web/2023id_/https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/front_matter_fpl_gtr282.pdf"
# ceramics: two papers of the Journal of Research of NIST (public domain); polymers: NIST RM 8456 report of investigation
[ -f nist_jres/jres109_497_munro_oxides.pdf ] || curl -L -A "$UA" -o nist_jres/jres109_497_munro_oxides.pdf "https://nvlpubs.nist.gov/nistpubs/jres/109/5/j95mun.pdf"
[ -f nist_jres/jres105_709_munro_tib2.pdf ] || curl -L -A "$UA" -o nist_jres/jres105_709_munro_tib2.pdf "https://nvlpubs.nist.gov/nistpubs/jres/105/5/j55mun.pdf"
[ -f nist_rm8456/RM8456_report_of_investigation.pdf ] || curl -L -A "$UA" -o nist_rm8456/RM8456_report_of_investigation.pdf "https://tsapps.nist.gov/srmext/certificates/archives/8456.pdf"
# glasses: ARL-TR-8187 (DTIC AD1041517); the Wayback snapshot used for the pinned copy
[ -f arl_tr_8187/ARL-TR-8187.pdf ] || curl -L -A "$UA" -o arl_tr_8187/ARL-TR-8187.pdf "https://web.archive.org/web/20250202095349id_/https://apps.dtic.mil/sti/tr/pdf/AD1041517.pdf"
# the three polymer articles are JATS XML files from PubMed Central and are stored in git (raw/design/pmc_polymers/)
sha256sum -c <<'SUMS'
f58943ef8497dd04bd2d62f64213c8dadb66609dbdc6e4a1f54ab260cfe66ab7  nist_jres/jres109_497_munro_oxides.pdf
ad7f2932b71c70a5eecd298bca192bde8678d4c2dfaedbadfdf83259608b62c1  nist_jres/jres105_709_munro_tib2.pdf
edbc80ec03b7f0371971920e033c4e00ffbd3b514c3b06ee21ae612aa2334b44  nist_rm8456/RM8456_report_of_investigation.pdf
6bf51c4163f02fa36e9805e5885c24b5a6aece36f618f8767729822e56622f9e  arl_tr_8187/ARL-TR-8187.pdf
a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c  milhdbk5j/MIL_HDBK_5J.pdf
724c99666ad364c4bd13022b5b1db09bb391166eace37bd920fee1f8d2d23204  wood_handbook/chapter_05_fpl_gtr282.pdf
SUMS
