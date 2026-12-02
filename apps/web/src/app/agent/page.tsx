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

const SERIES_COLORS = ["#2E7D55", "#9AAE45", "#B4693F", "#455F51", "#222623"];

const EXAMPLES = [
  "¿Qué sector convierte mejor de awareness a consideración?",
  "Compara el NPS por año de mi sector actual",
  "¿Qué touchpoints tienen más recall en Retail & Commerce?",
];

/** «Hoy, 10:42», «Ayer, 18:05» o «9 de septiembre de 2026». */
function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  const time = date.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `Hoy, ${time}`;
  if (days === 1) return `Ayer, ${time}`;
  return date.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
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

function renderChartSpec(spec: AgentChartSpec) {
  const frame = (content: ReactNode) => (
    <figure className="m-0 flex flex-col gap-2 border border-filete p-6">
      <span className="etiqueta text-[11px]">Gráfica{spec.y_label ? ` · ${spec.y_label}` : ""}</span>
      {spec.title ? <h2 className="m-0 mb-2 text-xl font-medium leading-snug">{spec.title}</h2> : null}
      {content}
      <p className="m-0 mt-2 font-serif text-[13px] text-gris">Fuente: BBS, base consolidada de estudios.</p>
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
  const option = {
    color: SERIES_COLORS,
    textStyle: { fontFamily: "League Spartan, Arial, sans-serif" },
    tooltip: { trigger: "axis", borderRadius: 0, borderColor: "#E2E2DC" },
    grid: { left: 44, right: 20, top: (spec.series || []).length > 1 ? 36 : 16, bottom: 40 },
    legend: (spec.series || []).length > 1 ? { top: 0, icon: "rect", itemWidth: 12, itemHeight: 12, textStyle: axisText } : undefined,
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
    series: (spec.series || []).map((series) => ({
      name: series.name,
      type: spec.type,
      data: series.data,
      symbolSize: 7,
      lineStyle: { width: 2.5 },
      barMaxWidth: spec.type === "bar" ? 26 : undefined,
    })),
  };
  return frame(<ReactECharts option={option} style={{ width: "100%", height: 280 }} notMerge lazyUpdate />);
}

export default function AgentPage() {
  const { scope } = useScope();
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

  const pendingLabels = useMemo(() => ["Pensando…", "Analizando los datos…", "Preparando la respuesta…"], []);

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
      setError((result.data as { detail?: string } | null)?.detail || result.error || "No se pudieron cargar las conversaciones.");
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
      setError((result.data as { detail?: string } | null)?.detail || result.error || "No se pudieron cargar los mensajes.");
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
      setError((result.data as { detail?: string } | null)?.detail || result.error || "No se pudo crear la conversación.");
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
    if (!window.confirm(`¿Eliminar «${conversation?.title || "Nueva conversación"}»? No se puede deshacer.`)) return;
    const result = await deleteAgentConversationDetailed(id);
    if (!result.ok) {
      setError((result.data as { detail?: string } | null)?.detail || result.error || "No se pudo eliminar la conversación.");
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
      setError((result.data as { detail?: string } | null)?.detail || result.error || "No se pudo enviar el mensaje.");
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
        aria-label="Conversaciones"
        className="flex max-h-[420px] min-h-0 min-w-0 flex-[1_1_280px] flex-col border-t border-tinta lg:max-h-none lg:max-w-[360px]"
      >
        <div className="flex items-center justify-between py-3.5">
          <span className="etiqueta text-[11px]">Conversaciones</span>
          <button
            type="button"
            onClick={handleNewConversation}
            className="min-h-[36px] bg-marca px-3 text-sm font-medium text-white hover:bg-tinta"
          >
            Nueva
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadingConversations && !conversations.length ? (
            <p className="m-0 px-4 py-3 font-serif text-sm text-gris">Cargando conversaciones…</p>
          ) : null}
          {!loadingConversations && !conversations.length ? (
            <p className="m-0 border border-dashed border-borde px-4 py-4 font-serif text-sm text-gris">Aún no hay conversaciones.</p>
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
                    {conversation.title || "Nueva conversación"}
                  </span>
                  <span className={`text-xs ${active ? "text-marca" : "text-gris"}`}>{formatWhen(conversation.last_message_at)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConversation(conversation.id)}
                  aria-label={`Eliminar ${conversation.title || "conversación"}`}
                  className="mr-2 mt-3 px-2 py-1 text-xs text-gris opacity-0 hover:text-terracota focus:opacity-100 group-hover:opacity-100"
                >
                  Eliminar
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      <section
        aria-label="Conversación"
        className="flex min-h-[560px] min-w-0 flex-[999_1_640px] flex-col gap-6 border border-filete bg-white p-6 sm:p-8 max-lg:h-[85vh] lg:min-h-0"
      >
        <div className="flex flex-col gap-1.5 border-b border-filete pb-5">
          <h1 className="m-0 text-[28px] font-medium leading-[1.15] tracking-[-0.01em]">
            {activeConversation?.title || "Agente"}
          </h1>
          <p className="m-0 font-serif text-sm text-gris">
            El agente responde solo con datos de BBS dentro de tu alcance. Verifica las cifras importantes antes de compartirlas.
          </p>
        </div>

        <div ref={messagesContainerRef} className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto pr-1" aria-live="polite">
          {!activeConversationId && !loadingConversations ? (
            <div className="flex flex-col items-start gap-3">
              <p className="m-0 font-serif text-[17px] text-prosa">Crea una conversación para empezar.</p>
              <button type="button" onClick={handleNewConversation} className="min-h-[40px] bg-marca px-4 text-sm font-medium text-white hover:bg-tinta">
                Nueva conversación
              </button>
            </div>
          ) : null}
          {loadingMessages ? <p className="m-0 font-serif text-sm text-gris">Cargando mensajes…</p> : null}
          {activeConversationId && !loadingMessages && !messages.length ? (
            <div className="flex flex-col gap-3">
              <span className="etiqueta text-[11px]">Prueba con</span>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((text) => (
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
                  {msg.chart_spec && !typing ? renderChartSpec(msg.chart_spec) : null}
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
            Pregunta al agente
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
            placeholder="Pregunta sobre Journey, Network, Tendencias o benchmarks…"
            rows={2}
            className="min-w-0 flex-1 resize-none border-0 bg-white px-4 py-3.5 font-serif text-base text-tinta outline-none placeholder:text-gris disabled:bg-humo"
            disabled={!activeConversationId || sending}
          />
          <button
            type="submit"
            disabled={!activeConversationId || !input.trim() || sending}
            className="min-w-[112px] border-0 bg-marca text-[15px] font-semibold text-white hover:bg-tinta disabled:bg-borde"
          >
            {sending ? "Enviando…" : "Preguntar"}
          </button>
        </form>
      </section>
    </div>
  );
}
