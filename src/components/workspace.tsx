"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  ChartNoAxesColumn,
  ChevronRight,
  CircleHelp,
  CirclePlus,
  FileClock,
  FolderGit2,
  Home,
  LogOut,
  Menu,
  Plug,
  Search,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { type Account, currentAccount, signOut, exitDemo } from "@/lib/account";
import type { HistoryResponse, SessionSummary } from "@/types";
import { api, errorMessage } from "@/lib/client";
import s from "./workspace.module.css";

interface WorkspaceState {
  account: Account | null;
  sessions: SessionSummary[];
  loading: boolean;
  refresh: () => Promise<void>;
}
const Context = createContext<WorkspaceState | null>(null);
export const useWorkspace = () => useContext(Context)!;
export function askViva() {
  window.dispatchEvent(new Event("ask-viva"));
}
export function reportLink(item: SessionSummary) {
  return (item.score === null ? "/viva/" : "/report/") + item.id;
}
export function Brand() {
  return (
    <Link href="/" className={s.brand} aria-label="CodeViva AI home">
      <span>
        Code<span>Viva</span>
      </span>
      <em>AI</em>
    </Link>
  );
}
export function Avatar({ account, large = false }: { account: Account | null; large?: boolean }) {
  return (
    <span
      className={s.avatar + (large ? " " + s.large : "")}
      aria-hidden="true"
      data-mode={account?.mode || "guest"}
    >
      {account?.mode === "demo" ? null : account ? (
        account.name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join("")
          .toUpperCase()
      ) : (
        <UserRound size={large ? 25 : 17} />
      )}
      {account && <i />}
    </span>
  );
}
export function Breadcrumb({ title }: { title: string }) {
  return (
    <div className={s.crumb}>
      <Link href="/" aria-label="Home">
        <Home size={16} />
      </Link>
      <ChevronRight size={13} />
      <span>{title}</span>
    </div>
  );
}
const links = [
  ["/", "Dashboard", ChartNoAxesColumn],
  ["/new", "New viva", CirclePlus],
  ["/history", "Session history", FileClock],
  ["/profile", "My profile", UserRound],
] as const;
type Modal = "search" | "help" | "menu" | null;

