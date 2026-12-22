import { z } from 'zod';

/** Snapshot of the live procedural physics audio channel sent to Gibbs. */
export const GibbsPhysicsAudioSchema = z.object({
  enabled: z.boolean(),
  signature: z.string().max(140),
  alertLevel: z.enum(['calm', 'caution', 'alarm']),
});

export type GibbsPhysicsAudioState = z.infer<typeof GibbsPhysicsAudioSchema>;

export interface GibbsEnvironmentSnapshot {
  mode: string;
  workbenchTab?: string;
  drawerOpen: boolean;
  inspectorOpen?: boolean;
  cinemaMode?: boolean;
  viewingBaseline?: boolean;
  hasBaseline?: boolean;
  shellMode: string;
  colorMode: string;
  activePresetId: string;
  selectedPartId?: string | null;
  overlays: {
    flowPath: boolean;
    heatPath: boolean;
    isolate: boolean;
    ghost?: boolean;
    pidTags?: boolean;
    explode: number;
  };
  physicsAudio?: GibbsPhysicsAudioState;
  ar?: {
    supported: boolean;
    active: boolean;
  };
}

/**
 * Formats a concise, accurate UI + acoustic awareness summary for Gibbs's system prompt
 * so Gibbs knows every button/overlay state currently on screen and in the user's speakers.
 */
export function formatGibbsEnvironmentPrompt(env: GibbsEnvironmentSnapshot): string {
  const activeOverlays: string[] = [];
  if (env.overlays.flowPath) activeOverlays.push('flow');
  if (env.overlays.heatPath) activeOverlays.push('heat');
  if (env.overlays.isolate) activeOverlays.push('isolate');
  if (env.overlays.ghost) activeOverlays.push('ghost');
  if (env.overlays.pidTags) activeOverlays.push('pid-tags');
  if (env.overlays.explode > 0.02) activeOverlays.push(`teardown ${Math.round(env.overlays.explode * 100)}%`);

  const lines: string[] = [
    `LIVE INTERFACE STATE: mode=${env.mode}${env.workbenchTab ? `, tab=${env.workbenchTab}` : ''}, workbench=${env.drawerOpen ? 'open' : 'closed'}${env.inspectorOpen !== undefined ? `, inspector=${env.inspectorOpen ? 'open' : 'closed'}` : ''}, fullView=${env.cinemaMode ? 'on' : 'off'}, baseline=${env.viewingBaseline ? 'viewing' : env.hasBaseline ? 'pinned' : 'none'}.`,
    `3D VIEW: shell=${env.shellMode}, color=${env.colorMode}, camera=${env.activePresetId}, selectedPart=${env.selectedPartId ?? 'none'}, overlays=${activeOverlays.length > 0 ? activeOverlays.join(', ') : 'none'}.`,
  ];

  if (env.physicsAudio) {
    if (env.physicsAudio.enabled) {
      lines.push(
        `LIVE PHYSICS AUDIO: ON (${env.physicsAudio.alertLevel}) — the user is currently hearing "${env.physicsAudio.signature}". Reference what they hear when explaining faults, or mute it with physicsAudioEnabled=false if asked.`,
      );
    } else {
      lines.push(
        `LIVE PHYSICS AUDIO: OFF — live synthesized sound available: "${env.physicsAudio.signature}" (${env.physicsAudio.alertLevel}). You can turn it on with physicsAudioEnabled=true whenever the user asks to hear the equipment or when hearing a fault (cavitation gravel, tray flooding chug, PSV shriek) helps explain what is happening.`,
      );
    }
  }

  if (env.ar) {
    lines.push(
      env.ar.active
        ? 'TABLETOP AR: ACTIVE — the user is viewing the live T-101 cutaway on their desk in Android WebXR.'
        : env.ar.supported
          ? 'TABLETOP AR: AVAILABLE (Android Chrome WebXR supported) — you can launch tabletop AR with openAr=true if the user asks to place this unit on their desk.'
          : 'TABLETOP AR: Android Chrome only on this device — calling openAr=true opens the AR info & interactive 3D cutaway sheet.',
    );
  }

  return lines.join('\n');
}
