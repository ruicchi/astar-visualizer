import type { BrushMode, Heading, Scenario } from "../shared/types";
import {
  TERRAIN_CONFIG,
  ENERGY_CONFIG,
  VEHICLE_CONFIG,
  GRID_CONFIG,
} from "../config/simulationConfig";
import type { SimulationVisualizer } from "./simulationVisualizer";
import { resolveMutationPreview } from "./cellDisplay";

export interface TerrainSnapshot {
  wallNodes: Set<string>;
  terrainFactors: Map<string, number>;
  terrainTypes: Map<string, "dirt" | "water">;
  elevations: Map<string, number>;
  robotNode: string;
  destinationNode: string;
}

export interface PaintContext {
  activeBrush: BrushMode;
  elevationBrushValue: number;
  dirtBrushValue: number;
  waterBrushValue: number;
  robotHeading?: Heading;
  cellSize?: number;
}

export interface ActiveStrokeSession {
  brush: BrushMode | "robot" | "destination";
  drawValue: number | boolean | null;
  modifiedCells: Set<string>;
  previousSnapshot: TerrainSnapshot;
  startedOnUnpainted?: boolean;
}

export interface CellMutation {
  key: string;
  layer: "wall" | "dirt" | "water" | "elevation";
  value: number | boolean;
}

export interface StrokeResult {
  modified: boolean;
  brush?: BrushMode | "robot" | "destination";
  cellKey?: string;
  mutation?: CellMutation;
}

export interface StrokeTransactionSummary extends Array<string> {
  modified: boolean;
  wasActorMove: boolean;
  modifiedCells: string[];
}

export interface ScenarioTerrainOptions {
  cols?: number;
  rows?: number;
  initialRobotNode?: string;
  initialDestinationNode?: string;
  initialWallNodes?: Set<string>;
  initialTerrainFactors?: Map<string, number>;
  initialTerrainTypes?: Map<string, "dirt" | "water">;
  initialElevations?: Map<string, number>;
  visualizer?: SimulationVisualizer | null;
  cellSize?: number;
  initialHeading?: Heading;
}

function parseCoordinates(key: string): [number, number] {
  const parts = key.split("-");
  return [Number(parts[0]), Number(parts[1])];
}

/**
 * The deep ScenarioTerrain module.
 * Encapsulates persistent grid topology, obstacle boundaries, terrain friction factors,
 * elevation distributions, actor placements, transactional pointer drawing sessions,
 * direct live visual preview coordination behind the SimulationVisualizer seam,
 * and atomic commit/rollback semantics across all grid layers.
 */
export class ScenarioTerrain {
  private cols: number;
  private rows: number;
  private wallNodes: Set<string>;
  private terrainFactors: Map<string, number>;
  private terrainTypes: Map<string, "dirt" | "water">;
  private elevations: Map<string, number>;
  private robotNode: string;
  private destinationNode: string;

  private visualizer: SimulationVisualizer | null = null;
  private cellSize: number = GRID_CONFIG.defaultCellSize;
  private robotHeading: Heading = VEHICLE_CONFIG.defaultHeading;
  private lastContext: PaintContext | null = null;

  private strokeSession: ActiveStrokeSession | null = null;

  constructor(options: ScenarioTerrainOptions = {}) {
    this.cols = options.cols ?? GRID_CONFIG.defaultCols;
    this.rows = options.rows ?? GRID_CONFIG.defaultRows;
    this.visualizer = options.visualizer ?? null;
    this.cellSize = options.cellSize ?? GRID_CONFIG.defaultCellSize;
    this.robotHeading = options.initialHeading ?? VEHICLE_CONFIG.defaultHeading;

    const defaultRobotCol = Math.floor(this.cols / 4);
    const defaultDestCol = Math.floor((this.cols / 4) * 3);
    const defaultRow = Math.floor(this.rows / 2);

    this.robotNode = options.initialRobotNode ?? `${defaultRow}-${defaultRobotCol}`;
    this.destinationNode = options.initialDestinationNode ?? `${defaultRow}-${defaultDestCol}`;
    this.wallNodes = new Set(options.initialWallNodes ?? []);
    this.terrainFactors = new Map(options.initialTerrainFactors ?? []);
    this.terrainTypes = new Map(options.initialTerrainTypes ?? []);
    this.elevations = new Map(options.initialElevations ?? []);
  }

