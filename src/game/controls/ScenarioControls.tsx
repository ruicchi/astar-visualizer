import {
  Box,
  Typography,
  Select,
  MenuItem,
  TextField,
  IconButton,
  Tooltip,
  type SelectChangeEvent,
} from "@mui/material";
import { Casino, Refresh } from "@mui/icons-material";
import { useSimulationControls } from "../simulationHooks";
import { SCENARIO_PRESETS, type ScenarioPresetId } from "../../data";
import { PROCEDURAL_CONFIG } from "../../config/simulationConfig";

type ScenarioKey = "freeform" | ScenarioPresetId | "procedural";

export function ScenarioControls() {
  const { engine, isFixedDimensions, isLocked, scenarioDescriptor } = useSimulationControls();

  const activeKey: ScenarioKey =
    !isFixedDimensions || scenarioDescriptor.kind === "freeform"
      ? "freeform"
      : scenarioDescriptor.kind === "procedural"
      ? "procedural"
      : scenarioDescriptor.presetId ?? "freeform";

  const activeSeed = scenarioDescriptor.seed ?? PROCEDURAL_CONFIG.seed.min;

  function handleSelectChange(e: SelectChangeEvent<ScenarioKey>) {
    const key = e.target.value as ScenarioKey;
    if (key === "freeform") {
      engine.resetToFreeform();
    } else if (key === "procedural") {
      engine.loadProcedural();
    } else {
      engine.loadPreset(key);
    }
  }

  function handleSeedChange(e: React.ChangeEvent<HTMLInputElement>) {
    const parsed = parseInt(e.target.value, 10);
    if (!Number.isNaN(parsed)) {
      const nextSeed = Math.min(
        PROCEDURAL_CONFIG.seed.max,
        Math.max(PROCEDURAL_CONFIG.seed.min, parsed),
      );
      engine.loadProcedural(nextSeed);
    }
  }

  function handleRandomSeed() {
    engine.loadRandomProcedural();
  }

  function handleReload() {
    engine.reloadScenario();
  }

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.75,
        pointerEvents: isLocked ? "none" : "auto",
        opacity: isLocked ? 0.6 : 1,
        transition: "opacity 0.2s",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Typography variant="caption" color="textSecondary" sx={{ mb: 0.5, display: "block" }}>
          Scenario
        </Typography>
        {isFixedDimensions && (
          <Tooltip title="Reload" arrow>
            <IconButton
              size="small"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleReload}
              sx={{ p: 0.25 }}
            >
              <Refresh fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      <Select
        size="small"
        fullWidth
        value={activeKey}
        onChange={handleSelectChange}
        onPointerDown={(e) => e.stopPropagation()}
        sx={{
          fontSize: "12px",
        }}
      >
        <MenuItem value="freeform" sx={{ fontSize: "12px" }}>
          Freeform
        </MenuItem>
        {SCENARIO_PRESETS.map((preset) => (
          <MenuItem key={preset.id} value={preset.id} sx={{ fontSize: "12px" }}>
            {preset.label}
          </MenuItem>
        ))}
        <MenuItem value="procedural" sx={{ fontSize: "12px" }}>
          {`Monte Carlo Seed (${PROCEDURAL_CONFIG.seed.min}-${PROCEDURAL_CONFIG.seed.max})`}
        </MenuItem>
      </Select>

      {activeKey === "procedural" && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.5,
            mt: 0.25,
          }}
        >
          <TextField
            size="small"
            label="Seed"
            type="number"
            value={activeSeed}
            onChange={handleSeedChange}
            onPointerDown={(e) => e.stopPropagation()}
            slotProps={{
              htmlInput: {
                min: PROCEDURAL_CONFIG.seed.min,
                max: PROCEDURAL_CONFIG.seed.max,
                style: { fontSize: "12px", padding: "4px 8px" },
              },
              inputLabel: { style: { fontSize: "11px" } },
            }}
            sx={{ flex: 1 }}
          />
          <Tooltip
            title={`Random Seed (${PROCEDURAL_CONFIG.seed.min}–${PROCEDURAL_CONFIG.seed.max})`}
            arrow
          >
            <IconButton
              size="small"
              color="primary"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleRandomSeed}
              sx={{ border: "1px solid rgba(0,0,0,0.12)", borderRadius: 1 }}
            >
              <Casino fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
}
