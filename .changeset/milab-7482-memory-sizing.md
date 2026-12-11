---
"@platforma-open/milaboratories.demultiplex-fastq": patch
"@platforma-open/milaboratories.demultiplex-fastq.workflow": patch
"@platforma-open/milaboratories.demultiplex-fastq.kind": patch
---

The per-sample FASTQ export step now requests 4 GiB of memory instead of 32 GiB, so it schedules sooner on smaller machines. The per-process memory setting still overrides it.