  public setVisualizer(visualizer: SimulationVisualizer | null): void {
    this.visualizer = visualizer;
  }

  public getVisualizer(): SimulationVisualizer | null {
    return this.visualizer;
  }

  public setCellSize(cellSize: number): void {
    this.cellSize = cellSize;
  }

  public setRobotHeading(heading: Heading): void {
    this.robotHeading = heading;
  }


  // --- Snapshot and Query Interface ---

  public getSnapshot(): TerrainSnapshot {
    return {
      wallNodes: this.wallNodes,
      terrainFactors: this.terrainFactors,
      terrainTypes: this.terrainTypes,
      elevations: this.elevations,
      robotNode: this.robotNode,
      destinationNode: this.destinationNode,
    };
  }

  public getWallNodes(): ReadonlySet<string> {
    return this.wallNodes;
  }

  public getTerrainFactors(): ReadonlyMap<string, number> {
    return this.terrainFactors;
  }

  public getTerrainTypes(): ReadonlyMap<string, "dirt" | "water"> {
    return this.terrainTypes;
  }

  public getElevations(): ReadonlyMap<string, number> {
    return this.elevations;
  }

  public getRobotNode(): string {
    return this.robotNode;
  }

  public getDestinationNode(): string {
    return this.destinationNode;
  }

  public setRobotNode(node: string): void {
    this.robotNode = node;
  }

  public setDestinationNode(node: string): void {
    this.destinationNode = node;
  }

  public hasWall(key: string): boolean {
    return this.wallNodes.has(key);
  }

  public getElevation(key: string): number {
    return this.elevations.get(key) ?? 0;
  }

  public getTerrainFactor(key: string): number {
    return this.terrainFactors.get(key) ?? 0;
  }

  public getTerrainType(key: string): "dirt" | "water" | undefined {
    return this.terrainTypes.get(key);
  }

  public isSessionActive(): boolean {
    return this.strokeSession !== null;
  }

  public getActiveStrokeBrush(): BrushMode | "robot" | "destination" | null {
    return this.strokeSession?.brush ?? null;
  }

  public getModifiedCells(): ReadonlySet<string> {
    return this.strokeSession?.modifiedCells ?? new Set();
  }

  public toScenario(extra: {
    rows?: number;
    cols?: number;
    maxTraversableSlope: number;
    initialHeading: Heading;
    showGradients: boolean;
    climbingFactor?: number;
    turnPenalty?: number;
  }): Scenario {
    return {
      rows: extra.rows ?? this.rows,
      cols: extra.cols ?? this.cols,
      robotNode: this.robotNode,
      destinationNode: this.destinationNode,
      wallNodes: this.wallNodes,
      terrainFactors: this.terrainFactors,
      terrainTypes: this.terrainTypes,
      elevations: this.elevations,
      climbingFactor: extra.climbingFactor ?? ENERGY_CONFIG.climbingFactor,
      turnPenalty: extra.turnPenalty ?? ENERGY_CONFIG.turnPenalty,
      maxTraversableSlope: extra.maxTraversableSlope,
      initialHeading: extra.initialHeading,
      showGradients: extra.showGradients,
      robotPhysics: {
        ...VEHICLE_CONFIG,
        maxTraversableSlope: extra.maxTraversableSlope,
      },
    };
  }

  // --- Topology & Layer Operations ---

