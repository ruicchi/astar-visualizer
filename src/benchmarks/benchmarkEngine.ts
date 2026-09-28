import { findPath } from "../algorithms/astar";
import { evaluatePathSafety } from "../physics/terrainPhysics";
import type { Scenario, AlgorithmType } from "../shared/types";
import {
  flatTerrainScenario,
  elevatedTerrainScenario,
  frictionTerrainScenario,
  mixedTerrainScenario,
  generateProceduralScenario,
} from "../data";
import {
  analyzeMonteCarloResults,
} from "./statisticalAnalysis";
import {
  type BenchmarkArtifact,
  type BenchmarkTelemetry,
  type BenchmarkReporter,
  type AlgorithmBenchmarkResult,
  ALGORITHMS,
  DEFAULT_REPORTERS,
} from "./reporters";
import {
  BenchmarkReport,
  publishArtifacts,
  type BenchmarkArtifactBundle,
  type WrittenArtifactPaths,
  type ArtifactFileSystem,
  defaultFileSystem,
} from "./benchmarkReport";

export {
  BenchmarkReport,
  publishArtifacts,
  type BenchmarkArtifactBundle,
  type WrittenArtifactPaths,
  type ArtifactFileSystem,
  defaultFileSystem,
};

/**
 * Persists an in-memory benchmark artifact bundle using a filesystem adapter seam.
 */
export function saveArtifactBundle(
  outputDir: string,
  bundle: BenchmarkArtifactBundle,
  fileSystem: ArtifactFileSystem = defaultFileSystem,
): WrittenArtifactPaths {
  const artifacts: BenchmarkArtifact[] = [];

  if (bundle.rawCsv !== undefined) {
    artifacts.push({ id: "rawCsv", relativePath: "benchmark_raw.csv", content: bundle.rawCsv });
  }
  if (bundle.table1DeterministicTex !== undefined) {
    artifacts.push({
      id: "table1Deterministic",
      relativePath: "thesis_tables/table1_deterministic.tex",
      content: bundle.table1DeterministicTex,
    });
  }
  if (bundle.table2MonteCarloTex !== undefined) {
    artifacts.push({
      id: "table2MonteCarlo",
      relativePath: "thesis_tables/table2_montecarlo.tex",
      content: bundle.table2MonteCarloTex,
    });
  }
  if (bundle.table3EnergyBreakdownTex !== undefined) {
    artifacts.push({
      id: "table3EnergyBreakdown",
      relativePath: "thesis_tables/table3_energy_breakdown.tex",
      content: bundle.table3EnergyBreakdownTex,
    });
  }
  if (bundle.summaryMd !== undefined) {
    artifacts.push({ id: "summaryMd", relativePath: "benchmark_summary.md", content: bundle.summaryMd });
  }

  return publishArtifacts(outputDir, artifacts, fileSystem);
}

export const writeBenchmarkArtifacts = saveArtifactBundle;


export interface NamedScenario {
  name: string;
  scenario: Scenario;
}

/**
 * Returns the default deterministic benchmark scenarios (Case Studies 1 to 4).
 */
export function getDefaultDeterministicScenarios(): NamedScenario[] {
  return [
    { name: "Flat Terrain (Obstacles)", scenario: flatTerrainScenario },
    { name: "Steep Ridge (Elevation)", scenario: elevatedTerrainScenario },
    { name: "Mud & Water (Friction)", scenario: frictionTerrainScenario },
    { name: "Mixed Complex Environment", scenario: mixedTerrainScenario },
  ];
}

/**
 * Executes a single algorithm on a scenario and collects full telemetry.
 */
export function runAlgorithmBenchmark(
  scenarioName: string,
  scenario: Scenario,
  algorithm: AlgorithmType,
  options?: { use3DStandard?: boolean },
): AlgorithmBenchmarkResult {
  const use3DStandard = options?.use3DStandard ?? false;
  const startTime = performance.now();
  const pathResult = findPath(scenario, { algorithm, use3DStandard });
  const endTime = performance.now();
  const executionTimeMs = parseFloat((endTime - startTime).toFixed(3));

  const pathFound = pathResult.shortestPath.length > 0;
  const safety = evaluatePathSafety(pathResult.shortestPath, scenario);

  return {
    scenarioName,
    algorithm,
    pathFound,
    pathLength: pathResult.shortestPath.length,
    totalDistance: parseFloat(pathResult.totalDistance.toFixed(2)),
    totalEnergy: parseFloat(pathResult.totalEnergy.toFixed(2)),
    nodesExpanded: pathResult.energyBreakdown.nodesExpanded,
    nodesGenerated: pathResult.energyBreakdown.nodesGenerated,
    nodesEvaluated: pathResult.energyBreakdown.nodesEvaluated,
    executionTimeMs,
    isSafe: safety.isSafe,
    safetyFailureReason: safety.failureReason,
    maxSlope: parseFloat(safety.maxSlopeEncountered.toFixed(1)),
    energyBreakdown: pathResult.energyBreakdown,
    use3DStandard,
  };
}

/**
 * Runs all algorithms on a single scenario.
 */
export function runScenarioSuite(
  scenarioName: string,
  scenario: Scenario,
  algorithms: AlgorithmType[] = ALGORITHMS,
  options?: { use3DStandard?: boolean },
): AlgorithmBenchmarkResult[] {
  return algorithms.map((algo) => runAlgorithmBenchmark(scenarioName, scenario, algo, options));
}

