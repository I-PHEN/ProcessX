# "Keep the lights on": a steam power station at `/power`

Second whole plant. A 40 MW station on one bank of a river, a small night city on the other. Fire, steam, spin,
light: you see the whole chain, and then you run it for one evening. The city's windows are the score.

## Physics (`src/lib/power/`, no React)

- `air.ts`: moist air, wet-bulb, and a cooling tower by effectiveness-NTU (Braun 1989). Steam pressure curves
  come from IF97.
- `station.ts`: the steady station. `rankinePack` in the plant engine, 80 bar and 510 °C, 84 % turbine, 88 % boiler.
  The tower sets the cold water, the cold water sets the condenser, the condenser sets the power: iterated until
  it settles. Inputs: fire (%) and air temperature.
- `evening.ts`: the game. State: fire lag, drum pressure (stored heat), drum water, turbine valve, frequency
  (swing equation), six districts. Protection drops districts at 49.0 Hz and below, the relief valve opens at
  87 bar, and the station trips on overpressure, low water, overspeed or underspeed. Seeded; fixed 20 ms steps.
- **One honest cheat, stated on screen and in the code:** four hours of evening fit in 100 seconds, so everything
  slow in the boiler (stored heat, water, fire lag) runs 10 times faster than a real drum boiler. The shaft and
  the grid run at real speed.
- `share.ts`: score, medals, the reason the lights went out, share text and link (`/power?evening=N` is the same evening).
- `scripts/validate-power.ts` holds all of it.

## Scene (`src/components/three/models/power/`)

One night scene inside the shared `<Canvas>`: `PowerStation.tsx` (machines), `CityNight.tsx` (city, river,
sky, power lines), `powerGeometry.ts`, `powerShaders.ts`, `layout.ts`. The boiler is the B-101 model, scaled, so its
lab shows the same machine. One mutable `live` object is written by the page's loop and read in `useFrame`; React
never re-renders per frame. The city is one instanced mesh with a window shader; each district has a "lit" uniform.
Drawn at about a quarter of real size, not 1:1.

## Screen (`src/components/power/`)

Always dark, whatever the site theme. Explore: tap a machine, camera closer, one card. Boiler, pump and condenser
open their labs; tower, turbine and generator have one control of their own. Flow shows the loop. "Run the
evening" starts the game: one big fire slider, six district buttons, and a spare-pump button when it is needed.

## Order

Physics and validator → scene → screen → game and end card → real screenshots, phone, frame rate → story if time.

## Left out on purpose

Labs for turbine, generator and tower; reheat and feed heaters (they add 4 to 6 points of efficiency);
online ranking; day view.