  public setDimensions(
    cols: number,
    rows: number,
    cellSize?: number,
  ): {
    clamped: boolean;
    clampedRobotR: number;
    clampedRobotC: number;
    clampedDestR: number;
    clampedDestC: number;
  } {
    this.cols = cols;
    this.rows = rows;
    if (cellSize !== undefined) {
      this.cellSize = cellSize;
    }

    const [startR, startC] = parseCoordinates(this.robotNode);
    const clampedRobotR = Math.min(Math.max(0, startR), rows - 1);
    const clampedRobotC = Math.min(Math.max(0, startC), cols - 1);
    const nextRobotNode = `${clampedRobotR}-${clampedRobotC}`;

    const [destR, destC] = parseCoordinates(this.destinationNode);
    const clampedDestR = Math.min(Math.max(0, destR), rows - 1);
    const clampedDestC = Math.min(Math.max(0, destC), cols - 1);
    const nextDestNode = `${clampedDestR}-${clampedDestC}`;

    const clamped = nextRobotNode !== this.robotNode || nextDestNode !== this.destinationNode;
    this.robotNode = nextRobotNode;
    this.destinationNode = nextDestNode;

    return {
      clamped,
      clampedRobotR,
      clampedRobotC,
      clampedDestR,
      clampedDestC,
    };
  }

  public resetNodes(options: {
    rows: number;
    cols: number;
    initialRobotNode?: string | null;
    initialDestinationNode?: string | null;
  }): void {
    const { rows, cols, initialRobotNode, initialDestinationNode } = options;
    this.rows = rows;
    this.cols = cols;
    const defaultRobotCol = Math.floor(cols / 4);
    const defaultDestCol = Math.floor((cols / 4) * 3);
    const defaultRow = Math.floor(rows / 2);

    if (initialRobotNode) {
      const [r, c] = parseCoordinates(initialRobotNode);
      if (r < rows && c < cols) {
        this.robotNode = initialRobotNode;
      } else {
        this.robotNode = `${defaultRow}-${defaultRobotCol}`;
      }
    } else {
      this.robotNode = `${defaultRow}-${defaultRobotCol}`;
    }

    if (initialDestinationNode) {
      const [r, c] = parseCoordinates(initialDestinationNode);
      if (r < rows && c < cols) {
        this.destinationNode = initialDestinationNode;
      } else {
        this.destinationNode = `${defaultRow}-${defaultDestCol}`;
      }
    } else {
      this.destinationNode = `${defaultRow}-${defaultDestCol}`;
    }
  }

  public updateTypeCost(type: "dirt" | "water", newCost: number): boolean {
    let changed = false;
    const next = new Map(this.terrainFactors);
    for (const [k, cellType] of this.terrainTypes.entries()) {
      if (cellType === type && next.get(k) !== newCost) {
        next.set(k, newCost);
        changed = true;
      }
    }
    if (changed) {
      this.terrainFactors = next;
    }
    return changed;
  }

  public updateElevation(newElevation: number): boolean {
    let changed = false;
    const next = new Map(this.elevations);
    for (const [k, elev] of this.elevations.entries()) {
      if (elev > 0 && elev !== newElevation) {
        next.set(k, newElevation);
        changed = true;
      }
    }
    if (changed) {
      this.elevations = next;
    }
    return changed;
  }

  public clearAll(overrideVisualizer?: SimulationVisualizer | null): Set<string> {
    const keysToClean = new Set<string>([
      ...this.wallNodes,
      ...this.terrainFactors.keys(),
      ...this.terrainTypes.keys(),
      ...this.elevations.keys(),
      ...(this.strokeSession ? this.strokeSession.modifiedCells : []),
    ]);

    this.strokeSession = null;
    this.wallNodes = new Set();
    this.terrainFactors = new Map();
    this.terrainTypes = new Map();
    this.elevations = new Map();

    const viz = overrideVisualizer !== undefined ? overrideVisualizer : this.visualizer;
    viz?.clearAllCellPreviews(keysToClean);

    return keysToClean;
  }

  public loadScenario(scenario: Scenario): void {
    this.clearAll();

    this.cols = scenario.cols ?? 25;
    this.rows = scenario.rows ?? 25;
    this.robotNode = scenario.robotNode;
    this.destinationNode = scenario.destinationNode;
    this.wallNodes = new Set(scenario.wallNodes);
    this.terrainFactors = new Map(scenario.terrainFactors);
    this.terrainTypes = new Map(scenario.terrainTypes ?? []);
    this.elevations = new Map(scenario.elevations);
  }

