# B-101 Industrial Steam Boiler lab: plan

**Machine:** D-type **water-tube** package boiler, natural gas, 10 t/h of saturated steam at 10 bar gauge.

**Why water-tube, not fire-tube.** The three faults worth teaching all happen inside a water-tube: scale
insulates the steel from the water, low water leaves tubes with nothing to cool them, and the steam drum is
where level, foaming and relief meet. Cut open, a D-type shows the whole loop at once (flame, tube wall, two
drums). A fire-tube shell hides its tubes under water and has only one drum to look into.

**Steps (each one test-first in `scripts/validate-boiler.ts`):**
1. `src/lib/boiler/steam.ts`: saturation line, IAPWS SR1-86(1992).
2. `src/lib/boiler/combustion.ts`: methane and air, excess air, CO, flue enthalpy.
3. `src/lib/boiler/solver.ts`: furnace, bank, drum pressure and level, solids, tube metal, trips, relief.
4. `src/lib/machine/blocks/boilerBlock.ts` with a $0 baseline and four Break-It presets.
5. `src/lib/boiler/layout.ts` drives the 3D model, `src/lib/three/boilerSpatial.ts` and the camera views.
6. `/lab/boiler`: Operate only (no Guide, Autopsy or Quiz catalogue yet), universal Gibbs, physics sound.
7. `src/data/boiler/overview.ts`: the scale story, captions only.

**The story.** Scale thinner than a coin. The pressure gauge and steam flow do not move, while the steel
behind the flame passes its limit. The learner predicts which numbers show it.
