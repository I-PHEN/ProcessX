/**
 * Where everything on the P-100 skid sits (metres, Y up). Shared by the 3D model, the spatial
 * registry (callouts and camera framing), the camera presets and the probe.
 *
 * Pump shafts run along +X (motor on the +X side). P-100A is on z = 0, standby P-100B behind it.
 * Feed tank T-100 stands at the -X end; the discharge rises to a pipe rack at y = DISCHARGE_Y
 * and runs +X through FV-100 and FT-100 toward R-100.
 */

export const AXIS_Y = 0.58;
export const PUMP_B_Z = -1.25;

export const PLINTH_TOP_Y = 0.16;
export const BASE_TOP_Y = 0.28;

export const CASING_X = -0.55;
/** Volute casing spans this along X (front face with the suction eye at the lower x). */
export const CASING_FRONT_X = -0.625;
export const CASING_BACK_X = -0.475;
export const CASING_R_BASE = 0.128;
export const CASING_R_MAX = 0.19;
export const IMPELLER_X = -0.552;
export const IMPELLER_R = 0.1045;

export const SUCTION_FLANGE_X = -0.78;
export const REDUCER_START_X = -0.95;
export const STRAINER_X = -1.3;
export const HV101_X = -1.72;
export const SUCTION_HEADER_X = -2.0;

export const DISCHARGE_NOZZLE_TOP_Y = AXIS_Y + 0.33;
export const CHECK_VALVE_Y = 1.02;
export const DISCHARGE_GATE_Y = 1.24;
export const DISCHARGE_Y = 1.62;
export const FV100_X = 0.55;
export const FT100_X = 1.08;
export const LINE_END_X = 1.75;

export const BEARING_FRAME_X: [number, number] = [-0.47, -0.14];
export const COUPLING_X: [number, number] = [-0.14, 0.03];
export const MOTOR_X: [number, number] = [0.04, 0.53];
export const MOTOR_R = 0.128;

export const TANK_X = -2.85;
export const TANK_Z = -0.62;
export const TANK_R = 0.62;
export const TANK_BOTTOM_Y = 0.42;
export const TANK_HEIGHT = 2.2;

export const VFD_POS: [number, number, number] = [1.45, 0, -0.75];

/** Pipe sizes (outer radius, m). */
export const SUCTION_PIPE_R = 0.0445; // 3" OD 88.9 mm
export const PUMP_SUCTION_R = 0.036; // DN50 nozzle (with wall)
/** Suction pipe centreline: the eccentric reducer keeps the top of the line flat. */
export const SUCTION_Y = AXIS_Y - (0.0445 - 0.036);
export const PI101_X = -0.7;
export const DISCHARGE_PIPE_R = 0.0302; // 2" OD 60.3 mm

/** Teardown offsets (back pull-out), multiplied by the three stage factors u1, u2, u3. */
export const TEARDOWN = {
  /** Stage 1: coupling guard and spacer lift off. */
  guardLiftY: 0.42,
  /** Stage 2: motor slides back and the rotor (back cover, seal, bearing frame) pulls out. */
  motorSlideX: 0.55,
  rotorSlideX: 0.38,
  /** Stage 3: impeller lifts off the shaft nose for inspection. */
  impellerLiftY: 0.3,
};
