import type { PlantGibbsUiContext } from './gibbs';
import type { TankSimRunner } from './tankRunner';
import { standingAlarms, type TankId } from './tanks';

/**
 * The tank farm as Gibbs sees it: rounded readings, standing alarms and the product cooler. Read
 * from the live runner when a question is sent, not kept in React state.
 */
export function plantTanksForGibbs(runner: TankSimRunner): PlantGibbsUiContext['tanks'] {
  const st = runner.state;
  const tank = (id: TankId) => {
    const k = st.tanks[id];
    const l = st.loops[id];
    return {
      levelPct: Math.round(k.levelPct),
      setPointPct: l.setPointPct,
      mode: l.mode,
      tuning: l.tuning,
      valvePct: Math.round(k.valvePct),
      inM3h: Number(k.inM3h.toFixed(1)),
      outM3h: Number(k.outM3h.toFixed(1)),
      tempC: Math.round(k.tempC),
    };
  };
  const c = runner.cooler;
  const ci = runner.coolerInputs;
  return {
    plantTimeMin: Math.floor(st.timeS / 60),
    speed: runner.speed,
    t100: tank('t100'),
    t102: tank('t102'),
    standingAlarms: standingAlarms(st)
      .map((a) => `${a.tag}${a.active ? '' : ' (cleared)'}${a.acked ? '' : ' unacked'}`)
      .slice(0, 8),
    e104: {
      productOutC: Number(c.hotOutC.toFixed(1)),
      setPointC: ci.setPointC,
      tv104BypassPct: Math.round(c.valvePct),
      dutyKW: Math.round(c.dutyKW),
      atLimit: c.saturated,
      cwInService: ci.cwAvailable,
    },
  };
}
