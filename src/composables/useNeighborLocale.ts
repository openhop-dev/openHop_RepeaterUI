import { useI18n } from 'vue-i18n';
import { describeScopes as rawDescribeScopes } from '@/utils/neighborScopes';
import type { NeighborScopeRecord } from '@/generated/openapi';

export function useNeighborLocale() {
  const { t, locale } = useI18n();
  const contactKeys: Record<string, string> = {
    Unknown: 'typeUnknown',
    'Chat Node': 'typeChat',
    Repeater: 'typeRepeater',
    'Room Server': 'typeRoom',
    'Hybrid Node': 'typeHybrid',
  };
  const contactTypeLabel = (value: string) =>
    Object.prototype.hasOwnProperty.call(contactKeys, value)
      ? t('neighbors.' + contactKeys[value])
      : value;
  const formatTimestamp = (at: number) => new Date(at * 1000).toLocaleString(locale.value);
  const relativeTime = (at: number, showSeconds = true) => {
    const seconds = Math.floor((Date.now() - at * 1000) / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (showSeconds && seconds < 60) return t('neighbors.secondsAgo', { count: seconds });
    if (minutes < 60) return t('neighbors.minutesAgo', { count: minutes });
    if (hours < 24) return t('neighbors.hoursAgo', { count: hours });
    if (showSeconds || days < 365) return t('neighbors.daysAgo', { count: days }, days);
    return t('neighbors.yearsAgo', { count: Math.floor(days / 365) }, Math.floor(days / 365));
  };
  const formatTimeAgo = (date?: Date) =>
    date ? relativeTime(date.getTime() / 1000, false) : t('common.never');
  const describeScopes = (record?: NeighborScopeRecord | null) => {
    const display = rawDescribeScopes(record);
    if (display.state === 'unknown')
      return {
        ...display,
        summary: t('neighbors.notQueried'),
        title: t('neighbors.scopesNotQueried'),
      };
    const reason =
      record?.status === 'timeout'
        ? t('neighbors.timeout')
        : record?.status === 'send_failed'
          ? t('neighbors.sendFailed')
          : record?.status || '';
    const age = (at?: number | null) =>
      at ? t('neighbors.ageSuffix', { age: relativeTime(at, false) }) : '';
    if (display.state === 'failed')
      return {
        ...display,
        summary: t('neighbors.scopeQuerySummary', { reason }),
        title: t('neighbors.scopeQueryTitle', { reason, age: age(record?.queried_at) }),
      };
    const heard = t('neighbors.answeredAge', {
      age: age(record?.responded_at ?? record?.queried_at),
    });
    const freshness = display.stale
      ? t('neighbors.lastQuerySuffix', {
          reason,
          age: age(record?.queried_at),
        })
      : '';
    return {
      ...display,
      summary: display.state === 'unscoped' ? t('neighbors.unscopedOnly') : display.summary,
      title:
        display.state === 'unscoped'
          ? t('neighbors.unscopedTitle', { heard, freshness })
          : t('neighbors.scopedTitle', { names: display.names.join(', '), heard, freshness }),
    };
  };
  return { contactTypeLabel, formatTimestamp, formatTimeAgo, describeScopes, relativeTime };
}
