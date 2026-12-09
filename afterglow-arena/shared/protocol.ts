import type { OpId } from './ops';
import type { BumperEnt, Cmd, StreamEnt, WaveEnt } from './sim';

export type Phase = 'lobby' | 'countdown' | 'playing' | 'ended';
export const SPEC = 2;

export interface LobbyPlayer { id: number; name: string; team: number; op: OpId; bot: boolean; conn: boolean; host: boolean; k: number; d: number; dmg: number; cap: number }
export interface RoomState {
  code: string; phase: Phase; players: LobbyPlayer[]; difficulty: number;
  winner: number; scores: [number, number]; round: number;
}
export interface ServerInfo { lan: string[]; port: number; publicUrl: string }

export type ClientMsg =
  | { t: 'hello'; mode: 'create' | 'join'; code?: string; name: string; token?: string }
  | { t: 'lobby'; team?: number; op?: OpId; name?: string }
  | { t: 'set'; difficulty: number }
  | { t: 'start' }
  | { t: 'rematch'; swap: boolean }
  | { t: 'toLobby' }
  | { t: 'in'; c: Cmd[] }
  | { t: 'act'; a: 'slip' | 'ult' }
  | { t: 'act'; a: 'bumper'; x: number; y: number; z: number; dir: number }
  | { t: 'dbg'; on: boolean }
  | { t: 'ping'; c: number };

// flags
export const F = { ALIVE: 1, GROUND: 2, RIDE: 4, REC: 8, CAST: 16, SURF: 32, PROT: 64 };

/** [id,x,y,z,yaw,pitch,hp,flags,vx,vz,ult] */
export type SnapPlayer = number[];
/** events are compact tuples; first element is the kind */
export type Ev = (string | number)[];

export interface Snap {
  t: 's'; k: number; st: number; ack: number;
  /** own body: x,y,z,vx,vy,vz,grounded,bumpCd */
  me: number[] | null;
  /** own timers: fireCd, abilCd, ult, recT, castT, respawnT */
  mine: number[] | null;
  p: SnapPlayer[];
  /** pinballs: id,x,y,z */
  pb: number[][];
  /** s0,s1,owner,capTeam,capProg,n0,n1,overtime,fuse,timeLeft,unlockLeft,phaseT */
  m: number[];
  ev: Ev[];
}
export interface EntsMsg { t: 'ents'; s: StreamEnt[]; b: BumperEnt[]; w: WaveEnt[] }
export interface DbgMsg { t: 'dbg'; bots: { id: number; path: number[]; mode: string }[]; fails: { x: number; y: number; z: number; who: string; to: string; age: number }[] }

export type ServerMsg =
  | { t: 'welcome'; id: number; token: string; code: string; info: ServerInfo }
  | { t: 'room'; r: RoomState }
  | { t: 'err'; msg: string }
  | { t: 'pong'; c: number; st: number }
  | Snap | EntsMsg | DbgMsg;