  // --- Transactional Pointer Strokes ---

  public startStroke(
    key: string,
    context: PaintContext,
    overrideVisualizer?: SimulationVisualizer | null,
  ): StrokeResult {
    this.lastContext = context;
    if (context.cellSize) this.cellSize = context.cellSize;
    if (context.robotHeading) this.robotHeading = context.robotHeading;
    const viz = overrideVisualizer !== undefined ? overrideVisualizer : this.visualizer;

    const previousSnapshot: TerrainSnapshot = {
      wallNodes: new Set(this.wallNodes),
      terrainFactors: new Map(this.terrainFactors),
      terrainTypes: new Map(this.terrainTypes),
      elevations: new Map(this.elevations),
      robotNode: this.robotNode,
      destinationNode: this.destinationNode,
    };

    if (key === this.robotNode) {
      this.strokeSession = {
        brush: "robot",
        drawValue: null,
        modifiedCells: new Set(),
        previousSnapshot,
      };
      if (viz) {
        const [r, c] = parseCoordinates(key);
        viz.resetRobot(
          c,
          r,
          context.robotHeading ?? this.robotHeading,
          context.cellSize ?? this.cellSize,
        );
        viz.setDraggingActor?.("robot");
      }
      return { modified: true, brush: "robot", cellKey: key };
    }

    if (key === this.destinationNode) {
      this.strokeSession = {
        brush: "destination",
        drawValue: null,
        modifiedCells: new Set(),
        previousSnapshot,
      };
      if (viz) {
        const [r, c] = parseCoordinates(key);
        viz.setDestinationPosition(c, r, context.cellSize ?? this.cellSize);
        viz.setDraggingActor?.("destination");
      }
      return { modified: true, brush: "destination", cellKey: key };
    }

    const startedOnUnpainted = !this.isPaintedCell(key);

    let calculatedDrawValue: number | boolean | null = null;

    if (context.activeBrush === "wall") {
      calculatedDrawValue = !this.wallNodes.has(key);
    } else if (context.activeBrush === "dirt") {
      const currentCost = this.terrainFactors.get(key);
      const isCurrentDirt = this.isDirtCell(key);
      calculatedDrawValue =
        isCurrentDirt && currentCost === context.dirtBrushValue ? 0 : context.dirtBrushValue;
    } else if (context.activeBrush === "water") {
      const currentCost = this.terrainFactors.get(key);
      const isCurrentWater = this.isWaterCell(key);
      calculatedDrawValue =
        isCurrentWater && currentCost === context.waterBrushValue ? 0 : context.waterBrushValue;
    } else if (context.activeBrush === "elevation") {
      const current = this.isElevationCell(key) ? (this.elevations.get(key) ?? 0) : 0;
      calculatedDrawValue =
        current === context.elevationBrushValue ? 0 : context.elevationBrushValue;
    }

    this.strokeSession = {
      brush: context.activeBrush,
      drawValue: calculatedDrawValue,
      modifiedCells: new Set(),
      previousSnapshot,
      startedOnUnpainted,
    };

    const applied = this.applyStrokeToCell(key);
    if (applied.modified && viz && applied.mutation && applied.mutation.key) {
      const preview = resolveMutationPreview(applied.mutation);
      viz.previewCell(applied.mutation.key, preview.color, preview.isWall);
    }

    return {
      modified: applied.modified,
      brush: context.activeBrush,
      cellKey: key,
      mutation: applied.mutation,
    };
  }

