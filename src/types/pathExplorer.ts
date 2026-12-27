export interface PathStats {
  observations: number;
  unique_packets: number | null;
  repeated_observations: number | null;
  unidentified_observations: number;
  flagged_duplicates: number;
  first_seen: number | null;
  last_seen: number | null;
  rssi_mean?: number | null;
  snr_mean?: number | null;
}
export interface PathNode extends PathStats {
  id: string;
  hash: string;
  hash_bytes: number;
  name: string | null;
  resolution: 'matched' | 'ambiguous' | 'unknown';
  candidate_count: number;
  candidates: Array<{ public_key: string; name: string | null }>;
}
export interface StoredPath extends PathStats {
  id: string;
  hops: string[];
  radio_id: string | null;
  samples: Array<{
    id: number;
    timestamp: number;
    type: number;
    packet_hash: string | null;
    is_duplicate: boolean;
  }>;
}
export interface PathEdge extends PathStats {
  source: string;
  target: string;
  kind: 'sequence' | 'last_hop';
}
export interface PathReport {
  start_timestamp: number;
  end_timestamp: number;
  hours: number;
  radio_id: string | null;
  summary: PathStats & { path_count: number };
  coverage: {
    scanned_rows: number;
    max_rows: number;
    limited: string | null;
    oldest_scanned_timestamp: number | null;
    excluded: Record<string, number>;
    shown_paths: number;
    omitted_paths: number;
    identity_catalog_limited: boolean;
  };
  nodes: PathNode[];
  paths: StoredPath[];
  edges: PathEdge[];
  timeline: Array<PathStats & { timestamp: number }>;
}
