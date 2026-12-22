import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { BlockData, platforma } from "@platforma-open/milaboratories.demultiplex-fastq.model";
import { SamplesAndDataBlockPointer } from "@platforma-open/milaboratories.samples-and-data";
import type { PlRef } from "@platforma-sdk/model";
import { isPlRef, readOutput, uniquePlId, wrapOutputs } from "@platforma-sdk/model";
import type { RawHelpers } from "@platforma-sdk/test";
import { ML, awaitStableState, blockTest } from "@platforma-sdk/test";
import { DemultiplexFastqBlockPointer as myBlockSpec } from "this-block";

function defined<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is undefined`);
  return value;
}

// Before the first run, the block state is untyped.
async function firstOptionRef(project: ML.Project, blockId: string): Promise<PlRef> {
  const state = await awaitStableState(project.getBlockState(blockId), 30000);
  const inputOptions = readOutput(
    defined(defined(state.outputs, "outputs").inputOptions, "inputOptions"),
  );
  if (typeof inputOptions !== "object" || inputOptions === null || !("options" in inputOptions)) {
    throw new Error(`inputOptions has no options: ${JSON.stringify(inputOptions)}`);
  }
  const { options } = inputOptions;
  if (!Array.isArray(options) || options.length === 0) {
    throw new Error(`inputOptions.options is empty: ${JSON.stringify(options)}`);
  }
  const first: unknown = options[0];
  const ref = typeof first === "object" && first !== null && "ref" in first ? first.ref : undefined;
  if (!isPlRef(ref)) throw new Error(`first option has no PlRef: ${JSON.stringify(first)}`);
  return ref;
}

type MultiplexedSample = { label: string; barcode: string; extraIndices?: string[] };

// Adds and runs Samples & Data with one group read from
// `assets/<fixture>_R{1,2}.fastq.gz`: optional extra rules differ only on a second index. Returns the
// group id and the sample ids in `samples` order.
async function addMultiplexedSamples(
  project: ML.Project,
  helpers: RawHelpers,
  fixture: string,
  samples: MultiplexedSample[],
  { paired = true, indexTag = "Index" } = {},
): Promise<{ groupId: string; sampleIds: string[] }> {
  const dual = samples.some((sample) => sample.extraIndices);
  const sndBlockId = await project.addBlock("Samples & Data", SamplesAndDataBlockPointer);
  const groupId = uniquePlId();
  const sampleIds = samples.map(() => uniquePlId());
  const labels = Object.fromEntries(sampleIds.map((id, i) => [id, samples[i].label]));
  const r1Handle = await helpers.getLocalFileHandle(`./assets/${fixture}_R1.fastq.gz`);
  const reads = paired
    ? { R1: r1Handle, R2: await helpers.getLocalFileHandle(`./assets/${fixture}_R2.fastq.gz`) }
    : { R1: r1Handle };

  await project.mutateBlockStorage(sndBlockId, {
    operation: "update-block-data",
    value: {
      metadata: [],
      sampleIds,
      sampleLabelColumnLabel: "Sample Name",
      sampleLabels: labels,
      datasets: [
        {
          id: uniquePlId(),
          label: "Multiplexed",
          content: {
            type: "MultiplexedFastq",
            readIndices: Object.keys(reads),
            gzipped: true,
            groupLabels: { [groupId]: "Pool" },
            sampleGroups: { [groupId]: labels },
            data: { [groupId]: reads },
            barcodeTags: dual ? ["BC", indexTag] : ["BC"],
            barcodeRules: samples.flatMap(({ label, barcode, extraIndices }, i) =>
              (extraIndices ?? ["A"]).map((index) => ({
                ruleId: `r-${label}-${index}`,
                sampleGroupId: groupId,
                sampleId: sampleIds[i],
                barcodes: dual ? { BC: barcode, [indexTag]: index } : { BC: barcode },
              })),
            ),
          },
        },
      ],
      h5adFilesToPreprocess: [],
      seuratFilesToPreprocess: [],
      suggestedImport: false,
    },
  });
  await project.runBlock(sndBlockId);
  await helpers.awaitBlockDone(sndBlockId, 120000);
  return { groupId, sampleIds };
}

// Configures and runs a demux block on `inputRef`, returning its outputs.
async function runDemux(
  project: ML.Project,
  helpers: RawHelpers,
  blockId: string,
  inputRef: PlRef,
  tagPattern: string,
  inputBarcodeTags = ["BC"],
) {
  await project.mutateBlockStorage(blockId, {
    operation: "update-block-data",
    value: {
      inputRef,
      inputBarcodeTags,
      inputNucleotidesOnly: true,
      tagPattern,
      limitInput: 100000,
      runMode: "full",
      perProcessMemGB: 2,
      perProcessCPUs: 2,
    } satisfies BlockData,
  });
  await project.runBlock(blockId);
  const state = await helpers.awaitBlockDoneAndGetStableBlockState<typeof platforma>(
    blockId,
    300000,
  );
  return wrapOutputs(defined(state.outputs, "outputs"));
}

function matchedBySample(outputs: Awaited<ReturnType<typeof runDemux>>): Record<string, number> {
  return Object.fromEntries(defined(outputs.qc, "qc").map((r) => [r.sampleId, r.matched]));
}

// A block created with no template goes through the kind's own init path, so this covers the
// wiring the kind package introduced as well as the model's empty-project behaviour.
blockTest("empty inputs", { timeout: 20000 }, async ({ rawPrj: project, expect }) => {
  const blockId = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);

  const stableState = await awaitStableState(project.getBlockState(blockId), 15000);

  // No Samples & Data block in the project, so nothing declares multiplexing rules.
  expect(stableState.outputs).toMatchObject({
    inputOptions: { ok: true, value: { options: [], factsByRef: {} } },
  });
});

// Fixture `prefix_barcodes_R{1,2}.fastq.gz`, paired-end, barcode at the start of R1:
//   20 reads ACGTACG    (7 nt)  — "short"
//   50 reads ACGTACGTTG (10 nt) — "long"; ACGTACG is its prefix
//   10 reads TGCATGC    (7 nt)  — "other", unrelated control
// Every read matches its own barcode exactly. Inserts after "short" never start with TTG.
blockTest(
  "mixed-case prefix rules keep all reads and report one overlap after projection",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect }) => {
    const {
      groupId,
      sampleIds: [shortId, longId, otherId],
    } = await addMultiplexedSamples(project, helpers, "prefix_barcodes", [
      // Projecting away Index must produce one warning, not five times four.
      { label: "short", barcode: "ACGTACG", extraIndices: ["AA", "AC", "AG", "AT", "CA"] },
      { label: "long", barcode: "acgtacgttg", extraIndices: ["AA", "AC", "AG", "AT"] },
      { label: "other", barcode: "TGCATGC" },
    ]);
    const demuxBlockId = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);

    const inputRef = await firstOptionRef(project, demuxBlockId);

    const outputs = await runDemux(
      project,
      helpers,
      demuxBlockId,
      inputRef,
      "^{BC}(R1:*)\\^(R2:*)",
    );

    // Each read lands in its own sample. Listed alphabetically, ACGTACG came first and took
    // all 50 "long" reads.
    expect(matchedBySample(outputs)).toEqual({
      [shortId]: 20,
      [longId]: 50,
      [otherId]: 10,
    });

    expect(outputs.barcodeOverlaps).toEqual({
      isPaired: true,
      total: 1,
      tags: ["BC"],
      pairs: [
        {
          sampleGroupId: groupId,
          from: { sampleId: shortId, barcodes: ["ACGTACG"] },
          to: { sampleId: longId, barcodes: ["ACGTACGTTG"] },
        },
      ],
    });

    // A captured GG still constrains the match. The long barcode continues
    // with TT after the short prefix, so no read can match both alternatives.
    const captured = await runDemux(
      project,
      helpers,
      demuxBlockId,
      inputRef,
      "^{BC}(R1:GG*)\\^(R2:*)",
    );
    expect(captured.barcodeOverlaps).toEqual({ isPaired: true, total: 0, tags: ["BC"], pairs: [] });
    expect(matchedBySample(captured)[longId]).toBe(1);
  },
);

function sequences(gzipped: Uint8Array): string[] {
  const lines = gunzipSync(gzipped).toString().trimEnd().split("\n");
  if (lines.length % 4 !== 0) throw new Error("Incomplete FASTQ record");
  return lines.filter((_, i) => i % 4 === 1);
}

// Sample counts alone do not prove that the workflow exported the matched reads.
const fastqTest = blockTest.extend<{
  exportedReads: (blockId: string, sampleId: string, mate: string) => Promise<string[]>;
}>({
  exportedReads: async ({ rawPrj: project, pl, ml, createTree }, use) => {
    await use(async (blockId, sampleId, mate) => {
      const file = await pl.withReadTx("readExportedFastq", async (tx) => {
        let resourceId = project.rid;
        for (const fieldName of [
          `${blockId}-prodOutput`,
          "demultiplexedFastq",
          JSON.stringify([sampleId, mate]),
        ]) {
          const { value } = await tx.getField({ resourceId, fieldName });
          resourceId = ML.ensureSignedResourceIdNotNull(value);
        }
        return resourceId;
      });
      const tree = await createTree(file);
      const { handle } = await awaitStableState(
        ml.internalDriverKit.blobDriver.getOnDemandBlob(tree.entry()),
        30000,
      );
      return sequences(await ml.internalDriverKit.blobDriver.getContent(handle));
    });
  },
});

fastqTest(
  "a wildcard extension cannot take concrete reads from QC or the exported FASTQ",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect, exportedReads }) => {
    const {
      sampleIds: [shortId],
    } = await addMultiplexedSamples(project, helpers, "prefix_barcodes", [
      { label: "short", barcode: "acgtacg" },
      { label: "wildcard", barcode: "ACGTACGTNG" },
    ]);
    const blockId = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const inputRef = await firstOptionRef(project, blockId);
    // Exercise the default pattern through the model, including the fixed N{20:20} repeat.
    const outputs = await runDemux(
      project,
      helpers,
      blockId,
      inputRef,
      "^{BC}N{0:2}(R1:*)\\^N{20:20}(R2:*)",
    );
    expect(matchedBySample(outputs)[shortId]).toBe(70);

    for (const mate of ["R1", "R2"]) {
      expect(await exportedReads(blockId, shortId, mate)).toHaveLength(70);
    }
  },
);

fastqTest(
  "QC and both exported mates include both barcodes of one sample",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect, exportedReads }) => {
    const {
      sampleIds: [sampleId],
    } = await addMultiplexedSamples(project, helpers, "crossover", [
      { label: "pooled", barcode: "A", extraIndices: ["GATCGTA", "CTAGCAT"] },
    ]);
    const id = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const input = await firstOptionRef(project, id);
    const outputs = await runDemux(project, helpers, id, input, "^{Index}(R1:*)\\^(R2:*)", [
      "BC",
      "Index",
    ]);
    expect(matchedBySample(outputs)).toEqual({ [sampleId]: 45 + 25 });

    // Buckets may reorder, but mates must stay paired and each insert must appear once.
    const pairs = (r1: string[], r2: string[]) => {
      expect(r1).toHaveLength(r2.length);
      return r1.map((read, i) => [read, r2[i]]).sort();
    };
    const r1 = sequences(await readFile("./assets/crossover_R1.fastq.gz"));
    const r2 = sequences(await readFile("./assets/crossover_R2.fastq.gz"));
    const actual = pairs(
      await exportedReads(id, sampleId, "R1"),
      await exportedReads(id, sampleId, "R2"),
    );
    expect(actual).toEqual(
      pairs(
        r1.map((read) => read.slice(7)),
        r2,
      ),
    );
  },
);

blockTest(
  "omitting a distinguishing index rejects a projected barcode shared by two samples",
  { timeout: 300000 },
  async ({ rawPrj: project, helpers, expect }) => {
    await addMultiplexedSamples(project, helpers, "prefix_barcodes", [
      { label: "first", barcode: "ACGTACG", extraIndices: ["AA"] },
      { label: "second", barcode: "ACGTACG", extraIndices: ["CC"] },
    ]);
    const id = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const input = await firstOptionRef(project, id);
    await expect(
      runDemux(project, helpers, id, input, "^{BC}(R1:*)\\^(R2:*)", ["BC", "Index"]),
    ).rejects.toThrow("barcode-tuple conflict");
  },
);

// Fixture `crossover_R{1,2}.fastq.gz`, paired-end, barcode at the start of BOTH mates:
//   30 pairs GATCGTA / GATCGTA — sample "a"
//   20 pairs CTAGCAT / CTAGCAT — sample "b"
//   15 pairs GATCGTA / CTAGCAT and 5 pairs CTAGCAT / GATCGTA — PCR-crossover chimeras
// One demux reads the barcode from R1 only, the other requires it on both mates.
blockTest(
  "same barcode tag on both mates drops crossover chimeras",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect }) => {
    const {
      sampleIds: [aId, bId],
    } = await addMultiplexedSamples(project, helpers, "crossover", [
      { label: "a", barcode: "GATCGTA" },
      { label: "b", barcode: "CTAGCAT" },
    ]);
    const r1OnlyBlockId = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const bothBlockId = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);

    const inputRef = await firstOptionRef(project, bothBlockId);

    // R1 only: each chimera goes to its R1 barcode's sample.
    const r1Only = await runDemux(
      project,
      helpers,
      r1OnlyBlockId,
      inputRef,
      "^{BC}(R1:*)\\^(R2:*)",
    );
    expect(matchedBySample(r1Only)).toEqual({ [aId]: 45, [bId]: 25 });
    // Both mates: only pairs with the sample's barcode on R1 and R2.
    const both = await runDemux(
      project,
      helpers,
      bothBlockId,
      inputRef,
      "^{BC}(R1:*)\\^{BC}(R2:*)",
    );
    expect(matchedBySample(both)).toEqual({ [aId]: 30, [bId]: 20 });
  },
);

blockTest(
  "a repeated wildcard cannot reassign crossover pairs by R1 alone",
  { timeout: 300000 },
  async ({ rawPrj: project, helpers, expect }) => {
    await addMultiplexedSamples(project, helpers, "crossover", [
      { label: "a", barcode: "GATCGTA" },
      { label: "b", barcode: "CTAGCAT" },
      { label: "wild", barcode: "nnnnnnn" },
    ]);
    const id = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const input = await firstOptionRef(project, id);
    await expect(runDemux(project, helpers, id, input, "^{BC}(R1:*)\\^{BC}(R2:*)")).rejects.toThrow(
      "Remove N from its barcodes",
    );
  },
);

blockTest(
  "single-end overlaps are marked for neutral display",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect }) => {
    await addMultiplexedSamples(
      project,
      helpers,
      "prefix_barcodes",
      [
        { label: "short", barcode: "ACGTACG" },
        { label: "wild", barcode: "ACGTACGTNG" },
      ],
      { paired: false },
    );
    const id = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const input = await firstOptionRef(project, id);
    const outputs = await runDemux(project, helpers, id, input, "^{BC}(R1:*)");
    expect(outputs.barcodeOverlaps?.isPaired).toBe(false);
    expect(outputs.barcodeOverlaps?.pairs).toHaveLength(1);
  },
);

blockTest(
  "a saved numeric tag after a literal still contributes to the sample key",
  { timeout: 600000 },
  async ({ rawPrj: project, helpers, expect }) => {
    const {
      sampleIds: [sampleId],
    } = await addMultiplexedSamples(
      project,
      helpers,
      "prefix_barcodes",
      [{ label: "sample", barcode: "TACG", extraIndices: ["CG"] }],
      { indexTag: "2" },
    );
    const id = await project.addBlock("FASTQ Demultiplexing", myBlockSpec);
    const input = await firstOptionRef(project, id);
    const outputs = await runDemux(project, helpers, id, input, "^A{2}{BC}(R1:*)\\^(R2:*)", [
      "2",
      "BC",
    ]);
    expect(matchedBySample(outputs)).toEqual({ [sampleId]: 70 });
  },
);
