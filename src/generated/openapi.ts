/* eslint-disable */
/* tslint:disable */
// @ts-nocheck
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

export interface ObserverPollingSettings {
  /** @default false */
  enabled: boolean;
  /**
   * HTTPS analyzer base URL or empty for local mode
   * @maxLength 95
   */
  url: string;
  /** Enabled MC2MQTT broker name or empty for policy selection */
  broker: string;
  /**
   * Empty selects one eligible radio per target. A named radio is used exclusively while registered; removing it restores automatic selection.
   * @default ""
   */
  radio: string;
  /** @default false */
  requests: boolean;
  /**
   * @min 30
   * @max 1440
   * @default 60
   */
  interval_minutes: number;
  /** @default 6 */
  status_hours: 1 | 3 | 6 | 12 | 24;
  /**
   * @min 1
   * @max 8
   * @default 8
   */
  limit: number;
  /** @default false */
  gps: boolean;
  /**
   * @maxItems 8
   * @uniqueItems true
   */
  targets: string[];
}

export interface ObserverPollingResponse {
  success: boolean;
  data: ObserverPollingSnapshot;
}

export interface ObserverPollingSnapshot {
  revision: string;
  settings: ObserverPollingSettings;
  brokers: string[];
  radios: string[];
  state: string;
  detail: string;
  /** Public device polling key */
  poll_key: string | null;
  active_broker: string | null;
  targets: {
    key: string;
    requested: boolean;
    /** Local target state. login_timeout means no valid login reply; password_paused means two timeouts put the supplied password version on hold. Neither proves rejection. */
    state: string;
    /** Unix seconds */
    last_attempt: number | null;
    /** Unix seconds */
    last_ok: number | null;
    misses: number;
    role: string;
  }[];
  /** @maxItems 32 */
  history: {
    key: string;
    /** Unix seconds */
    at: number;
    /** Local attempt result. login_timeout means no valid login reply, no_reply means no reading, and send_failed means the send was not confirmed. MQTT claims use a separate set of states. */
    state: string;
    method: string;
    /** Local radio selected for this attempt */
    radio?: string;
    battery_mv?: number;
    temperature_c?: number;
    /** Local RSSI of the received reply in dBm */
    rssi?: number;
    /** Local SNR of the received reply in dB */
    snr?: number;
    uptime_secs?: number;
  }[];
}

export interface PasswordStorageResponse {
  success: boolean;
  data: {
    enabled: boolean;
    can_enable: boolean;
    sign_in_required?: boolean;
    /** Commit succeeded but a live ACL refresh needs a service restart. */
    restart_required?: boolean;
    credentials: {
      path: string;
      kind: 'plaintext' | 'empty' | 'hashed' | 'invalid';
      utf8_bytes: number | null;
      limit: 15;
    }[];
    checks: {
      code: string;
      passed: boolean;
    }[];
    errors: {
      code: string;
      path: string;
      limit: 15;
    }[];
    warnings: string[];
  };
}

export interface RadioLeaseStatus {
  protocol_version?: 2;
  /** Only returned to the authenticated principal that acquired the lease. */
  lease_id?: string | null;
  error_code?: string | null;
  /** Allowlisted native hardware wiring and RF fields only; no credentials. */
  hardware?: object;
  /** Whether this repeater's radio can be lent out. */
  supported?: boolean;
  /** Why not, when `supported` is false. */
  reason?: string;
  state?: 'idle' | 'acquiring' | 'leased' | 'restoring' | 'restore_failed';
  holder?: string | null;
  expires_at?: number | null;
  /** @example "sx1262" */
  radio_type?: string;
  /** @example [30,300] */
  ttl_range_s?: number[];
}

export interface RadioLease {
  lease_id?: string;
  holder?: string;
  /** Unix time the lease expires unless renewed. */
  expires_at?: number;
  ttl_s?: number;
  radio_type?: 'sx1262' | 'sx1262_ch341';
  /**
   * Allowlisted `radio_type`, `sx1262`, `radio` and (for CH341) `ch341`
   * wiring and RF fields, so the holder can open the chip itself. No credentials.
   */
  hardware?: Record<string, any>;
}

export interface RadioLeaseError {
  /** @example false */
  success?: boolean;
  error?: string;
  error_code?:
    | 'confirmation_required'
    | 'invalid_holder'
    | 'unsupported_radio'
    | 'lease_held'
    | 'lease_busy'
    | 'radio_busy'
    | 'suspend_failed'
    | 'lease_not_found'
    | 'lease_expired'
    | 'lease_owner_mismatch'
    | 'radio_close_required'
    | 'lease_protocol_required'
    | 'plugin_manager_unavailable'
    | 'operation_pending'
    | 'restore_failed'
    | 'lease_checkpoint_error';
}

export interface MCPActivityEntry {
  /**
   * @format int64
   * @min 1
   */
  id: number;
  /** Unix seconds at request admission, retaining fractional precision; recording_state reports durability. */
  created_at: number;
  /** Unix seconds of the captured metadata/outcome update, retaining fractional precision. */
  updated_at: number;
  /**
   * Verified dedicated grant identifier when actor_verified is true; otherwise the fixed unverified-client sentinel. Never a bearer secret.
   * @maxLength 128
   */
  actor_id: string;
  /** @maxLength 128 */
  actor_name: string;
  actor_verified: boolean;
  kind: 'read' | 'control' | 'protocol' | 'transport';
  /** Fixed known operation label; unknown client-supplied names are never retained. */
  tool:
    | 'apply_radio_changes'
    | 'get_neighbor_links'
    | 'get_radio_capabilities'
    | 'get_radio_configuration'
    | 'get_radio_diagnostics'
    | 'get_repeater_settings'
    | 'get_repeater_status'
    | 'get_sensor_readings'
    | 'get_traffic_summary'
    | 'http.connect'
    | 'http.delete'
    | 'http.get'
    | 'http.head'
    | 'http.options'
    | 'http.other'
    | 'http.patch'
    | 'http.post'
    | 'http.put'
    | 'http.trace'
    | 'mcp.cancelled'
    | 'mcp.complete'
    | 'mcp.discover'
    | 'mcp.initialize'
    | 'mcp.initialized'
    | 'mcp.invalid_request'
    | 'mcp.logging_level'
    | 'mcp.ping'
    | 'mcp.progress'
    | 'mcp.prompts_get'
    | 'mcp.prompts_list'
    | 'mcp.resource_templates_list'
    | 'mcp.resources_list'
    | 'mcp.resources_read'
    | 'mcp.resources_subscribe'
    | 'mcp.resources_unsubscribe'
    | 'mcp.response'
    | 'mcp.roots_changed'
    | 'mcp.tools_list'
    | 'mcp.unknown_method'
    | 'mcp.unknown_tool'
    | 'preview_radio_changes'
    | 'query_packets'
    | 'restart_repeater'
    | 'send_advert'
    | 'set_duty_cycle'
    | 'set_repeater_mode'
    | 'update_radio_settings'
    | 'update_repeater_settings';
  /** @maxItems 32 */
  targets: string[];
  summary: string[];
  status:
    | 'completed'
    | 'applied'
    | 'saved'
    | 'accepted'
    | 'scheduled'
    | 'rejected'
    | 'failed'
    | 'unknown';
  saved: boolean | null;
  applied: boolean | null;
  scheduled: boolean | null;
  restart_required: boolean;
  error_code: string | null;
  /** Durability of every field in this displayed row; pending activity is visible in bounded RAM and may be lost on power loss. */
  recording_state: 'pending' | 'durable' | 'uncertain';
}

export interface MCPActivityResponse {
  success: boolean;
  data: {
    /** In-memory recording evidence for this listener lifetime, not a guarantee of lossless history. Null availability means no observation; the count includes failed admission or unconfirmed final writes and resets with the listener. */
    recording: {
      available: boolean | null;
      /**
       * @min 0
       * @max 2147483647
       */
      unconfirmed_requests: number;
      basis: 'current-listener';
      /** Present only while an owned buffering listener exists; owner GET never starts a writer. */
      buffered?: true;
      /**
       * @min 0
       * @max 256
       */
      pending_requests?: number;
      /**
       * Healthy oldest-dirty flush target, not a hard power-loss bound.
       * @min 0
       */
      flush_interval_seconds?: number;
      /** @min 0 */
      oldest_pending_age_seconds?: number;
      failure_code?: 'temporarily_unavailable' | 'state_invalid' | null;
      /**
       * Nonsecret listener-buffer generation; discard pending pages/cursors when it changes.
       * @maxLength 128
       */
      generation?: string;
    };
    /** @maxItems 50 */
    entries: MCPActivityEntry[];
    has_more: boolean;
    /**
     * @format int64
     * @min 1
     */
    next_before_id: number | null;
  };
}

export interface MCPAgentToken {
  id: string;
  /** @maxLength 128 */
  name: string;
  access: 'read_only' | 'read_write';
  scope: 'openhop:read' | 'openhop:read openhop:write';
  /**
   * UTC Unix seconds; fractional precision is valid
   * @format double
   */
  created_at: number;
  /**
   * UTC Unix seconds
   * @format double
   */
  expires_at: number;
  /**
   * UTC Unix seconds, or null before first use
   * @format double
   */
  last_used_at: number | null;
}

export interface MCPRuntime {
  state: 'disabled' | 'starting' | 'running' | 'failed' | 'stopping' | 'stopped' | 'unavailable';
  reason: string;
  effective_endpoint: string | null;
  restart_required: boolean;
}

/** Safe desired-state settings from YAML. Enablement remains YAML-only. The owner connection editor can save only host/public_url and requires restart. Raw agent tokens are runtime state, never configuration fields. */
export interface MCPSettings {
  /** @default false */
  enabled?: boolean;
  /**
   * Native listener bind address; MCP enforces local-network socket-peer admission
   * @default "0.0.0.0"
   */
  host?: string;
  /**
   * @min 1
   * @max 65535
   * @default 8001
   */
  port?: number;
  /** @default "/mcp" */
  path?: string;
  /**
   * Optional canonical agent-reachable MCP URL override. Empty means automatic local-LAN detection at startup; runtime.effective_endpoint is the current usable URL. The setting name does not imply public hosting.
   * @maxLength 2048
   * @default ""
   */
  public_url?: string;
  /**
   * Optional extra actual LAN socket-peer prefixes; IPv4 /8-/32 or IPv6 /16-/128, excluding unspecified/multicast networks. Built-in private, loopback and CGNAT ranges are already admitted. Not a WAN forwarding allowance.
   * @maxItems 64
   * @default []
   */
  additional_lan_cidrs?: string[];
  /**
   * @maxItems 64
   * @default []
   */
  allowed_origins?: string[];
  permissions?: MCPPermissionsConfig;
  limits?: MCPLimitsConfig;
}

export interface MCPSettingsResponse {
  success: boolean;
  data: {
    /** Safe desired-state settings from YAML. Enablement remains YAML-only. The owner connection editor can save only host/public_url and requires restart. Raw agent tokens are runtime state, never configuration fields. */
    settings: MCPSettings;
    runtime: MCPRuntime;
  };
}

export interface MCPConnectionSaveResponse {
  success: boolean;
  error?: string;
  error_code?: string;
  data: {
    /** Safe desired-state settings from YAML. Enablement remains YAML-only. The owner connection editor can save only host/public_url and requires restart. Raw agent tokens are runtime state, never configuration fields. */
    settings: MCPSettings;
    runtime: MCPRuntime;
    /** Known persistence, not proof that a service restart occurred. Can be true in a save_unconfirmed error result. */
    saved: boolean;
  };
}

export interface ConfigImportRequest {
  /** Supported sections merge shallowly; nested MCP permissions/limits mappings replace their previous mappings. */
  config: {
    mcp?: MCPConfig;
    [key: string]: any;
  };
  /**
   * Legacy request field; does not automatically restart MCP. Inspect restart_required and restart explicitly.
   * @default false
   */
  restart_after?: boolean;
}

export interface ConfigImportResult {
  success: boolean;
  saved?: boolean;
  message?: string;
  /** MCP validation exposes only a safe field/rule diagnostic. */
  error?: string;
  /** Stable invalid_mcp_* field code for MCP validation failures. */
  error_code?: string;
  sections_updated?: string[];
  /** True for imported MCP settings; saved desired state is not applied to the running listener. */
  restart_required?: boolean;
}

/** TCP token presence in the current configuration, not modem connectivity or authentication success. No token values are returned. */
export interface ModemTcpTokenStatus {
  /** Token configured in the top-level modem_tcp section, used for single-radio operation. */
  top_level: boolean;
  /** Effective token presence by TCP radio ID after applying defaults and explicit overrides. */
  by_radio: Record<string, boolean>;
}

/** Safe loaded-YAML opt-in plus optional-listener lifecycle and effective validated endpoint/groups. No credentials or raw exceptions. */
export interface MCPHealth {
  /**
   * True only when mcp.enabled is explicitly true in the loaded YAML configuration. Controls WebUI tab visibility independently of listener readiness.
   * @default false
   */
  enabled: boolean;
  state: 'disabled' | 'starting' | 'running' | 'failed' | 'stopping' | 'stopped';
  reason:
    | 'disabled'
    | 'starting'
    | 'ready'
    | 'invalid_config'
    | 'missing_dependency'
    | 'startup_failed'
    | 'bind_failed'
    | 'auth_state_unavailable'
    | 'listener_failed'
    | 'listener_stopped'
    | 'startup_cancelled'
    | 'resource_close_failed'
    | 'stopping'
    | 'stopped';
  /** Validated agent connection URL of the currently running listener, automatically resolved or explicitly overridden; null otherwise. */
  effective_endpoint: string | null;
  /** @maxItems 1 */
  capability_groups: 'monitoring'[];
}

export type MCPConfig = MCPSettings;

export interface MCPPermissionsConfig {
  /**
   * Enables authenticated MCP tool admission. Write tools additionally require a Read/write token.
   * @default true
   */
  monitoring?: boolean;
}

export interface MCPLimitsConfig {
  /**
   * @min 1
   * @max 32
   * @default 4
   */
  max_concurrent_calls?: number;
  /**
   * @min 0
   * @max 128
   * @default 4
   */
  max_pending_calls?: number;
  /**
   * @min 1
   * @max 120
   * @default 15
   */
  request_timeout_seconds?: number;
  /**
   * @min 1
   * @max 60
   * @default 8
   */
  auth_request_timeout_seconds?: number;
  /**
   * @min 1
   * @max 32
   * @default 4
   */
  max_concurrent_auth_requests?: number;
  /**
   * @min 1
   * @max 4096
   * @default 128
   */
  max_agent_tokens?: number;
  /**
   * Hard release ceiling for returned monitoring rows.
   * @min 1
   * @max 200
   * @default 200
   */
  max_rows?: number;
  /**
   * Maximum query duration, not a guarantee of retained history.
   * @min 1
   * @max 168
   * @default 168
   */
  max_history_hours?: number;
  /**
   * @min 1024
   * @max 1048576
   * @default 65536
   */
  max_request_bytes?: number;
  /**
   * @min 1024
   * @max 1048576
   * @default 65536
   */
  max_response_bytes?: number;
}

export interface ReleaseNotes {
  schema_version: 1;
  /** Stable identifier persisted as seen by the browser */
  id: string;
  version: string;
  core_version: string;
  content: {
    en: ReleaseContent;
    de: ReleaseContent;
  };
  contributors: {
    login: string;
    url: string;
  }[];
  /** External GitHub HTTPS links are rendered only after client validation */
  changelog_url: string;
}

export interface ReleaseContent {
  summary: string;
  highlights: {
    /** Known icon IDs are languages, mobile, radio and features; others use a generic icon */
    id: string;
    title: string;
    description: string;
  }[];
  fixes: string[];
  changes: {
    text: string;
    url?: string;
  }[];
  thanks: string;
}

export interface NetworkUsageInterface {
  /** Interface name in the current network namespace. */
  source: string;
  name: string;
  /**
   * @format int64
   * @min 0
   */
  upload_bytes: number;
  /**
   * @format int64
   * @min 0
   */
  download_bytes: number;
  /**
   * Always zero for interface counters.
   * @format int64
   * @min 0
   */
  messages: number;
}

export interface NetworkUsageBroker {
  /** Opaque hash of nonsecret endpoint identity and broker name; independent of broker list ordering and credentials. Renaming a broker starts a new source. */
  source: string;
  /** Configured broker label (Glass telemetry has its own label). */
  name: string;
  /**
   * Locally accepted payload bytes only; not transport bytes or broker acknowledgement.
   * @format int64
   * @min 0
   */
  upload_bytes: number;
  /**
   * @format int64
   * @min 0
   */
  messages: number;
}

/** Locally accepted outgoing message counts and UTF-8 payload bytes for this broker connection. Reset on connection recreation or service restart, not on a normal reconnect. Excludes topics, protocol overhead, retries and Glass's separate client; accepted messages are not guaranteed delivered. */
export interface MqttSentCounters {
  /** @min 0 */
  messages: number;
  /** @min 0 */
  payload_bytes: number;
}

export interface NetworkUsage {
  /**
   * Effective rolling duration in hours.
   * @min 1
   * @max 168
   */
  hours: number;
  /**
   * Compatibility duration equal to hours / 24; fractional for subday windows.
   * @min 0.041666666666666664
   * @max 7
   */
  days: number;
  /** Inclusive effective UNIX seconds, minute aligned. */
  start: number;
  /** Exclusive effective UNIX seconds, minute aligned; excludes current minute. */
  end: number;
  bucket_seconds: 60;
  /** Earliest retained fully observed minute, not a guarantee of continuous coverage after that point. Null until one full minute is recorded. */
  available_since: number | null;
  /** True if any requested minute lacks certified collection coverage. Partial totals are observed lower bounds, not zero-filled estimates. */
  partial: boolean;
  scope: string;
  /** Best-effort current Linux main-table default-route recommendation, equal to a returned interfaces source whose NIC is currently up and nonloopback. Null for unavailable discovery, ambiguous routes, differing IPv4/IPv6 defaults or no matching source. Not a policy-routing or carrier-billing determination. Use only for initial selection; never override a manual selection. */
  default_interface: string | null;
  /** Observed sources separately; do not sum overlapping interfaces automatically. */
  interfaces: NetworkUsageInterface[];
  mqtt: {
    brokers: NetworkUsageBroker[];
    /**
     * @format int64
     * @min 0
     */
    upload_bytes: number;
    /**
     * @format int64
     * @min 0
     */
    messages: number;
  };
  collection: {
    running: boolean;
    /** Last successful interface sample UNIX seconds; null before first success. */
    last_sample: number | null;
    /** Sanitized collection/persistence error, never connection details or credentials. */
    error: string | null;
  };
}

/** One snapshot's local, bounded measurement metadata; identity is configured sensor name plus source-path id. */
export interface SensorMetricDescriptor {
  /** RFC6901 JSON Pointer relative to the plugin's source field mapping (modem stats JSON or parsed VE.Direct text labels). */
  id: string;
  source_path: string;
  /** Exact key in the flat data object; generic keys begin with modem:. */
  data_key: string;
  label: string;
  unit: string | null;
  kind: 'number' | 'boolean';
  category: 'measurement' | 'diagnostic' | 'configuration' | 'status';
  available: boolean;
  reason?: 'null' | 'missing' | 'source_unavailable' | 'invalid' | 'read_failed';
}

export interface SensorReading {
  name: string;
  type: string;
  ok: boolean;
  /** @format date-time */
  timestamp: string;
  /** Flat plugin-specific values. Discovered modem values may be null when unavailable; historical fields may be omitted. */
  data: Record<string, any>;
  error?: string;
  /** Optional snapshot descriptors; absent for unchanged plug-ins. No sensor history or RF telemetry implied. */
  metrics?: SensorMetricDescriptor[];
}