  public continueStroke(
    key: string,
    overrideVisualizer?: SimulationVisualizer | null,
  ): StrokeResult {
    if (!this.strokeSession) return { modified: false };
    const viz = overrideVisualizer !== undefined ? overrideVisualizer : this.visualizer;

    const { brush } = this.strokeSession;

    if (brush === "robot") {
      if (key !== this.destinationNode && !this.wallNodes.has(key)) {
        if (this.robotNode === key) return { modified: false };
        this.robotNode = key;
        if (viz) {
          const [r, c] = parseCoordinates(key);
          viz.resetRobot(
            c,
            r,
            this.lastContext?.robotHeading ?? this.robotHeading,
            this.lastContext?.cellSize ?? this.cellSize,
          );
        }
        return { modified: true, brush: "robot", cellKey: key };
      }
      return { modified: false };
    }

    if (brush === "destination") {
      if (key !== this.robotNode && !this.wallNodes.has(key)) {
        if (this.destinationNode === key) return { modified: false };
        this.destinationNode = key;
        if (viz) {
          const [r, c] = parseCoordinates(key);
          viz.setDestinationPosition(c, r, this.lastContext?.cellSize ?? this.cellSize);
        }
        return { modified: true, brush: "destination", cellKey: key };
      }
      return { modified: false };
    }

    if (key === this.robotNode || key === this.destinationNode) {
      if (brush !== "elevation") {
        return { modified: false };
      }
    }

    if (this.strokeSession.modifiedCells.has(key)) {
      return { modified: true, brush, cellKey: key };
    }

    if (this.strokeSession.startedOnUnpainted && this.isPaintedCell(key)) {
      return { modified: false };
    }

    const applied = this.applyStrokeToCell(key);
    if (applied.modified && viz && applied.mutation && applied.mutation.key) {
      const preview = resolveMutationPreview(applied.mutation);
      viz.previewCell(applied.mutation.key, preview.color, preview.isWall);
    }

    return {
      modified: applied.modified,
      brush,
      cellKey: key,
      mutation: applied.mutation,
    };
  }

  public commitStroke(overrideVisualizer?: SimulationVisualizer | null): StrokeTransactionSummary {
    if (!this.strokeSession) {
      const empty = [] as unknown as StrokeTransactionSummary;
      Object.defineProperties(empty, {
        modified: { value: false, enumerable: false, configurable: true },
        wasActorMove: { value: false, enumerable: false, configurable: true },
        modifiedCells: { value: [], enumerable: false, configurable: true },
      });
      return empty;
    }

    const activeBrush = this.strokeSession.brush;
    const wasActorMove = activeBrush === "robot" || activeBrush === "destination";
    const modifiedCells = Array.from(this.strokeSession.modifiedCells);
    const viz = overrideVisualizer !== undefined ? overrideVisualizer : this.visualizer;

    if (viz) {
      viz.setDraggingActor?.(null);
      for (const key of modifiedCells) {
        viz.clearCellPreview(key);
      }
    }

    this.strokeSession = null;
    const modified = modifiedCells.length > 0 || wasActorMove;

    const result = [...modifiedCells] as unknown as StrokeTransactionSummary;
    Object.defineProperties(result, {
      modified: { value: modified, enumerable: false, configurable: true },
      wasActorMove: { value: wasActorMove, enumerable: false, configurable: true },
      modifiedCells: { value: modifiedCells, enumerable: false, configurable: true },
    });
    return result;
  }

  public endStroke(overrideVisualizer?: SimulationVisualizer | null): StrokeTransactionSummary {
    return this.commitStroke(overrideVisualizer);
  }

  public abortStroke(overrideVisualizer?: SimulationVisualizer | null): StrokeTransactionSummary {
    if (!this.strokeSession) {
      const empty = [] as unknown as StrokeTransactionSummary;
      Object.defineProperties(empty, {
        modified: { value: false, enumerable: false, configurable: true },
        wasActorMove: { value: false, enumerable: false, configurable: true },
        modifiedCells: { value: [], enumerable: false, configurable: true },
      });
      return empty;
    }

    const activeBrush = this.strokeSession.brush;
    const wasActorMove = activeBrush === "robot" || activeBrush === "destination";
    const snapshot = this.strokeSession.previousSnapshot;

    this.wallNodes = new Set(snapshot.wallNodes);
    this.terrainFactors = new Map(snapshot.terrainFactors);
    this.terrainTypes = new Map(snapshot.terrainTypes);
    this.elevations = new Map(snapshot.elevations);
    this.robotNode = snapshot.robotNode;
    this.destinationNode = snapshot.destinationNode;

    const rolledBack = Array.from(this.strokeSession.modifiedCells);
    const viz = overrideVisualizer !== undefined ? overrideVisualizer : this.visualizer;

    if (viz) {
      viz.setDraggingActor?.(null);
      for (const key of rolledBack) {
        viz.clearCellPreview(key, this.hasWall(key));
      }
      if (wasActorMove) {
        const [robotR, robotC] = parseCoordinates(this.robotNode);
        const [destR, destC] = parseCoordinates(this.destinationNode);
        viz.resetRobot(robotC, robotR, this.robotHeading, this.cellSize);
        viz.setDestinationPosition(destC, destR, this.cellSize);
      }
    }

    this.strokeSession = null;
    const modified = rolledBack.length > 0 || wasActorMove;

    const result = [...rolledBack] as unknown as StrokeTransactionSummary;
    Object.defineProperties(result, {
      modified: { value: modified, enumerable: false, configurable: true },
      wasActorMove: { value: wasActorMove, enumerable: false, configurable: true },
      modifiedCells: { value: rolledBack, enumerable: false, configurable: true },
    });
    return result;
  }

