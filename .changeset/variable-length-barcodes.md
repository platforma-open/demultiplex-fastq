---
'@platforma-open/milaboratories.demultiplex-fastq': minor
'@platforma-open/milaboratories.demultiplex-fastq.workflow': minor
'@platforma-open/milaboratories.demultiplex-fastq.model': minor
'@platforma-open/milaboratories.demultiplex-fastq.ui': minor
---

- When paired reads match several barcodes equally well, barcodes without N take priority. Among those, longer barcodes take priority over their prefixes.
- The main page warns about potential barcode overlaps and shows assignment direction only for paired reads. The block counts all overlaps and keeps the first 20 examples across groups. The check recognizes fixed bases inside captures and skips duplicate rules after tag selection.
- Lowercase barcodes now match the uppercase keys MiTool uses for FASTQ files and sample QC.
- Fixed repetition counts such as `N{20}` and `N{20:20}` no longer trigger an unknown barcode tag error. Saved patterns with declared numeric tags still use those tags.
- A barcode tag can appear on both reads, e.g. `^{BC}(R1:*)\^{BC}(R2:*)`, to keep only read pairs that carry the sample's barcode on both mates. The block rejects N in a repeated tag because it could let mismatched pairs through.
- The QC Report counts every barcode of a sample that has several.
- Updated the SDK, MiTool and build tooling.
