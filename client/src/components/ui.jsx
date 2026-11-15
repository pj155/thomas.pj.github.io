import { AlertCircle, Loader2 } from 'lucide-react';

export function Spinner({ size = 16, className = '' }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} aria-hidden="true" />;
}

export function ErrorNote({ children, className = '' }) {
  if (!children) return null;
  return (
    <p role="alert" className={`flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 ${className}`}>
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function FullPage({ children }) {
  return <div className="flex min-h-screen items-center justify-center p-4">{children}</div>;
}

export function Logo({ className = '' }) {
  return (
    <span className={`font-display text-2xl font-bold tracking-wide text-ink ${className}`}>
      Con<span className="text-accent">voy</span>
    </span>
  );
}

export const timeLabel = (iso) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