  // --- Internal Helpers ---

  public isPaintedCell(key: string): boolean {
    if (this.wallNodes.has(key)) return true;
    if (this.terrainTypes.has(key)) return true;
    if ((this.terrainFactors.get(key) ?? 0) > 0) return true;
    if ((this.elevations.get(key) ?? 0) > 0) return true;
    return false;
  }

  private isDirtCell(key: string): boolean {
    if (this.wallNodes.has(key)) return false;
    const type = this.terrainTypes.get(key);
    if (type === "dirt") return true;
    if (!type && this.terrainFactors.get(key) === TERRAIN_CONFIG.types.dirt.cost) {
      return true;
    }
    return false;
  }

  private isWaterCell(key: string): boolean {
    if (this.wallNodes.has(key)) return false;
    const type = this.terrainTypes.get(key);
    if (type === "water") return true;
    if (!type && this.terrainFactors.get(key) === TERRAIN_CONFIG.types.water.cost) {
      return true;
    }
    return false;
  }

  private isElevationCell(key: string): boolean {
    if (this.wallNodes.has(key)) return false;
    return (this.elevations.get(key) ?? 0) > 0;
  }

  private applyStrokeToCell(key: string): {
    modified: boolean;
    mutation?: CellMutation;
  } {
    if (!this.strokeSession) return { modified: false };

    const { brush, drawValue } = this.strokeSession;

    if (brush === "wall") {
      const isWall = Boolean(drawValue);
      if (!isWall) {
        // Delete mode: only delete if cell is currently a wall
        if (!this.wallNodes.has(key)) {
          return { modified: false };
        }
        const nextWallNodes = new Set(this.wallNodes);
        nextWallNodes.delete(key);
        this.wallNodes = nextWallNodes;
        this.strokeSession.modifiedCells.add(key);
        return {
          modified: true,
          mutation: { key, layer: "wall", value: false },
        };
      }

      // Paint mode: paint wall and resolve mutual exclusion
      if (this.wallNodes.has(key)) {
        return { modified: false };
      }
      const nextWallNodes = new Set(this.wallNodes);
      nextWallNodes.add(key);
      this.wallNodes = nextWallNodes;
      if (this.terrainFactors.has(key) || this.terrainTypes.has(key)) {
        const nextFactors = new Map(this.terrainFactors);
        const nextTypes = new Map(this.terrainTypes);
        nextFactors.delete(key);
        nextTypes.delete(key);
        this.terrainFactors = nextFactors;
        this.terrainTypes = nextTypes;
      }
      if (this.elevations.has(key)) {
        const nextElevations = new Map(this.elevations);
        nextElevations.delete(key);
        this.elevations = nextElevations;
      }
      this.strokeSession.modifiedCells.add(key);
      return {
        modified: true,
        mutation: { key, layer: "wall", value: true },
      };
    }

    if (brush === "dirt") {
      const val = Number(drawValue);
      if (val === 0) {
        // Delete mode: only delete if currently dirt
        if (!this.isDirtCell(key)) {
          return { modified: false };
        }
        const nextFactors = new Map(this.terrainFactors);
        const nextTypes = new Map(this.terrainTypes);
        nextFactors.delete(key);
        nextTypes.delete(key);
        this.terrainFactors = nextFactors;
        this.terrainTypes = nextTypes;
        this.strokeSession.modifiedCells.add(key);
        return {
          modified: true,
          mutation: { key, layer: "dirt", value: 0 },
        };
      }

      // Paint mode: paint dirt and resolve mutual exclusion
      const nextFactors = new Map(this.terrainFactors);
      const nextTypes = new Map(this.terrainTypes);
      if (this.wallNodes.has(key)) {
        const nextWallNodes = new Set(this.wallNodes);
        nextWallNodes.delete(key);
        this.wallNodes = nextWallNodes;
      }
      if (this.elevations.has(key)) {
        const nextElevations = new Map(this.elevations);
        nextElevations.delete(key);
        this.elevations = nextElevations;
      }
      nextFactors.set(key, val);
      nextTypes.set(key, "dirt");
      this.terrainFactors = nextFactors;
      this.terrainTypes = nextTypes;
      this.strokeSession.modifiedCells.add(key);
      return {
        modified: true,
        mutation: { key, layer: "dirt", value: val },
      };
    }

    if (brush === "water") {
      const val = Number(drawValue);
      if (val === 0) {
        // Delete mode: only delete if currently water
        if (!this.isWaterCell(key)) {
          return { modified: false };
        }
        const nextFactors = new Map(this.terrainFactors);
        const nextTypes = new Map(this.terrainTypes);
        nextFactors.delete(key);
        nextTypes.delete(key);
        this.terrainFactors = nextFactors;
        this.terrainTypes = nextTypes;
        this.strokeSession.modifiedCells.add(key);
        return {
          modified: true,
          mutation: { key, layer: "water", value: 0 },
        };
      }

      // Paint mode: paint water and resolve mutual exclusion
      const nextFactors = new Map(this.terrainFactors);
      const nextTypes = new Map(this.terrainTypes);
      if (this.wallNodes.has(key)) {
        const nextWallNodes = new Set(this.wallNodes);
        nextWallNodes.delete(key);
        this.wallNodes = nextWallNodes;
      }
      if (this.elevations.has(key)) {
        const nextElevations = new Map(this.elevations);
        nextElevations.delete(key);
        this.elevations = nextElevations;
      }
      nextFactors.set(key, val);
      nextTypes.set(key, "water");
      this.terrainFactors = nextFactors;
      this.terrainTypes = nextTypes;
      this.strokeSession.modifiedCells.add(key);
      return {
        modified: true,
        mutation: { key, layer: "water", value: val },
      };
    }

    if (brush === "elevation") {
      const val = Number(drawValue);
      if (val === 0) {
        // Delete mode: only delete if currently elevation
        if (!this.isElevationCell(key)) {
          return { modified: false };
        }
        const nextElevations = new Map(this.elevations);
        nextElevations.delete(key);
        this.elevations = nextElevations;
        this.strokeSession.modifiedCells.add(key);
        return {
          modified: true,
          mutation: { key, layer: "elevation", value: 0 },
        };
      }

      // Paint mode: paint elevation and resolve mutual exclusion
      const nextElevations = new Map(this.elevations);
      if (this.wallNodes.has(key)) {
        const nextWallNodes = new Set(this.wallNodes);
        nextWallNodes.delete(key);
        this.wallNodes = nextWallNodes;
      }
      if (this.terrainFactors.has(key) || this.terrainTypes.has(key)) {
        const nextFactors = new Map(this.terrainFactors);
        const nextTypes = new Map(this.terrainTypes);
        nextFactors.delete(key);
        nextTypes.delete(key);
        this.terrainFactors = nextFactors;
        this.terrainTypes = nextTypes;
      }
      nextElevations.set(key, val);
      this.elevations = nextElevations;
      this.strokeSession.modifiedCells.add(key);
      return {
        modified: true,
        mutation: { key, layer: "elevation", value: val },
      };
    }

    return { modified: false };
  }
}
