import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { useAppStore } from '@/stores/appStore';

const appearance = {
  info: { icon: Info, color: 'var(--accent)' },
  success: { icon: CheckCircle2, color: 'var(--success)' },
  warning: { icon: AlertTriangle, color: 'var(--warning)' },
  error: { icon: AlertCircle, color: 'var(--danger)' },
};

export function ToastHost() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  return <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-90 max-w-[calc(100vw-2.5rem)] flex-col gap-2">
    {toasts.map((toast) => {
      const { icon: Icon, color } = appearance[toast.kind];
      return <div key={toast.id} role={toast.kind === 'error' ? 'alert' : 'status'} className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-[var(--fg-primary)] shadow-lg">
        <Icon size={19} className="mt-0.5 shrink-0" style={{ color }} />
        <div className="min-w-0 flex-1"><p className="text-sm font-medium">{toast.title}</p>{toast.detail && <p className="mt-1 break-words text-xs leading-relaxed text-[var(--fg-secondary)]">{toast.detail}</p>}</div>
        <button aria-label="关闭提示" title="关闭提示" onClick={() => dismiss(toast.id)} className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"><X size={16} /></button>
      </div>;
    })}
  </div>;
}
