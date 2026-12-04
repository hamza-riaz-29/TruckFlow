import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

const UICtx = createContext(null);

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const idRef = useRef(0);

  const toast = useCallback((message, type = 'success') => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setConfirmState({ ...opts, resolve });
      }),
    []
  );

  const close = (val) => {
    confirmState?.resolve(val);
    setConfirmState(null);
  };

  const icons = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle };

  return (
    <UICtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const I = icons[t.type] || Info;
          return (
            <div key={t.id} className={`toast toast-${t.type}`}>
              <I size={18} />
              <span>{t.message}</span>
              <button className="icon-btn sm" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
      {confirmState && (
        <div className="modal-backdrop" onMouseDown={() => close(false)}>
          <div className="modal modal-sm" onMouseDown={(e) => e.stopPropagation()} role="alertdialog">
            <div className="confirm-icon"><AlertTriangle size={26} /></div>
            <h3>{confirmState.title || 'Are you sure?'}</h3>
            <p className="muted">{confirmState.message}</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => close(false)}>Cancel</button>
              <button className={`btn ${confirmState.danger === false ? 'btn-primary' : 'btn-danger'}`} onClick={() => close(true)} autoFocus>
                {confirmState.confirmText || 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UICtx.Provider>
  );
}

export const useUI = () => useContext(UICtx);
