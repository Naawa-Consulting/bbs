export type DNNode = {
  id: string;
  type: string;
  label: string;
  size: number;
  group: string;
  sector?: string | null;
  subsector?: string | null;
  category?: string | null;
  colorMeta?: Record<string, unknown> | null;
};

export type DNLink = {
  source: string;
  target: string;
  weight: number;
  type: string;
  w_recall_raw?: number | null;
  w_consideration_raw?: number | null;
  w_purchase_raw?: number | null;
  w_recall_norm?: number | null;
  w_consideration_norm?: number | null;
  w_purchase_norm?: number | null;
  n_base?: number | null;
  /** Personas en la base (B-003): las de la marca para recall, quienes recuerdan para consideración/compra. */
  n_people?: number | null;
  n_recall?: number | null;
  colorMeta?: Record<string, unknown> | null;
};

export type DNMetric = "recall" | "consideration" | "purchase";
export type DNViewMode = "radial" | "matrix" | "sankey" | "multiples" | "time";