export interface SensorSummary {
  enabled?: boolean;
  poll_interval_seconds?: number;
  configured?: number;
  loaded?: number;
  running?: boolean;
  readings?: SensorReading[];
}

export interface AirtimeBucket {
  /** Unix start of the bucket, floored to bucket_seconds. */
  timestamp?: number;
  /** Receive time-on-air in this bucket, in milliseconds. */
  rx_ms?: number;
  /** Transmit time-on-air in this bucket, in milliseconds. */
  tx_ms?: number;
  rx_count?: number;
  tx_count?: number;
}

/** Air settings this radio's time-on-air was computed with. A null field means the setting could not be read; airtime is reported as zero rather than estimated from a default that was never on the air. */
export interface AirtimeRadioProfile {
  frequency_hz?: number | null;
  bandwidth_hz?: number | null;
  spreading_factor?: number | null;
  /** Coding-rate denominator (5 = 4/5 ... 8 = 4/8). */
  coding_rate?: number | null;
  preamble_length?: number | null;
}

export interface PluginStatus {
  /** @example "openhop.nomad" */
  id?: string;
  name?: string;
  version?: string;
  enabled?: boolean;
  state?: 'DISABLED' | 'STOPPED' | 'STARTING' | 'RUNNING' | 'STOPPING' | 'FAILED';
  pid?: number | null;
  has_runtime?: boolean;
  has_ui?: boolean;
  ui_entry?: string | null;
  data_dir?: string;
  description?: string;
}

export interface RadioFrontendSettings {
  /**
   * Periodic AGC reset in seconds, 0 = off. KISS firmware accepts 0-1020 and rounds down to a multiple of 4. An OpenHop modem accepts 0-3600 in 1-second steps. The stored value is what the radio confirmed. An interval within these request limits but outside the radio's range produces a per-key error naming that range and is not sent or saved.
   * @min 0
   * @max 3600
   */
  agc_reset_interval_seconds?: number;
  /** External FEM RX (LNA) gain */
  fem_rx_gain?: boolean;
  /** External FEM TX (PA) high gain */
  fem_tx_gain?: boolean;
  /** The radio chip's own boosted RX gain (MeshCore radio.rxgain), separate from the external FEM RX gain */
  rx_boosted_gain?: boolean;
}

export interface RadioFrontendStatus {
  /** Configured default radio type, stripped and lower-cased; null when absent */
  radio_type?: string | null;
  /** Probed control limits; absent keys have no known limits */
  limits?: {
    /** AGC interval range and step in seconds, bounded by the host limit */
    agc_reset_interval_seconds?: {
      min: number;
      max: number;
      step: number;
    };
  };
  /** Default radio is a KISS or OpenHop modem with front-end controls */
  available: boolean;
  supports: {
    agc_reset_interval_seconds: boolean;
    fem_rx_gain: boolean;
    fem_tx_gain: boolean;
    rx_boosted_gain: boolean;
  };
  /** Values the modem reports now */
  running: RadioFrontendSettings;
  /** Values the config asks for; an absent key keeps the board default */
  configured: RadioFrontendSettings;
}

export type RadioFrontendApplyResult = RadioFrontendStatus & {
  applied: RadioFrontendSettings;
  /** Reason per setting that was not applied; "save" for a failed config save */
  errors: Record<string, string>;
};

export interface SuccessResponse {
  /** @example true */
  success?: boolean;
  /** Response data (varies by endpoint) */
  data?: object;
}

export interface ErrorResponse {
  /** @example false */
  success?: boolean;
  /** Error message */
  error?: string;
  /** Optional stable machine-readable error code */
  error_code?: string;
}

export interface NeighborScopeRecord {
  /** Comma-separated region scope names from the neighbour's last answer. Empty means it answered that it serves unscoped traffic only. */
  scopes: string;
  /** Epoch seconds of the answer `scopes` came from */
  responded_at?: number | null;
  /** Outcome of the most recent query */
  status: 'responded' | 'timeout' | 'send_failed';
  /** Epoch seconds of the most recent query */
  queried_at: number;
}

export interface PacketStatsRadio {
  radio_id?: string;
  /** Packets this radio received, duplicates included. */
  received?: number;
  duplicates?: number;
  /** Receptions on this radio that the node did not forward. */
  dropped?: number;
  /** Physical transmissions on this radio. */
  transmissions?: number;
  avg_rssi?: number | null;
  avg_snr?: number | null;
}

/** Packet count per route type name. */
export type RouteTotals = Record<string, number>;

export interface RadioPacketRateBucket {
  /** Bucket start (Unix timestamp). */
  timestamp?: number;
  rx_count?: number;
  tx_count?: number;
}

export interface NoiseFloorSample {
  timestamp?: number;
  noise_floor_dbm?: number;
  /** The radio this sample was read from. Present only on a node with two or more radios; null there for a sample stored before per-radio sampling or read from a radio that is no longer configured. */
  radio_id?: string | null;
}

export interface CrcErrorSample {
  timestamp?: number;
  /** Errors counted since the previous sample of this radio. */
  count?: number;
  /** The radio whose counter these errors came from. Present only on a node with two or more radios. */
  radio_id?: string | null;
}

export interface RadioPacketRateSeries {
  radio_id?: string;
  rx_total?: number;
  tx_total?: number;
  /** Non-empty buckets, oldest first. */
  buckets?: RadioPacketRateBucket[];
}

/** One neighbour as heard by one radio. */
export interface NeighborLinkRadioStats {
  radio_id?: string;
  sample_count?: number;
  duplicate_sample_count?: number;
  first_seen?: number;
  last_seen?: number;
  age_seconds?: number;
  active?: boolean;
  last_rssi?: number;
  last_snr?: number;
  last_score?: number;
  ewma_rssi?: number;
  ewma_snr?: number;
  ewma_score?: number;
  best_score?: number;
  worst_score?: number;
}

export interface NeighborLinkSnapshot {
  peer_hash?: string;
  /**
   * @min 1
   * @max 3
   */
  path_hash_size?: number;
  sample_count?: number;
  duplicate_sample_count?: number;
  first_seen?: number;
  last_seen?: number;
  age_seconds?: number;
  active?: boolean;
  last_rssi?: number;
  last_snr?: number;
  last_score?: number;
  ewma_rssi?: number;
  ewma_snr?: number;
  ewma_score?: number;
  best_score?: number;
  worst_score?: number;
  /** Stats per receiving radio, configured radios first. Present only on a node with two or more radios. */
  radios?: NeighborLinkRadioStats[];
}

export interface NeighborLinksData {
  links?: NeighborLinkSnapshot[];
  active_within_seconds?: number;
  limit?: number;
  count?: number;
}

export interface NeighborLinksResponse {
  success?: boolean;
  data?: NeighborLinksData;
}

export interface NeighborLinkHistoryRow {
  timestamp?: number;
  rssi?: number | null;
  snr?: number | null;
  score?: number | null;
  is_duplicate?: boolean;
  packet_hash?: string;
  packet_type?: number;
  route_type?: number;
  path_hop_count?: number | null;
  /** Radio that heard it; absent when not recorded. */
  rx_radio_id?: string;
}

export interface NeighborLinkHistoryData {
  peer_hash?: string;
  path_hash_size?: number;
  hours?: number;
  limit?: number;
  /** Observations, oldest first; absent when `bucket_seconds` was requested. */
  rows?: NeighborLinkHistoryRow[];
  /** Bucket width in seconds; only when requested */
  bucket_seconds?: number;
  /** The radio filter; only when requested */
  radio_id?: string;
  /** Buckets are split per radio; only when requested */
  by_radio?: boolean;
  /** One summary per non-empty bucket, oldest first; only when `bucket_seconds` was requested. */
  buckets?: NeighborLinkHistoryBucket[];
  count?: number;
}

export interface NeighborLinkHistoryBucket {
  /** Bucket start (Unix timestamp) */
  timestamp?: number;
  /** The bucket's last observation */
  last_ts?: number;
  /** Observations in the bucket */
  n?: number;
  /** Observations flagged as duplicates */
  dup?: number;
  /** Mean score */
  score?: number | null;
  /** Mean RSSI */
  rssi?: number | null;
  /** Mean SNR */
  snr?: number | null;
  /** Receiving radio; only with by_radio */
  radio_id?: string | null;
}

export interface NeighborLinkHistoryResponse {
  success?: boolean;
  data?: NeighborLinkHistoryData;
}

export interface LbtDiagnosticsResponse {
  /** Selected range start timestamp (Unix epoch seconds) */
  start_time: number;
  /** Selected range end timestamp (Unix epoch seconds) */
  end_time: number;
  /**
   * Aggregation interval in seconds
   * @min 60
   * @max 3600
   */
  bucket_seconds: number;
  /**
   * Attempt count threshold used for severe contention classification
   * @min 2
   * @max 16
   */
  severe_attempt_threshold: number;
  summary: LbtSummary;
  buckets: LbtBucket[];
  /** Packet types present in the selected range, sorted by transmission volume. */
  packet_types: LbtPacketTypeSummary[];
  /** Sparse per-packet-type bucket diagnostics (only combinations with transmissions). */
  packet_type_buckets: LbtPacketTypeBucket[];
  correlations: LbtCorrelationSet;
  limitations: string[];
  /** Present only on a node with two or more radios. One entry per configured radio, counting physical transmissions from the packet_egress table, so a packet fanned out across a bridge is counted on each radio it left by and a send that failed on one radio is counted there. The combined summary and buckets above are unchanged and still count each packet once. Per-radio entries carry no rf block (the RRD series behind it is node-wide) and no packet-type breakdown. */
  radios?: LbtRadioSeries[];
  /** Physical sends whose radio is no longer configured. Present alongside radios; counted here rather than blamed on another radio's contention. */
  unattributed_transmissions?: number;
}

export interface LbtRadioSeries {
  radio_id: string;
  summary: LbtSummary;
  buckets: LbtBucket[];
}

export interface LbtPacketTypeSummary {
  /** Raw packet type code from packet records. */
  packet_type: number;
  /** Human-readable packet type label. */
  packet_type_label: string;
  /** @min 0 */
  transmissions: number;
  /** @min 0 */
  retry_packets: number;
  /** @format float */
  retry_rate_pct?: number | null;
}

export interface LbtPacketTypeBucket {
  /** Bucket timestamp (Unix epoch seconds) */
  timestamp: number;
  /** Raw packet type code from packet records. */
  packet_type: number;
  /** Human-readable packet type label. */
  packet_type_label: string;
  /** @min 0 */
  transmissions: number;
  /** @min 0 */
  total_attempts: number;
  /** @min 0 */
  first_attempt_success: number;
  /** @min 0 */
  retry_packets: number;
  /** @format float */
  retry_rate_pct?: number | null;
  /** @format float */
  first_attempt_success_rate_pct?: number | null;
  /** @format float */
  avg_attempts?: number | null;
  /** @min 0 */
  attempts_1: number;
  /** @min 0 */
  attempts_2: number;
  /** @min 0 */
  attempts_3: number;
  /** @min 0 */
  attempts_4_plus: number;
  /** @min 0 */
  attempts_3_plus: number;
  /** @format float */
  attempts_3_plus_pct?: number | null;
  /** @min 0 */
  max_attempts: number;
  /** @min 0 */
  failed_transmissions: number;
  /** @min 0 */
  severe_contention_count: number;
  rf: LbtRfBucket;
}

export interface LbtSummary {
  /** @min 0 */
  total_transmissions: number;
  /** @min 0 */
  total_attempts: number;
  /** @min 0 */
  first_attempt_success: number;
  /** @min 0 */
  retry_packets: number;
  /** @format float */
  retry_rate_pct?: number | null;
  /** @format float */
  first_attempt_success_rate_pct?: number | null;
  /** @format float */
  avg_attempts?: number | null;
  /** @format float */
  median_attempts?: number | null;
  /** @format float */
  p95_attempts?: number | null;
  /** @min 0 */
  max_attempts: number;
  /** @min 0 */
  attempts_1: number;
  /** @min 0 */
  attempts_2: number;
  /** @min 0 */
  attempts_3: number;
  /** @min 0 */
  attempts_4_plus: number;
  /** @min 0 */
  attempts_3_plus: number;
  /** @format float */
  attempts_3_plus_pct?: number | null;
  /** @format float */
  attempts_4_plus_pct?: number | null;
  /** @min 0 */
  failed_transmissions: number;
  /** @min 0 */
  busy_channel_events: number;
  /** @min 0 */
  severe_contention_count: number;
  /** @format float */
  severe_contention_pct?: number | null;
  /**
   * @min 2
   * @max 16
   */
  severe_attempt_threshold: number;
  has_lbt_data: boolean;
  worst_bucket?: LbtWorstBucket | null;
}

export interface LbtWorstBucket {
  timestamp: number;
  /** @format float */
  retry_rate_pct: number;
  /** @format float */
  attempts_3_plus_pct: number;
  /** @min 0 */
  max_attempts: number;
  /** @min 0 */
  transmissions: number;
}

export interface LbtBucket {
  /** Bucket timestamp (Unix epoch seconds) */
  timestamp: number;
  /** @min 0 */
  transmissions: number;
  /** @min 0 */
  total_attempts: number;
  /** @min 0 */
  first_attempt_success: number;
  /** @min 0 */
  retry_packets: number;
  /** @format float */
  retry_rate_pct?: number | null;
  /** @format float */
  first_attempt_success_rate_pct?: number | null;
  /** @format float */
  avg_attempts?: number | null;
  /** @format float */
  median_attempts?: number | null;
  /** @format float */
  p95_attempts?: number | null;
  /** @min 0 */
  max_attempts: number;
  /** @min 0 */
  attempts_1: number;
  /** @min 0 */
  attempts_2: number;
  /** @min 0 */
  attempts_3: number;
  /** @min 0 */
  attempts_4_plus: number;
  /** @min 0 */
  attempts_3_plus: number;
  /** @format float */
  attempts_3_plus_pct?: number | null;
  /** @format float */
  attempts_4_plus_pct?: number | null;
  /** @min 0 */
  failed_transmissions: number;
  /** @min 0 */
  busy_channel_events: number;
  /** @min 0 */
  severe_contention_count: number;
  /** @format float */
  severe_contention_pct?: number | null;
  rf: LbtRfBucket;
}

export interface LbtRfBucket {
  /** @format float */
  avg_rssi?: number | null;
  /** @format float */
  avg_snr?: number | null;
  /**
   * Share of packet records not transmitted, including deliberate drops. Not a measure of over-the-air loss. Null for an empty bucket.
   * @format float
   */
  packet_loss_rate_pct?: number | null;
  /**
   * Sum of rx_count and tx_count, not a count of unique packets.
   * @min 0
   */
  traffic_volume: number;
  /** @min 0 */
  rx_count: number;
  /** @min 0 */
  tx_count: number;
  /** @min 0 */
  drop_count: number;
}

export interface LbtCorrelationSet {
  retry_rate_vs_avg_snr: LbtCorrelationValue;
  retry_rate_vs_avg_rssi: LbtCorrelationValue;
  retry_rate_vs_packet_loss_rate: LbtCorrelationValue;
  retry_rate_vs_traffic_volume: LbtCorrelationValue;
}

export interface LbtCorrelationValue {
  /**
   * Pearson coefficient in range [-1, 1] when enough samples exist
   * @format float
   */
  coefficient: number | null;
  /** @min 0 */
  sample_count: number;
  note?: string | null;
}

export interface RoomMessage {
  /**
   * Database message ID
   * @example 123
   */
  id: number;
  /**
   * Author's public key (64 hex chars):
   * - 32 zeros (64 '0's) = server/system message
   * - Other hex = regular user message
   * @pattern ^[0-9a-fA-F]{64}$|^00{64}$
   * @example "abc123def456..."
   */
  author_pubkey: string;
  /**
   * First 8 chars of author_pubkey (for display)
   * @pattern ^[0-9a-fA-F]{8}$
   * @example "abc123de"
   */
  author_prefix?: string;
  /**
   * Server timestamp when message was stored (Unix epoch)
   * @format float
   * @example 1734567890.5
   */
  post_timestamp: number;
  /**
   * Client-provided timestamp (may be inaccurate)
   * @example 1734567890
   */
  sender_timestamp?: number;
  /**
   * Message content (auto-truncated at 160 bytes)
   * @maxLength 160
   * @example "Hello world"
   */
  message_text: string;
  /**
   * Message type:
   * - 0: Plain text
   * - 2: Signed plain text
   * @example 0
   */
  txt_type: 0 | 2;
  /**
   * Database insertion timestamp (Unix epoch)
   * @format float
   * @example 1734567890.5
   */
  created_at?: number;
}

export interface RoomClient {
  /**
   * Client's public key (64 hex chars)
   * @pattern ^[0-9a-fA-F]{64}$
   * @example "abc123def456..."
   */
  pubkey: string;
  /**
   * First 8 chars of pubkey (for display)
   * @pattern ^[0-9a-fA-F]{8}$
   * @example "abc123de"
   */
  pubkey_prefix?: string;
  /**
   * Last sync timestamp (Unix epoch)
   * @format float
   * @example 1734567890.5
   */
  sync_since: number;
  /**
   * Number of new messages for this client (max 32, messages NOT sent to author)
   * @min 0
   * @max 32
   * @example 5
   */
  unsynced_count: number;
  /**
   * Waiting for ACK from client
   * @example false
   */
  pending_ack?: boolean;
  /**
   * Number of failed delivery attempts
   * @min 0
   * @example 0
   */
  push_failures?: number;
  /**
   * Last activity timestamp (Unix epoch)
   * @format float
   * @example 1734567890.5
   */
  last_activity?: number;
  /**
   * Client passes ACL check
   * @example true
   */
  in_acl?: boolean;
  /**
   * Client is currently active (synced within timeout period)
   * @example true
   */
  is_active: boolean;
}

export interface CompanionHistoryMessage {
  /**
   * The cursor; never reissued
   * @example 123
   */
  id: number;
  /**
   * Sender's public key (64 hex chars); the companion's own for a message it sent, empty for a received channel message
   * @example "abc123def456..."
   */
  sender_key: string;
  /** Recipient's public key (64 hex chars) of a direct message the companion sent, else empty */
  recipient_key: string;
  /**
   * MeshCore text type (0 plain, 2 signed plain); CLI traffic is not kept
   * @example 0
   */
  txt_type: number;
  /**
   * The message's own timestamp (Unix epoch)
   * @example 1734567890
   */
  timestamp: number;
  /** Message text; a received channel message carries its `<name>: ` prefix */
  text: string;
  is_channel: boolean;
  /** Channel slot when `is_channel`, else 0 */
  channel_idx: number;
  /** Route byte as received (encoded path length, 0xFF for direct); 0 for a sent message */
  path_len: number;
  /** 4-byte author prefix of a signed room post (8 hex chars), else empty */
  sender_prefix: string;
  /**
   * SNR of the received packet in dB; null when there is no reading, as for a sent message
   * @format float
   * @example 7.5
   */
  snr: number | null;
  /**
   * RSSI of the received packet in dBm; null when there is no reading
   * @example -90
   */
  rssi: number | null;
  /** Type byte of binary channel data, else 0 */
  channel_data_type: number;
  /** Binary channel data (hex), else empty */
  channel_data_payload: string;
  /** Hash of the received packet, when known; null for a sent message */
  packet_hash: string | null;
  /** ACK CRC of a direct message the companion sent, which `send_confirmed` reports; null otherwise */
  expected_ack: number | null;
  /**
   * When the repeater recorded the row (Unix epoch); retention expires by it
   * @format float
   * @example 1734567890.5
   */
  created_at: number;
}

