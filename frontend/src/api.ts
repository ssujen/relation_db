import type { ChatResponse, GraphSnapshot, Sentiment } from './types';

const CACHE_KEY = 'relationdb_graph_cache_v1';

export interface CachedGraph {
  snapshot: GraphSnapshot;
  cachedAt: number;
}

export function loadCachedGraph(): CachedGraph | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedGraph;
  } catch {
    return null;
  }
}

export function saveCachedGraph(snapshot: GraphSnapshot): number {
  const cachedAt = Date.now();
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ snapshot, cachedAt }));
  } catch {
    // Ignore storage quota errors
  }
  return cachedAt;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      } else if (body?.error) {
        detail = body.error;
      }
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const api = {
  getGraph: () => request<GraphSnapshot>('/api/graph'),

  upsertPerson: (name: string, location: string) =>
    request<{ name: string; location: string }>('/api/people', {
      method: 'POST',
      body: JSON.stringify({ name, location }),
    }),

  updatePerson: (currentName: string, data: { name?: string; location?: string }) =>
    request<{ name: string; location: string }>(
      `/api/people/${encodeURIComponent(currentName)}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      }
    ),

  deletePerson: (name: string) =>
    request<{ deleted: boolean; name: string }>(
      `/api/people/${encodeURIComponent(name)}`,
      { method: 'DELETE' }
    ),

  upsertRelationship: (payload: {
    person1_name: string;
    person1_location: string;
    person2_name: string;
    person2_location: string;
    type: string;
    sentiment: Sentiment;
  }) =>
    request('/api/relationships', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteRelationship: (source: string, target: string) =>
    request<{ deleted: boolean }>(
      `/api/relationships?source=${encodeURIComponent(source)}&target=${encodeURIComponent(target)}`,
      { method: 'DELETE' }
    ),

  clearGraph: () =>
    request<{ cleared: boolean }>('/api/graph', { method: 'DELETE' }),

  chat: (message: string, conversationId: string | null) =>
    request<ChatResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, conversation_id: conversationId }),
    }),

  resetChat: (conversationId: string | null) =>
    request<{ reset: boolean }>('/api/chat/reset', {
      method: 'POST',
      body: JSON.stringify({ conversation_id: conversationId }),
    }),
};
