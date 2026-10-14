import type { ReactNode } from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  detail?: string;
  icon?: ReactNode;
}

export function StatCard({ label, value, detail, icon }: StatCardProps) {
  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-lg shadow-slate-950/50">
      <div className="mb-2 flex items-center justify-between text-slate-300">
        <span className="text-sm font-medium">{label}</span>
        {icon}
      </div>
      <div className="text-3xl font-bold text-white">{value}</div>
      {detail ? <p className="mt-2 text-sm text-slate-400">{detail}</p> : null}
    </div>
  );
}
