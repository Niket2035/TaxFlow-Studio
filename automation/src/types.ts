export interface Client {
  id: string;
  name: string;
  pan: string;
  password: string;
  dob?: string;
  email?: string;
  mobile?: string;
}
export type RunKind = '26as' | 'ais-tis';
export type LogLevel = 'info' | 'success' | 'warn' | 'error';
export type ClientStatus = 'pending' | 'running' | 'done' | 'failed' | 'stopped';
export interface LogEvent { time: string; level: LogLevel; message: string; clientId?: string }

export interface RunOptions {
  clients: Client[];
  assessmentYear: string; // "2026-27"
  outputDir: string;
  headless: boolean;
  kind?: RunKind;
  unlockPdfs?: boolean;
  signal?: AbortSignal;
  onLog: (e: LogEvent) => void;
  onStatus: (clientId: string, s: ClientStatus) => void;
}
