import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp, Compass, Image as ImageIcon, LogOut, Menu, MessageSquare,
  MoreHorizontal, Plus, Search, Sparkles, Trash2, X, CircleHelp
} from "lucide-react";
import { supabase } from "./lib/supabase";

const starterPrompts = [
  { icon: "✳", title: "Explain something", prompt: "Explain a difficult idea in simple words." },
  { icon: "⌁", title: "Help me create", prompt: "Help me brainstorm a creative project." },
  { icon: "↗", title: "Explore an idea", prompt: "Explore an interesting idea with me." }
];

function friendlyError(error) {
  return error?.message || "Something went wrong. Please try again.";
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState("chat");
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [notice, setNotice] = useState("");
  const bottomRef = useRef(null);
  const active = conversations.find(item => item.id === activeId) ?? null;
  const user = session?.user;

  const api = useCallback(async (url, options = {}) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("Please sign in again.");
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(options.headers || {})
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "Request failed.");
    return body;
  }, []);

  const loadConversations = useCallback(async () => {
    const result = await api("/api/conversations");
    setConversations(result.conversations || []);
  }, [api]);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (data.session) {
        try { await loadConversations(); }
        catch (error) { if (alive) setNotice(friendlyError(error)); }
      }
      if (alive) setAuthReady(true);
    }).catch(() => alive && setAuthReady(true));

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession) {
        // Defer the request to avoid running Supabase calls inside its auth callback.
        setTimeout(() => loadConversations().catch(error => setNotice(friendlyError(error))), 0);
      } else {
        setConversations([]);
        setActiveId(null);
      }
      setAuthReady(true);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [active?.messages?.length, busy]);

  const filteredConversations = useMemo(
    () => conversations.filter(item => (item.title || "").toLowerCase().includes(searchTerm.toLowerCase())),
    [conversations, searchTerm]
  );

  async function signIn() {
    setNotice("");
    const redirectTo = window.location.origin;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, queryParams: { access_type: "offline", prompt: "consent" } }
    });
    if (error) setNotice(friendlyError(error));
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) setNotice(friendlyError(error));
  }

  async function newConversation() {
    setNotice("");
    try {
      const result = await api("/api/conversations", { method: "POST", body: "{}" });
      const conversation = result.conversation;
      setConversations(items => [conversation, ...items]);
      setActiveId(conversation.id);
      setMode("chat");
      setDraft("");
    } catch (error) { setNotice(friendlyError(error)); }
  }

  async function sendMessage(textOverride) {
    const content = (textOverride ?? draft).trim();
    if (!content || busy) return;
    setBusy(true);
    setNotice("");
    try {
      let conversationId = activeId;
      if (!conversationId) {
        const result = await api("/api/conversations", { method: "POST", body: "{}" });
        conversationId = result.conversation.id;
        setActiveId(conversationId);
        setConversations(items => [result.conversation, ...items]);
      }
      setDraft("");
      const result = mode === "image"
        ? await api("/api/images", { method: "POST", body: JSON.stringify({ conversationId, prompt: content }) })
        : await api("/api/chat", { method: "POST", body: JSON.stringify({ conversationId, message: content }) });
      const updated = result.conversation;
      setConversations(items => [updated, ...items.filter(item => item.id !== updated.id)]);
    } catch (error) {
      setNotice(friendlyError(error));
      setDraft(content);
    } finally {
      setBusy(false);
    }
  }

  async function deleteConversation(id) {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    try {
      await api(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
      setConversations(items => items.filter(item => item.id !== id));
      if (activeId === id) setActiveId(null);
    } catch (error) { setNotice(friendlyError(error)); }
  }

  if (!authReady) return (
    <main className="loading-screen">
      <div className="orbit-mark"><Compass size={25} /></div>
      <span>Preparing your space…</span>
    </main>
  );

  if (!session) return (
    <main className="login-shell">
      <div className="login-art">
        <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
        <div className="art-core"><Compass size={54} strokeWidth={1.2} /></div>
        <span className="art-label label-top">THINK BEYOND</span>
        <span className="art-label label-bottom">MAKE IT REAL</span>
      </div>
      <section className="login-panel">
        <div className="brand"><span className="brand-mark"><Compass size={21} /></span><span>orbit<span className="brand-dot">.</span></span></div>
        <div className="login-copy">
          <p className="eyebrow">YOUR SPACE TO EXPLORE</p>
          <h1>Big questions.<br /><em>Bright ideas.</em></h1>
          <p className="login-description">A thoughtful AI companion for curious minds, creative work, and everything in between.</p>
        </div>
        <button className="primary-button sign-in-button" onClick={signIn}>Continue with Google <ArrowUp size={17} /></button>
        <p className="legal-note">Sign in securely to save your conversations and creations.</p>
        {notice && <p className="notice">{notice}</p>}
        <div className="login-foot"><span>ORBIT AI</span><span>MADE FOR CURIOSITY</span></div>
      </section>
    </main>
  );

  return (
    <main className="workspace">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}>
        <div className="side-top">
          <button className="brand side-brand" onClick={() => setActiveId(null)}>
            <span className="brand-mark"><Compass size={20} /></span><span>orbit<span className="brand-dot">.</span></span>
          </button>
          <button className="icon-button close-sidebar" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>
        <button className="new-chat-button" onClick={newConversation}><Plus size={17} /> New conversation <span>⌘ K</span></button>
        <button className="side-link" onClick={() => { setActiveId(null); setMode("chat"); }}><Compass size={17} /> Explore</button>
        <div className="history-heading"><span>YOUR HISTORY</span><MoreHorizontal size={16} /></div>
        <div className="history-search"><Search size={15} /><input value={searchTerm} onChange={event => setSearchTerm(event.target.value)} placeholder="Find a conversation" /></div>
        <div className="history-list">
          {filteredConversations.map(item => (
            <div className={`history-item ${activeId === item.id ? "selected" : ""}`} key={item.id}>
              <button className="history-open" onClick={() => setActiveId(item.id)}><MessageSquare size={15} /><span>{item.title || "New conversation"}</span></button>
              <button className="history-delete" aria-label="Delete conversation" onClick={() => deleteConversation(item.id)}><Trash2 size={14} /></button>
            </div>
          ))}
          {filteredConversations.length === 0 && <p className="empty-history">{searchTerm ? "No matches found." : "Your conversations will appear here."}</p>}
        </div>
        <div className="profile-card">
          <div className="avatar">{(user.user_metadata?.full_name || user.email || "O").slice(0, 1).toUpperCase()}</div>
          <div className="profile-meta"><strong>{user.user_metadata?.full_name || "Orbit member"}</strong><span>{user.email || "Signed in"}</span></div>
          <button className="icon-button" aria-label="Sign out" onClick={signOut}><LogOut size={17} /></button>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            {!sidebarOpen && <button className="icon-button" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar"><Menu size={19} /></button>}
            <span className="breadcrumb">Workspace <span>/</span> <strong>{active?.title || "New exploration"}</strong></span>
          </div>
          <div className="topbar-right"><span className="status-dot" /> ORBIT IS READY <button className="icon-button" aria-label="Help"><CircleHelp size={18} /></button></div>
        </header>

        <div className="conversation-scroll">
          {!active || active.messages.length === 0 ? (
            <div className="welcome-content">
              <div className="welcome-orbit"><div className="welcome-ring" /><Compass size={34} strokeWidth={1.3} /></div>
              <p className="eyebrow">A LITTLE MORE CURIOUS</p>
              <h1>Where should we<br /><em>begin today?</em></h1>
              <p className="welcome-subtitle">Ask anything. Follow the thread. See where it takes you.</p>
              <div className="prompt-grid">
                {starterPrompts.map(item => <button className="prompt-card" key={item.title} onClick={() => sendMessage(item.prompt)}><span>{item.icon}</span><strong>{item.title}</strong><small>{item.prompt}</small></button>)}
              </div>
            </div>
          ) : (
            <div className="message-list">
              <div className="conversation-heading"><span className="eyebrow">YOUR EXPLORATION</span><h2>{active.title}</h2></div>
              {active.messages.map((message, index) => (
                <article className={`message-row ${message.role}`} key={index}>
                  <div className="message-avatar">{message.role === "assistant" ? <Compass size={17} /> : (user.user_metadata?.full_name || "Y").slice(0, 1).toUpperCase()}</div>
                  <div className="message-body"><div className="message-author">{message.role === "assistant" ? "Orbit" : "You"}</div><p>{message.content}</p>
                    {message.imageUrl && <img className="generated-image" src={message.imageUrl} alt="AI generated artwork" />}
                  </div>
                </article>
              ))}
              {busy && <div className="thinking"><span /><span /><span /> Orbit is thinking</div>}
              <div ref={bottomRef} />
            </div>
          )}
        </div>

        <div className="composer-wrap">
          {notice && <div className="notice composer-notice">{notice}<button onClick={() => setNotice("")}><X size={14} /></button></div>}
          <div className="composer">
            <div className="composer-tools">
              <button className={`mode-button ${mode === "chat" ? "active" : ""}`} onClick={() => setMode("chat")}><MessageSquare size={15} /> Ask</button>
              <button className={`mode-button ${mode === "image" ? "active" : ""}`} onClick={() => setMode("image")}><ImageIcon size={15} /> Create image</button>
              <span className="composer-hint">{mode === "image" ? "Describe the image you imagine" : "Orbit can make mistakes. Check important details."}</span>
            </div>
            <form onSubmit={event => { event.preventDefault(); sendMessage(); }}>
              <textarea value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder={mode === "image" ? "A cinematic view of…" : "Ask Orbit anything…"} rows={2} />
              <button className="send-button" type="submit" disabled={!draft.trim() || busy} aria-label="Send message">{mode === "image" ? <Sparkles size={18} /> : <ArrowUp size={19} />}</button>
            </form>
          </div>
          <p className="composer-caption">Curiosity has no wrong turns. <span>Built for the big and little questions.</span></p>
        </div>
      </section>
    </main>
  );
}