export interface DeterministicBenchmarkOptions {
  algorithms?: AlgorithmType[];
  outputDir?: string;
  reporters?: readonly BenchmarkReporter[];
  use3DStandard?: boolean;
}

export type DeterministicBenchmarkReport = BenchmarkReport;
export type MonteCarloBenchmarkReport = BenchmarkReport;
export type ComprehensiveBenchmarkReport = BenchmarkReport;

/**
 * Runs deterministic case study benchmarks, producing publication tables and CSV outputs.
 */
export function runDeterministicBenchmarkSuite(
  scenarios: NamedScenario[] = getDefaultDeterministicScenarios(),
  options: DeterministicBenchmarkOptions = {},
): BenchmarkReport {
  const algorithms = options.algorithms ?? ALGORITHMS;
  const results: AlgorithmBenchmarkResult[] = [];

  for (const { name, scenario } of scenarios) {
    for (const algo of algorithms) {
      results.push(
        runAlgorithmBenchmark(name, scenario, algo, { use3DStandard: options.use3DStandard }),
      );
    }
  }

  const telemetry: BenchmarkTelemetry = { results };
  return new BenchmarkReport({
    telemetry,
    reporters: options.reporters,
    outputDir: options.outputDir,
  });
}

export interface MonteCarloBenchmarkOptions {
  trials?: number;
  rows?: number;
  cols?: number;
  numHills?: number;
  numMudPatches?: number;
  obstacleDensity?: number;
  seedStart?: number;
  algorithms?: AlgorithmType[];
  outputDir?: string;
  reporters?: readonly BenchmarkReporter[];
  use3DStandard?: boolean;
}

/**
 * Executes a Monte Carlo trial suite over procedural randomized terrains,
 * conducting statistical aggregation, paired t-tests, and emitting artifacts.
 */
export function runMonteCarloBenchmarkSuite(
  options: MonteCarloBenchmarkOptions = {},
): BenchmarkReport {
  const trials = options.trials ?? 50;
  const rows = options.rows ?? 25;
  const cols = options.cols ?? 25;
  const numHills = options.numHills ?? 3;
  const numMudPatches = options.numMudPatches ?? 3;
  const obstacleDensity = options.obstacleDensity ?? 0.08;
  const seedStart = options.seedStart ?? 1;
  const algorithms = options.algorithms ?? ALGORITHMS;

  const results: AlgorithmBenchmarkResult[] = [];

  for (let i = 0; i < trials; i++) {
    const seed = seedStart + i;
    const scenario = generateProceduralScenario({
      seed,
      rows,
      cols,
      numHills,
      numMudPatches,
      obstacleDensity,
    });
    for (const algo of algorithms) {
      results.push(
        runAlgorithmBenchmark(`Seed_${seed}`, scenario, algo, {
          use3DStandard: options.use3DStandard,
        }),
      );
    }
  }

  const summaryMap = analyzeMonteCarloResults(results);
  const telemetry: BenchmarkTelemetry = { results, summaryMap, trialsCount: trials };

  return new BenchmarkReport({
    telemetry,
    reporters: options.reporters,
    outputDir: options.outputDir,
  });
}

export interface ComprehensiveBenchmarkOptions {
  deterministic?: boolean | NamedScenario[];
  monteCarlo?: boolean | MonteCarloBenchmarkOptions;
  outputDir?: string;
  reporters?: readonly BenchmarkReporter[];
}

/**
 * Executes an autonomous end-to-end experiment pipeline spanning deterministic case studies,
 * procedural Monte Carlo trials, paired statistical hypothesis testing, and artifact emission.
 */
export function runBenchmarkExperiment(
  options: ComprehensiveBenchmarkOptions = { deterministic: true, monteCarlo: true },
): BenchmarkReport {
  const reporters = options.reporters ?? DEFAULT_REPORTERS;

  let deterministicReport: BenchmarkReport | undefined;
  if (options.deterministic !== false) {
    const scenarios = Array.isArray(options.deterministic)
      ? options.deterministic
      : getDefaultDeterministicScenarios();
    deterministicReport = runDeterministicBenchmarkSuite(scenarios, { reporters });
  }

  let monteCarloReport: BenchmarkReport | undefined;
  if (options.monteCarlo !== false) {
    const mcOpts = typeof options.monteCarlo === "object" ? options.monteCarlo : {};
    monteCarloReport = runMonteCarloBenchmarkSuite({ ...mcOpts, reporters });
  }

  const allResults = [
    ...(deterministicReport?.results ?? []),
    ...(monteCarloReport?.results ?? []),
  ];

  const telemetry: BenchmarkTelemetry = {
    results: allResults,
    summaryMap: monteCarloReport?.summaryMap,
    trialsCount: typeof options.monteCarlo === "object" ? options.monteCarlo.trials : undefined,
  };

  return new BenchmarkReport({
    telemetry,
    reporters,
    outputDir: options.outputDir,
    deterministicReport,
    monteCarloReport,
  });
}

// Re-export statistical analysis and publication reporters
export {
  calcStats,
  standardNormalCdf,
  calculatePairedTTest,
  analyzeMonteCarloResults,
  type StatisticalSummary,
} from "./statisticalAnalysis";

export * from "./reporters";
