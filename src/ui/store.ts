import { useSyncExternalStore } from 'react';

export type Quality = 'high' | 'performance';
export interface HudState {
  phase: 'loading' | 'title' | 'play'; error: string;
  mp: number; sel: number; cd: number[]; // cooldown remaining as 0..1
  felled: number; total: number; slain: number; foes: number; combo: number; comboLeft: number; best: number;
  lock: { x: number; y: number; name: string; left: number } | null;
  focus: boolean; captured: boolean; help: boolean; quality: Quality; muted: boolean; fps: number; deny: number; mending: boolean; touch: boolean;
}
let state: HudState = {
  phase: 'loading', error: '', mp: 100, sel: 0, cd: [0, 0, 0, 0, 0, 0], felled: 0, total: 1, slain: 0, foes: 0, combo: 0, comboLeft: 0, best: 0,
  lock: null, focus: false, captured: false, help: false, quality: 'high', muted: false, fps: 60, deny: 0, mending: false, touch: false,
};
const subs = new Set<() => void>();
export const getHud = () => state;
export function setHud(p: Partial<HudState>) { state = { ...state, ...p }; subs.forEach((f) => f()); }
export const useHud = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), getHud);
