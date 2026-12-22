---
'@platforma-open/milaboratories.demultiplex-fastq': minor
'@platforma-open/milaboratories.demultiplex-fastq.workflow': minor
'@platforma-open/milaboratories.demultiplex-fastq.model': minor
'@platforma-open/milaboratories.demultiplex-fastq.ui': minor
'@platforma-open/milaboratories.demultiplex-fastq.test': patch
---

- When paired reads match several barcodes equally well, barcodes without N take priority. Among those, longer barcodes take priority over their prefixes.
- The main page warns about potential barcode overlaps. The check accounts for fixed bases inside captures and skips duplicate rules after tag selection.
- Fixed repetition counts such as `N{20}` in the default pattern no longer trigger an unknown barcode tag error.
- A barcode tag can appear on both reads, e.g. `^{BC}(R1:*)\^{BC}(R2:*)`, to keep only read pairs that carry the sample's barcode on both mates.
- The QC Report counts every barcode of a sample that has several.
- Updated the SDK, MiTool and build tooling.
