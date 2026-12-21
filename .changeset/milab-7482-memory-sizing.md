---
"@platforma-open/milaboratories.demultiplex-fastq": patch
"@platforma-open/milaboratories.demultiplex-fastq.model": patch
"@platforma-open/milaboratories.demultiplex-fastq.ui": patch
"@platforma-open/milaboratories.demultiplex-fastq.workflow": patch
"@platforma-open/milaboratories.demultiplex-fastq.kind": patch
---

The per-sample FASTQ export step now requests 4 GiB of memory instead of 32 GiB, so it schedules sooner on smaller machines. In new blocks the per-process memory setting starts empty, so each step uses its own request; a value you enter still overrides both steps. On queues that report out-of-memory failures, eligible steps retry up to twice with double the memory each time.
