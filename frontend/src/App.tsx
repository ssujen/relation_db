import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  MessageSquare,
  Network,
  PlusCircle,
  RefreshCw,
  Trash2,
  Users,
  WifiOff,
} from 'lucide-react';
import { api, loadCachedGraph, saveCachedGraph } from './api';
import { ChatPanel } from './components/ChatPanel';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DirectoryView } from './components/DirectoryView';
import { GraphView } from './components/GraphView';
import { IngestForm, type RelationshipPrefill } from './components/IngestForm';
import type {
  ChatMessage,
  GraphSnapshot,
  PersonNode,
  RelationshipEdge,
  Sentiment,
} from './types';

type TabKey = 'chat' | 'graph' | 'directory' | 'add';
type DesktopLeftTab = 'graph' | 'directory' | 'add';

const CHAT_STORAGE_KEY = 'relationdb_chat_messages_v1';
const CONV_STORAGE_KEY = 'relationdb_conversation_id_v1';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const EMPTY_SNAPSHOT: GraphSnapshot = {
  nodes: [],
  edges: [],
  stats: { people: 0, relationships: 0 },
};

export function App() {
  const [graph, setGraph] = useState<GraphSnapshot>(() => {
    const cached = loadCachedGraph();
    return cached?.snapshot ?? EMPTY_SNAPSHOT;
  });
  const [cachedAt, setCachedAt] = useState<number | null>(() => {
    return loadCachedGraph()?.cachedAt ?? null;
  });
  const [offline, setOffline] = useState<boolean>(() => !navigator.onLine);
  const [loadingGraph, setLoadingGraph] = useState(false);

  const [mobileTab, setMobileTab] = useState<TabKey>('graph');
  const [desktopTab, setDesktopTab] = useState<DesktopLeftTab>('graph');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 960px)').matches : true
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ChatMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [conversationId, setConversationId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(CONV_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [chatBusy, setChatBusy] = useState(false);

  const [prefill, setPrefill] = useState<RelationshipPrefill | null>(null);
  const [editingPerson, setEditingPerson] = useState<PersonNode | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist chat locally
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-60)));
    } catch {
      // ignore
    }
  }, [messages]);

  useEffect(() => {
    try {
      if (conversationId) localStorage.setItem(CONV_STORAGE_KEY, conversationId);
      else localStorage.removeItem(CONV_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [conversationId]);

  // Responsive breakpoint listener
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // PWA install prompt listener
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const refreshGraph = useCallback(async (silent = false) => {
    if (!silent) setLoadingGraph(true);
    try {
      const snapshot = await api.getGraph();
      setGraph(snapshot);
      const ts = saveCachedGraph(snapshot);
      setCachedAt(ts);
      setOffline(false);
    } catch {
      if (!navigator.onLine) {
        setOffline(true);
      }
      const cached = loadCachedGraph();
      if (cached) {
        setGraph(cached.snapshot);
        setCachedAt(cached.cachedAt);
      }
    } finally {
      if (!silent) setLoadingGraph(false);
    }
  }, []);

  useEffect(() => {
    void refreshGraph();
    const handleOnline = () => {
      setOffline(false);
      void refreshGraph(true);
    };
    const handleOffline = () => setOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshGraph]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('RelationDB installed!');
    }
    setInstallPrompt(null);
  };

  const handleAddRelationship = async (payload: {
    person1_name: string;
    person1_location: string;
    person2_name: string;
    person2_location: string;
    type: string;
    sentiment: Sentiment;
  }) => {
    await api.upsertRelationship(payload);
    await refreshGraph(true);
    showToast(
      `Saved: ${payload.person1_name} is ${payload.type} of ${payload.person2_name}`
    );
  };

  const handleSavePerson = async (
    currentName: string,
    data: { name: string; location: string }
  ) => {
    await api.updatePerson(currentName, data);
    await refreshGraph(true);
    showToast(`Updated ${data.name}`);
  };

  const requestDeletePerson = (person: PersonNode) => {
    setConfirmState({
      title: `Delete ${person.name}?`,
      message: `This will permanently remove ${person.name} and all ${person.connections} connected relationship(s) from FalkorDB.`,
      confirmLabel: 'Delete Person',
      onConfirm: async () => {
        await api.deletePerson(person.name);
        await refreshGraph(true);
        showToast(`Deleted ${person.name}`);
      },
    });
  };

  const requestDeleteEdge = (edge: RelationshipEdge) => {
    setConfirmState({
      title: 'Delete relationship?',
      message: `Remove "${edge.type}" (${edge.sentiment}) from ${edge.source} to ${edge.target}?`,
      confirmLabel: 'Delete Relationship',
      onConfirm: async () => {
        await api.deleteRelationship(edge.source, edge.target);
        await refreshGraph(true);
        showToast(`Deleted relationship ${edge.source} → ${edge.target}`);
      },
    });
  };

  const requestClearGraph = () => {
    setConfirmState({
      title: 'Clear entire graph?',
      message: `This will permanently delete all ${graph.stats.people} people and ${graph.stats.relationships} relationships.`,
      confirmLabel: 'Clear Everything',
      onConfirm: async () => {
        await api.clearGraph();
        await refreshGraph(true);
        showToast('Graph database cleared.');
      },
    });
  };

  const handleConnectFrom = (person: PersonNode) => {
    setPrefill({ person1_name: person.name, person1_location: person.location });
    if (isDesktop) setDesktopTab('add');
    else setMobileTab('add');
  };

  const handleEditPerson = (person: PersonNode) => {
    setEditingPerson(person);
    if (isDesktop) setDesktopTab('directory');
    else setMobileTab('directory');
  };

  const handleSendChat = async (text: string) => {
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatBusy(true);

    try {
      const res = await api.chat(text, conversationId);
      setConversationId(res.conversation_id);
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        mutated: res.graph_mutated,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, botMsg]);
      if (res.graph_mutated) {
        await refreshGraph(true);
        showToast('Graph updated by AI Agent');
      }
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'AI Agent request failed.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: `Error: ${errText}`,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const handleResetChat = async () => {
    try {
      if (!offline) {
        await api.resetChat(conversationId);
      }
    } catch {
      // ignore
    }
    setMessages([]);
    setConversationId(null);
    showToast('Conversation reset');
  };

  const runConfirm = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setConfirmBusy(false);
    }
  };

  const activeMainTab: DesktopLeftTab = isDesktop
    ? desktopTab
    : mobileTab === 'chat'
      ? desktopTab
      : mobileTab;

  const formattedCacheTime = cachedAt
    ? new Date(cachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <header className="top-bar">
        <div className="brand">
          <img
            src="/icons/icon.svg"
            alt=""
            width={32}
            height={32}
            className="brand-icon"
          />
          <div>
            <h1 className="brand-title">RelationDB</h1>
            <p className="brand-subtitle">Graph-Relational AI</p>
          </div>
        </div>

        <div className="header-stats" aria-label="Database counts">
          <span className="stat-pill">
            <strong>{graph.stats.people}</strong> People
          </span>
          <span className="stat-pill">
            <strong>{graph.stats.relationships}</strong> Edges
          </span>
        </div>

        <div className="header-actions">
          {installPrompt && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void handleInstall()}
            >
              <Download size={15} aria-hidden="true" />
              <span>Install</span>
            </button>
          )}
          <button
            type="button"
            className="btn-icon"
            aria-label="Refresh graph"
            disabled={loadingGraph || offline}
            onClick={() => void refreshGraph()}
          >
            <RefreshCw
              size={18}
              className={loadingGraph ? 'spin' : ''}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            className="btn-icon btn-icon-danger"
            aria-label="Clear entire graph database"
            disabled={offline || (graph.stats.people === 0 && graph.stats.relationships === 0)}
            onClick={requestClearGraph}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      {offline && (
        <div className="offline-banner" role="status">
          <WifiOff size={16} aria-hidden="true" />
          <span>
            Offline mode — viewing cached graph
            {formattedCacheTime ? ` from ${formattedCacheTime}` : ''}. Edits and AI chat require a
            connection.
          </span>
        </div>
      )}

      <main id="main-content" className="workspace" tabIndex={-1}>
        {isDesktop ? (
          <div className="desktop-grid">
            <div className="desktop-primary">
              <nav className="desktop-tabs" aria-label="Workspace views">
                <button
                  type="button"
                  className={`tab-pill ${desktopTab === 'graph' ? 'is-active' : ''}`}
                  aria-current={desktopTab === 'graph' ? 'page' : undefined}
                  onClick={() => setDesktopTab('graph')}
                >
                  <Network size={16} aria-hidden="true" />
                  <span>Graph</span>
                </button>
                <button
                  type="button"
                  className={`tab-pill ${desktopTab === 'directory' ? 'is-active' : ''}`}
                  aria-current={desktopTab === 'directory' ? 'page' : undefined}
                  onClick={() => setDesktopTab('directory')}
                >
                  <Users size={16} aria-hidden="true" />
                  <span>Directory</span>
                </button>
                <button
                  type="button"
                  className={`tab-pill ${desktopTab === 'add' ? 'is-active' : ''}`}
                  aria-current={desktopTab === 'add' ? 'page' : undefined}
                  onClick={() => setDesktopTab('add')}
                >
                  <PlusCircle size={16} aria-hidden="true" />
                  <span>Add Relationship</span>
                </button>
              </nav>

              {activeMainTab === 'graph' && (
                <GraphView
                  nodes={graph.nodes}
                  edges={graph.edges}
                  offline={offline}
                  onEditPerson={handleEditPerson}
                  onDeletePerson={requestDeletePerson}
                  onDeleteEdge={requestDeleteEdge}
                  onConnectFrom={handleConnectFrom}
                />
              )}
              {activeMainTab === 'directory' && (
                <DirectoryView
                  nodes={graph.nodes}
                  edges={graph.edges}
                  offline={offline}
                  editingPerson={editingPerson}
                  onStartEditPerson={setEditingPerson}
                  onSavePerson={handleSavePerson}
                  onDeletePerson={requestDeletePerson}
                  onDeleteEdge={requestDeleteEdge}
                  onConnectFrom={handleConnectFrom}
                />
              )}
              {activeMainTab === 'add' && (
                <IngestForm
                  people={graph.nodes}
                  offline={offline}
                  prefill={prefill}
                  onClearPrefill={() => setPrefill(null)}
                  onSubmit={handleAddRelationship}
                />
              )}
            </div>

            <aside className="desktop-chat" aria-label="AI Agent Chat">
              <ChatPanel
                messages={messages}
                busy={chatBusy}
                offline={offline}
                onSend={handleSendChat}
                onReset={() => void handleResetChat()}
              />
            </aside>
          </div>
        ) : (
          <div className="mobile-view">
            {mobileTab === 'chat' && (
              <ChatPanel
                messages={messages}
                busy={chatBusy}
                offline={offline}
                onSend={handleSendChat}
                onReset={() => void handleResetChat()}
              />
            )}
            {mobileTab === 'graph' && (
              <GraphView
                nodes={graph.nodes}
                edges={graph.edges}
                offline={offline}
                onEditPerson={handleEditPerson}
                onDeletePerson={requestDeletePerson}
                onDeleteEdge={requestDeleteEdge}
                onConnectFrom={handleConnectFrom}
              />
            )}
            {mobileTab === 'directory' && (
              <DirectoryView
                nodes={graph.nodes}
                edges={graph.edges}
                offline={offline}
                editingPerson={editingPerson}
                onStartEditPerson={setEditingPerson}
                onSavePerson={handleSavePerson}
                onDeletePerson={requestDeletePerson}
                onDeleteEdge={requestDeleteEdge}
                onConnectFrom={handleConnectFrom}
              />
            )}
            {mobileTab === 'add' && (
              <IngestForm
                people={graph.nodes}
                offline={offline}
                prefill={prefill}
                onClearPrefill={() => setPrefill(null)}
                onSubmit={handleAddRelationship}
              />
            )}
          </div>
        )}
      </main>

      {!isDesktop && (
        <nav className="bottom-nav" aria-label="Primary">
          <button
            type="button"
            className={`nav-item ${mobileTab === 'graph' ? 'is-active' : ''}`}
            aria-current={mobileTab === 'graph' ? 'page' : undefined}
            onClick={() => setMobileTab('graph')}
          >
            <Network size={20} aria-hidden="true" />
            <span>Graph</span>
          </button>
          <button
            type="button"
            className={`nav-item ${mobileTab === 'chat' ? 'is-active' : ''}`}
            aria-current={mobileTab === 'chat' ? 'page' : undefined}
            onClick={() => setMobileTab('chat')}
          >
            <MessageSquare size={20} aria-hidden="true" />
            <span>Agent</span>
          </button>
          <button
            type="button"
            className={`nav-item ${mobileTab === 'directory' ? 'is-active' : ''}`}
            aria-current={mobileTab === 'directory' ? 'page' : undefined}
            onClick={() => setMobileTab('directory')}
          >
            <Users size={20} aria-hidden="true" />
            <span>People</span>
          </button>
          <button
            type="button"
            className={`nav-item ${mobileTab === 'add' ? 'is-active' : ''}`}
            aria-current={mobileTab === 'add' ? 'page' : undefined}
            onClick={() => setMobileTab('add')}
          >
            <PlusCircle size={20} aria-hidden="true" />
            <span>Add</span>
          </button>
        </nav>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Confirm'}
        destructive
        busy={confirmBusy}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      {/* Persistent live status region for toast notifications */}
      <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
        {toast && <div className="toast-pill">{toast}</div>}
      </div>
    </div>
  );
}
