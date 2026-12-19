import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AI_NAME } from "@mah/shared";
import { Avatar } from "../components/Avatar";
import { createRoom } from "../lib/api";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d={d} />
  </svg>
);

const ICONS = {
  chat: icon("M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"),
  spark: icon("M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9z"),
  memory: icon("M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.75-1.23-3.55-2.1V8z"),
  file: icon("M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM8 13h8v2H8zm0 4h6v2H8z"),
  history: icon("M3 13h2v-2H3zm0 4h2v-2H3zm0-8h2V7H3zm4 4h14v-2H7zm0 4h14v-2H7zM7 7v2h14V7z"),
  devices: icon("M4 6h18V4H4a2 2 0 0 0-2 2v11H0v3h14v-3H4zm19 2h-6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1zm-1 9h-4v-7h4z"),
};

const STEPS = [
  { title: "Create a room", text: "One click. The AI is already in it as a named member." },
  { title: "Share the link", text: "Friends open it, pick a nickname and join. No accounts, no email invites." },
  { title: `Mention @${AI_NAME}`, text: "It replies to the whole room, or does the task and hands back a file." },
];

const FEATURES: { icon: ReactNode; title: string; text: string }[] = [
  { icon: ICONS.chat, title: "Real-time rooms", text: "Messages show up instantly for everyone. Reconnecting after a bad signal catches you up on what you missed." },
  { icon: ICONS.spark, title: "An AI that's a teammate", text: `${AI_NAME} sits in the member list and only speaks when mentioned, so normal conversation stays between people.` },
  { icon: ICONS.memory, title: "Knows who said what", text: "It reads the room's history with names attached, so \"what did Bob suggest?\" gets a real answer, even in long chats." },
  { icon: ICONS.file, title: "Does real work", text: "Ask for a plan, report, checklist or web page. It writes a markdown or HTML file the whole room can open." },
  { icon: ICONS.history, title: "Every change is credited", text: "Files keep their version history and show who asked for each edit. Only the AI changes files, so nothing is overwritten by accident." },
  { icon: ICONS.devices, title: "Works on any screen", text: "Built for phones and desktops alike. Preview files in the app or download them to keep." },
];

const FAQ = [
  {
    q: "Do I need an account?",
    a: "No. Pick a nickname when you join. Your browser remembers you in that room, so a refresh keeps your name and history.",
  },
  {
    q: "Who can see a room?",
    a: "Anyone who has the link. Room links are long and unguessable, but treat them like a shared password and avoid posting private information.",
  },
  {
    q: "What does the AI get to see?",
    a: `Only when you mention @${AI_NAME}: the room's recent messages (with names), a summary of older ones, and the room's files. They are sent to the AI model to write the reply.`,
  },
  {
    q: "Who can edit the files?",
    a: "Only the AI, and only when someone asks. Everyone in the room can preview and download any version. HTML previews run in a sandbox with no network access.",
  },
];

function DemoChat() {
  return (
    <div
      className="demo"
      role="img"
      aria-label={`Example: Alice asks ${AI_NAME} to draft a launch plan. It creates launch-plan.md. Bob asks for a risks section, and it saves version 2.`}
    >
      <div className="demo-bar" aria-hidden="true">
        <span className="brand-mark small" />
        <strong>Launch planning</strong>
        <span className="demo-online">3 online</span>
      </div>
      <div className="demo-body" aria-hidden="true">
        <div className="demo-msg mine">
          <div className="demo-bubble">
            <span className="mention">@{AI_NAME}</span> can you draft a launch plan for Friday?
          </div>
        </div>
        <div className="demo-msg">
          <Avatar name={AI_NAME} size={30} ai />
          <div className="demo-col">
            <div className="demo-meta">
              <strong>{AI_NAME}</strong>
              <span className="ai-badge">AI</span>
            </div>
            <div className="demo-bubble ai">On it. I wrote the plan for Alice. Tell me what to change.</div>
            <div className="demo-file">
              <span className="file-icon md">MD</span>
              <span className="demo-file-main">
                <strong>launch-plan.md</strong>
                <small>created by Alice · v1</small>
              </span>
              <span className="demo-chip">Preview</span>
              <span className="demo-chip">Download</span>
            </div>
          </div>
        </div>
        <div className="demo-msg">
          <Avatar name="Bob" size={30} />
          <div className="demo-col">
            <div className="demo-meta">
              <strong>Bob</strong>
            </div>
            <div className="demo-bubble">
              <span className="mention">@{AI_NAME}</span> add a risks section please
            </div>
          </div>
        </div>
        <div className="demo-msg">
          <Avatar name={AI_NAME} size={30} ai />
          <div className="demo-col">
            <div className="demo-bubble ai">
              Done. <strong>launch-plan.md</strong> is now v2, edited for Bob.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      navigate(`/r/${await createRoom()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const cta = (label: string) => (
    <button className="btn btn-primary btn-lg" onClick={create} disabled={busy}>
      {busy ? "Creating…" : label}
    </button>
  );

  return (
    <div className="landing">
      <header className="l-header">
        <a className="l-brand" href="/" aria-label="Multiplayer AI Harness, home">
          <span className="brand-mark small" aria-hidden="true" />
          <span>Multiplayer AI Harness</span>
        </a>
        <nav aria-label="Page sections">
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#faq">FAQ</a>
        </nav>
      </header>

      {error && (
        <div className="banner warn" role="alert">
          {error}
        </div>
      )}

      <main>
        <section className="l-hero" aria-labelledby="hero-title">
          <div className="l-hero-copy">
            <p className="l-eyebrow">Group chat with an AI teammate</p>
            <h1 id="hero-title">
              Chat together. <span className="grad">Get things done</span> with an AI in the room.
            </h1>
            <p className="l-lead">
              Create a room, share the link, and talk in real time. Mention <span className="mention">@{AI_NAME}</span>{" "}
              and it answers the whole group, or writes a document or web page everyone can preview and download.
            </p>
            <div className="l-actions">
              {cta("Create a room")}
              <a className="btn btn-ghost btn-lg" href="#how">
                See how it works
              </a>
            </div>
            <p className="l-note">No sign-up needed. Just pick a nickname.</p>
          </div>
          <DemoChat />
        </section>

        <section id="how" className="l-section" aria-labelledby="how-title">
          <h2 id="how-title">Up and running in three steps</h2>
          <ol className="l-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="step">
                <span className="step-n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="l-section" aria-labelledby="features-title">
          <h2 id="features-title">Everything the group needs, nothing it doesn't</h2>
          <p className="l-sub">A shared room where people and an AI work on the same things, with clear credit for who did what.</p>
          <ul className="l-grid">
            {FEATURES.map((f) => (
              <li key={f.title} className="feature">
                <span className="feature-icon">{f.icon}</span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="faq" className="l-section narrow" aria-labelledby="faq-title">
          <h2 id="faq-title">Good to know</h2>
          <div className="faq">
            {FAQ.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="l-cta" aria-labelledby="cta-title">
          <h2 id="cta-title">Start a room in one click</h2>
          <p>Invite your group and put the AI to work.</p>
          {cta("Create a room")}
        </section>
      </main>

      <footer className="l-footer">
        <span>Multiplayer AI Harness</span>
        <span>Rooms are shared by link. Anyone with the link can join.</span>
      </footer>
    </div>
  );
}
