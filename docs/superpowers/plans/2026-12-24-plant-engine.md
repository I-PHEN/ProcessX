# Plant engine: shared fluids, and a solver that joins machines

Goal: a plant is a list of machines and pipes written as data, and one solver runs any of them. Proof: the
propylene glycol (PG) plant as data gives today's numbers, and a small steam loop gives the textbook's.
No screens in this piece. `/plant` keeps calling `solvePlant`.

## A stream

What flows in one pipe, and nothing else:

`{ fluid, kmolH per species, tempC, pressureBar, phase, vapourFrac, enthalpyKW }`

- `fluid` names one entry of the fluid registry. Two fluids never mix in one pipe; a machine that takes the
  wrong one is refused.
- Enthalpy travels with the stream, because temperature alone cannot say how much of a boiling mixture is
  steam. Each fluid states its own zero, so only differences within one fluid mean anything.
- A machine may read only the stream. Nothing is passed under the table (see "What this showed", 1).

## A fluid (`src/lib/fluids/`)

Each fluid gives temperature, phase, enthalpy, entropy, density, heat capacity and viscosity from (temperature,
pressure), (enthalpy, pressure), (entropy, pressure) or (boiling, pressure), as far as its machines need them.
It also carries its range, its sources and its zero. Outside the range it throws `OutOfRangeError`: a refusal,
never a clamp.

| Fluid | Model | Range |
|---|---|---|
| `water` | IAPWS-IF97 regions 1, 2 and 4; IAPWS 2008 viscosity | 0 to 800 °C, up to 1000 bar, except the dense region near the critical point (above 350 °C and above the region 2 boundary) |
| `po-hydrolysis` | what the drum and the reactor use today (`flash/thermo.ts`, `cstr/properties.ts`) | 0 to 180 °C, 0.05 to 6 bar |
| `benzene-toluene` | what the column lab uses today (Peng-Robinson, `distillation/thermo/`) | 10 to 200 °C, 0.1 to 10 bar |

Natural gas joins when the compressor lab merges. Its `stateAt` and `stateFromH` already have this shape; that
was agreed with its session.

Water is the one new model. The boiler lab has only the boiling line (IAPWS 1992), and a turbine needs
superheat and entropy. The lab keeps its own equations, so its numbers stay put, and the validator uses them as
an independent check on the new ones.

## A machine (`src/lib/plantEngine/unit.ts`)

`solve({ in, energyInKW, controls }) → { out, energyKW, reactionKW, warnings, result }`

- `energyKW` is what enters through each heat, shaft or electrical port (negative means it leaves). Every
  kilowatt crosses a named port, so nothing can hide. A shaft can be connected like a pipe, so a turbine can
  turn a generator.
- `reactionKW` is heat the chemistry releases, because these fluids do not carry heats of formation.
- `result` is the machine's own full answer, untouched.

It uses the slug and port names of the machine's `MachineBlockSpec`. The block says what a lab shows, the unit
says how it behaves in a plant. A turbine can therefore be solved before it has a lab.

## A plant

`PlantPackSpec` gains two optional lists: `feeds` (what enters from outside) and `loopStarts` (a first guess for
one pipe in every loop). An outlet with no pipe is a product.

## How a plant is solved

1. Check the graph. Every inlet is fed once, every loop has a start, every control exists. Say what is wrong in
   a sentence.
2. Cut the loops at their starts and put the machines in order.
3. Run machines before the loops once, machines in the loops until they settle, machines after them once.
4. A loop is settled when the pipe that was guessed comes back the same to one part in 10⁹. Between rounds the
   next guess uses bounded Wegstein steps: it speeds up a slow loop, damps a swinging one, and may not move a
   flow by more than half or a temperature by more than 30 °C in a round. After 60 rounds it stops and says so.
5. Check mass (each species where nothing reacts) and energy around every machine and the whole plant. A plant
   that does not close is not called solved.

A closed loop, such as a steam cycle, neither gains nor loses water, so its start also sets the flow.

## Tolerances for the PG proof

1. **1 part in 10⁹** against the plant's own four functions called by hand on the same streams. This is the test
   of the engine: order, pipes and bookkeeping add nothing but rounding. All settings, random ones included.
2. **0.1 % and 0.05 °C, and the same alarms,** against `solvePlant` at every setting the app uses. The difference
   has one known cause (next section, 1). 0.1 % is a tenth of the last digit the screens show for flooding.
3. **0.1 % and 0.25 °C, and the same alarms,** at random settings. Where today's column does not close (next
   section, 2), its top temperature, reboiler heat and flooding are noise and are not compared; the rest is.

A nearly empty pipe is judged against the plant's feed: 0.01 % of it, or 0.1 % of its own flow.

## What this showed about today's plant

1. **The cooler and the column are told the reactor's conversion directly.** They use it for density and heat
   capacity. No pipe carries that number: the relief vent and the drum change the mixture on the way. The new
   units work it out from the mixture they are given, which is right. The effect is at most 0.06 % at any
   setting the app uses, and it changes no alarm.
2. **The column's trays do not always close.** The products are right, but the tray-by-tray march runs upward
   from the feed, where a rounding error grows about ten times per tray. Past some point the top tray no longer
   agrees with the overhead product: a change of one part in a billion in boil-up can then move the top
   temperature by 47 °C and the reboiler heat by 13 %. That is so at about half of all random settings. From the
   design point one slider reaches it: more than 37 % sent overhead, boil-up above about 455 kmol/h, or 16 or more
   stages. No setting the app itself uses is affected. The new unit warns when it happens. Not fixed here, because
   the fix (march the upper section downward from the condenser) changes `/plant`.
3. **Three heat capacities for one mixture.** Heat carried by the product is about 14 % lower than its
   temperature and composition imply (606 against 708 kW), so the reboiler heat shown is about 3 % low. The
   energy balance still closes, because it checks the bookkeeping and not the temperature. The engine carries
   today's numbers; correcting them is a separate decision, since it changes what students see.

## Decided against

- **Solving all equations at once.** Faster for big loops, but it needs every machine rewritten as equations and
  says little when it fails. The labs' solvers stay as they are.
- **Choosing where to cut a loop automatically.** The author names the pipe. It is one line of data, and the
  guess has to come from somewhere anyway.
- **A design mode** ("find the flow that gives 100 MW"). A power plant that follows demand will need it, with a
  governor to do it in the plant itself.
- **One shared table of species.** Each fluid keeps the constants its machines were proven with; the validator
  checks that molar masses agree.
- **The dense region near the critical point.** Only supercritical boilers need it.
- **Wrapping every lab now.** The PG machines and the boiler are wrapped because the two proofs need them.
