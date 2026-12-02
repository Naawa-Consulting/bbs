"use client";

import { useEffect, useMemo, useState } from "react";

import { useLang } from "../../../lib/i18n";

type UploadedFileRow = {
  id: string;
  filename: string;
  status: string;
  created_at: string;
  size_bytes: number;
};

type StudyRow = {
  id: string;
  name: string;
  status?: string;
  local_ready?: boolean;
  mapped?: boolean;
  curated_ready?: boolean;
  published_to_supabase?: boolean;
};

type PushHistoryRow = {
  id: string;
  status: string;
  created_at: string;
  finished_at: string | null;
  error_message: string | null;
  payload?: {
    study_ids?: string[];
    journey_rows?: number;
    touchpoint_rows?: number;
    study_catalog_rows?: number;
  };
};

type Role = "owner" | "admin" | "analyst" | "viewer";

type DataOpsPanelProps = {
  canMutate: boolean;
  role: Role;
  selectedStudyId: string;
};

function formatBytes(size: number | null | undefined) {
  if (!size || size < 1024) return `${size || 0} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function canPushOrDelete(role: Role) {
  return role === "owner" || role === "admin";
}

export default function DataOpsPanel({ canMutate, role, selectedStudyId }: DataOpsPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<UploadedFileRow[]>([]);
  const [studies, setStudies] = useState<StudyRow[]>([]);
  const [publishHistory, setPublishHistory] = useState<PushHistoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const { t, locale } = useLang();
  const canPublishToSupabase = canPushOrDelete(role);
  const selectedStudy = useMemo(
    () => studies.find((study) => study.id === selectedStudyId) || null,
    [studies, selectedStudyId]
  );

  async function loadData() {
    setLoading(true);
    try {
      const [filesRes, studiesRes, historyRes] = await Promise.all([
        fetch("/api/data/files?limit=30", { cache: "no-store" }),
        fetch("/api/data/studies", { cache: "no-store" }),
        fetch("/api/data/publish/history?limit=20", { cache: "no-store" }),
      ]);
      const filesJson = await filesRes.json();
      const studiesJson = await studiesRes.json();
      const historyJson = await historyRes.json();
      setFiles(Array.isArray(filesJson?.items) ? filesJson.items : []);
      setStudies(Array.isArray(studiesJson?.studies) ? studiesJson.studies : []);
      setPublishHistory(Array.isArray(historyJson?.items) ? historyJson.items : []);
    } catch {
      setFiles([]);
      setStudies([]);
      setPublishHistory([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleUpload() {
    setError(null);
    setMessage(null);
    if (!canMutate) {
      setError(t("No tienes permiso para subir archivos.", "You do not have permission to upload files."));
      return;
    }
    if (!selectedFile) {
      setError(t("Primero elige un archivo .sav.", "Choose a .sav file first."));
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith(".sav")) {
      setError(t("Por ahora solo se admiten archivos .sav.", "Only .sav files are supported in this phase."));
      return;
    }

    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      const response = await fetch("/api/data/upload", {
        method: "POST",
        body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data?.detail || t("No se pudo subir el archivo.", "Upload failed."));
      } else {
        setMessage(t("Archivo subido. Ejecutando el pipeline automáticamente…", "File uploaded. Running pipeline job automatically..."));
        setSelectedFile(null);
        await loadData();
        const jobId = typeof data?.job_id === "string" ? data.job_id : "";
        if (jobId) {
          await runJob(jobId);
        } else {
          setMessage(t("Archivo subido al pipeline local. El job de ingesta quedó pendiente.", "File uploaded to local pipeline. Ingestion job created as pending."));
        }
        window.dispatchEvent(new Event("bbs:data-studies-changed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No se pudo subir el archivo.", "Upload failed."));
    } finally {
      setUploading(false);
    }
  }

  async function runJob(jobId: string) {
    if (!canMutate) return;
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/data/jobs/${jobId}/run`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data?.detail || t("No se pudo ejecutar el job.", "Failed to run job."));
      } else {
        setMessage(t("Job ejecutado localmente; estado guardado.", "Job executed locally and status persisted."));
        await loadData();
        window.dispatchEvent(new Event("bbs:data-studies-changed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No se pudo ejecutar el job.", "Failed to run job."));
    }
  }

  async function pushStudyToSupabase() {
    if (!selectedStudyId || !canPublishToSupabase) return;
    setPushBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/data/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ study_id: selectedStudyId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data?.detail || t("No se pudo publicar en Supabase.", "Push to Supabase failed."));
      } else {
        setMessage(t("Snapshot publicado en Supabase.", "Snapshot pushed to Supabase."));
        await loadData();
        window.dispatchEvent(new Event("bbs:data-studies-changed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No se pudo publicar en Supabase.", "Push to Supabase failed."));
    } finally {
      setPushBusy(false);
    }
  }

  async function deleteStudy() {
    if (!selectedStudyId || !canPublishToSupabase) return;
    const confirmed = window.confirm(
      t(
        `¿Eliminar el estudio '${selectedStudyId}' de los artefactos locales y de los snapshots de Supabase?`,
        `Delete study '${selectedStudyId}' from local artifacts and Supabase snapshots?`
      )
    );
    if (!confirmed) return;

    setDeleteBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/data/studies/${encodeURIComponent(selectedStudyId)}/delete`, {
        method: "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data?.detail || t("No se pudo eliminar el estudio.", "Delete study failed."));
      } else {
        setMessage(t("Estudio eliminado de los artefactos locales y de las tablas de snapshots de Supabase.", "Study deleted from local artifacts and Supabase snapshot tables."));
        await loadData();
        window.dispatchEvent(new Event("bbs:data-studies-changed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("No se pudo eliminar el estudio.", "Delete study failed."));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <section className="main-surface p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="m-0 text-2xl font-medium leading-tight tracking-[-0.01em]">{t("Operaciones de datos (local primero)", "Data Operations (Local-First)")}</h3>
          <p className="m-0 mt-1 font-serif text-sm text-gris">{t("Sube un SAV y empieza la clasificación/mapeo. La publicación en Supabase es manual cuando esté listo.", "Upload a SAV and start classification/mapping. Pushing to Supabase is manual once it is ready.")}</p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="h-11 border border-borde bg-white px-4 text-sm font-medium text-marca hover:border-marca disabled:opacity-60"
          disabled={loading}
        >
          {loading ? t("Actualizando…", "Refreshing...") : t("Actualizar", "Refresh")}
        </button>
      </div>

      <div className="border border-filete bg-white p-4 space-y-3">
        <h4 className="etiqueta m-0">{t("Estado del estudio seleccionado", "Selected Study Status")}</h4>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="border border-filete px-3 py-1">{t("Estudio", "Study")}: {selectedStudyId || "-"}</span>
          <span className="border border-filete px-3 py-1">{t("Listo local", "Local Ready")}: {selectedStudy?.local_ready ? t("sí", "yes") : "no"}</span>
          <span className="border border-filete px-3 py-1">{t("Mapeado", "Mapped")}: {selectedStudy?.mapped ? t("sí", "yes") : "no"}</span>
          <span className="border border-filete px-3 py-1">{t("Curado", "Curated")}: {selectedStudy?.curated_ready ? t("sí", "yes") : "no"}</span>
          <span className="border border-filete px-3 py-1">{t("Publicado en Supabase", "Published to Supabase")}: {selectedStudy?.published_to_supabase ? t("sí", "yes") : "no"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={pushStudyToSupabase}
            disabled={!selectedStudyId || !canPublishToSupabase || pushBusy}
            className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
          >
            {pushBusy ? t("Publicando…", "Pushing...") : t("Publicar en Supabase", "Push to Supabase")}
          </button>
          <button
            type="button"
            onClick={deleteStudy}
            disabled={!selectedStudyId || !canPublishToSupabase || deleteBusy}
            className="h-11 border border-borde bg-white px-4 text-sm font-medium text-terracota hover:border-terracota disabled:opacity-60"
          >
            {deleteBusy ? t("Eliminando…", "Deleting...") : t("Eliminar estudio", "Delete Study")}
          </button>
          {!canPublishToSupabase ? (
            <p className="text-xs text-terracota">{t("Solo owner/admin pueden publicar o eliminar.", "Only owner/admin can push or delete.")}</p>
          ) : null}
        </div>
      </div>

      <div className="border border-filete bg-white p-4 space-y-3">
        <h4 className="etiqueta m-0">{t("Subir SAV", "Upload SAV")}</h4>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="file"
            accept=".sav"
            onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
            className="text-xs"
            disabled={!canMutate || uploading}
          />
          <button
            type="button"
            onClick={handleUpload}
            disabled={!canMutate || uploading || !selectedFile}
            className="h-11 bg-marca px-[18px] text-sm font-medium text-white hover:bg-tinta disabled:opacity-60"
          >
            {uploading ? t("Subiendo…", "Uploading...") : t("Subir", "Upload")}
          </button>
        </div>
        {!canMutate ? <p className="text-xs text-terracota">{t("Modo solo lectura: tu rol no puede modificar datos.", "Read-only mode: your role cannot mutate data.")}</p> : null}
        {selectedFile ? (
          <p className="text-xs text-gris">
            {t("Seleccionado", "Selected")}: <span className="font-medium text-tinta">{selectedFile.name}</span> ({formatBytes(selectedFile.size)})
          </p>
        ) : null}
        {message ? <p className="text-xs text-marca">{message}</p> : null}
        {error ? <p className="text-xs text-terracota">{error}</p> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="border border-filete bg-white p-4">
          <h4 className="etiqueta m-0">{t("Archivos recientes", "Recent Files")}</h4>
          <div className="mt-3 max-h-64 overflow-auto text-xs">
            {files.length === 0 ? (
              <p className="text-gris">{t("Aún no hay archivos.", "No files yet.")}</p>
            ) : (
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-filete text-left text-gris">
                    <th className="py-1 pr-2">{t("Archivo", "Filename")}</th>
                    <th className="py-1 pr-2">{t("Tamaño", "Size")}</th>
                    <th className="py-1 pr-2">{t("Estado", "Status")}</th>
                    <th className="py-1">{t("Creado", "Created")}</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((row) => (
                    <tr key={row.id} className="border-b border-filete">
                      <td className="py-1 pr-2">{row.filename}</td>
                      <td className="py-1 pr-2">{formatBytes(row.size_bytes)}</td>
                      <td className="py-1 pr-2">{row.status}</td>
                      <td className="py-1">{new Date(row.created_at).toLocaleString(locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      <div className="border border-filete bg-white p-4">
        <h4 className="etiqueta m-0">{t("Historial de publicaciones", "Publish History")}</h4>
        <div className="mt-3 max-h-64 overflow-auto text-xs">
          {publishHistory.length === 0 ? (
            <p className="text-gris">{t("Aún no hay publicaciones.", "No push history yet.")}</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-filete text-left text-gris">
                  <th className="py-1 pr-2">{t("Estado", "Status")}</th>
                  <th className="py-1 pr-2">{t("Estudios", "Studies")}</th>
                  <th className="py-1 pr-2">{t("Filas", "Rows")}</th>
                  <th className="py-1 pr-2">{t("Creado", "Created")}</th>
                  <th className="py-1">{t("Error", "Error")}</th>
                </tr>
              </thead>
              <tbody>
                {publishHistory.map((row) => (
                  <tr key={row.id} className="border-b border-filete">
                    <td className="py-1 pr-2">{row.status}</td>
                    <td className="py-1 pr-2">{Array.isArray(row.payload?.study_ids) ? row.payload?.study_ids.join(", ") : "-"}</td>
                    <td className="py-1 pr-2">
                      J:{row.payload?.journey_rows ?? 0} T:{row.payload?.touchpoint_rows ?? 0}
                    </td>
                    <td className="py-1 pr-2">{new Date(row.created_at).toLocaleString(locale)}</td>
                    <td className="py-1">{row.error_message || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}
