import type { AlgorithmType } from "../shared/types";
import type { StatisticalSummary } from "./statisticalAnalysis";
import {
  type BenchmarkArtifact,
  type BenchmarkTelemetry,
  type BenchmarkReporter,
  type AlgorithmBenchmarkResult,
  DEFAULT_REPORTERS,
  formatBenchmarkTelemetry,
} from "./reporters";
import * as path from "node:path";
import * as fs from "node:fs";

export interface BenchmarkArtifactBundle {
  rawCsv?: string;
  table1DeterministicTex?: string;
  table2MonteCarloTex?: string;
  table3EnergyBreakdownTex?: string;
  summaryMd?: string;
}

export interface WrittenArtifactPaths {
  /** Index mapping artifact ID to its fully-qualified destination file path */
  paths: Record<string, string>;
  /** Dynamic indexing allowing arbitrary reporter IDs to be accessed directly (e.g. written[artifact.id]) */
  [key: string]: string | Record<string, string> | undefined;

  // Backwards-compatible convenience properties
  csvPath?: string;
  table1Path?: string;
  table2Path?: string;
  table3Path?: string;
  summaryMdPath?: string;
}

/**
 * File system abstraction seam allowing benchmark artifact emission
 * to run against disk or in-memory virtual file systems (Ports & Adapters).
 */
export interface ArtifactFileSystem {
  mkdirSync: (dir: string, options?: { recursive?: boolean }) => void;
  writeFileSync: (filePath: string, content: string, encoding: string) => void;
  existsSync: (dir: string) => boolean;
}

export const defaultFileSystem: ArtifactFileSystem = {
  mkdirSync: (dir, opts) => fs.mkdirSync(dir, opts),
  writeFileSync: (file, content, encoding) =>
    fs.writeFileSync(file, content, encoding as BufferEncoding),
  existsSync: (dir) => fs.existsSync(dir),
};

/**
 * Persists an array of benchmark publication artifacts to disk using an ArtifactFileSystem adapter.
 * Polymorphically indexes all written paths by artifact ID while providing typed backwards-compatible accessors.
 */
export function publishArtifacts(
  outputDir: string,
  artifacts: BenchmarkArtifact[],
  fileSystem: ArtifactFileSystem = defaultFileSystem,
): WrittenArtifactPaths {
  const paths: Record<string, string> = {};
  const written: WrittenArtifactPaths = { paths };

  for (const artifact of artifacts) {
    const fullPath = path.join(outputDir, artifact.relativePath);
    const parentDir = path.dirname(fullPath);
    if (!fileSystem.existsSync(parentDir)) {
      fileSystem.mkdirSync(parentDir, { recursive: true });
    }
    fileSystem.writeFileSync(fullPath, artifact.content, "utf-8");

    // Polymorphic indexing by artifact ID
    paths[artifact.id] = fullPath;
    written[artifact.id] = fullPath;

    // Backwards-compatible legacy accessors
    if (artifact.id === "rawCsv" || artifact.relativePath.endsWith(".csv")) {
      written.csvPath = fullPath;
    }
    if (artifact.id === "table1Deterministic" || artifact.relativePath.includes("table1")) {
      written.table1Path = fullPath;
    }
    if (artifact.id === "table2MonteCarlo" || artifact.relativePath.includes("table2")) {
      written.table2Path = fullPath;
    }
    if (artifact.id === "table3EnergyBreakdown" || artifact.relativePath.includes("table3")) {
      written.table3Path = fullPath;
    }
    if (artifact.id === "summaryMd" || artifact.relativePath.endsWith(".md")) {
      written.summaryMdPath = fullPath;
    }
  }

  return written;
}

export interface BenchmarkReportInit {
  telemetry: BenchmarkTelemetry;
  reporters?: readonly BenchmarkReporter[];
  artifacts?: BenchmarkArtifact[];
  outputDir?: string;
  fileSystem?: ArtifactFileSystem;
  deterministicReport?: BenchmarkReport;
  monteCarloReport?: BenchmarkReport;
}

