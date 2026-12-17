export type Sentiment = 'hate' | 'dislike' | 'neutral' | 'like' | 'love';

export interface PersonNode {
  name: string;
  location: string;
  connections: number;
}

export interface RelationshipEdge {
  source: string;
  target: string;
  type: string;
  sentiment: Sentiment;
}

export interface GraphStats {
  people: number;
  relationships: number;
}

export interface GraphSnapshot {
  nodes: PersonNode[];
  edges: RelationshipEdge[];
  stats: GraphStats;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mutated?: boolean;
  timestamp: number;
}

export interface ChatResponse {
  reply: string;
  conversation_id: string | null;
  graph_mutated: boolean;
}

export const SENTIMENTS: { value: Sentiment; label: string; emoji: string }[] = [
  { value: 'hate', label: 'Hate', emoji: '💢' },
  { value: 'dislike', label: 'Dislike', emoji: '😕' },
  { value: 'neutral', label: 'Neutral', emoji: '😐' },
  { value: 'like', label: 'Like', emoji: '🙂' },
  { value: 'love', label: 'Love', emoji: '❤️' },
];

export const PRESET_TYPES = [
  'friend',
  'spouse',
  'boss',
  'employee',
  'sibling',
  'enemy',
  'colleague',
  'partner',
  '親子',
  '親戚',
  'other',
];
