import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { safeHttpUrl } from "../format";
import { useLoad } from "../hooks";
import type { ChatReply, ChatTurn, DemoClient, DemoSample, DemoSchema } from "../types";
import { ErrorNotice, Loading } from "./Status";
import { useClient, type DemoSource } from "./TabularDemo";

export interface ChatDemoProps extends DemoSource {
  className?: string;
  /** Hide the schema's title/description when the host page already shows them. */
  hideHeader?: boolean;
  onReply?: (reply: ChatReply) => void;
}

type Setup = { schema: DemoSchema; samples: DemoSample[] };

type Message =
  { role: "user"; id: number; text: string } | { role: "assistant"; id: number; reply: ChatReply };

export function ChatDemo({ className, hideHeader, onReply, ...source }: ChatDemoProps) {
  const client = useClient(source);
  const [setup, retry] = useLoad<Setup>(async () => {
    const schema = await client.schema();
    const samples = await client.samples();
    return { schema, samples };
  }, [client]);

  return (
    <section className={["mdk-root", "mdk-chat", className].filter(Boolean).join(" ")}>
      {setup.status === "loading" && <Loading label="Loading the demo…" />}
      {setup.status === "error" && <ErrorNotice error={setup.error} onRetry={retry} />}
      {setup.status === "ready" && (
        <Conversation
          client={client}
          schema={setup.data.schema}
          samples={setup.data.samples}
          hideHeader={hideHeader}
          onReply={onReply}
        />
      )}
    </section>
  );
}

function Conversation({
  client,
  schema,
  samples,
  hideHeader,
  onReply,
}: {
  client: DemoClient;
  schema: DemoSchema;
  samples: DemoSample[];
  hideHeader?: boolean;
  onReply?: (reply: ChatReply) => void;
}) {
  const spec = schema.chat;
  const maxChars = spec?.max_question_chars ?? 500;
  const maxHistory = spec?.max_history_messages ?? 6;
  const inputId = useId();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const nextId = useRef(0);

  const history = (): ChatTurn[] =>
    messages
      .map((m): ChatTurn | null =>
        m.role === "user"
          ? { role: "user", content: m.text }
          : m.reply.mode === "answer" && m.reply.answer
            ? { role: "assistant", content: m.reply.answer }
            : null,
      )
      .filter((t): t is ChatTurn => t !== null)
      .slice(-maxHistory);

  const send = async (text: string) => {
    const question = text.trim().slice(0, maxChars);
    if (question.length < 2 || pending || !client.chat) return;
    const turns = history();
    setMessages((prev) => [...prev, { role: "user", id: nextId.current++, text: question }]);
    setDraft("");
    setError(null);
    setPending(true);
    try {
      const reply = await client.chat({ question, history: turns });
      setMessages((prev) => [...prev, { role: "assistant", id: nextId.current++, reply }]);
      onReply?.(reply);
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send(draft);
    }
  };

  return (
    <>
      {!hideHeader && (
        <header className="mdk-header">
          <h3 className="mdk-title">{schema.title}</h3>
          {schema.description && <p className="mdk-muted">{schema.description}</p>}
        </header>
      )}

      {spec?.disclaimer && (
        <p className="mdk-disclaimer" role="note">
          {spec.disclaimer}
        </p>
      )}

      {samples.length > 0 && (
        <div className="mdk-samples" role="group" aria-label="Suggested questions">
          <span className="mdk-label">Try a question</span>
          <div className="mdk-chips">
            {samples.map((sample) => (
              <button
                key={sample.title}
                type="button"
                className="mdk-chip"
                disabled={pending}
                onClick={() => void send(String(sample.inputs.question ?? sample.title))}
              >
                {sample.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <ol className="mdk-messages" aria-live="polite" aria-label="Conversation">
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="mdk-message mdk-message--user">
              <span className="mdk-visually-hidden">You asked: </span>
              {m.text}
            </li>
          ) : (
            <li key={m.id} className="mdk-message mdk-message--assistant">
              <AssistantReply reply={m.reply} messageId={m.id} />
            </li>
          ),
        )}
        {pending && (
          <li className="mdk-message mdk-message--assistant">
            <Loading label="Looking it up…" />
          </li>
        )}
      </ol>
      {error != null && <ErrorNotice error={error} />}

      <form className="mdk-chat-form" onSubmit={submit}>
        <label htmlFor={inputId} className="mdk-visually-hidden">
          Your question
        </label>
        <textarea
          id={inputId}
          className="mdk-input mdk-chat-input"
          rows={2}
          maxLength={maxChars}
          placeholder={spec?.placeholder ?? "Ask a question"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="submit" className="mdk-button" disabled={pending || draft.trim().length < 2}>
          {pending ? "Asking…" : "Ask"}
        </button>
      </form>
    </>
  );
}

function AssistantReply({ reply, messageId }: { reply: ChatReply; messageId: number }) {
  const sourceId = (n: number) => `mdk-src-${messageId}-${n}`;
  return (
    <div className={`mdk-reply mdk-reply--${reply.mode}`}>
      <span className="mdk-visually-hidden">Assistant: </span>
      {reply.answer && <FormattedAnswer text={reply.answer} sourceId={sourceId} />}
      {reply.notice && <p className="mdk-help mdk-reply__notice">{reply.notice}</p>}
      {reply.sources.length > 0 && (
        <div className="mdk-sources">
          <p className="mdk-label">
            {reply.mode === "answer" ? "Sources" : "Most relevant MedlinePlus passages"}
          </p>
          <ol className="mdk-sources__list">
            {reply.sources.map((s) => {
              const href = safeHttpUrl(s.url);
              return (
                <li key={s.n} id={sourceId(s.n)} className="mdk-source">
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      [{s.n}] {s.title}
                      <span className="mdk-visually-hidden"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <span>
                      [{s.n}] {s.title}
                    </span>
                  )}
                  <span className="mdk-help">{s.snippet}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Paragraphs, "- " bullet lists and [n] citation links. Plain text only: never HTML. */
export function FormattedAnswer({
  text,
  sourceId,
}: {
  text: string;
  sourceId: (n: number) => string;
}) {
  const blocks = text.replace(/\*\*/g, "").split(/\n{2,}/);
  return (
    <div className="mdk-answer">
      {blocks.map((block, b) => {
        const lines = block.split("\n").filter((l) => l.trim());
        const isList = lines.length > 0 && lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l));
        if (isList) {
          return (
            <ul key={b}>
              {lines.map((l, i) => (
                <li key={i}>{withCitations(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""), sourceId)}</li>
              ))}
            </ul>
          );
        }
        return <p key={b}>{withCitations(lines.join(" "), sourceId)}</p>;
      })}
    </div>
  );
}

function withCitations(line: string, sourceId: (n: number) => string): ReactNode[] {
  return line.split(/(\[\d+\])/).map((part, i) => {
    const match = /^\[(\d+)\]$/.exec(part);
    if (!match) return part;
    const n = Number(match[1]);
    return (
      <a key={i} className="mdk-cite" href={`#${sourceId(n)}`} aria-label={`Source ${n}`}>
        [{n}]
      </a>
    );
  });
}
