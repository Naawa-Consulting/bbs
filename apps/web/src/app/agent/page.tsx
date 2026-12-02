"use client";

// Agente, rediseño naawa (lienzo «Agente»): lista de conversaciones a la izquierda y la conversación
// a la derecha. La lógica (conversaciones, envío, animación de escritura, gráficas) no cambia; el
// comportamiento del agente vive en app/api/agent/AGENTE.md.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactECharts from "echarts-for-react";
import {
  createAgentConversationDetailed,
  deleteAgentConversationDetailed,
  getAgentConversationsDetailed,
  getAgentMessagesDetailed,
  postAgentMessageDetailed,
} from "../../lib/api";
import { useScope } from "../../components/layout/ScopeProvider";
import type { AgentChartSpec, AgentConversation, AgentMessage } from "../../lib/types";
import { localeOf, pick, useLang, type Lang } from "../../lib/i18n";

// Orden fijo de series del sistema; los textos en color usan los tonos de texto de la marca.
const SERIES_COLORS = ["#2E7D55", "#9AAE45", "#B4693F", "#C8C8C2", "#222623"];
const TEXT_COLORS = ["#2E7D55", "#66752A", "#8F5334", "#6E6E68", "#222623"];

const EXAMPLES: Record<Lang, string[]> = {
  es: [
    "¿Qué sector convierte mejor de awareness a consideración?",
    "Compara el NPS por año de mi sector actual",
    "¿Qué touchpoints tienen más recall en Retail & Commerce?",
  ],
  en: [
    "Which sector converts best from awareness to consideration?",
    "Compare NPS by year for my current sector",
    "Which touchpoints have the highest recall in Retail & Commerce?",
  ],
};

// El servidor guarda «New chat» como título provisional hasta el primer mensaje.
function displayTitle(title: string | null | undefined, lang: Lang) {
  const clean = (title || "").trim();
  if (!clean || clean === "New chat") return pick(lang, "Nueva conversación", "New conversation");
  return clean;
}

/** «Hoy, 10:42», «Ayer, 18:05» o «9 de septiembre de 2026». */
function formatWhen(iso: string, lang: Lang) {
  const locale = localeOf(lang);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return pick(lang, `Hoy, ${time}`, `Today, ${time}`);
  if (days === 1) return pick(lang, `Ayer, ${time}`, `Yesterday, ${time}`);
  return date.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
}

