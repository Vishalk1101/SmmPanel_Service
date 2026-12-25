import { useEffect, useRef } from "react";

// In-page confirmation dialog. Esc or a click outside cancels; Tab stays inside the dialog.
export default function ConfirmDialog({ title, children, confirmLabel = "Confirm", cancelLabel = "Keep running", busyLabel = "Working...", danger, busy, error, onConfirm, onCancel }) {
  const cancelRef = useRef(null), boxRef = useRef(null);

  useEffect(() => {
    const prev = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onCancel();
      if (e.key === "Tab") {
        const f = boxRef.current.querySelectorAll("button:not(:disabled)");
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    addEventListener("keydown", onKey);
    return () => { removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [busy, onCancel]);

  return (
    <div className="scrim-modal" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="modal" ref={boxRef} role="alertdialog" aria-modal="true" aria-labelledby="dlg-title">
        <h2 id="dlg-title">{title}</h2>
        <div className="modal-body">{children}</div>
        {error && <div className="inline bad" role="alert">{error}</div>}
        <div className="modal-actions">
          <button className="btn-plain" ref={cancelRef} onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button className={danger ? "btn-danger" : "primary"} onClick={onConfirm} disabled={busy}>{busy ? busyLabel : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}