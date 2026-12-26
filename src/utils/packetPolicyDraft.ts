import { shallowRef } from 'vue';

interface PacketRuleCondition {
  field: string;
  op: string;
  value: string | number;
}
export interface PacketPolicyRule {
  name: string;
  enabled: boolean;
  if: { all: PacketRuleCondition[] };
  then: { action: string };
}

// Ephemeral hand-off only: packet contents never go into URLs or browser storage.
export const pendingPacketRule = shallowRef<PacketPolicyRule | null>(null);

function hex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/^0x/i, '').replace(/\s/g, '').toLowerCase();
  return cleaned.length <= 2048 && /^(?:[0-9a-f]{2})*$/.test(cleaned) ? cleaned : null;
}

function originalPath(value: unknown): string[] | null {
  try {
    // Historic API records may contain JSON, including double-encoded JSON.
    for (let i = 0; i < 2 && typeof value === 'string'; i++) value = JSON.parse(value);
    if (!Array.isArray(value) || value.length > 63) return null;
    if (
      !value.every(
        (hop): hop is string => typeof hop === 'string' && /^(?:[0-9a-f]{2}){1,3}$/i.test(hop),
      )
    )
      return null;
    const hops = value;
    if (hops.some((hop) => hop.length !== hops[0].length)) return null;
    return value.map((hop) => hop.toLowerCase());
  } catch {
    return null;
  }
}

export function buildPacketPolicyRule(source: object, name: string): PacketPolicyRule {
  const packet = source as Record<string, unknown>;
  const conditions: PacketRuleCondition[] = [];
  const add = (field: string, value: string | number, op = 'equals') => {
    if (conditions.length < 32) conditions.push({ field, op, value });
  };
  if (Number.isInteger(packet.type)) add('payload_type', packet.type as number);
  if (Number.isInteger(packet.route)) add('route_type', packet.route as number);
  const payload = hex(packet.payload);
  if (payload !== null && payload.length) {
    add('payload_hex', payload);
    add('payload_length', payload.length / 2);
    if (packet.type === 5 || packet.type === 6) add('channel_hash', `0x${payload.slice(0, 2)}`);
  } else if (Number.isInteger(packet.payload_length) && (packet.payload_length as number) >= 0) {
    add('payload_length', packet.payload_length as number);
  }
  for (const field of ['rssi', 'snr']) {
    const value = packet[field];
    if (typeof value === 'number' && Number.isFinite(value)) add(field, value);
  }
  // Transport words in the wire header are unsigned little-endian 16-bit values.
  const raw = hex(packet.raw_packet);
  if (
    raw &&
    raw.length >= 12 &&
    [0, 3].includes(packet.route as number) &&
    (parseInt(raw.slice(0, 2), 16) & 3) === packet.route
  ) {
    for (let i = 0; i < 2; i++) {
      const offset = 2 + i * 4;
      add(
        `transport_code_${i}`,
        parseInt(raw.slice(offset + 2, offset + 4) + raw.slice(offset, offset + 2), 16),
      );
    }
  }
  const path = originalPath(packet.original_path);
  if (path) {
    add('hop_count', path.length);
    if (path.length) add('path_hash_size', path[0]!.length / 2);
    // Each hop must occur; the policy engine does not expose path-order matching.
    for (const hop of new Set(path)) add('path_hashes', hop, 'contains');
  }
  return { name, enabled: false, if: { all: conditions }, then: { action: 'log_only' } };
}
