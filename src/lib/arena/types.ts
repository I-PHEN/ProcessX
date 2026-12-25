import type { ColorMode3D } from '@/lib/three/types';

export type ArenaMode = 'guide' | 'lab' | 'autopsy' | 'quiz';

/** A part's live values by name, as each lab's knowledge file gives them. */
export type LiveValues = Readonly<Record<string, string | number | boolean>>;

export interface ArenaColorOption {
  id: ColorMode3D;
  label: string;
}

export interface ArenaTeardownStage {
  maxProgress: number;
  label: string;
}

export interface ArenaTeardownPreset {
  label: string;
  value: number;
}

export interface ArenaTeardownConfig {
  title: string;
  stages: ArenaTeardownStage[];
  presets: ArenaTeardownPreset[];
}

export type EquipmentStatus = 'live' | 'next' | 'roadmap';

/** What a machine is for: how the labs are grouped wherever they are listed. */
export type MachineJob = 'move' | 'heat' | 'react' | 'separate' | 'power';

export interface EquipmentCatalogEntry {
  id: string;
  slug: string;
  job: MachineJob;
  tag: string;
  name: string;
  shortTitle: string;
  status: EquipmentStatus;
  statusLabel: string;
  versionLabel: string;
  systemSummary: string;
  physicsSummary: string;
  autopsySummary: string;
  href: string;
  availableInLab: boolean;
  /**
   * 'free': open to everyone and featured on the home page.
   * 'account': opens after a free sign-in (only once accounts are switched on).
   */
  access: 'free' | 'account';
}