/** Negritas: «**texto**» y la etiqueta corta al inicio de un párrafo («Hallazgo clave:»). */
function renderInline(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

function renderAssistantText(content: string) {
  const paragraphs = content.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return paragraphs.map((paragraph, i) => {
    const lead = paragraph.match(/^([^\n:]{2,40}):\s+/);
    return (
      <p key={i} className="m-0 whitespace-pre-wrap font-serif text-[17px] leading-[1.65] text-tinta">
        {lead ? (
          <>
            <strong className="font-semibold">{lead[1]}:</strong> {renderInline(paragraph.slice(lead[0].length))}
          </>
        ) : (
          renderInline(paragraph)
        )}
      </p>
    );
  });
}

/** «2019–2026»: años del eje de la gráfica si son años; si no, los del alcance disponible. */
function yearsRange(spec: AgentChartSpec, scopeYears: string[]) {
  const fromAxis = (spec.x || []).filter((x) => /^(19|20)\d{2}$/.test(String(x)));
  const years = (fromAxis.length ? fromAxis : scopeYears).map(String).sort();
  if (!years.length) return "";
  return years[0] === years[years.length - 1] ? ` ${years[0]}` : ` ${years[0]}–${years[years.length - 1]}`;
}

function renderChartSpec(spec: AgentChartSpec, lang: Lang, scopeYears: string[]) {
  const range = yearsRange(spec, scopeYears);
  const frame = (content: ReactNode) => (
    <figure className="m-0 flex flex-col gap-2 border border-filete p-6">
      <span className="etiqueta text-[11px]">{pick(lang, "Gráfica", "Chart")}{spec.y_label ? ` · ${spec.y_label}` : ""}</span>
      {spec.title ? <h2 className="m-0 mb-2 text-[28px] font-medium leading-tight tracking-[-0.01em]">{spec.title}</h2> : null}
      {content}
      <p className="m-0 mt-2 font-serif text-[13px] text-gris">{pick(lang, `Fuente: BBS, base consolidada de estudios${range}.`, `Source: BBS, consolidated study base${range}.`)}</p>
    </figure>
  );

  if (spec.type === "table") {
    return frame(
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left tabular-nums">
          <thead>
            <tr className="border-b border-tinta">
              {(spec.columns || []).map((column) => (
                <th key={column} scope="col" className="etiqueta px-3 py-2.5 text-[11px] first:pl-0">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(spec.rows || []).map((row, idx) => (
              <tr key={idx} className="border-b border-filete">
                {row.map((cell, jdx) => (
                  <td key={`${idx}-${jdx}`} className="px-3 py-2.5 text-[15px] text-tinta first:pl-0">
                    {cell == null ? "—" : String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const axisText = { color: "#6E6E68", fontSize: 12, fontFamily: "inherit" };
  const multi = (spec.series || []).length > 1;
  const option = {
    color: SERIES_COLORS,
    textStyle: { fontFamily: "League Spartan, Arial, sans-serif" },
    // Tooltip con los tokens de la marca (sin el estilo por defecto de ECharts).
    tooltip: {
      trigger: "axis",
      backgroundColor: "#FFFFFF",
      borderColor: "#C8C8C2",
      borderWidth: 1,
      borderRadius: 0,
      padding: [8, 12],
      extraCssText: "box-shadow:none;",
      textStyle: { color: "#1C2B21", fontSize: 13, fontFamily: "League Spartan, Arial, sans-serif" },
      axisPointer: { type: "line", lineStyle: { color: "#C8C8C2" } },
    },
    // Sin leyenda flotante: con varias series, cada una lleva su nombre como etiqueta directa al final.
    grid: { left: 44, right: multi ? 140 : 20, top: 16, bottom: 40 },
    xAxis: {
      type: "category",
      data: spec.x || [],
      axisLabel: axisText,
      axisLine: { lineStyle: { color: "#C8C8C2" } },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      axisLabel: { ...axisText, formatter: "{value}%" },
      splitLine: { lineStyle: { color: "#F0F0EC" } },
    },
    series: (spec.series || []).map((series, i) => ({
      name: series.name,
      type: spec.type,
      data: series.data,
      symbolSize: 7,
      lineStyle: { width: 2.5 },
      barMaxWidth: spec.type === "bar" ? 26 : undefined,
      endLabel:
        multi && spec.type === "line"
          ? { show: true, formatter: "{a}", color: TEXT_COLORS[i % TEXT_COLORS.length], fontSize: 12, fontWeight: 600 }
          : undefined,
      label:
        multi && spec.type === "bar"
          ? { show: true, position: "top", formatter: "{a}", color: TEXT_COLORS[i % TEXT_COLORS.length], fontSize: 11 }
          : undefined,
    })),
  };
  return frame(<ReactECharts option={option} style={{ width: "100%", height: 280 }} notMerge lazyUpdate />);
}

export default function AgentPage() {
  const { scope, dateOptions } = useScope();
  // Años para la fuente de las gráficas: los elegidos en la Scope Bar o, si no hay, los disponibles.
  const scopeYears = useMemo(() => {
    if (scope.years.length) return scope.years;
    const set = new Set<string>();
    for (const value of dateOptions.quarters) {
      const match = String(value).match(/(19|20)\d{2}/);
      if (match) set.add(match[0]);
    }
    return Array.from(set);
  }, [dateOptions.quarters, scope.years]);
  const { t, lang } = useLang();
  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [input, setInput] = useState("");
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingLabelIndex, setPendingLabelIndex] = useState(0);
  const [typedContentById, setTypedContentById] = useState<Record<string, string>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setInterval>>>({});
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const pendingLabels = useMemo(
    () =>
      lang === "en"
        ? ["Thinking…", "Analyzing the data…", "Preparing the answer…"]
        : ["Pensando…", "Analizando los datos…", "Preparando la respuesta…"],
    [lang]
  );

  function scrollMessagesToBottom(behavior: ScrollBehavior = "smooth") {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({ top: messagesContainerRef.current.scrollHeight, behavior });
    }
  }

  function clearTypingTimer(messageId: string) {
    const timer = typingTimersRef.current[messageId];
    if (timer) {
      clearInterval(timer);
      delete typingTimersRef.current[messageId];
    }
  }

  function animateAssistantMessage(messageId: string, fullContent: string) {
    clearTypingTimer(messageId);
    setTypedContentById((prev) => ({ ...prev, [messageId]: "" }));

    let index = 0;
    const step = Math.max(1, Math.ceil(fullContent.length / 120));
    typingTimersRef.current[messageId] = setInterval(() => {
      index += step;
      if (index >= fullContent.length) {
        clearTypingTimer(messageId);
        setTypedContentById((prev) => ({ ...prev, [messageId]: fullContent }));
        return;
      }
      setTypedContentById((prev) => ({ ...prev, [messageId]: fullContent.slice(0, index) }));
    }, 18);
  }

  async function loadConversations(selectLatest = false) {
    setLoadingConversations(true);
    setError(null);
    const result = await getAgentConversationsDetailed();
    setLoadingConversations(false);
    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || t("No se pudieron cargar las conversaciones.", "Could not load conversations."));
      return;
    }
    const items = Array.isArray((result.data as { items?: unknown[] } | null)?.items)
      ? ((result.data as { items: AgentConversation[] }).items || [])
      : [];
    setConversations(items);
    if (selectLatest && items.length > 0) {
      setActiveConversationId(items[0].id);
    }
  }

  async function loadMessages(conversationId: string) {
    setLoadingMessages(true);
    setError(null);
    const result = await getAgentMessagesDetailed(conversationId);
    setLoadingMessages(false);
    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || t("No se pudieron cargar los mensajes.", "Could not load messages."));
      return;
    }
    const items = Array.isArray((result.data as { items?: unknown[] } | null)?.items)
      ? ((result.data as { items: AgentMessage[] }).items || [])
      : [];
    setMessages(items);
    setTypedContentById(
      items.reduce<Record<string, string>>((acc, item) => {
        if (item.role === "assistant") acc[item.id] = item.content || "";
        return acc;
      }, {})
    );
  }

  useEffect(() => {
    loadConversations(true);
  }, []);

  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => {
      setPendingLabelIndex((prev) => (prev + 1) % pendingLabels.length);
    }, 900);
    return () => clearInterval(timer);
  }, [sending, pendingLabels.length]);

  useEffect(() => {
    return () => {
      for (const timer of Object.values(typingTimersRef.current)) {
        clearInterval(timer);
      }
      typingTimersRef.current = {};
    };
  }, []);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    loadMessages(activeConversationId);
  }, [activeConversationId]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      scrollMessagesToBottom(messages.length <= 1 ? "auto" : "smooth");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeConversationId, messages, sending, typedContentById]);

  async function handleNewConversation() {
    const result = await createAgentConversationDetailed({});
    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || t("No se pudo crear la conversación.", "Could not create the conversation."));
      return;
    }
    const conversation = ((result.data as { conversation?: AgentConversation } | null)?.conversation || null) as
      | AgentConversation
      | null;
    if (!conversation) return;
    setConversations((prev) => [conversation, ...prev]);
    setActiveConversationId(conversation.id);
    setMessages([]);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function handleDeleteConversation(id: string) {
    const conversation = conversations.find((conv) => conv.id === id);
    const title = displayTitle(conversation?.title, lang);
    const confirmText = t(`¿Eliminar «${title}»? No se puede deshacer.`, `Delete "${title}"? This cannot be undone.`);
    if (!window.confirm(confirmText)) return;
    const result = await deleteAgentConversationDetailed(id);
    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || t("No se pudo eliminar la conversación.", "Could not delete the conversation."));
      return;
    }
    const next = conversations.filter((conv) => conv.id !== id);
    setConversations(next);
    if (activeConversationId === id) {
      setActiveConversationId(next[0]?.id || null);
    }
  }

  async function handleSend() {
    if (!activeConversationId || !input.trim() || sending) return;
    setSending(true);
    setError(null);
    const userText = input.trim();
    setInput("");

    const optimisticUserMessage: AgentMessage = {
      id: `temp-user-${Date.now()}`,
      conversation_id: activeConversationId,
      role: "user",
      content: userText,
      chart_spec: null,
      meta: null,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMessage]);

    const result = await postAgentMessageDetailed(activeConversationId, {
      message: userText,
      context: {
        taxonomy_view: scope.taxonomyView,
        sector: scope.sector,
        subsector: scope.subsector,
        category: scope.category,
        years: scope.years,
        gender: scope.gender,
        nse: scope.nse,
        age_min: scope.ageMin,
        age_max: scope.ageMax,
        brands: scope.brands,
      },
    });
    setSending(false);

    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || t("No se pudo enviar el mensaje.", "Could not send the message."));
      setMessages((prev) => prev.filter((msg) => msg.id !== optimisticUserMessage.id));
      setInput(userText);
      return;
    }

    const assistant = ((result.data as { assistant?: AgentMessage } | null)?.assistant || null) as AgentMessage | null;
    if (assistant) {
      setMessages((prev) => [...prev.filter((msg) => msg.id !== optimisticUserMessage.id), optimisticUserMessage, assistant]);
      animateAssistantMessage(assistant.id, assistant.content || "");
    }
    loadConversations(false);
  }

  const activeConversation = useMemo(
    () => conversations.find((conv) => conv.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const pickExample = (text: string) => {
    setInput(text);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    // En pantallas anchas, una sola fila de alto fijo: la lista y los mensajes se desplazan por dentro.
    // (Con flex-wrap la fila tomaría el alto de su contenido, no el de la ventana.)
    <div className="flex flex-wrap items-stretch gap-8 lg:h-[calc(100vh-190px)] lg:min-h-[560px] lg:flex-nowrap">
      <aside
        aria-label={t("Conversaciones", "Conversations")}
        className="flex max-h-[420px] min-h-0 min-w-0 flex-[1_1_280px] flex-col border-t border-tinta lg:max-h-none lg:max-w-[360px]"
      >
        <div className="flex items-center justify-between py-3.5">
          <span className="etiqueta text-[11px]">{t("Conversaciones", "Conversations")}</span>
          <button
            type="button"
            onClick={handleNewConversation}
            className="min-h-[36px] bg-marca px-3 text-sm font-medium text-white hover:bg-tinta"
          >
            {t("Nueva", "New")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadingConversations && !conversations.length ? (
            <p className="m-0 px-4 py-3 font-serif text-sm text-gris">{t("Cargando conversaciones…", "Loading conversations…")}</p>
          ) : null}
          {!loadingConversations && !conversations.length ? (
            <p className="m-0 border border-dashed border-borde px-4 py-4 font-serif text-sm text-gris">{t("Aún no hay conversaciones.", "No conversations yet.")}</p>
          ) : null}
          {conversations.map((conversation) => {
            const active = conversation.id === activeConversationId;
            return (
              <div
                key={conversation.id}
                className={`group flex items-start gap-2 border-b ${active ? "border-white bg-niebla" : "border-filete hover:bg-humo"}`}
              >
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => setActiveConversationId(conversation.id)}
                  className="flex min-w-0 flex-1 flex-col gap-1 px-4 py-3.5 text-left"
                >
                  <span className={`truncate text-[15px] text-tinta ${active ? "font-semibold" : "font-medium"}`}>
                    {displayTitle(conversation.title, lang)}
                  </span>
                  <span className={`text-xs ${active ? "text-marca" : "text-gris"}`}>{formatWhen(conversation.last_message_at, lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConversation(conversation.id)}
                  aria-label={t(
                    `Eliminar ${displayTitle(conversation.title, lang)}`,
                    `Delete ${displayTitle(conversation.title, lang)}`
                  )}
                  className="mr-2 mt-3 px-2 py-1 text-xs text-gris opacity-0 hover:text-terracota focus:opacity-100 group-hover:opacity-100"
                >
                  {t("Eliminar", "Delete")}
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      <section
        aria-label={t("Conversación", "Conversation")}
        className="flex min-h-[560px] min-w-0 flex-[999_1_640px] flex-col gap-6 border border-filete bg-white p-6 sm:p-8 max-lg:h-[85vh] lg:min-h-0"
      >
        <div className="flex flex-col gap-1.5 border-b border-filete pb-5">
          <h1 className="m-0 text-[28px] font-medium leading-[1.15] tracking-[-0.01em]">
            {activeConversation ? displayTitle(activeConversation.title, lang) : t("Agente", "Agent")}
          </h1>
          <p className="m-0 font-serif text-sm text-gris">
            {t(
              "El agente responde solo con datos de BBS dentro de tu alcance. Verifica las cifras importantes antes de compartirlas.",
              "The agent answers only with BBS data within your scope. Double-check key figures before sharing them."
            )}
          </p>
        </div>

        <div ref={messagesContainerRef} className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto pr-1" aria-live="polite">
          {!activeConversationId && !loadingConversations ? (
            <div className="flex flex-col items-start gap-3">
              <p className="m-0 font-serif text-[17px] text-prosa">{t("Crea una conversación para empezar.", "Create a conversation to get started.")}</p>
              <button type="button" onClick={handleNewConversation} className="min-h-[40px] bg-marca px-4 text-sm font-medium text-white hover:bg-tinta">
                {t("Nueva conversación", "New conversation")}
              </button>
            </div>
          ) : null}
          {loadingMessages ? <p className="m-0 font-serif text-sm text-gris">{t("Cargando mensajes…", "Loading messages…")}</p> : null}
          {activeConversationId && !loadingMessages && !messages.length ? (
            <div className="flex flex-col gap-3">
              <span className="etiqueta text-[11px]">{t("Prueba con", "Try asking")}</span>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES[lang].map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => pickExample(text)}
                    className="min-h-[40px] border border-borde bg-white px-3.5 text-left text-sm font-medium text-marca hover:border-marca"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="max-w-[620px] self-end bg-[#F0F0EC] px-[18px] py-3.5">
                  <p className="m-0 whitespace-pre-wrap font-serif text-[17px] leading-[1.6] text-tinta">{msg.content}</p>
                </div>
              );
            }
            const text = typedContentById[msg.id] ?? msg.content;
            const typing = text.length < (msg.content || "").length;
            return (
              <div key={msg.id} className="flex items-start gap-4">
                <img src="/brand/naawa-logo.svg" alt="" width={28} height={9} className="mt-2 block h-auto w-7 shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col gap-4">
                  {renderAssistantText(text)}
                  {msg.chart_spec && !typing ? renderChartSpec(msg.chart_spec, lang, scopeYears) : null}
                </div>
              </div>
            );
          })}
          {sending ? (
            <div className="flex items-start gap-4">
              <img src="/brand/naawa-logo.svg" alt="" width={28} height={9} className="mt-2 block h-auto w-7 shrink-0 opacity-60" />
              <div className="flex items-center gap-2 font-serif text-[17px] text-gris">
                <span>{pendingLabels[pendingLabelIndex]}</span>
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span className="h-1.5 w-1.5 animate-pulse bg-gris" />
                  <span className="h-1.5 w-1.5 animate-pulse bg-gris [animation-delay:180ms]" />
                  <span className="h-1.5 w-1.5 animate-pulse bg-gris [animation-delay:360ms]" />
                </span>
              </div>
            </div>
          ) : null}
          {error ? <p className="m-0 font-serif text-sm text-terracota">{error}</p> : null}
          <div ref={messagesEndRef} />
        </div>

        <form
          className="flex border border-tinta"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend();
          }}
        >
          <label htmlFor="pregunta" className="sr-only">
            {t("Pregunta al agente", "Ask the agent")}
          </label>
          <textarea
            id="pregunta"
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder={t(
              "Pregunta sobre Journey, Network, Tendencias o benchmarks…",
              "Ask about Journey, Network, Trends or benchmarks…"
            )}
            rows={2}
            className="min-w-0 flex-1 resize-none border-0 bg-white px-4 py-3.5 font-serif text-base text-tinta outline-none placeholder:text-gris disabled:bg-humo"
            disabled={!activeConversationId || sending}
          />
          <button
            type="submit"
            disabled={!activeConversationId || !input.trim() || sending}
            className="min-w-[112px] border-0 bg-marca text-[15px] font-semibold text-white hover:bg-tinta disabled:bg-borde"
          >
            {sending ? t("Enviando…", "Sending…") : t("Preguntar", "Ask")}
          </button>
        </form>
      </section>
    </div>
  );
}
