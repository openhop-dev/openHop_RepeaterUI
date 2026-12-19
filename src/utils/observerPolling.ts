import type { ObserverPollingResponse } from '@/generated/openapi';

type Snapshot = ObserverPollingResponse['data'];

// Older repeaters can return a fallback page or an unrelated success envelope.
// Never infer a writable polling configuration from partial settings.
export function hasPollingSnapshot(data?: Snapshot): data is Snapshot {
  const settings = data?.settings;
  return (
    typeof data?.revision === 'string' &&
    !!data.revision &&
    typeof settings?.enabled === 'boolean' &&
    typeof settings.broker === 'string' &&
    typeof settings.radio === 'string' &&
    typeof settings.url === 'string' &&
    typeof settings.requests === 'boolean' &&
    typeof settings.gps === 'boolean' &&
    Number.isInteger(settings.interval_minutes) &&
    Number.isInteger(settings.status_hours) &&
    Number.isInteger(settings.limit) &&
    Array.isArray(settings.targets) &&
    Array.isArray(data.brokers) &&
    Array.isArray(data.radios) &&
    Array.isArray(data.targets) &&
    Array.isArray(data.history)
  );
}

export function validCoordinatorUrl(value?: string): value is string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 95 ||
    !/^https:\/\/[^/\\\s]/.test(value) ||
    /[?#\s]/.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password && url.port !== '0';
  } catch {
    return false;
  }
}

// Polling publishes only to the standard MeshCoreToMQTT topic.
export function canPollThrough(broker: {
  name: string;
  enabled: boolean;
  format: string;
  base_topic?: string;
}) {
  return (
    !!broker.name.trim() &&
    broker.enabled &&
    ['letsmesh', 'waev', 'meshcoretomqtt'].includes(broker.format) &&
    !broker.base_topic?.trim()
  );
}
