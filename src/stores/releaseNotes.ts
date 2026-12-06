import { defineStore } from 'pinia';
import ApiService from '@/utils/api';
import { getPreference, setPreference } from '@/utils/preferences';
import { parseReleaseNotesResponse, type ReleaseNotesResponse } from '@/types/releaseNotes';

export const useReleaseNotesStore = defineStore('releaseNotes', () => {
  // Store lifetime survives header remounts; no repeated startup request or announcement.
  const requests = new Map<string, Promise<ReleaseNotesResponse | null>>();
  const seenInSession = new Set<string>();

  function savedSeen(): string[] {
    const saved = getPreference<unknown>('releaseNotesSeen', []);
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  }
  function isSeen(id: string): boolean {
    return seenInSession.has(id) || savedSeen().includes(id);
  }
  function markSeen(id: string): void {
    seenInSession.add(id);
    setPreference('releaseNotesSeen', [...new Set([...savedSeen(), ...seenInSession])]);
  }
  function load(version: string, retry = false): Promise<ReleaseNotesResponse | null> {
    if (!retry && requests.has(version)) return requests.get(version)!;
    const request = ApiService.get('/update/release_notes')
      .then(parseReleaseNotesResponse)
      .catch(() => null);
    requests.set(version, request);
    return request;
  }
  return { load, isSeen, markSeen };
});
