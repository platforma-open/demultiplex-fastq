---
"@platforma-open/milaboratories.demultiplex-fastq": patch
"@platforma-open/milaboratories.demultiplex-fastq.workflow": patch
"@platforma-open/milaboratories.demultiplex-fastq.kind": patch
---

Parsing and per-sample FASTQ export keep their 32 GiB default and respect manual overrides. On supported queues, both steps retry up to twice after an out-of-memory failure, doubling memory each time.