export function Workspace({ children, showSetup }: { children: ReactNode; showSetup: boolean }) {
  const path = usePathname();
  const [account, setAccount] = useState<Account | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const [query, setQuery] = useState("");
  const [leaving, setLeaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const version = useRef(0);
  const historyOwner = useRef<string | null>(null);
  const standalone = ["/signup", "/login", "/demo"].includes(path);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    setNotice("");
    try {
      // Let Supabase finish exchanging the confirmation code or refreshing cookies first.
      const user = await currentAccount();
      if (request !== version.current) return;
      setAccount(user);
      const owner = user?.id ?? null;
      if (historyOwner.current !== owner) setSessions([]);
      historyOwner.current = owner;
      const history = await api<HistoryResponse>("/api/sessions");
      if (request === version.current) setSessions(history.sessions);
    } catch (e) {
      if (request === version.current) {
        setSessions([]);
        setNotice(errorMessage(e));
      }
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setModal(null);
    if (!standalone) void refresh();
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !standalone) {
        e.preventDefault();
        setModal("search");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [standalone, path, refresh]);
  useEffect(() => {
    if (modal) {
      if (!dialog.current?.open) dialog.current?.showModal();
    } else {
      dialog.current?.close();
      setQuery("");
    }
  }, [modal]);
  async function logout() {
    setLeaving(true);
    setNotice("");
    setModal(null);
    try {
      if (account?.mode === "demo") await exitDemo();
      else await signOut();
      window.location.assign("/");
    } catch (e) {
      setNotice(errorMessage(e));
      setLeaving(false);
    }
  }
  const demo = account?.mode === "demo";
  const nav = (
    <>
      <div className={s.brandRow}>
        <Brand />
        <button aria-label="Close menu" onClick={() => setModal(null)}>
          <X size={19} />
        </button>
      </div>
      <button className={s.search} onClick={() => setModal("search")}>
        <Search size={17} />
        Search<kbd>Ctrl K</kbd>
      </button>
      <nav aria-label="Workspace">
        {links.map(([href, label, Icon]) => (
          <Link
            className={
              path === href || (href === "/history" && path.startsWith("/report/")) ? s.active : ""
            }
            href={href}
            key={href}
            onClick={() => setModal(null)}
          >
            <Icon size={18} />
            {label}
          </Link>
        ))}
        <button
          onClick={() => {
            setModal(null);
            askViva();
          }}
        >
          <Sparkles size={18} />
          Ask Viva
        </button>
      </nav>
      {sessions.length > 0 && (
        <div className={s.recents}>
          <h3>Recent repositories</h3>
          {sessions
            .filter((item, index, list) => list.findIndex((x) => x.repo === item.repo) === index)
            .slice(0, 3)
            .map((item) => (
              <Link href={reportLink(item)} key={item.id} onClick={() => setModal(null)}>
                <FolderGit2 size={16} />
                <span>{item.repo}</span>
              </Link>
            ))}
        </div>
      )}
      <div className={s.lower}>
        <nav aria-label="Support">
          {showSetup && (
            <Link href="/connections" className={path === "/connections" ? s.active : ""}>
              <Plug size={18} /> Connections
            </Link>
          )}
          <button onClick={() => setModal("help")}>
            <CircleHelp size={18} />
            How it works
          </button>
          {account && (
            <button disabled={leaving} onClick={logout}>
              <LogOut size={17} />
              {demo ? "Exit demo" : "Sign out"}
            </button>
          )}
        </nav>
        {!loading && (!account || demo) && (
          <div className={s.promo}>
            <b>{demo ? "Exploring the demo" : "Save your progress"}</b>
            <p>
              {demo
                ? "Create a profile to track your own results."
                : "Keep your reports and practice preferences in one place."}
            </p>
            <Link href="/signup">
              Create account <ArrowRight size={14} />
            </Link>
          </div>
        )}
        <Link href="/profile" className={s.user} onClick={() => setModal(null)}>
          <Avatar account={account} />
          <span>
            <b>{loading ? "Loading…" : account?.name || "Guest"}</b>
            <small>{account?.email || "View profile"}</small>
          </span>
          <ChevronRight size={15} />
        </Link>
      </div>
    </>
  );
  const q = query.trim().toLowerCase();
  const results = sessions.filter((item) =>
    (item.repo + " " + item.difficulty).toLowerCase().includes(q),
  );
  const shortcuts = links.filter(([, label]) => label.toLowerCase().includes(q));
  return (
    <Context.Provider value={{ account, sessions, loading, refresh }}>
      {standalone ? (
        children
      ) : (
        <div className={s.frame}>
          <div className={s.mobile}>
            <button aria-label="Open menu" onClick={() => setModal("menu")}>
              <Menu size={21} />
            </button>
            <Brand />
            <Link href="/profile" aria-label="My profile">
              <Avatar account={account} />
            </Link>
          </div>
          <aside className={s.sidebar}>{nav}</aside>
          <div className={s.main}>
            {notice && (
              <div className={s.notice} role="alert">
                {notice}
                <button onClick={refresh}>Retry</button>
              </div>
            )}
            {children}
          </div>
          <dialog
            className={s.dialog}
            data-drawer={modal === "menu"}
            ref={dialog}
            onCancel={() => setModal(null)}
            onClose={() => setModal(null)}
            onClick={(e) => {
              if (e.currentTarget === e.target) setModal(null);
            }}
            aria-label={
              modal === "search"
                ? "Search workspace"
                : modal === "menu"
                  ? "Navigation menu"
                  : "How it works"
            }
          >
            {modal === "menu" ? (
              <div className={s.drawer}>{nav}</div>
            ) : (
              <div className={s.modal}>
                <div className={s.title}>
                  <h2>{modal === "search" ? "Search workspace" : "How it works"}</h2>
                  <button aria-label="Close dialog" onClick={() => setModal(null)}>
                    <X size={20} />
                  </button>
                </div>
                {modal === "search" ? (
                  <>
                    <input
                      autoFocus
                      ref={(el) => {
                        if (el && document.activeElement !== el) el.focus();
                      }}
                      className="ui-field"
                      type="search"
                      aria-label="Search pages and sessions"
                      placeholder="Search pages, repositories or levels…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <div className={s.results}>
                      {shortcuts.map(([url, name, Icon]) => (
                        <Link href={url} key={url} onClick={() => setModal(null)}>
                          <Icon size={16} />
                          {name}
                        </Link>
                      ))}
                      {results.map((item) => (
                        <Link key={item.id} href={reportLink(item)} onClick={() => setModal(null)}>
                          <FileClock size={16} />
                          <span>
                            {item.repo}
                            <small>
                              {item.difficulty} · {new Date(item.createdAt).toLocaleDateString()}
                            </small>
                          </span>
                          <b>{item.score === null ? "Resume" : item.score + "%"}</b>
                        </Link>
                      ))}
                      {!results.length && !shortcuts.length && (
                        <p>No results found. Try a different name or level.</p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className={s.guide}>
                    <h3>
                      <FolderGit2 size={18} />
                      Choose your code
                    </h3>
                    <p>
                      Start a new viva with a public GitHub URL, or try the Taskflow sample. Pick a level
                      and 5 or 10 questions.
                    </p>
                    <h3>
                      <BookOpen size={18} />
                      Explain a snippet
                    </h3>
                    <p>
                      Type or dictate your answer. College gives you 90 seconds, Junior 2 minutes and
                      Senior 3 minutes per question. Ask Viva for a hint while the timer runs.
                    </p>
                    <h3>
                      <ChartNoAxesColumn size={18} />
                      Review your progress
                    </h3>
                    <p>
                      Open a report to review ideal answers and download a study sheet. Your score
                      averages all questions, including skips. Local and sample grades use approximate
                      keyword matching.
                    </p>
                    <Link href="/new" className="primary-btn" onClick={() => setModal(null)}>
                      New viva <ArrowRight size={15} />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </dialog>
        </div>
      )}
    </Context.Provider>
  );
}