/**
 * Deep BenchmarkReport module.
 * Encapsulates:
 * - Aggregated benchmark telemetry and trial results
 * - Statistical distribution summaries (Monte Carlo trials)
 * - Polymorphic publication artifact generation (CSV, LaTeX booktabs, Markdown)
 * - Filesystem persistence adapter seam (disk and virtual in-memory)
 * - High-leverage, backward-compatible presentation accessors
 */
export class BenchmarkReport {
  public readonly telemetry: BenchmarkTelemetry;
  public readonly results: AlgorithmBenchmarkResult[];
  public readonly summaryMap: Map<AlgorithmType, StatisticalSummary>;
  public readonly artifacts: BenchmarkArtifact[];
  public readonly deterministicReport?: BenchmarkReport;
  public readonly monteCarloReport?: BenchmarkReport;
  public writtenFiles?: WrittenArtifactPaths;

  private readonly artifactsMap: Map<string, BenchmarkArtifact> = new Map();

  constructor(init: BenchmarkReportInit) {
    this.telemetry = init.telemetry;
    this.results = init.telemetry.results;
    this.summaryMap = init.telemetry.summaryMap ?? new Map();
    this.deterministicReport = init.deterministicReport;
    this.monteCarloReport = init.monteCarloReport;

    const reporters = init.reporters ?? DEFAULT_REPORTERS;
    this.artifacts = init.artifacts ?? formatBenchmarkTelemetry(init.telemetry, reporters);

    for (const artifact of this.artifacts) {
      this.artifactsMap.set(artifact.id, artifact);
    }

    if (init.outputDir) {
      this.save(init.outputDir, init.fileSystem);
    }
  }

  /**
   * Retrieves a formatted publication artifact by its identifier.
   */
  public getArtifact(id: string): BenchmarkArtifact | undefined {
    return this.artifactsMap.get(id);
  }

  /**
   * Retrieves the raw content of an artifact by its identifier.
   */
  public getArtifactContent(id: string): string | undefined {
    return this.artifactsMap.get(id)?.content;
  }

  /**
   * Persists all generated benchmark artifacts using the injected filesystem adapter.
   */
  public save(
    outputDir: string,
    fileSystem: ArtifactFileSystem = defaultFileSystem,
  ): WrittenArtifactPaths {
    this.writtenFiles = publishArtifacts(outputDir, this.artifacts, fileSystem);
    return this.writtenFiles;
  }

  /**
   * Backward-compatible alias for `save`.
   */
  public saveToDisk(
    outputDir: string,
    fileSystem: ArtifactFileSystem = defaultFileSystem,
  ): WrittenArtifactPaths {
    return this.save(outputDir, fileSystem);
  }

  /**
   * Backward-compatible alias for `save`.
   */
  public writeArtifacts(
    outputDir: string,
    fileSystem: ArtifactFileSystem = defaultFileSystem,
  ): WrittenArtifactPaths {
    return this.save(outputDir, fileSystem);
  }

  /**
   * Assembles an in-memory artifact bundle for publication packaging.
   */
  public getBundle(): BenchmarkArtifactBundle {
    return {
      rawCsv: this.getArtifact("rawCsv")?.content,
      table1DeterministicTex: this.getArtifact("table1Deterministic")?.content,
      table2MonteCarloTex: this.getArtifact("table2MonteCarlo")?.content,
      table3EnergyBreakdownTex: this.getArtifact("table3EnergyBreakdown")?.content,
      summaryMd: this.getArtifact("summaryMd")?.content,
    };
  }

  // --- High-leverage Backward-Compatible Accessors ---

  public get csv(): string {
    return this.getArtifact("rawCsv")?.content ?? "";
  }

  public get latexTable(): string {
    return (
      this.getArtifact("table1Deterministic")?.content ??
      this.getArtifact("table2MonteCarlo")?.content ??
      ""
    );
  }

  public get energyBreakdownLatexTable(): string {
    return this.getArtifact("table3EnergyBreakdown")?.content ?? "";
  }

  public get markdownSummary(): string {
    return this.getArtifact("summaryMd")?.content ?? "";
  }

  public get allResults(): AlgorithmBenchmarkResult[] {
    return this.results;
  }

  public get allCsv(): string {
    return this.csv;
  }
}
