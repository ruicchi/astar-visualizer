import { describe, it, expect } from "vitest";
import { BenchmarkReport, type ArtifactFileSystem } from "./benchmarkReport";
import type {
  BenchmarkTelemetry,
  AlgorithmBenchmarkResult,
  BenchmarkReporter,
  BenchmarkArtifact,
} from "./reporters";

function createDummyTelemetry(): BenchmarkTelemetry {
  const result: AlgorithmBenchmarkResult = {
    scenarioName: "Test Scenario",
    algorithm: "energyAware",
    pathFound: true,
    pathLength: 10,
    totalDistance: 15.5,
    totalEnergy: 22.3,
    nodesExpanded: 120,
    nodesGenerated: 150,
    nodesEvaluated: 120,
    executionTimeMs: 4.5,
    isSafe: true,
    maxSlope: 12.0,
    energyBreakdown: {
      baseMovement: 10.0,
      straightMovement: 8.0,
      diagonalMovement: 2.0,
      dirtPenalty: 1.5,
      waterPenalty: 0.0,
      otherTerrainPenalty: 0.0,
      climbingCost: 3.2,
      turnCost: 1.8,
      stabilityPenalty: 0.8,
      total: 22.3,
      nodesExpanded: 120,
      nodesGenerated: 150,
      nodesEvaluated: 120,
    },
  };

  return {
    results: [result],
  };
}

describe("BenchmarkReport Deep Module", () => {
  it("encapsulates telemetry formatting and provides high-leverage getters", () => {
    const telemetry = createDummyTelemetry();
    const report = new BenchmarkReport({ telemetry });

    expect(report.results.length).toBe(1);
    expect(report.summaryMap.size).toBe(0);
    expect(report.csv).toContain('"Test Scenario","energyAware",true');
    expect(report.latexTable).toContain("Test Scenario");
    expect(report.energyBreakdownLatexTable).toContain("Energy-Aware A*");

    const bundle = report.getBundle();
    expect(bundle.rawCsv).toBe(report.csv);
    expect(bundle.table1DeterministicTex).toBe(report.latexTable);
  });

  it("persists artifacts through the ArtifactFileSystem adapter seam", () => {
    const telemetry = createDummyTelemetry();
    const report = new BenchmarkReport({ telemetry });

    const virtualFiles = new Map<string, string>();
    const virtualDirs = new Set<string>();

    const mockFs: ArtifactFileSystem = {
      mkdirSync: (dir) => {
        virtualDirs.add(dir);
      },
      writeFileSync: (filePath, content) => {
        virtualFiles.set(filePath, content);
      },
      existsSync: (dir) => virtualDirs.has(dir),
    };

    const written = report.save("/test/output", mockFs);
    expect(written.csvPath).toBeDefined();
    expect(virtualFiles.has(written.csvPath!)).toBe(true);
    expect(virtualFiles.get(written.csvPath!)).toBe(report.csv);
    expect(report.writtenFiles).toBe(written);
  });

  it("supports custom polymorphic reporter adapters", () => {
    const customReporter: BenchmarkReporter = {
      id: "summaryStats",
      format: (t) => [
        {
          id: "summaryStats",
          relativePath: "stats/summary.txt",
          content: `Total runs: ${t.results.length}`,
        },
      ],
    };

    const telemetry = createDummyTelemetry();
    const report = new BenchmarkReport({
      telemetry,
      reporters: [customReporter],
    });

    expect(report.getArtifact("summaryStats")).toBeDefined();
    expect(report.getArtifactContent("summaryStats")).toBe("Total runs: 1");
  });

  it("automatically saves when outputDir is provided at construction", () => {
    const telemetry = createDummyTelemetry();
    const virtualFiles = new Map<string, string>();
    const virtualDirs = new Set<string>();

    const mockFs: ArtifactFileSystem = {
      mkdirSync: (dir) => {
        virtualDirs.add(dir);
      },
      writeFileSync: (filePath, content) => {
        virtualFiles.set(filePath, content);
      },
      existsSync: (dir) => virtualDirs.has(dir),
    };

    const report = new BenchmarkReport({
      telemetry,
      outputDir: "/auto/output",
      fileSystem: mockFs,
    });

    expect(report.writtenFiles).toBeDefined();
    expect(virtualFiles.size).toBeGreaterThan(0);
  });
});