export interface Identity {
  /**
   * Identity name (alphanumeric, spaces, hyphens, underscores)
   * @minLength 1
   * @maxLength 64
   * @pattern ^[a-zA-Z0-9_\-\s]+$
   * @example "General Chat"
   */
  name: string;
  /**
   * - repeater: Repeater identity (only one allowed per system)
   * - room_server: Room server for group chat
   * @example "room_server"
   */
  type: 'repeater' | 'room_server';
  /**
   * 1-byte identity hash (used in radio packets)
   * @pattern ^0x[0-9a-fA-F]{2}$
   * @example "0x42"
   */
  hash: string;
  /**
   * Ed25519 public key (64 hex chars)
   * @pattern ^[0-9a-fA-F]{64}$
   * @example "abc123def456..."
   */
  public_key: string;
  /** Type-specific settings */
  settings?: {
    /**
     * Admin password (room_server only)
     * @minLength 4
     * @example "admin123"
     */
    admin_password?: string;
    /**
     * Guest password (room_server only)
     * @minLength 4
     * @example "guest123"
     */
    guest_password?: string;
    /**
     * Maximum messages to keep (room_server only, hard limit 32)
     * @min 1
     * @max 32
     * @default 32
     * @example 32
     */
    max_posts?: number;
  };
}

export interface ACLClient {
  /**
   * Truncated public key for display (first 24 and last 8 chars)
   * @example "03ccf3bb0bed9a51...21416fff"
   */
  public_key: string;
  /**
   * Full client public key (64 hex chars)
   * @pattern ^[0-9a-fA-F]{64}$
   * @example "03ccf3bb0bed9a5109868a1e33ed020519aab6dbb30e42df3b11a21d21416fff"
   */
  public_key_full: string;
  /**
   * Client address identifier
   * @example "e1"
   */
  address: string;
  /**
   * Client ACL role (low two bits of the permissions byte, matching
   * MeshCore ClientACL.h):
   * - admin: Full access, including settings and CLI
   * - read_write: May send and receive messages (room server guests)
   * - read_only: Read-only access
   * - guest: Base telemetry only (repeater guests, read-only logins)
   * @example "admin"
   */
  permissions: 'admin' | 'read_write' | 'read_only' | 'guest';
  /**
   * Unix timestamp of last activity
   * @example 1766065148
   */
  last_activity?: number;
  /**
   * Unix timestamp of last successful login, 0 if none. Kept across restarts for entries that persist; last_activity resets to 0.
   * @example 1766065146
   */
  last_login_success?: number;
  /**
   * Unix timestamp from last client message
   * @example 1766065146
   */
  last_timestamp?: number;
  /**
   * Name of the identity this client is authenticated to
   * @example "rrrrr"
   */
  identity_name?: string;
  /**
   * Type of identity
   * @example "room_server"
   */
  identity_type?: 'repeater' | 'room_server';
  /**
   * Hash of the identity
   * @pattern ^0x[0-9a-fA-F]{2}$
   * @example "0xC5"
   */
  identity_hash?: string;
  /**
   * The client's advertised name, from an advert the repeater heard or
   * else a companion's contact for it; null when neither knows it.
   * @example "Howl"
   */
  client_name?: string | null;
  /**
   * Contact type from the client's advert (e.g. "Chat Node"), when heard
   * @example "Chat Node"
   */
  client_type?: string | null;
  /**
   * Full public key of the identity, unique where the hash is not
   * @pattern ^[0-9a-fA-F]{64}$
   */
  identity_pubkey?: string;
  /**
   * The whole permissions byte; the role is its low two bits
   * @example 3
   */
  permissions_value?: number;
  /**
   * Whether the entry is stored and survives a restart. The repeater
   * stores every entry with permissions, a room server admins only.
   * @example true
   */
  persisted?: boolean;
}

export type QueryParamsType = Record<string | number, any>;
export type ResponseFormat = keyof Omit<Body, 'body' | 'bodyUsed'>;

export interface FullRequestParams extends Omit<RequestInit, 'body'> {
  /** set parameter to `true` for call `securityWorker` for this request */
  secure?: boolean;
  /** request path */
  path: string;
  /** content type of request body */
  type?: ContentType;
  /** query params */
  query?: QueryParamsType;
  /** format of response (i.e. response.json() -> format: "json") */
  format?: ResponseFormat;
  /** request body */
  body?: unknown;
  /** base url */
  baseUrl?: string;
  /** request cancellation token */
  cancelToken?: CancelToken;
}

export type RequestParams = Omit<FullRequestParams, 'body' | 'method' | 'query' | 'path'>;

export interface ApiConfig<SecurityDataType = unknown> {
  baseUrl?: string;
  baseApiParams?: Omit<RequestParams, 'baseUrl' | 'cancelToken' | 'signal'>;
  securityWorker?: (
    securityData: SecurityDataType | null,
  ) => Promise<RequestParams | void> | RequestParams | void;
  customFetch?: typeof fetch;
}

export interface HttpResponse<D extends unknown, E extends unknown = unknown> extends Response {
  data: D;
  error: E;
}

type CancelToken = Symbol | string | number;

export enum ContentType {
  Json = 'application/json',
  JsonApi = 'application/vnd.api+json',
  FormData = 'multipart/form-data',
  UrlEncoded = 'application/x-www-form-urlencoded',
  Text = 'text/plain',
}

export class HttpClient<SecurityDataType = unknown> {
  public baseUrl: string = '/api';
  private securityData: SecurityDataType | null = null;
  private securityWorker?: ApiConfig<SecurityDataType>['securityWorker'];
  private abortControllers = new Map<CancelToken, AbortController>();
  private customFetch = (...fetchParams: Parameters<typeof fetch>) => fetch(...fetchParams);

  private baseApiParams: RequestParams = {
    credentials: 'same-origin',
    headers: {},
    redirect: 'follow',
    referrerPolicy: 'no-referrer',
  };

  constructor(apiConfig: ApiConfig<SecurityDataType> = {}) {
    Object.assign(this, apiConfig);
  }

  public setSecurityData = (data: SecurityDataType | null) => {
    this.securityData = data;
  };

  protected encodeQueryParam(key: string, value: any) {
    const encodedKey = encodeURIComponent(key);
    return `${encodedKey}=${encodeURIComponent(typeof value === 'number' ? value : `${value}`)}`;
  }

  protected addQueryParam(query: QueryParamsType, key: string) {
    return this.encodeQueryParam(key, query[key]);
  }

  protected addArrayQueryParam(query: QueryParamsType, key: string) {
    const value = query[key];
    return value.map((v: any) => this.encodeQueryParam(key, v)).join('&');
  }

  protected toQueryString(rawQuery?: QueryParamsType): string {
    const query = rawQuery || {};
    const keys = Object.keys(query).filter((key) => 'undefined' !== typeof query[key]);
    return keys
      .map((key) =>
        Array.isArray(query[key])
          ? this.addArrayQueryParam(query, key)
          : this.addQueryParam(query, key),
      )
      .join('&');
  }

  protected addQueryParams(rawQuery?: QueryParamsType): string {
    const queryString = this.toQueryString(rawQuery);
    return queryString ? `?${queryString}` : '';
  }

  private contentFormatters: Record<ContentType, (input: any) => any> = {
    [ContentType.Json]: (input: any) =>
      input !== null && (typeof input === 'object' || typeof input === 'string')
        ? JSON.stringify(input)
        : input,
    [ContentType.JsonApi]: (input: any) =>
      input !== null && (typeof input === 'object' || typeof input === 'string')
        ? JSON.stringify(input)
        : input,
    [ContentType.Text]: (input: any) =>
      input !== null && typeof input !== 'string' ? JSON.stringify(input) : input,
    [ContentType.FormData]: (input: any) => {
      if (input instanceof FormData) {
        return input;
      }

      return Object.keys(input || {}).reduce((formData, key) => {
        const property = input[key];
        formData.append(
          key,
          property instanceof Blob
            ? property
            : typeof property === 'object' && property !== null
              ? JSON.stringify(property)
              : `${property}`,
        );
        return formData;
      }, new FormData());
    },
    [ContentType.UrlEncoded]: (input: any) => this.toQueryString(input),
  };

  protected mergeRequestParams(params1: RequestParams, params2?: RequestParams): RequestParams {
    return {
      ...this.baseApiParams,
      ...params1,
      ...(params2 || {}),
      headers: {
        ...(this.baseApiParams.headers || {}),
        ...(params1.headers || {}),
        ...((params2 && params2.headers) || {}),
      },
    };
  }

  protected createAbortSignal = (cancelToken: CancelToken): AbortSignal | undefined => {
    if (this.abortControllers.has(cancelToken)) {
      const abortController = this.abortControllers.get(cancelToken);
      if (abortController) {
        return abortController.signal;
      }
      return void 0;
    }

    const abortController = new AbortController();
    this.abortControllers.set(cancelToken, abortController);
    return abortController.signal;
  };

  public abortRequest = (cancelToken: CancelToken) => {
    const abortController = this.abortControllers.get(cancelToken);

    if (abortController) {
      abortController.abort();
      this.abortControllers.delete(cancelToken);
    }
  };

  public request = async <T = any, E = any>({
    body,
    secure,
    path,
    type,
    query,
    format,
    baseUrl,
    cancelToken,
    ...params
  }: FullRequestParams): Promise<HttpResponse<T, E>> => {
    const secureParams =
      ((typeof secure === 'boolean' ? secure : this.baseApiParams.secure) &&
        this.securityWorker &&
        (await this.securityWorker(this.securityData))) ||
      {};
    const requestParams = this.mergeRequestParams(params, secureParams);
    const queryString = query && this.toQueryString(query);
    const payloadFormatter = this.contentFormatters[type || ContentType.Json];
    const responseFormat = format || requestParams.format;

    return this.customFetch(
      `${baseUrl || this.baseUrl || ''}${path}${queryString ? `?${queryString}` : ''}`,
      {
        ...requestParams,
        headers: {
          ...(requestParams.headers || {}),
          ...(type && type !== ContentType.FormData ? { 'Content-Type': type } : {}),
        },
        signal: (cancelToken ? this.createAbortSignal(cancelToken) : requestParams.signal) || null,
        body: typeof body === 'undefined' || body === null ? null : payloadFormatter(body),
      },
    ).then(async (response) => {
      const r = response as HttpResponse<T, E>;
      r.data = null as unknown as T;
      r.error = null as unknown as E;

      const responseToParse = responseFormat ? response.clone() : response;
      const data = !responseFormat
        ? r
        : await responseToParse[responseFormat]()
            .then((data) => {
              if (r.ok) {
                r.data = data;
              } else {
                r.error = data;
              }
              return r;
            })
            .catch((e) => {
              r.error = e;
              return r;
            });

      if (cancelToken) {
        this.abortControllers.delete(cancelToken);
      }

      if (!response.ok) throw data;
      return data;
    });
  };
}

/**
 * @title openHop Repeater API
 * @version 1.0.0
 * @baseUrl /api
 * @contact openHop Repeater (https://github.com/openhop-dev/openhop_repeater)
 *
 * REST API for openHop Repeater - LoRa mesh network repeater with room server functionality.
 *
 * ## Features
 * - System statistics and monitoring
 * - Packet history and analysis
 * - Identity management
 * - Access Control Lists (ACL)
 * - Room server messaging
 * - CAD calibration
 * - Noise floor monitoring
 */
