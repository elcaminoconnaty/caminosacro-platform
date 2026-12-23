"use client";

import { useState, useTransition } from "react";
import { addProviderPayment, updateProviderPayment, deleteProviderPayment, getSignedUrl } from "./actions";
import { eur, fechaCorta } from "@/lib/format";
import { hoyBogota } from "@/lib/fechas";
import { ACCOUNTS, accountLabel } from "@/lib/accounts";
import ComprobanteField from "./ComprobanteField";

type Payment = {
  id: string;
  paid_at: string;
  amount_eur: number;
  invoice_number: string | null;
  account: string | null;
  notes: string | null;
  receipt_path: string | null;
};

export default function ProviderPaymentsCard({
  quoteId,
  payments,
  pagado,
  saldo,
}: {
  quoteId: string;
  payments: Payment[];
  pagado: number;
  saldo: number;
}) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submitNew(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const r = await addProviderPayment(quoteId, formData);
      if (r?.error) setError(r.error);
      else setAdding(false);
    });
  }

  function submitEdit(id: string, formData: FormData) {
    setError(null);
    startTransition(async () => {
      const r = await updateProviderPayment(quoteId, id, formData);
      if (r?.error) setError(r.error);
      else setEditingId(null);
    });
  }

  function onDelete(id: string) {
    if (!confirm("¿Eliminar este pago a Pilgrim?")) return;
    startTransition(async () => {
      const r = await deleteProviderPayment(quoteId, id);
      if (r?.error) setError(r.error);
    });
  }

  function onViewComprobante(path: string) {
    startTransition(async () => {
      const r = await getSignedUrl(path);
      if ("url" in r && r.url) window.open(r.url, "_blank");
      else if ("error" in r && r.error) setError(r.error);
    });
  }

  return (
    <section className="bg-bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-5 py-3 border-b border-border flex items-center justify-between">
        <div>
          <h2 className="font-display text-lg text-bosque">Pagos a Pilgrim</h2>
          <p className="text-xs text-muted mt-0.5">
            Pagado: <span className="font-medium text-bosque">{eur(pagado)}</span> · Saldo:{" "}
            <span className={`font-medium ${saldo > 0 ? "text-amber-700" : "text-bosque"}`}>{eur(saldo)}</span>
          </p>
        </div>
        <button
          onClick={() => { setAdding((o) => !o); setEditingId(null); setError(null); }}
          className="text-xs px-3 py-1.5 rounded-md bg-bosque text-white hover:bg-bosque-medio transition"
        >
          {adding ? "Cerrar" : "+ Pago"}
        </button>
      </div>

      {adding && (
        <PaymentForm onSubmit={submitNew} onCancel={() => setAdding(false)} pending={pending} error={error} />
      )}

      {error && !adding && !editingId && (
        <div role="alert" className="mx-5 mt-3 px-3 py-2 rounded-md border border-red-200 bg-red-50 text-red-800 text-sm">{error}</div>
      )}

      <ul className="divide-y divide-border">
        {payments.map((p) => (
          <li key={p.id} className="text-sm">
            {editingId === p.id ? (
              <PaymentForm
                payment={p}
                onSubmit={(fd) => submitEdit(p.id, fd)}
                onCancel={() => setEditingId(null)}
                pending={pending}
                error={error}
              />
            ) : (
              <div className="px-5 py-3 flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="font-medium">{eur(p.amount_eur)}</div>
                  <div className="text-xs text-muted mt-0.5">
                    {fechaCorta(p.paid_at)}
                    {p.account && <span> · {accountLabel(p.account)}</span>}
                    {p.invoice_number && <span> · Factura {p.invoice_number}</span>}
                  </div>
                  {p.notes && <div className="text-xs text-muted mt-1 italic">{p.notes}</div>}
                  <div className="text-xs mt-1">
                    {p.receipt_path ? (
                      <button
                        onClick={() => onViewComprobante(p.receipt_path!)}
                        className="text-bosque hover:underline"
                        disabled={pending}
                      >
                        📎 Ver comprobante
                      </button>
                    ) : (
                      <button
                        onClick={() => { setEditingId(p.id); setAdding(false); setError(null); }}
                        className="text-amber-700 hover:underline"
                        disabled={pending}
                      >
                        Sin comprobante · adjuntar
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <button
                    onClick={() => { setEditingId(p.id); setAdding(false); setError(null); }}
                    className="text-[10px] text-muted hover:text-bosque transition"
                    disabled={pending}
                  >
                    editar
                  </button>
                  <button
                    onClick={() => onDelete(p.id)}
                    className="text-[10px] text-muted hover:text-red-700 transition"
                    disabled={pending}
                  >
                    eliminar
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
        {payments.length === 0 && (
          <li className="px-5 py-6 text-center text-sm text-muted">Sin pagos registrados.</li>
        )}
      </ul>
    </section>
  );
}

function PaymentForm({
  payment,
  onSubmit,
  onCancel,
  pending,
  error,
}: {
  payment?: Payment;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
  pending: boolean;
  error: string | null;
}) {
  const today = hoyBogota();
  return (
    <form
      action={onSubmit}
      className="px-5 py-4 border-b border-border bg-taupe/20 grid grid-cols-2 gap-3 text-sm"
    >
      <label className="col-span-1">
        <span className="text-xs text-muted">Fecha</span>
        <input name="paid_at" type="date" defaultValue={payment?.paid_at ?? today} className="mt-1 w-full px-2 py-1.5 rounded-md border border-border bg-white" />
      </label>
      <label className="col-span-1">
        <span className="text-xs text-muted">Monto € (Pilgrim cobra en EUR)</span>
        <input name="amount_eur" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={payment?.amount_eur ?? ""} className="mt-1 w-full px-2 py-1.5 rounded-md border border-border bg-white" />
      </label>
      <label className="col-span-1">
        <span className="text-xs text-muted">Cuenta de donde salió</span>
        <select name="account" defaultValue={payment?.account ?? ""} className="mt-1 w-full px-2 py-1.5 rounded-md border border-border bg-white">
          <option value="">—</option>
          {ACCOUNTS.map((a) => <option key={a.slug} value={a.slug}>{a.label} ({a.currency})</option>)}
        </select>
      </label>
      <label className="col-span-1">
        <span className="text-xs text-muted">Nº de factura / referencia Pilgrim</span>
        <input name="invoice_number" defaultValue={payment?.invoice_number ?? ""} className="mt-1 w-full px-2 py-1.5 rounded-md border border-border bg-white" />
      </label>
      <label className="col-span-2">
        <span className="text-xs text-muted">Notas</span>
        <textarea name="notes" rows={2} defaultValue={payment?.notes ?? ""} className="mt-1 w-full px-2 py-1.5 rounded-md border border-border bg-white" />
      </label>
      <ComprobanteField tiene={!!payment?.receipt_path} />
      {error && <p role="alert" className="col-span-2 text-sm text-red-800">{error}</p>}
      <div className="col-span-2 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-md border border-border text-xs hover:bg-taupe/40">
          Cancelar
        </button>
        <button type="submit" disabled={pending} className="px-3 py-1.5 rounded-md bg-bosque text-white text-xs font-medium hover:bg-bosque-medio disabled:opacity-50">
          {pending ? "Guardando…" : payment ? "Guardar cambios" : "Registrar pago"}
        </button>
      </div>
    </form>
  );
}
