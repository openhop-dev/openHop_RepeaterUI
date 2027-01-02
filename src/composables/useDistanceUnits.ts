import { readonly, ref } from 'vue';
import { getCookie, setCookie } from '@/utils/cookies';
import { formatDistance, type DistanceUnit } from '@/utils/formatters';

const COOKIE = 'openhop_distance_unit';
const saved = getCookie(COOKIE);
const distanceUnit = ref<DistanceUnit>(saved === 'mi' ? 'mi' : 'km');

/** Browser display preference, shared by tables, details and existing map popups. */
export function useDistanceUnits() {
  return {
    distanceUnit: readonly(distanceUnit),
    setDistanceUnit(value: string) {
      if (value !== 'km' && value !== 'mi') return;
      distanceUnit.value = value;
      setCookie(COOKIE, value, 60 * 60 * 24 * 365);
    },
    formatDistance(km: number, fractionDigits = 1) {
      return formatDistance(km, distanceUnit.value, fractionDigits);
    },
  };
}