export class Api<SecurityDataType extends unknown> extends HttpClient<SecurityDataType> {
  passwordStorage = {
    /**
     * @description Requires a current password-derived Web JWT in the Authorization header. API keys and query-string JWTs are not accepted. Reads current repeater and room credentials and probes storage without changing credential files. Only safe field paths, byte lengths and check outcomes are returned.
     *
     * @tags System
     * @name PasswordStorageList
     * @summary Check readiness to enable local password hashing
     * @request GET:/password_storage
     * @secure
     */
    passwordStorageList: (params: RequestParams = {}) =>
      this.request<PasswordStorageResponse, void>({
        path: `/password_storage`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Requires a current owner Web JWT. Repeats preflight under the configuration write lock and commits using the existing credential migration. Failed checks cannot enable hashing. Backup acknowledgement is required; OpenHop cannot verify or delete offline or cloud backups. Success invalidates old Web and MCP sessions; sign in again using the same password.
     *
     * @tags System
     * @name PasswordStorageCreate
     * @summary Enable hashing after repeating all preflight checks
     * @request POST:/password_storage
     * @secure
     */
    passwordStorageCreate: (
      data: {
        acknowledge_backups: true;
      },
      params: RequestParams = {},
    ) =>
      this.request<PasswordStorageResponse, void | PasswordStorageResponse>({
        path: `/password_storage`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  mcp = {
    /**
     * @description Requires the existing WebUI session in the Authorization header. Does not initialize MCP state.
     *
     * @tags MCP
     * @name SettingsList
     * @summary Read MCP settings and effective runtime state
     * @request GET:/mcp/settings
     * @secure
     */
    settingsList: (params: RequestParams = {}) =>
      this.request<MCPSettingsResponse, void>({
        path: `/mcp/settings`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Requires an owner WebUI session and manual YAML opt-in already enabled. Accepts only host and public_url; an empty public_url restores automatic local-LAN detection at the next restart. Does not enable, restart or live-rebind MCP. Preserves unrelated saved configuration. A transport failure or save_unconfirmed result must not be automatically retried.
     *
     * @tags MCP
     * @name SettingsCreate
     * @summary Save the MCP bind address and optional connection URL override
     * @request POST:/mcp/settings
     * @secure
     */
    settingsCreate: (
      data: {
        /**
         * Listener bind address; normally 0.0.0.0.
         * @minLength 1
         * @maxLength 253
         */
        host: string;
        /**
         * Empty for automatic detection, otherwise an exact canonical agent URL with the configured path.
         * @maxLength 2048
         */
        public_url: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<MCPConnectionSaveResponse, void>({
        path: `/mcp/settings`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Owner header Web session only; API keys and agent credentials are not accepted. Returns newest-first bounded persistent control-request history, not monitoring calls or raw arguments. Existing history remains readable while MCP is disabled; an absent store is empty and is not created by this read. Use next_before_id for an older page. Entries can be pruned by retention. Unknown outcomes must be inspected, never retried automatically; saved, scheduled and accepted do not prove live application, completed restart or remote RF delivery. Responses use Cache-Control no-store.
     *
     * @tags MCP
     * @name ActivityList
     * @summary Read recent agent control activity
     * @request GET:/mcp/activity
     * @secure
     */
    activityList: (
      query?: {
        /**
         * @min 1
         * @max 50
         * @default 20
         */
        limit?: number;
        /**
         * Exclusive positive activity ID from the preceding page, not an offset.
         * @format int64
         * @min 1
         * @max 9223372036854776000
         */
        before_id?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<MCPActivityResponse, void>({
        path: `/mcp/activity`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description No raw credentials or hashes are returned. An absent store is empty, not created. Existing tokens remain manageable when MCP is disabled.
     *
     * @tags MCP
     * @name TokensList
     * @summary List dedicated MCP agent token metadata
     * @request GET:/mcp/tokens
     * @secure
     */
    tokensList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            tokens: MCPAgentToken[];
          };
        },
        void
      >({
        path: `/mcp/tokens`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description The raw token is returned once with no-store headers. Requires the effective MCP listener running with no pending configuration restart. Read-only tokens monitor; Read/write tokens also authorize the explicit MCP controls, including RF and restart. Neither can administer Web APIs or credentials.
     *
     * @tags MCP
     * @name CreateTokenCreate
     * @summary Create a named MCP agent token with explicit access
     * @request POST:/mcp/create_token
     * @secure
     */
    createTokenCreate: (
      data: {
        /** Required explicit token access; the UI defaults to read_only. */
        access: 'read_only' | 'read_write';
        /**
         * @minLength 1
         * @maxLength 128
         */
        name: string;
        /**
         * @min 1
         * @max 365
         * @default 365
         */
        expires_days?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            /** One-time dedicated credential. Never include in setup prompts, logs, URLs or config exports. */
            token: string;
            token_info: MCPAgentToken;
          };
        },
        void
      >({
        path: `/mcp/create_token`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Idempotent owner operation. Verifies metadata readback after revocation. Denies subsequent use by existing clients as well as new connections.
     *
     * @tags MCP
     * @name RevokeTokenCreate
     * @summary Revoke a dedicated MCP agent token
     * @request POST:/mcp/revoke_token
     * @secure
     */
    revokeTokenCreate: (
      data: {
        /**
         * @minLength 1
         * @maxLength 128
         */
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            revoked: boolean;
          };
        },
        void
      >({
        path: `/mcp/revoke_token`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  auth = {
    /**
     * @description Authenticate with username/password and receive JWT token
     *
     * @tags Authentication
     * @name LoginCreate
     * @summary User login
     * @request POST:/auth/login
     */
    loginCreate: (
      data: {
        /** @example "admin" */
        username: string;
        /**
         * @format password
         * @example "admin123"
         */
        password: string;
        /**
         * Unique client identifier
         * @example "web-client-abc123"
         */
        client_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          /** JWT token */
          token?: string;
          /** Token expiry in seconds */
          expires_in?: number;
          username?: string;
        },
        void
      >({
        path: `/auth/login`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Extend an existing Web session. Only a valid Web JWT in the Authorization header is accepted; an API key cannot be exchanged for a JWT. A JWT issued before the admin password last changed is no longer valid.
     *
     * @tags Authentication
     * @name RefreshCreate
     * @summary Refresh JWT token
     * @request POST:/auth/refresh
     * @secure
     */
    refreshCreate: (
      data: {
        client_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          token?: string;
          expires_in?: number;
          username?: string;
        },
        void
      >({
        path: `/auth/refresh`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Check if current authentication is valid
     *
     * @tags Authentication
     * @name VerifyList
     * @summary Verify authentication
     * @request GET:/auth/verify
     * @secure
     */
    verifyList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          authenticated?: boolean;
          user?: object;
        },
        any
      >({
        path: `/auth/verify`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Change the admin password (requires authentication)
     *
     * @tags Authentication
     * @name ChangePasswordCreate
     * @summary Change admin password
     * @request POST:/auth/change_password
     * @secure
     */
    changePasswordCreate: (
      data: {
        /** @format password */
        current_password: string;
        /**
         * @format password
         * @minLength 8
         */
        new_password: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, void>({
        path: `/auth/change_password`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Get list of all API tokens (RESTful endpoint)
     *
     * @tags Authentication
     * @name TokensList
     * @summary List API tokens
     * @request GET:/auth/tokens
     * @secure
     */
    tokensList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          tokens?: {
            id?: number;
            name?: string;
            /** @format date-time */
            created_at?: string;
            /** @format date-time */
            last_used?: string;
          }[];
        },
        any
      >({
        path: `/auth/tokens`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Generate a new API token (RESTful endpoint)
     *
     * @tags Authentication
     * @name TokensCreate
     * @summary Create API token
     * @request POST:/auth/tokens
     * @secure
     */
    tokensCreate: (
      data: {
        /**
         * Friendly name for the token
         * @example "My API Token"
         */
        name: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          /** The plaintext token (only shown once) */
          token?: string;
          token_id?: number;
          name?: string;
          warning?: string;
        },
        any
      >({
        path: `/auth/tokens`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Delete/revoke an API token by ID (RESTful endpoint)
     *
     * @tags Authentication
     * @name TokensDelete
     * @summary Revoke API token
     * @request DELETE:/auth/tokens/{token_id}
     * @secure
     */
    tokensDelete: (tokenId: number, params: RequestParams = {}) =>
      this.request<void, void>({
        path: `/auth/tokens/${tokenId}`,
        method: 'DELETE',
        secure: true,
        ...params,
      }),
  };
  stats = {
    /**
     * @description Returns repeater uptime, packet counts, and version information
     *
     * @tags System
     * @name StatsList
     * @summary Get system statistics
     * @request GET:/stats
     */
    statsList: (params: RequestParams = {}) =>
      this.request<
        {
          /** @example 3600 */
          uptime_secs?: number;
          /** @example 150 */
          packets_received?: number;
          /** @example 120 */
          packets_sent?: number;
          /** @example "1.0.0" */
          version?: string;
          /** @example "0.5.0" */
          core_version?: string;
          /** TCP token presence in the current configuration, not modem connectivity or authentication success. No token values are returned. */
          modem_tcp_token_status?: ModemTcpTokenStatus;
          /** Configured USB/TCP radio labels whose live modem link is down; empty when connected or not configured. */
          modem_disconnected?: string[];
          /** State of the radio hardware. `leased` while a plugin holds a radio lease. */
          radio_status?: 'unknown' | 'ok' | 'degraded' | 'disabled' | 'leased';
          /** Why the radio is degraded, when it is. */
          radio_error?: string;
          /** Present only while the radio is lent out or being given back. */
          radio_lease?: {
            state?: 'leased' | 'restoring';
            /** @example "gdfu.updater" */
            holder?: string;
            /** Unix time the lease expires unless renewed. */
            expires_at?: number;
            acquired_at?: number;
          };
          sensors?: SensorSummary;
          /** Safe loaded-YAML opt-in plus optional-listener lifecycle and effective validated endpoint/groups. No credentials or raw exceptions. */
          mcp?: MCPHealth;
        },
        any
      >({
        path: `/stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  gps = {
    /**
     * @description Returns parsed NMEA fix, position, motion, accuracy, satellites, and raw sentence health.
     *
     * @tags GPS
     * @name GetGps
     * @summary Get local GPS diagnostics
     * @request GET:/gps
     * @secure
     */
    getGps: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            enabled?: boolean;
            running?: boolean;
            status?: object;
            fix?: object;
            /** Effective receiver position for API clients */
            position?: object;
            /** Raw position reported by the GPS receiver, even before a valid fix */
            gps_position?: object;
            /** Configured repeater latitude/longitude, when set to a non-zero coordinate */
            manual_position?: object | null;
            position_meta?: {
              source?: 'gps' | 'manual_config';
              source_label?: string;
              policy?: 'manual_until_gps_fix' | 'gps_only';
              manual_config_available?: boolean;
              gps_fix_valid?: boolean;
            };
            motion?: object;
            accuracy?: object;
            time?: object;
            /** GPS-to-system-clock sync status */
            time_sync?: {
              enabled?: boolean;
              state?:
                | 'disabled'
                | 'waiting_for_fix'
                | 'waiting_for_time'
                | 'ready'
                | 'in_sync'
                | 'synced'
                | 'error'
                | 'ignored';
              last_attempt?: string | null;
              last_success?: string | null;
              last_error?: string | null;
              last_gps_time?: string | null;
              last_offset_seconds?: number | null;
            };
            /** GPS-fix-to-repeater-location update status */
            location_update?: {
              enabled?: boolean;
              state?:
                | 'disabled'
                | 'unconfigured'
                | 'waiting_for_fix'
                | 'waiting_for_position'
                | 'ready'
                | 'updated'
                | 'skipped'
                | 'error';
              last_attempt?: string | null;
              last_success?: string | null;
              last_error?: string | null;
              last_latitude?: number | null;
              last_longitude?: number | null;
            };
            satellites?: object;
            nmea?: object;
            raw_attributes?: Record<string, any>;
          };
        },
        any
      >({
        path: `/gps`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  gpsStream = {
    /**
     * @description Server-Sent Events stream of live GPS diagnostics snapshots.
     *
     * @tags GPS
     * @name GpsStreamList
     * @summary GPS diagnostics SSE stream
     * @request GET:/gps_stream
     */
    gpsStreamList: (params: RequestParams = {}) =>
      this.request<string, any>({
        path: `/gps_stream`,
        method: 'GET',
        ...params,
      }),
  };
  sendAdvert = {
    /**
     * @description Manually trigger sending a repeater advertisement packet
     *
     * @tags System
     * @name SendAdvertCreate
     * @summary Send repeater advertisement
     * @request POST:/send_advert
     */
    sendAdvertCreate: (
      data?: {
        /**
         * Advert send mode label for UI/workflow selection.
         * @default "flood"
         */
        mode?: 'flood' | 'direct';
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, void>({
        path: `/send_advert`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  logs = {
    /**
     * @description Retrieve recent system logs
     *
     * @tags System
     * @name LogsList
     * @summary Get system logs
     * @request GET:/logs
     */
    logsList: (params: RequestParams = {}) =>
      this.request<
        {
          logs: {
            message: string;
            /** @format date-time */
            timestamp: string;
            level: string;
          }[];
          error?: string;
        },
        any
      >({
        path: `/logs`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  logsStream = {
    /**
     * @description Server-Sent Events stream of live system log entries.
     *
     * @tags System
     * @name LogsStreamList
     * @summary Stream system logs
     * @request GET:/logs_stream
     */
    logsStreamList: (
      query?: {
        /** Resume the stream after this log entry id. */
        since_id?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<string, any>({
        path: `/logs_stream`,
        method: 'GET',
        query: query,
        ...params,
      }),
  };
  hardwareStats = {
    /**
     * @description CPU, memory, disk usage statistics
     *
     * @tags System
     * @name HardwareStatsList
     * @summary Get hardware statistics
     * @request GET:/hardware_stats
     */
    hardwareStatsList: (params: RequestParams = {}) =>
      this.request<
        {
          cpu_percent?: number;
          memory_percent?: number;
          disk_usage?: object;
        },
        any
      >({
        path: `/hardware_stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  hardwareProcesses = {
    /**
     * @description List running processes and their resource usage
     *
     * @tags System
     * @name HardwareProcessesList
     * @summary Get process information
     * @request GET:/hardware_processes
     */
    hardwareProcessesList: (params: RequestParams = {}) =>
      this.request<object[], any>({
        path: `/hardware_processes`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  restartService = {
    /**
     * @description Restart the repeater daemon service
     *
     * @tags System
     * @name RestartServiceCreate
     * @summary Restart repeater service
     * @request POST:/restart_service
     * @secure
     */
    restartServiceCreate: (params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/restart_service`,
        method: 'POST',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  validateConfig = {
    /**
     * @description Checks config syntax and required settings for the selected radio type.
     *
     * @tags System
     * @name ValidateConfigList
     * @summary Validate config.yaml before restart
     * @request GET:/validate_config
     * @secure
     */
    validateConfigList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            valid?: boolean;
            blocked_restart?: boolean;
            errors?: {
              path?: string;
              message?: string;
            }[];
            warnings?: {
              path?: string;
              message?: string;
            }[];
            summary?: {
              error_count?: number;
              warning_count?: number;
            };
            config_path?: string;
            message?: string;
          };
        },
        any
      >({
        path: `/validate_config`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  openapi = {
    /**
     * @description Returns the OpenAPI/Swagger specification for this API
     *
     * @tags System
     * @name OpenapiList
     * @summary Get OpenAPI specification
     * @request GET:/openapi
     */
    openapiList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/openapi`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  setMode = {
    /**
     * @description Set TX mode. forward = repeat on; monitor = no repeat but companions/tenants can send; no_tx = all transmission disabled (receive-only).
     *
     * @tags System
     * @name SetModeCreate
     * @summary Set repeater mode
     * @request POST:/set_mode
     */
    setModeCreate: (
      data: {
        /**
         * - forward: Repeat received packets; allow all local TX (default)
         * - monitor: Do not repeat; allow local TX (companions, adverts, etc.)
         * - no_tx: Do not repeat; no local TX (receive-only)
         * @example "forward"
         */
        mode: 'forward' | 'monitor' | 'no_tx';
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, ErrorResponse>({
        path: `/set_mode`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  networkUsage = {
    /**
     * @description Persisted minute-resolution deltas in the current network namespace, retained for eight days. Container deployments measure container-visible interfaces, not whole-host traffic. Interfaces overlap (bridges, tunnels, loopback and physical uplinks); select an interface rather than summing them. MQTT totals are UTF-8 payload bytes/messages accepted locally by Paho across broker and legacy publishers (including Glass telemetry), not transport bytes, broker receipts or carrier billing. Overall MQTT totals derive from the broker rows. No backfill before collection started. In-progress minute is excluded; start and end are effective minute-aligned UNIX seconds with a half-open range. Interface deltas are attributed to the sample-ending minute. Full coverage requires uninterrupted sampling across each minute; startup, restart, counter resets, interface changes, delayed/failed sampling and dropped pending data leave partial history. Empty MQTT rows mean zero only when partial is false. Values are persisted only, normally lagging collection by up to ten seconds. Windows are rolling durations, defaulting to 24 hours. Specify hours or the deprecated days parameter, never both. No history reset or migration is needed.
     *
     * @tags System
     * @name GetNetworkUsage
     * @summary Get measured network and MQTT usage
     * @request GET:/network_usage
     * @secure
     */
    getNetworkUsage: (
      query?: {
        /**
         * Rolling duration in hours; defaults to 24 when neither parameter is supplied.
         * @min 1
         * @max 168
         * @default 24
         */
        hours?: number;
        /**
         * Legacy rolling duration in days; mutually exclusive with hours.
         * @deprecated
         * @min 1
         * @max 7
         * @default 1
         */
        days?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<NetworkUsage, ErrorResponse | void>({
        path: `/network_usage`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  packetStats = {
    /**
     * @description Returns packet counts, types, and routing statistics
     *
     * @tags Packets
     * @name PacketStatsList
     * @summary Get packet statistics
     * @request GET:/packet_stats
     */
    packetStatsList: (
      query?: {
        /**
         * Time range in hours (1-168 = 1 hour to 1 week)
         * @min 1
         * @max 168
         * @default 24
         * @example 24
         */
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            total_packets?: number;
            /** Packets this node transmitted, counted once per packet however many radios sent it. */
            transmitted_packets?: number | null;
            dropped_packets?: number | null;
            avg_rssi?: number;
            avg_snr?: number;
            avg_score?: number;
            avg_payload_length?: number;
            avg_tx_delay?: number;
            packet_types?: {
              type?: number;
              count?: number;
            }[];
            drop_reasons?: {
              reason?: string;
              count?: number;
            }[];
            /** One entry per radio, in configured order. Present only on a node with two or more radios. */
            radios?: PacketStatsRadio[];
            /** Receptions whose radio could not be identified. Multi-radio nodes only. */
            unattributed_rx_count?: number;
            /** Transmissions whose radio could not be identified. Multi-radio nodes only. */
            unattributed_tx_count?: number;
          };
        },
        any
      >({
        path: `/packet_stats`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  setDutyCycle = {
    /**
     * @description Enable or disable duty cycle limiting
     *
     * @tags System
     * @name SetDutyCycleCreate
     * @summary Set duty cycle
     * @request POST:/set_duty_cycle
     */
    setDutyCycleCreate: (
      data: {
        /**
         * Enable duty cycle limiting
         * @example true
         */
        enabled: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/set_duty_cycle`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  radioFrontend = {
    /**
     * @description AGC reset interval, external FEM gain and radio chip boosted RX gain of the default radio, read from the modem. KISS firmware v2 and OpenHop modem firmware that implements the RF frame commands report support; the controls a board supports come from the board itself.
     *
     * @tags System
     * @name RadioFrontendList
     * @summary Get default-radio RF front-end controls
     * @request GET:/radio_frontend
     * @secure
     */
    radioFrontendList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: RadioFrontendStatus;
        },
        any
      >({
        path: `/radio_frontend`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Applies the given settings to the default radio's modem and persists only the values it confirms. Takes effect immediately; no restart is needed. Omitted fields are left unchanged.
     *
     * @tags System
     * @name RadioFrontendCreate
     * @summary Set default-radio RF front-end controls
     * @request POST:/radio_frontend
     * @secure
     */
    radioFrontendCreate: (data: RadioFrontendSettings, params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          error?: string;
          restart_required?: boolean;
          data?: RadioFrontendApplyResult;
        },
        ErrorResponse
      >({
        path: `/radio_frontend`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  updateDutyCycleConfig = {
    /**
     * @description Update detailed duty cycle timing configuration
     *
     * @tags System
     * @name UpdateDutyCycleConfigCreate
     * @summary Update duty cycle configuration
     * @request POST:/update_duty_cycle_config
     * @secure
     */
    updateDutyCycleConfigCreate: (
      data: {
        enabled?: boolean;
        /** ON time in seconds */
        on_time?: number;
        /** OFF time in seconds */
        off_time?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/update_duty_cycle_config`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  updateRadioConfig = {
    /**
     * @description Update LoRa radio parameters. In multi-radio mode, pass radio_id to target a radios[] entry; air settings are written to that entry and mirrored to top-level radio when it is the default radio.
     *
     * @tags System
     * @name UpdateRadioConfigCreate
     * @summary Update radio configuration
     * @request POST:/update_radio_config
     * @secure
     */
    updateRadioConfigCreate: (
      data: {
        /** Optional multi-radio id from config.radios[].id */
        radio_id?: string;
        frequency?: number;
        bandwidth?: number;
        spreading_factor?: number;
        coding_rate?: number;
        tx_power?: number;
        preamble_length?: number;
        /** Repeater flood advert interval in hours (0 = off, 3-168) */
        flood_advert_interval_hours?: number;
        /** Legacy local advert interval in minutes (0 = off, 1-10080) */
        advert_interval_minutes?: number;
        /** Additional repeater advert interval in hours (0 = off, 1-168) */
        direct_advert_interval_hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, ErrorResponse>({
        path: `/update_radio_config`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  sensorsTypes = {
    /**
     * @description Discover installed sensor modules and return registered types with their settings schemas. Compatibility aliases such as pymc_modem remain loadable from existing definitions but are omitted from add-new choices.
     *
     * @tags Sensors
     * @name SensorsTypesList
     * @summary List available sensor types
     * @request GET:/sensors_types
     */
    sensorsTypesList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            types?: {
              type?: string;
              name?: string;
              description?: string;
              settings?: {
                key?: string;
                type?: 'string' | 'integer' | 'number';
                label?: string;
                default?: object;
                help?: string;
              }[];
            }[];
          };
        },
        any
      >({
        path: `/sensors_types`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  sensorsConfig = {
    /**
     * @description Returns current sensor definitions. Nonempty settings.password values are masked as *****; stored credentials are never included in this response. Each definition also includes _original_name so the client can preserve its password safely when renaming it while adding another sensor of the same type.
     *
     * @tags Sensors
     * @name SensorsConfigList
     * @summary Get current sensor configuration
     * @request GET:/sensors_config
     */
    sensorsConfigList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            enabled?: boolean;
            poll_interval_seconds?: number;
            auto_install_packages?: boolean;
            definitions?: {
              name?: string;
              /** The stored name used for masked-password round trips; not persisted on update. */
              _original_name?: string;
              type?: string;
              enabled?: boolean;
              auto_install_packages?: boolean;
              settings?: object;
            }[];
          };
        },
        any
      >({
        path: `/sensors_config`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  sensorsConfigUpdate = {
    /**
     * @description Update sensor definitions and persist to config.yaml under the provisioning lock. Names must be unique; sensor types may repeat, including existing pymc_modem aliases. Password value ***** preserves an existing secret; an empty string clears it. Pass the _original_name from GET when renaming an existing sensor to preserve its password, even if another sensor of the same type is added. Omit it for new definitions. Always returns restart_required=true.
     *
     * @tags Sensors
     * @name SensorsConfigUpdateCreate
     * @summary Update sensor configuration
     * @request POST:/sensors_config_update
     * @secure
     */
    sensorsConfigUpdateCreate: (
      data: {
        enabled?: boolean;
        /** @default 30 */
        poll_interval_seconds?: number;
        /** @default false */
        auto_install_packages?: boolean;
        definitions?: {
          name: string;
          /** Optional origin from GET for an existing definition; not persisted. */
          _original_name?: string;
          type: string;
          enabled?: boolean;
          auto_install_packages?: boolean;
          settings?: object;
        }[];
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            saved?: boolean;
            restart_required?: boolean;
            message?: string;
          };
        },
        any
      >({
        path: `/sensors_config_update`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  sensorsRead = {
    /**
     * @description Triggers an immediate read of all configured sensors and returns results.
     *
     * @tags Sensors
     * @name SensorsReadCreate
     * @summary Trigger one-shot sensor read
     * @request POST:/sensors_read
     */
    sensorsReadCreate: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            readings?: SensorReading[];
            summary?: SensorSummary;
          };
        },
        any
      >({
        path: `/sensors_read`,
        method: 'POST',
        format: 'json',
        ...params,
      }),
  };
  recentPackets = {
    /**
     * @description Retrieve recent packet history
     *
     * @tags Packets
     * @name RecentPacketsList
     * @summary Get recent packets
     * @request GET:/recent_packets
     */
    recentPacketsList: (
      query?: {
        /**
         * Maximum number of packets to return
         * @min 1
         * @max 1000
         * @default 100
         */
        limit?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: object[];
        },
        any
      >({
        path: `/recent_packets`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  packetByHash = {
    /**
     * No description
     *
     * @tags Packets
     * @name PacketByHashList
     * @summary Get packet by hash
     * @request GET:/packet_by_hash
     */
    packetByHashList: (
      query: {
        /** Packet hash to lookup */
        packet_hash: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, any>({
        path: `/packet_by_hash`,
        method: 'GET',
        query: query,
        ...params,
      }),
  };
  packetById = {
    /**
     * No description
     *
     * @tags Packets
     * @name PacketByIdList
     * @summary Get packet by ID
     * @request GET:/packet_by_id
     */
    packetByIdList: (
      query: {
        /** Packet database ID to lookup */
        packet_id: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, any>({
        path: `/packet_by_id`,
        method: 'GET',
        query: query,
        ...params,
      }),
  };
  packetTypeStats = {
    /**
     * @description Counts retained SQLite packet records by type over the requested window, including the open interval. Uses the same source as /packet_type_graph_data even when RRDtool is enabled for graphs.
     *
     * @tags Packets
     * @name PacketTypeStatsList
     * @summary Get packet type statistics
     * @request GET:/packet_type_stats
     */
    packetTypeStatsList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/packet_type_stats`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  routeStats = {
    /**
     * @description Statistics broken down by route type
     *
     * @tags Packets
     * @name RouteStatsList
     * @summary Get route statistics
     * @request GET:/route_stats
     */
    routeStatsList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            hours?: number;
            period?: string;
            data_source?: string;
            /** Packet count per route type name. */
            route_totals?: RouteTotals;
            total_packets?: number;
            /** Route mix of each radio's receptions, in configured order. Present only on a node with two or more radios. */
            radios?: {
              radio_id?: string;
              /** Packet count per route type name. */
              route_totals?: RouteTotals;
              total_packets?: number;
            }[];
            /** Packets this node sent itself, which no radio received. Multi-radio nodes only. */
            originated?: {
              /** Packet count per route type name. */
              route_totals?: RouteTotals;
              total_packets?: number;
            };
            /** Receptions whose radio could not be identified. Multi-radio nodes only. */
            unattributed_count?: number;
          };
        },
        any
      >({
        path: `/route_stats`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  filteredPackets = {
    /**
     * @description Retrieve packets filtered by type, route, and timestamp
     *
     * @tags Packets
     * @name FilteredPacketsList
     * @summary Get filtered packets
     * @request GET:/filtered_packets
     */
    filteredPacketsList: (
      query?: {
        /**
         * Packet type filter
         * @min 0
         * @max 15
         */
        type?: number;
        /**
         * Route type filter
         * @min 1
         * @max 3
         */
        route?: number;
        /** Start timestamp (Unix) */
        start_timestamp?: number;
        /** End timestamp (Unix) */
        end_timestamp?: number;
        /**
         * Maximum results
         * @default 1000
         */
        limit?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/filtered_packets`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  neighborLinks = {
    /**
     * @description Returns observation-only neighbour link metrics by upstream peer hash.
     *
     * @tags Packets
     * @name NeighborLinksList
     * @summary Get observed neighbour link snapshots
     * @request GET:/neighbor_links
     */
    neighborLinksList: (
      query?: {
        /**
         * Mark links as active when last-seen age is within this threshold.
         * @min 1
         * @default 90
         */
        active_within_seconds?: number;
        /**
         * Maximum number of link snapshots to return.
         * @min 1
         * @max 5000
         * @default 500
         */
        limit?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<NeighborLinksResponse, any>({
        path: `/neighbor_links`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  neighborLinkHistory = {
    /**
     * @description Returns historical packet observations for a single upstream peer hash.
     *
     * @tags Packets
     * @name NeighborLinkHistoryList
     * @summary Get neighbour link packet history
     * @request GET:/neighbor_link_history
     */
    neighborLinkHistoryList: (
      query: {
        /** Upstream peer hash to query. */
        peer_hash: string;
        /**
         * Path hash size in bytes for the peer hash.
         * @min 1
         * @max 3
         */
        path_hash_size: number;
        /**
         * Time window in hours.
         * @min 1
         * @max 168
         * @default 24
         */
        hours?: number;
        /**
         * Maximum rows (or buckets) to return.
         * @min 1
         * @max 5000
         * @default 1000
         */
        limit?: number;
        /**
         * Bucket width in seconds; the answer carries `buckets` instead of `rows`.
         * @min 60
         */
        bucket_seconds?: number;
        /** Only observations heard by this radio. */
        radio_id?: string;
        /** With `bucket_seconds`, split each bucket per receiving radio; every bucket then carries `radio_id`. */
        by_radio?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<NeighborLinkHistoryResponse, any>({
        path: `/neighbor_link_history`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  rrdData = {
    /**
     * @description Retrieve Round-Robin Database metrics for graphing. **Note:** This endpoint extracts parameters from the request internally. Parameters are handled automatically by the backend.
     *
     * @tags Charts
     * @name RrdDataList
     * @summary Get RRD time-series data
     * @request GET:/rrd_data
     */
    rrdDataList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            start_time?: number;
            end_time?: number;
            step?: number;
            timestamps?: number[];
            metrics?: object;
          };
        },
        any
      >({
        path: `/rrd_data`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  packetTypeGraphData = {
    /**
     * @description Returns bar chart data showing packet counts by type
     *
     * @tags Charts
     * @name PacketTypeGraphDataList
     * @summary Get packet type distribution graph data
     * @request GET:/packet_type_graph_data
     */
    packetTypeGraphDataList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
        /** @default "average" */
        resolution?: 'average' | 'max' | 'min';
        /**
         * Comma-separated packet types or 'all'
         * @default "all"
         */
        types?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            start_time?: number;
            end_time?: number;
            step?: number;
            /** @example "bar" */
            chart_type?: string;
            series?: {
              name?: string;
              type?: string;
              data?: number[];
            }[];
          };
        },
        any
      >({
        path: `/packet_type_graph_data`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  metricsGraphData = {
    /**
     * @description Returns time-series data for system metrics like packet counts, RSSI, SNR, etc. For rx_count, tx_count and drop_count, RRDtool returns packets per second and SQLite returns packets per step. Divide bucket counts by step before converting to an hourly rate. Do not difference successive samples. Available metrics: - rx_count: Received packets - tx_count: Transmitted packets - drop_count: Dropped packets - policy_events: Policy events per step, independent of counter_mode - avg_rssi: Average RSSI (dBm) - avg_snr: Average SNR (dB) - avg_length: Average packet length - avg_score: Average score - neighbor_count: Neighbor count
     *
     * @tags Charts
     * @name MetricsGraphDataList
     * @summary Get system metrics graph data
     * @request GET:/metrics_graph_data
     */
    metricsGraphDataList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
        /** @default "average" */
        resolution?: 'average' | 'max' | 'min';
        /**
         * Comma-separated metric names or 'all'
         * @default "all"
         * @example "rx_count,tx_count,avg_rssi"
         */
        metrics?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            data_source?: 'rrd' | 'sqlite';
            /** Units of the RX, TX and drop series only. */
            counter_mode?: 'rate_per_second' | 'bucket_count';
            start_time?: number;
            end_time?: number;
            /**
             * Source sample duration in seconds.
             * @min 1
             */
            step?: number;
            timestamps?: number[];
            series?: {
              name?: string;
              type?: string;
              data?: number[][];
            }[];
          };
        },
        any
      >({
        path: `/metrics_graph_data`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  lbtDiagnostics = {
    /**
     * @description Returns aggregated Listen Before Talk (LBT) diagnostics for transmission-path packets, aligned to RF health buckets for correlation analysis. Notes: - LBT total attempts are derived as `lbt_attempts + 1` from stored packet metadata. - Node-wide RF counts and signal averages use all packet rows in the same time bucket. Only TX-path rows contribute to LBT attempts and retries. - Buckets are bounded and aggregated server-side for efficient dashboard refresh. - On a node with two or more radios the response also carries `radios`, the same summary and bucket shape per radio, counting physical transmissions.
     *
     * @tags Charts
     * @name LbtDiagnosticsList
     * @summary Get LBT diagnostics aligned with RF metrics
     * @request GET:/lbt_diagnostics
     */
    lbtDiagnosticsList: (
      query?: {
        /**
         * Fallback range in hours when explicit timestamps are not provided.
         * @min 1
         * @max 168
         * @default 24
         */
        hours?: number;
        /**
         * Inclusive start timestamp (Unix epoch seconds).
         * @format float
         */
        start_timestamp?: number;
        /**
         * Inclusive end timestamp (Unix epoch seconds).
         * @format float
         */
        end_timestamp?: number;
        /**
         * Bucket width in seconds. If omitted, server auto-selects based on range.
         * @min 60
         * @max 3600
         */
        bucket_seconds?: number;
        /**
         * Attempt threshold used to classify severe contention events.
         * @min 2
         * @max 16
         * @default 4
         */
        severe_attempt_threshold?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: LbtDiagnosticsResponse;
        },
        any
      >({
        path: `/lbt_diagnostics`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  noiseFloorHistory = {
    /**
     * @description Historical noise floor measurements, oldest first. On a node with two or more radios every sample names the radio it was read from, and radio_id pages that radio's samples on their own; offset paging over the combined series is stable only while nothing is filtered out. Samples stored before per-radio sampling, and every sample on a single-radio node, carry no radio id.
     *
     * @tags Noise Floor
     * @name NoiseFloorHistoryList
     * @summary Get noise floor history
     * @request GET:/noise_floor_history
     */
    noiseFloorHistoryList: (
      query?: {
        /**
         * Time range in hours
         * @min 1
         * @max 168
         * @default 24
         */
        hours?: number;
        /**
         * Maximum samples to return. Defaults to 300 per hour, at least 2000.
         * @min 1
         * @max 1000000
         */
        limit?: number;
        /**
         * @min 0
         * @default 0
         */
        offset?: number;
        /** Return only samples read from this radio. */
        radio_id?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            history?: NoiseFloorSample[];
            hours?: number;
            count?: number;
            limit?: number;
            offset?: number;
            /** Echoed back only when the request named a radio. */
            radio_id?: string;
          };
        },
        any
      >({
        path: `/noise_floor_history`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  noiseFloorStats = {
    /**
     * @description Statistical analysis of noise floor measurements. Without radio_id on a node with two or more radios this averages two receivers on two bands, which describes neither; name a radio there.
     *
     * @tags Noise Floor
     * @name NoiseFloorStatsList
     * @summary Get noise floor statistics
     * @request GET:/noise_floor_stats
     */
    noiseFloorStatsList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
        /** Summarise only samples read from this radio. */
        radio_id?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            stats?: {
              measurement_count?: number;
              avg_noise_floor?: number;
              min_noise_floor?: number;
              max_noise_floor?: number;
              hours?: number;
            };
            hours?: number;
            /** Echoed back only when the request named a radio. */
            radio_id?: string;
          };
        },
        any
      >({
        path: `/noise_floor_stats`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  noiseFloorChartData = {
    /**
     * @description Formatted noise floor data for charting
     *
     * @tags Noise Floor
     * @name NoiseFloorChartDataList
     * @summary Get noise floor chart data
     * @request GET:/noise_floor_chart_data
     */
    noiseFloorChartDataList: (
      query?: {
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/noise_floor_chart_data`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  cadCalibrationStart = {
    /**
     * @description Begin Channel Activity Detection calibration process
     *
     * @tags CAD Calibration
     * @name CadCalibrationStartCreate
     * @summary Start CAD calibration
     * @request POST:/cad_calibration_start
     */
    cadCalibrationStartCreate: (
      data: {
        /**
         * Number of samples to collect
         * @min 1
         * @max 64
         * @default 8
         * @example 8
         */
        samples?: number;
        /**
         * Delay between samples in milliseconds
         * @min 10
         * @max 1000
         * @default 100
         * @example 100
         */
        delay?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/cad_calibration_start`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  radioLease = {
    /**
     * @description Whether this repeater can lend its radio to a plugin, and who holds it now. A repeater without radio lease support answers 404; plugins fall back to another hand-over method then.
     *
     * @tags Radio Lease
     * @name RadioLeaseList
     * @summary Radio lease state
     * @request GET:/radio_lease
     * @secure
     */
    radioLeaseList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: RadioLeaseStatus;
        },
        any
      >({
        path: `/radio_lease`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Pauses the mesh (RX stops, an in-flight transmission may finish for up to 5 s, later sends fail), sleeps the chip and closes its SPI device, GPIO lines and CH341 handle so the caller can open them. Replies with the hardware block to open the chip with. Only `sx1262` and `sx1262_ch341` single-radio setups can be lent. The lease ends when it is released, when it expires without renewal, or when the holder plugin is stopped through the plugin API. Expiry stops the managed borrower and confirms closure before reopening the chip. A private checkpoint fences any old borrower on restart. The lease is bound to the authenticated caller. Protocol 2 is required. A timed-out operation stays tracked; query status before retrying. Restoration failures retain the lease and retry, rather than reporting success.
     *
     * @tags Radio Lease
     * @name AcquireCreate
     * @summary Borrow the radio
     * @request POST:/radio_lease/acquire
     * @secure
     */
    acquireCreate: (
      data: {
        protocol_version: 2;
        /**
         * Running managed plugin id of the borrower; the lease is released when that plugin is stopped.
         * @example "gdfu.updater"
         */
        holder: string;
        /**
         * Lease length in seconds; values outside the range are clamped.
         * @min 30
         * @max 300
         * @default 120
         */
        ttl_s?: number;
        /** Must be true. The repeater does not relay anything while the radio is lent. */
        confirm_mesh_suspend: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: RadioLease;
        },
        RadioLeaseError | void
      >({
        path: `/radio_lease/acquire`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Radio Lease
     * @name RenewCreate
     * @summary Extend a radio lease
     * @request POST:/radio_lease/renew
     * @secure
     */
    renewCreate: (
      data: {
        lease_id: string;
        /**
         * @min 30
         * @max 300
         * @default 120
         */
        ttl_s?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: RadioLease;
        },
        RadioLeaseError
      >({
        path: `/radio_lease/renew`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Requires the acquiring principal and explicit hardware-closed acknowledgement. Rebuilds the radio with the normal set-up and restarts RX. Idempotent: releasing an unknown or expired lease succeeds with `released: false`.
     *
     * @tags Radio Lease
     * @name ReleaseCreate
     * @summary Give the radio back
     * @request POST:/radio_lease/release
     * @secure
     */
    releaseCreate: (
      data: {
        /** Must be true after all borrower radio handles and workers have closed. */
        radio_closed: boolean;
        lease_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            released?: boolean;
            state?: 'idle' | 'acquiring' | 'leased' | 'restoring' | 'restore_failed';
            /** Only `ok` confirms a successful return. Failed restores answer 503 and retain the lease. */
            radio_status?: string;
          };
        },
        void
      >({
        path: `/radio_lease/release`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  cadCalibrationStop = {
    /**
     * No description
     *
     * @tags CAD Calibration
     * @name CadCalibrationStopCreate
     * @summary Stop CAD calibration
     * @request POST:/cad_calibration_stop
     */
    cadCalibrationStopCreate: (params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/cad_calibration_stop`,
        method: 'POST',
        format: 'json',
        ...params,
      }),
  };
  cadManualCheck = {
    /**
     * @description Execute one or more immediate CAD checks and return aggregated detection metrics.
     *
     * @tags CAD Calibration
     * @name CadManualCheckCreate
     * @summary Run manual CAD check
     * @request POST:/cad_manual_check
     */
    cadManualCheckCreate: (
      data?: {
        /**
         * Number of CAD checks to perform.
         * @min 1
         * @max 32
         * @default 1
         */
        samples?: number;
        /**
         * Temporary CAD peak threshold.
         * @min 0
         * @max 255
         */
        det_peak?: number;
        /**
         * Temporary CAD minimum threshold.
         * @min 0
         * @max 255
         */
        det_min?: number;
        /**
         * CAD symbol count used by the radio.
         * @default 2
         */
        cad_symbol_num?: 1 | 2 | 4 | 8 | 16;
        /**
         * Timeout per CAD check in milliseconds.
         * @min 50
         * @max 5000
         * @default 500
         */
        cad_timeout_ms?: number;
        /**
         * Apply det_peak and det_min to live radio thresholds before checks.
         * @default false
         */
        apply_live?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            det_peak?: number;
            det_min?: number;
            cad_symbol_num?: number;
            cad_timeout_ms?: number;
            apply_live?: boolean;
            samples?: number;
            attempts?: number;
            detections?: number;
            non_detections?: number;
            timeouts?: number;
            errors?: number;
            cad_done_count?: number;
            detection_rate?: number;
            detected?: boolean;
          };
        },
        any
      >({
        path: `/cad_manual_check`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  saveCadSettings = {
    /**
     * @description Save calibrated CAD peak and min values to configuration
     *
     * @tags CAD Calibration
     * @name SaveCadSettingsCreate
     * @summary Save CAD settings
     * @request POST:/save_cad_settings
     * @secure
     */
    saveCadSettingsCreate: (
      data: {
        /**
         * CAD peak value
         * @min 0
         * @max 255
         * @example 127
         */
        peak: number;
        /**
         * CAD minimum value
         * @min 0
         * @max 255
         * @example 64
         */
        min_val: number;
        /**
         * CAD symbol count to persist for runtime CAD detections.
         * @default 2
         */
        cad_symbol_num?: 1 | 2 | 4 | 8 | 16;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, ErrorResponse>({
        path: `/save_cad_settings`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  cadCalibrationStream = {
    /**
     * @description Server-Sent Events stream of calibration progress
     *
     * @tags CAD Calibration
     * @name CadCalibrationStreamList
     * @summary CAD calibration SSE stream
     * @request GET:/cad_calibration_stream
     */
    cadCalibrationStreamList: (params: RequestParams = {}) =>
      this.request<string, any>({
        path: `/cad_calibration_stream`,
        method: 'GET',
        ...params,
      }),
  };
  advertsByContactType = {
    /**
     * @description Retrieve advertisements filtered by contact type
     *
     * @tags Adverts
     * @name AdvertsByContactTypeList
     * @summary Get adverts by contact type
     * @request GET:/adverts_by_contact_type
     */
    advertsByContactTypeList: (
      query?: {
        /** Contact type to filter by */
        contact_type?: number;
        /**
         * Maximum number of results
         * @default 100
         */
        limit?: number;
        /**
         * Time range in hours
         * @default 24
         */
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/adverts_by_contact_type`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  advert = {
    /**
     * @description Delete a specific advertisement by ID
     *
     * @tags Adverts
     * @name AdvertDelete
     * @summary Delete specific advert
     * @request DELETE:/advert
     */
    advertDelete: (
      query: {
        /** Advert ID to delete */
        advert_id: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/advert`,
        method: 'DELETE',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  transportKeys = {
    /**
     * @description Get list of all transport encryption keys
     *
     * @tags Transport Keys
     * @name TransportKeysList
     * @summary List transport keys
     * @request GET:/transport_keys
     * @secure
     */
    transportKeysList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: object[];
        },
        any
      >({
        path: `/transport_keys`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Generate a new transport encryption key
     *
     * @tags Transport Keys
     * @name TransportKeysCreate
     * @summary Create transport key
     * @request POST:/transport_keys
     * @secure
     */
    transportKeysCreate: (
      data: {
        /** Key name/identifier */
        name?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/transport_keys`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  transportKey = {
    /**
     * @description Retrieve specific transport key details
     *
     * @tags Transport Keys
     * @name TransportKeyList
     * @summary Get transport key
     * @request GET:/transport_key
     * @secure
     */
    transportKeyList: (
      query: {
        /** Key ID to retrieve */
        key_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/transport_key`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Update an existing transport encryption key
     *
     * @tags Transport Keys
     * @name TransportKeyUpdate
     * @summary Update transport key
     * @request PUT:/transport_key
     * @secure
     */
    transportKeyUpdate: (
      query: {
        /** Key ID to update */
        key_id: string;
      },
      data: {
        /** Updated key name */
        name?: string;
        /** Updated flood policy */
        flood_policy?: 'allow' | 'deny';
        /** Updated transport key hex */
        transport_key?: string;
        /** Updated parent transport key ID */
        parent_id?: number | null;
        /**
         * Updated last-used timestamp in ISO-8601 format
         * @format date-time
         */
        last_used?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/transport_key`,
        method: 'PUT',
        query: query,
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Remove a transport encryption key
     *
     * @tags Transport Keys
     * @name TransportKeyDelete
     * @summary Delete transport key
     * @request DELETE:/transport_key
     * @secure
     */
    transportKeyDelete: (
      query: {
        /** Key ID to delete */
        key_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/transport_key`,
        method: 'DELETE',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  unscopedFloodPolicy = {
    /**
     * @description Modify network flood policy settings
     *
     * @tags Network Policy
     * @name UnscopedFloodPolicyCreate
     * @summary Update unscoped flood policy
     * @request POST:/unscoped_flood_policy
     * @secure
     */
    unscopedFloodPolicyCreate: (data: object, params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/unscoped_flood_policy`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  defaultRegion = {
    /**
     * @description Get current mesh default region used for locally-originated flood adverts.
     *
     * @tags Network Policy
     * @name DefaultRegionList
     * @summary Get default region
     * @request GET:/default_region
     * @secure
     */
    defaultRegionList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            default_region?: string | null;
          };
          message?: string;
          error?: string;
        },
        any
      >({
        path: `/default_region`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Set or clear mesh default region. Pass null to clear.
     *
     * @tags Network Policy
     * @name DefaultRegionCreate
     * @summary Update default region
     * @request POST:/default_region
     * @secure
     */
    defaultRegionCreate: (
      data: {
        /** Region name to set, or null to clear. */
        default_region: string | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/default_region`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  pingNeighbor = {
    /**
     * @description Send ping to a specific neighbor node
     *
     * @tags Network Policy
     * @name PingNeighborCreate
     * @summary Ping neighbor node
     * @request POST:/ping_neighbor
     * @secure
     */
    pingNeighborCreate: (
      data: {
        /** Target node identifier */
        target_id: string;
        /**
         * Ping timeout in seconds
         * @default 10
         */
        timeout?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            target_id: string;
            rtt_ms: number;
            snr_db: number;
            rssi: number;
            path: string[];
            tag: number;
            path_hash_mode?: number;
          };
          message?: string;
          error?: string;
        },
        any
      >({
        path: `/ping_neighbor`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  trace = {
    /**
     * @description Send a MeshCore TRACE through the supplied hop hashes. The repeater automatically adds its own hash at both ends. For example, path ["d0"] becomes a closed route [local, "d0", local]. Success requires the final return to the originating repeater, not an overheard intermediate transmission.
     *
     * @tags Network Policy
     * @name TraceCreate
     * @summary Trace an explicit direct multi-hop path
     * @request POST:/trace
     * @secure
     */
    traceCreate: (
      data: {
        /**
         * Ordered hops, for example ["d0"]. The local repeater is added at both ends automatically. Each string hop must be exactly 2, 4, or 8 hex characters (optional 0x prefix) to match the hash width. Limit is 62 hops for 1-byte, 62 for 2-byte, and 42 for 4-byte hashes.
         * @maxItems 62
         * @minItems 1
         */
        path: string[];
        /** TRACE hash-width exponent; 0=1 byte, 1=2 bytes, 2=4 bytes. */
        path_hash_mode?: 0 | 1 | 2;
        /**
         * @min 1
         * @max 120
         * @default 15
         */
        timeout?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            requested_path: string[];
            /** Completed closed route including the origin. Hashes come from the matched TRACE payload, not independently discovered identities. */
            path: string[];
            /** One raw signed-byte SNR encoding per radio link, including final local reception. Values are stored as unsigned bytes; subtract 256 from values above 127, then divide by 4 for dB. */
            path_snrs?: number[];
            rtt_ms: number;
            snr_db: number;
            rssi: number;
            tag: number;
            path_hash_mode: number;
          };
          message?: string;
          error?: string;
        },
        any
      >({
        path: `/trace`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  traceInfo = {
    /**
     * @description Return the local repeater hash for each supported TRACE hash width.
     *
     * @tags Network Policy
     * @name TraceInfoList
     * @summary Get local TRACE identity hashes
     * @request GET:/trace_info
     * @secure
     */
    traceInfoList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            hashes: Record<string, string>;
            path_hash_modes: Record<string, number>;
          };
          error?: string;
        },
        any
      >({
        path: `/trace_info`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  discoverNeighborsStart = {
    /**
     * @description Start a short-lived discovery broadcast session and return a session ID for SSE streaming.
     *
     * @tags Network Policy
     * @name DiscoverNeighborsStartCreate
     * @summary Start neighbor discovery session
     * @request POST:/discover_neighbors_start
     */
    discoverNeighborsStartCreate: (
      data?: {
        /**
         * @min 1
         * @max 60
         * @default 5
         */
        timeout?: number;
        /**
         * @min 0
         * @max 255
         * @default 4
         */
        filter_mask?: number;
        /**
         * @min 0
         * @default 0
         */
        since?: number;
        /** @default false */
        prefix_only?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            session_id?: string;
            tag?: number;
            status?: string;
            timeout?: number;
            filter_mask?: number;
            since?: number;
            prefix_only?: boolean;
            created_at?: number;
            started_at?: number | null;
            completed_at?: number | null;
            count?: number;
            error?: string | null;
          };
          message?: string;
          error?: string;
        },
        any
      >({
        path: `/discover_neighbors_start`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  discoverNeighborsStream = {
    /**
     * @description Stream live neighbor discovery session events via Server-Sent Events (SSE).
     *
     * @tags Network Policy
     * @name DiscoverNeighborsStreamList
     * @summary Stream discovery events
     * @request GET:/discover_neighbors_stream
     * @secure
     */
    discoverNeighborsStreamList: (
      query: {
        session_id: string;
        last_event_id?: number;
        /** JWT token for EventSource clients that cannot send Authorization headers. */
        token?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<string, any>({
        path: `/discover_neighbors_stream`,
        method: 'GET',
        query: query,
        secure: true,
        ...params,
      }),
  };
  addDiscoveredNeighbor = {
    /**
     * @description Persist a discovered node into the adverts/neighbors store for future management.
     *
     * @tags Network Policy
     * @name AddDiscoveredNeighborCreate
     * @summary Add discovered node as neighbor
     * @request POST:/add_discovered_neighbor
     * @secure
     */
    addDiscoveredNeighborCreate: (
      data: {
        /** Hex pubkey (8-byte or 32-byte form). */
        pub_key: string;
        node_name?: string | null;
        node_type?: number;
        rssi?: number | null;
        response_snr?: number | null;
        snr?: number | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: object;
          message?: string;
          error?: string;
        },
        any
      >({
        path: `/add_discovered_neighbor`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  policy = {
    /**
     * @description Returns normalized policy engine configuration and grouped channel hash/pubkey entries.
     *
     * @tags Network Policy
     * @name PolicyList
     * @summary Get policy document
     * @request GET:/policy
     * @secure
     */
    policyList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            policy_file?: string;
            exists?: boolean;
            policy_engine?: object;
            groups?: object;
          };
        },
        any
      >({
        path: `/policy`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Update policy_engine configuration while preserving or replacing named groups.
     *
     * @tags Network Policy
     * @name PolicyCreate
     * @summary Update policy document
     * @request POST:/policy
     * @secure
     */
    policyCreate: (data: object, params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/policy`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  policyValidate = {
    /**
     * @description Validate a policy payload without saving it to disk.
     *
     * @tags Network Policy
     * @name PolicyValidateCreate
     * @summary Validate policy payload
     * @request POST:/policy_validate
     * @secure
     */
    policyValidateCreate: (data: object, params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            valid?: boolean;
            normalized?: object;
            effective?: object;
          };
        },
        any
      >({
        path: `/policy_validate`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  policyPreview = {
    /**
     * @description Read-only historical replay of one rule, treated as enabled and evaluated alone using the supplied groups or current saved groups. Does not save or apply policy. Includes stored duplicate and TX records. Uses a bounded read-only snapshot, at most 20000 recent records and a 3-second evaluation budget. Partial results are explicitly marked. Returns up to five newest matching records with their original paths and the recorded values of successful conditions. ANY evaluation stops at the first successful condition. Example text is capped at 512 characters and explicitly marked if truncated. No raw packet data or group secrets are returned. Mode and local_transmission were not historically recorded.
     *
     * @tags Network Policy
     * @name PolicyPreviewCreate
     * @summary Preview one draft rule against stored packets
     * @request POST:/policy_preview
     * @secure
     */
    policyPreviewCreate: (
      data: {
        rule: Record<string, any>;
        /**
         * @min 0.25
         * @max 168
         */
        hours: number;
        objects?: Record<string, any>;
        groups?: Record<string, any>;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            start_time: number;
            end_time: number;
            total: number;
            scanned: number;
            checked: number;
            matched: number;
            skipped: number;
            limited: boolean;
            limit_reason: 'row_limit' | 'time_limit' | 'regex_timeout' | null;
            /** @maxItems 5 */
            samples: {
              id: number;
              timestamp: number;
              packet_hash: string | null;
              type: number;
              route: number;
              rssi: number | null;
              snr: number | null;
              path: string[];
              /** @maxItems 32 */
              conditions: {
                /** Zero-based index in the submitted rule's conditions. */
                index: number;
                actual: string | number | boolean | string[] | null;
                truncated: boolean;
              }[];
            }[];
          };
        },
        any
      >({
        path: `/policy_preview`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };

  policyGroups = {
    /**
     * @description List named channel hash and pubkey groups.
     *
     * @tags Network Policy
     * @name PolicyGroupsList
     * @summary List policy groups
     * @request GET:/policy_groups
     * @secure
     */
    policyGroupsList: (
      query?: {
        /** Optional group kind filter. */
        kind?: 'channel_hashes' | 'pubkeys';
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: object;
        },
        any
      >({
        path: `/policy_groups`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Create a named group for channel hashes or pubkeys.
     *
     * @tags Network Policy
     * @name PolicyGroupsCreate
     * @summary Create policy group
     * @request POST:/policy_groups
     * @secure
     */
    policyGroupsCreate: (
      data: {
        kind: 'channel_hashes' | 'pubkeys';
        group_id?: string;
        friendly_name?: string;
        description?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/policy_groups`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Delete a named group and all of its entries.
     *
     * @tags Network Policy
     * @name PolicyGroupsDelete
     * @summary Delete policy group
     * @request DELETE:/policy_groups
     * @secure
     */
    policyGroupsDelete: (
      data: {
        kind: 'channel_hashes' | 'pubkeys';
        group_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/policy_groups`,
        method: 'DELETE',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  policyGroupEntries = {
    /**
     * @description Return entries for a specific named channel hash/pubkey group.
     *
     * @tags Network Policy
     * @name PolicyGroupEntriesList
     * @summary List group entries
     * @request GET:/policy_group_entries
     * @secure
     */
    policyGroupEntriesList: (
      query: {
        kind: 'channel_hashes' | 'pubkeys';
        group_id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: object;
        },
        any
      >({
        path: `/policy_group_entries`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Add a friendly-named entry to a policy group.
     *
     * @tags Network Policy
     * @name PolicyGroupEntriesCreate
     * @summary Add group entry
     * @request POST:/policy_group_entries
     * @secure
     */
    policyGroupEntriesCreate: (
      data: {
        kind: 'channel_hashes' | 'pubkeys';
        group_id: string;
        value: string;
        entry_id?: string;
        friendly_name?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/policy_group_entries`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Remove an entry by entry_id or value from a policy group.
     *
     * @tags Network Policy
     * @name PolicyGroupEntriesDelete
     * @summary Remove group entry
     * @request DELETE:/policy_group_entries
     * @secure
     */
    policyGroupEntriesDelete: (
      data: {
        kind: 'channel_hashes' | 'pubkeys';
        group_id: string;
        entry_id?: string;
        value?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/policy_group_entries`,
        method: 'DELETE',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  createIdentity = {
    /**
     * @description Create a new companion or room server identity. `name` must be non-empty after trimming leading/trailing whitespace (whitespace-only values are rejected).
     *
     * @tags Identities
     * @name CreateIdentityCreate
     * @summary Create new identity
     * @request POST:/create_identity
     */
    createIdentityCreate: (
      data: {
        /**
         * Identity registration name (alphanumeric, spaces, hyphens, underscores).
         * Trimmed; must not be empty or whitespace-only.
         * @minLength 1
         * @maxLength 64
         * @pattern ^[a-zA-Z0-9_\-\s]+$
         * @example "General Chat"
         */
        name: string;
        /**
         * 32- or 64-byte hex key (64 or 128 chars). Omit for auto-generation
         * @pattern ^(?:[0-9a-fA-F]{64}|[0-9a-fA-F]{128})$
         * @example "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
         */
        identity_key?: string;
        /**
         * - companion: Companion identity with a TCP endpoint
         * - room_server: Room server for group chat
         * @example "room_server"
         */
        type: 'companion' | 'room_server';
        /** Type-specific settings */
        settings?: {
          /**
           * Admin authentication password (room_server only)
           * @minLength 4
           * @example "admin123"
           */
          admin_password?: string;
          /**
           * Guest authentication password (room_server only)
           * @minLength 4
           * @example "guest123"
           */
          guest_password?: string;
          /**
           * Maximum messages to keep (hard limit 32)
           * @min 1
           * @max 32
           * @default 32
           * @example 32
           */
          max_posts?: number;
          /**
           * Advertised node name (companion only; defaults to identity name)
           * @example "My Companion"
           */
          node_name?: string;
          /**
           * Room-server flood advert interval in hours (0 = off)
           * @min 0
           * @max 168
           * @example 6
           */
          flood_advert_interval_hours?: number;
          /**
           * Room-server additional advert interval in hours (0 = off)
           * @min 0
           * @max 168
           * @example 2
           */
          direct_advert_interval_hours?: number;
          /**
           * TCP listener port (companion only)
           * @min 1
           * @max 65535
           * @default 5000
           * @example 5000
           */
          tcp_port?: number;
          /**
           * TCP listener bind address (companion only)
           * @default "0.0.0.0"
           * @example "0.0.0.0"
           */
          bind_address?: string;
        };
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            name?: string;
            type?: string;
            hash?: string;
            public_key?: string;
          };
        },
        ErrorResponse
      >({
        path: `/create_identity`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  identities = {
    /**
     * @description Returns configured room servers and companions plus runtime registration info. Companion entries with missing or blank registration names are assigned a stable `companion_<pubkeyPrefix>` name derived from the identity key and persisted when possible.
     *
     * @tags Identities
     * @name IdentitiesList
     * @summary List all identities
     * @request GET:/identities
     */
    identitiesList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            identities?: Identity[];
          };
        },
        any
      >({
        path: `/identities`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  identity = {
    /**
     * @description Retrieve details of a specific identity by name
     *
     * @tags Identities
     * @name IdentityList
     * @summary Get specific identity
     * @request GET:/identity
     */
    identityList: (
      query: {
        /** Identity name to retrieve */
        name: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: Identity;
        },
        any
      >({
        path: `/identity`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  updateIdentity = {
    /**
     * @description Modify an existing identity's configuration. For `room_server`, `name` is required to locate the identity. For `companion`, provide `name` OR `lookup_identity_key` OR `public_key_prefix` (at least 8 hex characters for prefix lookups) when the registration name is unknown.
     *
     * @tags Identities
     * @name UpdateIdentityUpdate
     * @summary Update identity
     * @request PUT:/update_identity
     * @secure
     */
    updateIdentityUpdate: (
      data: {
        /** @default "room_server" */
        type?: 'room_server' | 'companion';
        /** Current identity registration name (required for room_server; optional for companion if lookup fields are set) */
        name?: string;
        /**
         * Companion only: hex private identity key (full or unique prefix, min 8 hex chars)
         * to locate the companion when `name` is omitted.
         */
        lookup_identity_key?: string;
        /** Companion only: ed25519 public key hex prefix (min 8 hex chars) to locate the companion when `name` is omitted. */
        public_key_prefix?: string;
        /** New identity name (optional; must be non-empty if provided) */
        new_name?: string;
        /** New identity key (optional) */
        identity_key?: string;
        /** Updated settings (room server settings may include flood_advert_interval_hours and direct_advert_interval_hours) */
        settings?: object;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/update_identity`,
        method: 'PUT',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  deleteIdentity = {
    /**
     * @description Remove an identity from the system. For `room_server`, `name` is required. For `companion`, provide `name` OR `lookup_identity_key` OR `public_key_prefix` (at least 8 hex characters for prefix lookups).
     *
     * @tags Identities
     * @name DeleteIdentityDelete
     * @summary Delete identity
     * @request DELETE:/delete_identity
     * @secure
     */
    deleteIdentityDelete: (
      query?: {
        /** Identity registration name to delete (required for room_server) */
        name?: string;
        /** Identity kind (default room_server) */
        type?: 'room_server' | 'companion';
        /** Companion only: hex identity key (full or unique prefix, min 8 hex chars) when `name` is omitted. */
        lookup_identity_key?: string;
        /** Companion only: public key hex prefix (min 8 hex chars) when `name` is omitted. */
        public_key_prefix?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/delete_identity`,
        method: 'DELETE',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  sendRoomServerAdvert = {
    /**
     * @description Broadcast a room server advertisement packet
     *
     * @tags Identities
     * @name SendRoomServerAdvertCreate
     * @summary Send room server advertisement
     * @request POST:/send_room_server_advert
     * @secure
     */
    sendRoomServerAdvertCreate: (
      data: {
        /** Room server identity name */
        name: string;
        /** Node name for the advertisement */
        node_name?: string;
        /**
         * GPS latitude
         * @format float
         * @example 0
         */
        latitude?: number;
        /**
         * GPS longitude
         * @format float
         * @example 0
         */
        longitude?: number;
        /**
         * Disable forwarding flag
         * @default false
         */
        disable_fwd?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/send_room_server_advert`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  aclInfo = {
    /**
     * @description Get ACL configuration and statistics for all registered identities. Returns information including: - Identity name, type, and hash - Max clients allowed - Number of authenticated clients - Password configuration status - Read-only access setting
     *
     * @tags ACL
     * @name AclInfoList
     * @summary Get ACL information for all identities
     * @request GET:/acl_info
     */
    aclInfoList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            acls?: {
              /** @example "repeater" */
              name?: string;
              /** @example "repeater" */
              type?: 'repeater' | 'room_server';
              /**
               * @pattern ^0x[0-9a-fA-F]{2}$
               * @example "0x42"
               */
              hash?: string;
              /** @example 100 */
              max_clients?: number;
              /**
               * Entries that logged in or sent a message since
               * they were loaded. Entries provisioned with
               * setperm and not yet used are not counted.
               * @example 5
               */
              authenticated_clients?: number;
              /**
               * Set while the stored ACL cannot be read (at
               * startup, and until a later login or change
               * reads it): stored entries cannot log in, and
               * the entries listed are not the stored ones.
               */
              store_error?: string | null;
              /**
               * All entries in the ACL, sessions and provisioned
               * @example 7
               */
              acl_entries?: number;
              /**
               * Entries kept across restarts
               * @example 2
               */
              stored_entries?: number;
              /** @example true */
              has_admin_password?: boolean;
              /** @example true */
              has_guest_password?: boolean;
              /**
               * Repeater read-only password set (always false for room servers)
               * @example false
               */
              has_ro_password?: boolean;
              /** @example true */
              allow_read_only?: boolean;
            }[];
            /** @example 3 */
            total_identities?: number;
            /** @example 15 */
            total_authenticated_clients?: number;
          };
        },
        any
      >({
        path: `/acl_info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  aclClients = {
    /**
     * @description List the entries in an identity's access control list: sessions from logins, and entries provisioned with setperm or /acl_set_permissions that may not have logged in yet (last_activity 0).
     *
     * @tags ACL
     * @name AclClientsList
     * @summary List ACL clients
     * @request GET:/acl_clients
     */
    aclClientsList: (
      query?: {
        /**
         * Identity hash
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        identity_hash?: string;
        /**
         * Identity name
         * @example "General"
         */
        identity_name?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            clients?: ACLClient[];
            /** Number of clients returned */
            count?: number;
            /**
             * Identity name to error, for identities whose stored ACL
             * cannot be read now; their list is not the stored one.
             */
            store_errors?: Record<string, string>;
            /** Filter applied (if any) */
            filter?: {
              identity_hash?: string | null;
              identity_name?: string | null;
            } | null;
          };
        },
        any
      >({
        path: `/acl_clients`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  aclRemoveClient = {
    /**
     * @description Remove a client from the access control list
     *
     * @tags ACL
     * @name AclRemoveClientCreate
     * @summary Remove client from ACL
     * @request POST:/acl_remove_client
     */
    aclRemoveClientCreate: (
      data: {
        /**
         * Identity name ("repeater" or a room server's name). Preferred
         * over identity_hash, which two identities can share. With
         * neither, the client is removed from every ACL.
         * @example "repeater"
         */
        identity_name?: string;
        /**
         * Identity hash
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        identity_hash?: string;
        /**
         * Client public key to remove. Its stored entry is removed too.
         * @pattern ^[0-9a-fA-F]{64}$
         * @example "03ccf3bb0bed9a5109868a1e33ed020519aab6dbb30e42df3b11a21d21416fff"
         */
        client_pubkey: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<SuccessResponse, any>({
        path: `/acl_remove_client`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  aclSetPermissions = {
    /**
     * @description The web equivalent of the `setperm` CLI command. The entry is stored, so the key logs in with a blank password after a restart. A room server stores admins only, as MeshCore firmware does; other roles there last until a restart (`persisted: false`). To remove an entry, use /acl_remove_client.
     *
     * @tags ACL
     * @name AclSetPermissionsCreate
     * @summary Add or change an ACL entry
     * @request POST:/acl_set_permissions
     */
    aclSetPermissionsCreate: (
      data: {
        /**
         * Identity name ("repeater" or a room server's name)
         * @example "repeater"
         */
        identity_name: string;
        /**
         * Full client public key
         * @pattern ^[0-9a-fA-F]{64}$
         * @example "03ccf3bb0bed9a5109868a1e33ed020519aab6dbb30e42df3b11a21d21416fff"
         */
        client_pubkey: string;
        /**
         * Permissions byte. The low two bits are the role: 1 read-only,
         * 2 read-write, 3 admin; 0 (guest) is refused here.
         * @min 1
         * @max 255
         * @example 3
         */
        permissions: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          message?: string;
          error?: string;
          data?: {
            identity_name?: string;
            identity_type?: 'repeater' | 'room_server';
            client_pubkey?: string;
            permissions?: 'admin' | 'read_write' | 'read_only' | 'guest';
            permissions_value?: number;
            /** Whether the entry survives a restart */
            persisted?: boolean;
          };
        },
        any
      >({
        path: `/acl_set_permissions`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  aclStats = {
    /**
     * @description Get statistics about access control lists
     *
     * @tags ACL
     * @name AclStatsList
     * @summary Get ACL statistics
     * @request GET:/acl_stats
     */
    aclStatsList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            /** Identities with an access list (the repeater and room servers) */
            total_identities?: number;
            /** ACL entries across them, sessions and provisioned alike */
            total_clients?: number;
            admin_clients?: number;
            /** Entries that are not admins (any other role) */
            guest_clients?: number;
            by_identity_type?: Record<
              string,
              {
                count?: number;
                clients?: number;
              }
            >;
          };
        },
        any
      >({
        path: `/acl_stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  roomMessages = {
    /**
     * @description Retrieve messages from a room with pagination. **Max Messages Per Room**: 32 (hard limit) - Older messages auto-deleted every 10 minutes - Cannot be increased beyond 32
     *
     * @tags Room Server
     * @name RoomMessagesList
     * @summary Get room messages
     * @request GET:/room_messages
     */
    roomMessagesList: (
      query?: {
        /**
         * Name of the room (use this OR room_hash)
         * @example "General"
         */
        room_name?: string;
        /**
         * Hash of room identity (use this OR room_name)
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        room_hash?: string;
        /**
         * Max messages to return
         * @min 1
         * @max 100
         * @default 50
         * @example 50
         */
        limit?: number;
        /**
         * Skip first N messages (for pagination)
         * @min 0
         * @default 0
         * @example 0
         */
        offset?: number;
        /**
         * Only return messages after this Unix timestamp
         * @format float
         * @example 1734567890.5
         */
        since_timestamp?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            room_name?: string;
            room_hash?: string;
            messages?: RoomMessage[];
            /** Number of messages in this response */
            count?: number;
            /** Total messages in room (max 32) */
            total?: number;
            limit?: number;
            offset?: number;
          };
        },
        ErrorResponse
      >({
        path: `/room_messages`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  roomPostMessage = {
    /**
     * @description Add a new message to a room server. Message will be distributed to all synced clients. **Special author values:** - `"server"` or `"system"` - System message, goes to ALL clients (API only) - Any hex string - Normal message, NOT sent to that client **Security:** - Radio messages cannot use server key (blocked) - API messages can use server key (for announcements) **Rate Limits:** - 10 messages/minute per author_pubkey - 160 bytes max message length - Global 1.1s gap between transmissions
     *
     * @tags Room Server
     * @name RoomPostMessageCreate
     * @summary Post message to room
     * @request POST:/room_post_message
     */
    roomPostMessageCreate: (
      data: {
        /**
         * Name of the room (use this OR room_hash)
         * @example "General"
         */
        room_name?: string;
        /**
         * Hash of room identity (use this OR room_name)
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        room_hash?: string;
        /**
         * Message text (auto-truncated at 160 bytes)
         * @minLength 1
         * @maxLength 160
         * @example "Hello from API"
         */
        message: string;
        /**
         * Author's public key as hex string (64 chars), or special values:
         * - "server" = system message (all clients receive)
         * - "system" = alias for "server"
         * - hex string = normal message (author won't receive)
         * @example "abc123def456..."
         */
        author_pubkey: string;
        /**
         * Message type:
         * - 0: Plain text
         * - 2: Signed plain text
         * @default 0
         * @example 0
         */
        txt_type?: 0 | 2;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            /** Database ID of created message */
            message_id?: number;
            room_name?: string;
            room_hash?: string;
            /** Always true - distribution is async */
            queued_for_distribution?: boolean;
            /** True if author_pubkey was "server" */
            is_server_message?: boolean;
            /** Explains message distribution behavior */
            author_filter_note?: string;
          };
        },
        ErrorResponse
      >({
        path: `/room_post_message`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  roomStats = {
    /**
     * @description Get detailed statistics for one or all room servers. **Room Limits:** - 32 messages maximum per room (hard limit) - Messages auto-expire every 10 minutes - Author filtering: messages not sent back to author
     *
     * @tags Room Server
     * @name RoomStatsList
     * @summary Get room statistics
     * @request GET:/room_stats
     */
    roomStatsList: (
      query?: {
        /**
         * Get stats for specific room (omit for all rooms)
         * @example "General"
         */
        room_name?: string;
        /**
         * Get stats by room hash (use this OR room_name)
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        room_hash?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            room_name?: string;
            room_hash?: string;
            /**
             * Current message count (max 32)
             * @min 0
             * @max 32
             * @example 15
             */
            total_messages?: number;
            /**
             * Total clients that have synced
             * @min 0
             * @example 8
             */
            total_clients?: number;
            /**
             * Clients active within timeout window
             * @min 0
             * @example 3
             */
            active_clients?: number;
            /**
             * Message limit setting (always 32)
             * @min 1
             * @max 32
             * @example 32
             */
            max_posts?: number;
            /**
             * Distribution task is active
             * @example true
             */
            sync_running?: boolean;
            /** List of all clients with sync status */
            clients?: RoomClient[];
          };
        },
        ErrorResponse
      >({
        path: `/room_stats`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  roomClients = {
    /**
     * @description List all clients synced to a room with their status. **Client Filtering:** - Clients only receive messages where author_pubkey ≠ client_pubkey - unsynced_count shows pending messages for each client - is_active indicates client synced within timeout window
     *
     * @tags Room Server
     * @name RoomClientsList
     * @summary Get room clients
     * @request GET:/room_clients
     */
    roomClientsList: (
      query?: {
        /**
         * Room name
         * @example "General"
         */
        room_name?: string;
        /**
         * Room hash (use this OR room_name)
         * @pattern ^0x[0-9a-fA-F]{2}$
         * @example "0x42"
         */
        room_hash?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            room_name?: string;
            room_hash?: string;
            clients?: RoomClient[];
          };
        },
        ErrorResponse
      >({
        path: `/room_clients`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  roomMessage = {
    /**
     * No description
     *
     * @tags Room Server
     * @name RoomMessageDelete
     * @summary Delete specific message
     * @request DELETE:/room_message
     */
    roomMessageDelete: (
      query: {
        room_name?: string;
        room_hash?: string;
        message_id: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, any>({
        path: `/room_message`,
        method: 'DELETE',
        query: query,
        ...params,
      }),
  };
  roomMessagesClear = {
    /**
     * @description ⚠️ Destructive operation - cannot be undone!
     *
     * @tags Room Server
     * @name RoomMessagesClearDelete
     * @summary Clear all room messages
     * @request DELETE:/room_messages_clear
     */
    roomMessagesClearDelete: (
      query?: {
        room_name?: string;
        room_hash?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            deleted_count?: number;
          };
        },
        any
      >({
        path: `/room_messages_clear`,
        method: 'DELETE',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  needsSetup = {
    /**
     * No description
     *
     * @tags System
     * @name NeedsSetupList
     * @summary Check setup wizard status
     * @request GET:/needs_setup
     */
    needsSetupList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/needs_setup`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  siteInfo = {
    /**
     * No description
     *
     * @tags System
     * @name SiteInfoList
     * @summary Get site and host info
     * @request GET:/site_info
     */
    siteInfoList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/site_info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  hardwareOptions = {
    /**
     * No description
     *
     * @tags System
     * @name HardwareOptionsList
     * @summary Get supported hardware options
     * @request GET:/hardware_options
     */
    hardwareOptionsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/hardware_options`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  radioPresets = {
    /**
     * No description
     *
     * @tags System
     * @name RadioPresetsList
     * @summary Get radio presets
     * @request GET:/radio_presets
     */
    radioPresetsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/radio_presets`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  serialPorts = {
    /**
     * No description
     *
     * @tags System
     * @name SerialPortsList
     * @summary List available serial ports
     * @request GET:/serial_ports
     */
    serialPortsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/serial_ports`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  setupWizard = {
    /**
     * No description
     *
     * @tags System
     * @name SetupWizardCreate
     * @summary Submit setup wizard payload
     * @request POST:/setup_wizard
     */
    setupWizardCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/setup_wizard`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  webFrontends = {
    /**
     * @description Returns built-in Repeater UI, openHop Console (if installed), and enabled application UI plugins that can be selected via web.web_path.
     *
     * @tags System
     * @name WebFrontendsList
     * @summary List selectable primary web frontends
     * @request GET:/web_frontends
     */
    webFrontendsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/web_frontends`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  checkPymcConsole = {
    /**
     * No description
     *
     * @tags System
     * @name CheckPymcConsoleList
     * @summary Check pyMC console availability
     * @request GET:/check_pymc_console
     */
    checkPymcConsoleList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/check_pymc_console`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  observerPolling = {
    /**
     * @description Owner WebUI session only. Never returns passwords or private keys.
     *
     * @tags Observer Polling
     * @name ObserverPollingList
     * @summary Read polling settings, work state and recent results
     * @request GET:/observer_polling
     * @secure
     */
    observerPollingList: (params: RequestParams = {}) =>
      this.request<ObserverPollingResponse, void>({
        path: `/observer_polling`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  observerPollingReset = {
    /**
     * @description Owner WebUI session only. Never returns passwords or private keys.
     *
     * @tags Observer Polling
     * @name ObserverPollingResetCreate
     * @summary Clear a latched polling stop after reviewing target access
     * @request POST:/observer_polling_reset
     * @secure
     */
    observerPollingResetCreate: (
      data: {
        revision: string;
        /** @pattern ^[0-9A-Fa-f]{64}$ */
        key: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<ObserverPollingResponse, void>({
        path: `/observer_polling_reset`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  mqttStatus = {
    /**
     * @description Per-broker sent counters are session-only and reset when the broker connection is recreated or the service restarts. They count locally accepted payload bytes, not confirmed delivery or network overhead. For persistent rolling totals, including Glass telemetry, use /network_usage.
     *
     * @tags System
     * @name MqttStatusList
     * @summary Get MQTT runtime status
     * @request GET:/mqtt_status
     */
    mqttStatusList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          data?: {
            handler_active?: boolean;
            brokers?: {
              enabled?: boolean;
              name?: string;
              host?: string;
              format?: string;
              neighbors?: boolean;
              /** Owner sessions only. This connected broker is selected by the running observer poller, including between exchanges. */
              polling?: boolean;
              status?: {
                connected?: boolean;
                reconnecting?: boolean;
              };
              /** Locally accepted outgoing message counts and UTF-8 payload bytes for this broker connection. Reset on connection recreation or service restart, not on a normal reconnect. Excludes topics, protocol overhead, retries and Glass's separate client; accepted messages are not guaranteed delivered. */
              sent?: MqttSentCounters;
            }[];
            neighbors?: object | null;
          };
        },
        any
      >({
        path: `/mqtt_status`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  brokerPresets = {
    /**
     * No description
     *
     * @tags System
     * @name BrokerPresetsList
     * @summary List MQTT broker presets
     * @request GET:/broker_presets
     */
    brokerPresetsList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            id: string;
            name: string;
            /** @format uri */
            website?: string;
            /**
             * Optional HTTPS coordinator suggestion only. Never enables polling or changes a broker.
             * @format uri
             * @maxLength 95
             * @pattern ^https://
             */
            polling_url?: string;
            brokers: Record<string, any>[];
          }[];
        },
        any
      >({
        path: `/broker_presets`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  publishNeighbors = {
    /**
     * @description Runs one neighbours cycle immediately: a zero-hop discovery broadcast, a serialized scope query per neighbour, then a publish to every opted-in broker. Returns as soon as the cycle is scheduled; the cycle itself takes minutes. Poll /mqtt_status for the outcome.
     *
     * @tags System
     * @name PublishNeighborsCreate
     * @summary Publish the neighbours table now
     * @request POST:/publish_neighbors
     * @secure
     */
    publishNeighborsCreate: (params: RequestParams = {}) =>
      this.request<SuccessResponse, void>({
        path: `/publish_neighbors`,
        method: 'POST',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  neighborScopes = {
    /**
     * @description Region scopes learned from the anon-regions query the neighbours publisher issues, keyed by lowercase pubkey hex. One row per neighbour that has been queried; neighbours never queried are simply absent. `scopes` is the last answer given and an empty string is a real answer meaning the neighbour serves unscoped traffic only. `status`/`queried_at` describe the most recent query, which may have failed after a good answer, so `responded_at` is what says how fresh `scopes` is. `served` carries this node's own scopes in the same comma-separated form — the very string it sends when a neighbour asks it the same question — so a client can tell which of a neighbour's scopes it already shares.
     *
     * @tags Network Policy
     * @name NeighborScopesList
     * @summary Last known region scopes per neighbour
     * @request GET:/neighbor_scopes
     * @secure
     */
    neighborScopesList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          error?: string;
          count?: number;
          served?: {
            /** This node's own advertised scopes, comma-separated, `*` first when it floods unscoped. Empty when they cannot be read. */
            scopes: string;
          };
          data?: Record<string, NeighborScopeRecord>;
        },
        any
      >({
        path: `/neighbor_scopes`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),
  };
  queryNeighborScopes = {
    /**
     * @description Sends a single route-direct anon-regions request and waits for the reply, then stores and returns the outcome. Nothing is published to MQTT; the periodic cycle owns the neighbors topic. The request only reaches a zero-hop neighbour, and the responder rate-limits anonymous replies (4 per 3 minutes), so both a multi-hop target and a repeated query show up as `timeout`. Errors when a neighbours cycle already holds the scope helper.
     *
     * @tags Network Policy
     * @name QueryNeighborScopesCreate
     * @summary Query one neighbour's region scopes now
     * @request POST:/query_neighbor_scopes
     * @secure
     */
    queryNeighborScopesCreate: (
      data: {
        /** Full 64-character public key hex of the neighbour */
        pubkey: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          error?: string;
          data?: {
            pubkey: string;
            status: 'responded' | 'timeout' | 'send_failed';
            /** Comma-separated scope names; empty when unscoped */
            scopes: string;
            /** Whether the request actually reached the air */
            transmitted: boolean;
            queried_at?: number | null;
            responded_at?: number | null;
          };
        },
        void
      >({
        path: `/query_neighbor_scopes`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  updateWebConfig = {
    /**
     * No description
     *
     * @tags System
     * @name UpdateWebConfigCreate
     * @summary Update web configuration
     * @request POST:/update_web_config
     * @secure
     */
    updateWebConfigCreate: (data: object, params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/update_web_config`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  updateMqttConfig = {
    /**
     * @description Pass polling only with an owner Web session. Settings and revision come from GET /observer_polling. A polling-only update applies immediately; combined broker changes stop polling until restart. Omitting polling preserves it.
     *
     * @tags System
     * @name UpdateMqttConfigCreate
     * @summary Update MQTT configuration
     * @request POST:/update_mqtt_config
     * @secure
     */
    updateMqttConfigCreate: (
      data: {
        polling?: {
          revision: string;
          settings: ObserverPollingSettings;
        };
        [key: string]: any;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          error?: string;
          data?: {
            persisted?: boolean;
            restart_required?: boolean;
            message?: string;
            polling?: ObserverPollingSnapshot;
          };
        },
        void
      >({
        path: `/update_mqtt_config`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  updateAdvertRateLimitConfig = {
    /**
     * No description
     *
     * @tags Adverts
     * @name UpdateAdvertRateLimitConfigCreate
     * @summary Update advert rate limit configuration
     * @request POST:/update_advert_rate_limit_config
     * @secure
     */
    updateAdvertRateLimitConfigCreate: (data: object, params: RequestParams = {}) =>
      this.request<SuccessResponse, any>({
        path: `/update_advert_rate_limit_config`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  bulkPackets = {
    /**
     * No description
     *
     * @tags Packets
     * @name BulkPacketsList
     * @summary Fetch packets in bulk
     * @request GET:/bulk_packets
     */
    bulkPacketsList: (
      query?: {
        /** @default 1000 */
        limit?: number;
        /** @default 0 */
        offset?: number;
        start_timestamp?: number;
        end_timestamp?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/bulk_packets`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  airtimeData = {
    /**
     * No description
     *
     * @tags Packets
     * @name AirtimeDataList
     * @summary Get lightweight airtime packet rows
     * @request GET:/airtime_data
     */
    airtimeDataList: (
      query?: {
        start_timestamp?: number;
        end_timestamp?: number;
        /** @default 50000 */
        limit?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/airtime_data`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  radioPacketRates = {
    /**
     * @description Receptions and transmissions per radio per time bucket. A relayed packet is a reception on its ingress radio and a transmission on every radio that sent it, so a relay fanned out across a bridge counts once on each radio.
     *
     * @tags Charts
     * @name RadioPacketRatesList
     * @summary Get per-radio packet counts over time
     * @request GET:/radio_packet_rates
     */
    radioPacketRatesList: (
      query?: {
        /**
         * @min 1
         * @max 168
         * @default 24
         */
        hours?: number;
        /**
         * Bucket width. Defaults to 300 for windows up to 6 hours, else 3600.
         * @min 60
         * @max 86400
         */
        bucket_seconds?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            hours?: number;
            bucket_seconds?: number;
            radios?: RadioPacketRateSeries[];
            unattributed_rx_count?: number;
            unattributed_tx_count?: number;
          };
        },
        any
      >({
        path: `/radio_packet_rates`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  airtimeChartData = {
    /**
     * No description
     *
     * @tags Charts
     * @name AirtimeChartDataList
     * @summary Get server-aggregated airtime chart buckets
     * @request GET:/airtime_chart_data
     */
    airtimeChartDataList: (
      query?: {
        start_timestamp?: number;
        end_timestamp?: number;
        /** @default 60 */
        bucket_seconds?: number;
        /**
         * Fallback spreading factor. Ignored whenever the server can read its own radio profiles, which are authoritative and are never applied across two Fabric radios.
         * @default 9
         */
        sf?: number;
        /**
         * Fallback bandwidth in Hz. See `sf`.
         * @default 62500
         */
        bw_hz?: number;
        /**
         * Fallback coding-rate denominator (5-8). See `sf`.
         * @default 5
         */
        cr?: number;
        /**
         * Fallback preamble length in symbols. See `sf`.
         * @default 17
         */
        preamble?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            /** Width of each bucket in seconds. */
            bucket_seconds?: number;
            /** Combined series across every radio, retained for UI builds that predate `radios`. */
            buckets?: AirtimeBucket[];
            /** Reception events across every radio in the window. */
            rx_total?: number;
            /** Transmission events across every radio in the window. */
            tx_total?: number;
            /** One series per active radio, in configured order. A relayed packet appears as RX on its ingress radio and TX on every radio that successfully transmitted it. */
            radios?: {
              radio_id?: string;
              /** Air settings this radio's time-on-air was computed with. A null field means the setting could not be read; airtime is reported as zero rather than estimated from a default that was never on the air. */
              profile?: AirtimeRadioProfile;
              buckets?: AirtimeBucket[];
              rx_total?: number;
              tx_total?: number;
            }[];
            /** Receptions on a multi-radio node whose radio could not be identified (history predating radio attribution, or a radio no longer configured). Never guessed onto another radio. */
            unattributed_rx_count?: number;
            /** Transmissions with no identifiable radio. See above. */
            unattributed_tx_count?: number;
          };
        },
        any
      >({
        path: `/airtime_chart_data`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  advertsCountByContactType = {
    /**
     * No description
     *
     * @tags Adverts
     * @name AdvertsCountByContactTypeList
     * @summary Get advert count for contact type
     * @request GET:/adverts_count_by_contact_type
     */
    advertsCountByContactTypeList: (
      query: {
        contact_type: string;
        hours?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/adverts_count_by_contact_type`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  advertRateLimitStats = {
    /**
     * No description
     *
     * @tags Adverts
     * @name AdvertRateLimitStatsList
     * @summary Get advert rate-limit runtime stats
     * @request GET:/advert_rate_limit_stats
     */
    advertRateLimitStatsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/advert_rate_limit_stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  crcErrorCount = {
    /**
     * @description Total CRC errors in the window. radio_id narrows it to one radio's counter; errors recorded before per-radio sampling carry no radio id and are counted only by the unfiltered call.
     *
     * @tags System
     * @name CrcErrorCountList
     * @summary Get CRC error count
     * @request GET:/crc_error_count
     */
    crcErrorCountList: (
      query?: {
        /** @default 24 */
        hours?: number;
        /** Count only errors from this radio's counter. */
        radio_id?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            crc_error_count?: number;
            hours?: number;
            /** Echoed back only when the request named a radio. */
            radio_id?: string;
          };
        },
        any
      >({
        path: `/crc_error_count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  crcErrorHistory = {
    /**
     * @description CRC error batches in the window, oldest first. On a node with two or more radios every batch names the radio whose counter it came from.
     *
     * @tags System
     * @name CrcErrorHistoryList
     * @summary Get CRC error history
     * @request GET:/crc_error_history
     */
    crcErrorHistoryList: (
      query?: {
        /** @default 24 */
        hours?: number;
        limit?: number;
        /** Return only errors from this radio's counter. */
        radio_id?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: {
            history?: CrcErrorSample[];
            hours?: number;
            count?: number;
            /** Echoed back only when the request named a radio. */
            radio_id?: string;
          };
        },
        any
      >({
        path: `/crc_error_history`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  memoryDebug = {
    /**
     * No description
     *
     * @tags System
     * @name MemoryDebugList
     * @summary Get memory diagnostics
     * @request GET:/memory_debug
     */
    memoryDebugList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/memory_debug`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name MemoryDebugCreate
     * @summary Start/stop memory diagnostics tracing
     * @request POST:/memory_debug
     */
    memoryDebugCreate: (
      data: {
        action?: 'start' | 'stop';
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/memory_debug`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  configExport = {
    /**
     * @description Secrets are redacted unless include_secrets=true. A backup that includes secrets requires an owner session, a Web JWT in the Authorization header; API keys and query-string JWTs receive 403 with error_code=owner_session_required and may still take the redacted export.
     *
     * @tags System
     * @name ConfigExportList
     * @summary Export configuration
     * @request GET:/config_export
     */
    configExportList: (
      query?: {
        include_secrets?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            meta: {
              /** @format date-time */
              exported_at: string;
              version: string;
              config_path: string;
              includes_secrets: boolean;
            };
            config: object;
          };
          error?: string;
        },
        ErrorResponse
      >({
        path: `/config_export`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  configImport = {
    /**
     * @description Merge supported sections into the authoritative config file. Adding or changing mcp, or replacing the admin password or JWT secret, requires an owner session: a Web JWT in the Authorization header. API keys and query-string JWTs receive 403 with error_code=owner_session_required for those changes and may import everything else, including an unchanged mcp section. BearerAuth and ApiKeyAuth here are web API credentials, not MCP credentials. First-run imports retain their setup exception; an mcp section that only repeats the disabled defaults is ignored there and the local section kept, while an enabled or customized one is refused. repeater.security.credential_epoch is device-local and never imported. Enabled MCP is strictly validated before persistence; errors return safe field/rule messages and error_code, never submitted values. Disabled MCP bypasses validation of its inactive fields. MCP settings are restart-only: a successful import reports restart_required=true, not a live listener change. The token-authenticated MCP protocol runs on a separate ASGI listener, not this web API.
     *
     * @tags System
     * @name ConfigImportCreate
     * @summary Import configuration
     * @request POST:/config_import
     * @secure
     */
    configImportCreate: (data: ConfigImportRequest, params: RequestParams = {}) =>
      this.request<ConfigImportResult, ConfigImportResult | void | ErrorResponse>({
        path: `/config_import`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  identityExport = {
    /**
     * No description
     *
     * @tags Identities
     * @name IdentityExportList
     * @summary Export repeater identity key
     * @request GET:/identity_export
     */
    identityExportList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            identity_key_hex: string;
            key_length_bytes: number;
            public_key_hex?: string;
            node_address?: string;
          };
          error?: string;
        },
        any
      >({
        path: `/identity_export`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  generateVanityKey = {
    /**
     * No description
     *
     * @tags Identities
     * @name GenerateVanityKeyCreate
     * @summary Generate vanity identity key
     * @request POST:/generate_vanity_key
     */
    generateVanityKeyCreate: (
      data: {
        /**
         * @minLength 1
         * @maxLength 8
         */
        prefix: string;
        apply?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success: boolean;
          data: {
            public_hex: string;
            private_hex: string;
            attempts: number;
            applied?: boolean;
          };
          error?: string;
        },
        any
      >({
        path: `/generate_vanity_key`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbStats = {
    /**
     * No description
     *
     * @tags System
     * @name DbStatsList
     * @summary Get database statistics
     * @request GET:/db_stats
     */
    dbStatsList: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            database_size_bytes: number;
            rrd_size_bytes: number;
            tables: {
              name: string;
              row_count: number;
              oldest_timestamp?: number;
              newest_timestamp?: number;
              has_timestamp: boolean;
            }[];
          };
          error?: string;
        },
        any
      >({
        path: `/db_stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  dbPurge = {
    /**
     * No description
     *
     * @tags System
     * @name DbPurgeCreate
     * @summary Purge database tables
     * @request POST:/db_purge
     */
    dbPurgeCreate: (data: object, params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: Record<
            string,
            {
              deleted?: number;
              error?: string;
            }
          >;
          message: string;
          error?: string;
        },
        any
      >({
        path: `/db_purge`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbVacuum = {
    /**
     * No description
     *
     * @tags System
     * @name DbVacuumCreate
     * @summary Vacuum SQLite database
     * @request POST:/db_vacuum
     */
    dbVacuumCreate: (params: RequestParams = {}) =>
      this.request<
        {
          success: boolean;
          data: {
            size_before: number;
            size_after: number;
            freed_bytes: number;
          };
          error?: string;
        },
        any
      >({
        path: `/db_vacuum`,
        method: 'POST',
        format: 'json',
        ...params,
      }),
  };
  docs = {
    /**
     * No description
     *
     * @tags System
     * @name DocsList
     * @summary Serve Swagger UI docs page
     * @request GET:/docs
     */
    docsList: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/docs`,
        method: 'GET',
        ...params,
      }),
  };
  api = {
    /**
     * No description
     *
     * @tags Authentication
     * @name AuthTokensList
     * @summary List API tokens (alias path)
     * @request GET:/api/auth/tokens
     */
    authTokensList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/auth/tokens`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Authentication
     * @name AuthTokensCreate
     * @summary Create API token (alias path)
     * @request POST:/api/auth/tokens
     */
    authTokensCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/auth/tokens`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Authentication
     * @name AuthTokensDelete
     * @summary Revoke API token (alias path)
     * @request DELETE:/api/auth/tokens/{token_id}
     */
    authTokensDelete: (tokenId: number, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/auth/tokens/${tokenId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  companion = {
    /**
     * No description
     *
     * @tags System
     * @name CompanionList
     * @summary List companion bridge instances
     * @request GET:/companion
     */
    companionList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SelfInfoList
     * @summary Get local companion identity info
     * @request GET:/companion/self_info
     */
    selfInfoList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/self_info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ContactsList
     * @summary List companion contacts
     * @request GET:/companion/contacts
     */
    contactsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/contacts`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ContactList
     * @summary Get one companion contact
     * @request GET:/companion/contact
     */
    contactList: (
      query: {
        pub_key: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/companion/contact`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ImportRepeaterContactsCreate
     * @summary Import repeater adverts into companion contacts
     * @request POST:/companion/import_repeater_contacts
     */
    importRepeaterContactsCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/import_repeater_contacts`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ChannelsList
     * @summary List companion channels
     * @request GET:/companion/channels
     */
    channelsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/channels`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name StatsList
     * @summary Get companion stats
     * @request GET:/companion/stats
     */
    statsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/stats`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description The history a companion keeps when `message_history` is on, `id` ascending. Pass the last `id` seen as `since` to read only what is new; each client keeps its own cursor. A message the companion sent, from any client, has its own key as `sender_key`.
     *
     * @tags System
     * @name MessagesList
     * @summary Companion message history, received and sent, oldest first
     * @request GET:/companion/messages
     */
    messagesList: (
      query?: {
        /**
         * Return only rows with an `id` above this
         * @min 0
         * @default 0
         */
        since?: number;
        /**
         * Max rows to return; clamped to 1-500
         * @min 1
         * @max 500
         * @default 100
         */
        limit?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          data?: CompanionHistoryMessage[];
        },
        void
      >({
        path: `/companion/messages`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SendTextCreate
     * @summary Send direct text message via companion
     * @request POST:/companion/send_text
     */
    sendTextCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/send_text`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SendChannelMessageCreate
     * @summary Send channel message via companion
     * @request POST:/companion/send_channel_message
     */
    sendChannelMessageCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/send_channel_message`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name LoginCreate
     * @summary Initiate companion login flow
     * @request POST:/companion/login
     */
    loginCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/login`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name RequestStatusCreate
     * @summary Request companion status frame
     * @request POST:/companion/request_status
     */
    requestStatusCreate: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/request_status`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name RequestTelemetryCreate
     * @summary Request companion telemetry frame
     * @request POST:/companion/request_telemetry
     */
    requestTelemetryCreate: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/request_telemetry`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SendCommandCreate
     * @summary Send command to companion
     * @request POST:/companion/send_command
     */
    sendCommandCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/send_command`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ResetPathCreate
     * @summary Reset companion route/path state
     * @request POST:/companion/reset_path
     */
    resetPathCreate: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/reset_path`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SetAdvertNameCreate
     * @summary Set companion advert name
     * @request POST:/companion/set_advert_name
     */
    setAdvertNameCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/set_advert_name`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SetAdvertLocationCreate
     * @summary Set companion advert location
     * @request POST:/companion/set_advert_location
     */
    setAdvertLocationCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/companion/set_advert_location`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name EventsList
     * @summary Stream companion events (SSE)
     * @request GET:/companion/events
     */
    eventsList: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/companion/events`,
        method: 'GET',
        ...params,
      }),
  };
  update = {
    /**
     * @description Returns null when the resource is missing or malformed. Applicable is true only for an exact stable installed version match, ignoring an optional v prefix. Development, prerelease and local versions are preview only.
     *
     * @tags System
     * @name ReleaseNotesList
     * @summary Get offline release notes bundled with this installation
     * @request GET:/update/release_notes
     * @secure
     */
    releaseNotesList: (params: RequestParams = {}) =>
      this.request<
        {
          success: true;
          installed: string;
          applicable: boolean;
          release: ReleaseNotes | null;
        },
        void
      >({
        path: `/update/release_notes`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name OptionsUpdate
     * @summary Release notes CORS preflight
     * @request OPTIONS:/update/release_notes
     */
    optionsUpdate: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/update/release_notes`,
        method: 'OPTIONS',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name StatusList
     * @summary Get update service status
     * @request GET:/update/status
     */
    statusList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/status`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name CheckList
     * @summary Trigger or fetch update check
     * @request GET:/update/check
     */
    checkList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/check`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name CheckCreate
     * @summary Trigger update check
     * @request POST:/update/check
     */
    checkCreate: (data?: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/check`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name InstallCreate
     * @summary Install available update
     * @request POST:/update/install
     */
    installCreate: (data?: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/install`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ProgressList
     * @summary Stream update progress (SSE)
     * @request GET:/update/progress
     */
    progressList: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/update/progress`,
        method: 'GET',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ChannelsList
     * @summary List update channels
     * @request GET:/update/channels
     */
    channelsList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/channels`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name SetChannelCreate
     * @summary Set update channel
     * @request POST:/update/set_channel
     */
    setChannelCreate: (data: object, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/set_channel`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags System
     * @name ChangelogList
     * @summary Get update changelog
     * @request GET:/update/changelog
     */
    changelogList: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/update/changelog`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  cli = {
    /**
     * No description
     *
     * @tags System
     * @name PostCli
     * @summary Execute repeater CLI command
     * @request POST:/cli
     * @secure
     */
    postCli: (
      data: {
        command: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<object, any>({
        path: `/cli`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  plugins = {
    /**
     * @description List plugins installed by the local plugin manager. Returns 503 when the plugin manager process is not running.
     *
     * @tags Plugins
     * @name PluginsList
     * @summary List installed plugins
     * @request GET:/plugins
     * @secure
     */
    pluginsList: (params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
          plugins?: PluginStatus[];
        },
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Fetch the curated openHop plugin catalogue and annotate entries with install state and the currently approved catalogue version. Failures contacting the R2 catalogue do not affect installed plugins.
     *
     * @tags Plugins
     * @name CatalogueList
     * @summary List curated plugin catalogue
     * @request GET:/plugins/catalogue
     */
    catalogueList: (
      query?: {
        /** Force refresh of the catalogue cache */
        refresh?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/catalogue`,
        method: 'GET',
        query: query,
        ...params,
      }),

    /**
     * @description Download the exact GitHub Release wheel approved by the R2 catalogue version and SHA-256, verify its manifest, install it, and enable the plugin.
     *
     * @tags Plugins
     * @name CatalogueInstallCreate
     * @summary Install a plugin from the catalogue
     * @request POST:/plugins/catalogue_install
     */
    catalogueInstallCreate: (
      data: {
        id: string;
        /** Optional assertion of the currently approved version */
        version?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/catalogue_install`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name UpdatesList
     * @summary Check plugin update availability
     * @request GET:/plugins/updates
     */
    updatesList: (
      query: {
        id: string;
        refresh?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/updates`,
        method: 'GET',
        query: query,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name UpdateCreate
     * @summary Update an installed plugin to the approved catalogue version
     * @request POST:/plugins/update
     */
    updateCreate: (
      data: {
        id: string;
        version?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/update`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Server-sent events for a plugin's last catalogue install or update, as /update/progress streams the repeater's own updater. JSON events: `connected`, `line`, `status` (idle, running, complete, error), `keepalive`, and one `done` that ends the stream. Idle streams end after a minute. Uploaded wheels are not reported.
     *
     * @tags Plugins
     * @name ProgressList
     * @summary Stream an install or update's progress
     * @request GET:/plugins/progress
     * @secure
     */
    progressList: (
      query: {
        id: string;
        /**
         * Resume from this line index
         * @default 0
         */
        since?: number;
        /**
         * Ignore a log already finished when the stream opens; wait for the next operation.
         * @default false
         */
        fresh?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        string,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/progress`,
        method: 'GET',
        query: query,
        secure: true,
        ...params,
      }),

    /**
     * @description Read the opaque plugin-owned data/config.json object.
     *
     * @tags Plugins
     * @name SettingsList
     * @summary Get plugin config.json
     * @request GET:/plugins/settings
     * @secure
     */
    settingsList: (
      query: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/settings`,
        method: 'GET',
        query: query,
        secure: true,
        ...params,
      }),

    /**
     * @description Replace plugin-owned data/config.json with a JSON object. Optional restart applies to enabled service plugins.
     *
     * @tags Plugins
     * @name SettingsCreate
     * @summary Set plugin config.json
     * @request POST:/plugins/settings
     * @secure
     */
    settingsCreate: (
      data: {
        id: string;
        config: Record<string, any>;
        /** @default false */
        restart?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/settings`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Read the plugin-owned data/runtime.json object.
     *
     * @tags Plugins
     * @name RuntimeList
     * @summary Get plugin runtime.json
     * @request GET:/plugins/runtime
     * @secure
     */
    runtimeList: (
      query: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/runtime`,
        method: 'GET',
        query: query,
        secure: true,
        ...params,
      }),

    /**
     * @description Install a Python wheel containing openhop-plugin.json into an isolated virtualenv. Accepts multipart field `wheel` or JSON `wheel_path`.
     *
     * @tags Plugins
     * @name InstallCreate
     * @summary Install a local plugin wheel
     * @request POST:/plugins/install
     * @secure
     */
    installCreate: (
      data: {
        /** @format binary */
        wheel?: File;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/install`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.FormData,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name EnableCreate
     * @summary Enable a plugin
     * @request POST:/plugins/enable
     * @secure
     */
    enableCreate: (
      data: {
        /** @example "openhop.nomad" */
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/enable`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name DisableCreate
     * @summary Disable a plugin
     * @request POST:/plugins/disable
     * @secure
     */
    disableCreate: (
      data: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/disable`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name StartCreate
     * @summary Start a plugin process
     * @request POST:/plugins/start
     * @secure
     */
    startCreate: (
      data: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/start`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name StopCreate
     * @summary Stop a plugin process
     * @request POST:/plugins/stop
     * @secure
     */
    stopCreate: (
      data: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/stop`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name RestartCreate
     * @summary Restart a plugin process
     * @request POST:/plugins/restart
     * @secure
     */
    restartCreate: (
      data: {
        id: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/restart`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name LogsList
     * @summary Tail plugin logs
     * @request GET:/plugins/logs
     * @secure
     */
    logsList: (
      query: {
        id: string;
        /** @default 200 */
        tail?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        {
          success?: boolean;
          id?: string;
          lines?: string[];
        },
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/logs`,
        method: 'GET',
        query: query,
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * @description Stops the plugin and removes release code. Keeps data/ unless delete_data is true.
     *
     * @tags Plugins
     * @name UninstallCreate
     * @summary Uninstall a plugin
     * @request POST:/plugins/uninstall
     * @secure
     */
    uninstallCreate: (
      data: {
        id: string;
        /** @default false */
        delete_data?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/uninstall`,
        method: 'POST',
        body: data,
        secure: true,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name PluginsDetail
     * @summary Get plugin status
     * @request GET:/plugins/{id}
     * @secure
     */
    pluginsDetail: (id: string, params: RequestParams = {}) =>
      this.request<
        {
          success?: boolean;
        } & PluginStatus,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/${id}`,
        method: 'GET',
        secure: true,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Plugins
     * @name PluginsDelete
     * @summary Uninstall plugin by id
     * @request DELETE:/plugins/{id}
     * @secure
     */
    pluginsDelete: (
      id: string,
      query?: {
        /** @default false */
        delete_data?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<
        void,
        void | {
          success: false;
          error: string;
          outcome: 'unknown';
        }
      >({
        path: `/plugins/${id}`,
        method: 'DELETE',
        query: query,
        secure: true,
        ...params,
      }),
  };
}
