export declare const ADAPTER_PROTOCOL: 'fuckpilot.adapter.v1';

export type AdapterSchema = typeof ADAPTER_PROTOCOL;
export type SupportLevel = 'full' | 'listen-only' | 'experimental';
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface SessionIdentity {
  adapter?: string;
  sessionId?: string;
}

export interface UserItem {
  kind: 'user';
  text: string;
  id?: string;
  ts?: number;
  human?: boolean;
  fromFuckPilot?: boolean;
}

export interface AssistantItem {
  kind: 'assistant' | 'system';
  text: string;
  id?: string;
  ts?: number;
  fromFuckPilot?: boolean;
}

export interface ToolItem {
  kind: 'tool';
  name: string;
  id?: string;
  ts?: number;
  input?: JsonValue;
  workdir?: string;
  output?: unknown;
  pending?: boolean;
  isError?: boolean;
  exitCode?: number;
  status?: string;
  errorCode?: string | number;
  httpStatus?: number;
}

export interface RuntimeItem {
  kind: 'runtime';
  status: 'workspace_initializing' | 'workspace_ready' | 'quota_exhausted' | 'quota_restored';
  ts?: number;
}

export type TurnItem = UserItem | AssistantItem | ToolItem | RuntimeItem;

export interface TurnEnvelope extends SessionIdentity {
  schema?: AdapterSchema;
  turnId?: string;
  agentName?: string;
  cwd?: string;
  platform?: string;
  model?: string;
  title?: string;
  continuation?: boolean;
  forced?: boolean;
  delivery?: 'sync' | 'queue';
  items: TurnItem[];
}

export interface ExecutionBlocker {
  kind: string;
  operation: string;
}

export interface TurnResult {
  schema: AdapterSchema;
  ok: true;
  action: 'roast' | 'pass';
  message: string;
  reason: string;
  recordId: string | null;
  blocker?: ExecutionBlocker;
  guidance?: string;
  notify?: boolean;
  reviewed?: boolean;
  strict?: boolean;
  kind?: string;
  feedback?: { mode: 'queue'; pending: number };
}

export interface FeedbackItem {
  id: string;
  text: string;
  recordId: string | null;
  lang: string;
  createdAt: number;
}

export interface PollResult {
  schema: AdapterSchema;
  ok: true;
  adapter: string;
  sessionId: string;
  stopped: boolean;
  stoppedAt: number | null;
  items: FeedbackItem[];
}

export interface AcknowledgeOptions extends SessionIdentity, RequestOptions {
  delivered?: boolean;
  via?: string;
  error?: string;
}

export interface AcknowledgeResult {
  schema: AdapterSchema;
  ok: true;
  acknowledged: string[];
  missing: string[];
}

export interface SessionStatus {
  schema: AdapterSchema;
  ok: true;
  adapter: string;
  sessionId: string;
  present: boolean;
  stopped: boolean;
  stoppedAt: number | null;
  feedback: FeedbackItem[];
  blockers: ExecutionBlocker[];
}

export interface SessionControlResult {
  schema: AdapterSchema;
  ok: true;
  adapter: string;
  sessionId: string;
  stopped: boolean;
  discarded: number;
  stoppedAt: number | null;
}

export interface ProtocolDescriptor {
  ok: true;
  schema: AdapterSchema;
  schemaDocument: Record<string, unknown>;
  supportLevels: SupportLevel[];
  fullSupportCapabilities: Array<'listen' | 'roast' | 'feedback' | 'safeStop'>;
  features: Record<string, boolean>;
  endpoints: string[];
}

export interface FuckPilotClientOptions extends SessionIdentity {
  baseUrl?: string;
  token: string;
  agentName?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export interface FuckPilotErrorOptions {
  code?: string;
  status?: number;
  details?: unknown;
  cause?: unknown;
}

export declare class FuckPilotError extends Error {
  code: string;
  status: number;
  details: unknown;
  constructor(message: string, options?: FuckPilotErrorOptions);
}

export interface FeedbackLoopOptions extends SessionIdentity {
  deliver: (text: string, item: FeedbackItem) => boolean | Promise<boolean>;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  via?: string;
  onError?: (error: unknown, item: FeedbackItem) => void | Promise<void>;
}

export interface FeedbackLoopResult {
  reason: 'aborted' | 'session_stopped' | 'delivery_paused';
  delivered: number;
}

export declare class FuckPilotClient {
  readonly baseUrl: string;
  readonly adapter?: string;
  readonly sessionId?: string;
  readonly agentName?: string;
  readonly timeoutMs: number;
  constructor(options: FuckPilotClientOptions);
  protocol(options?: RequestOptions): Promise<ProtocolDescriptor>;
  submitTurn(envelope: TurnEnvelope, options?: RequestOptions): Promise<TurnResult>;
  pollFeedback(session?: SessionIdentity, options?: RequestOptions): Promise<PollResult>;
  acknowledge(feedbackIds: string[], options?: AcknowledgeOptions): Promise<AcknowledgeResult>;
  getSessionStatus(session?: SessionIdentity, options?: RequestOptions): Promise<SessionStatus>;
  stopSession(session?: SessionIdentity, options?: RequestOptions): Promise<SessionControlResult>;
  resumeSession(session?: SessionIdentity, options?: RequestOptions): Promise<SessionControlResult>;
  startFeedbackLoop(options: FeedbackLoopOptions): Promise<FeedbackLoopResult>;
}

export declare function createClient(options: FuckPilotClientOptions): FuckPilotClient;
