#!/usr/bin/env bash
# Fetch the two PDFs that build_engmat.py / verify_engmat.py read but that are too large for git.
# The scripts check the sha256 of each file before reading it.  The other raw files are in raw/design/.
set -euo pipefail
cd "$(dirname "$0")/../raw/design"
UA="Mozilla/5.0 research-client"
mkdir -p milhdbk5j wood_handbook
[ -f milhdbk5j/MIL_HDBK_5J.pdf ] || curl -L -A "$UA" -o milhdbk5j/MIL_HDBK_5J.pdf \
  "https://everyspec.com/MIL-HDBK/MIL-HDBK-0001-0099/download.php?spec=MIL_HDBK_5J.139.pdf"
# the Forest Products Laboratory site, or the Wayback snapshot used for the pinned copy
[ -f wood_handbook/chapter_05_fpl_gtr282.pdf ] || curl -L -A "$UA" -o wood_handbook/chapter_05_fpl_gtr282.pdf \
  "https://web.archive.org/web/20240213203805id_/https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_05_fpl_gtr282.pdf"
[ -f wood_handbook/front_matter_fpl_gtr282.pdf ] || curl -L -A "$UA" -o wood_handbook/front_matter_fpl_gtr282.pdf \
  "https://web.archive.org/web/2023id_/https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/front_matter_fpl_gtr282.pdf"
sha256sum -c <<'SUMS'
a288e744c9362f05ac35837c4d7bb04cf99efd4c546d2c5bf56b147e77206f5c  milhdbk5j/MIL_HDBK_5J.pdf
724c99666ad364c4bd13022b5b1db09bb391166eace37bd920fee1f8d2d23204  wood_handbook/chapter_05_fpl_gtr282.pdf
SUMS
