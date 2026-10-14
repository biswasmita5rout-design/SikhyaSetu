import { Component, type ErrorInfo, type PropsWithChildren, type ReactNode } from 'react';

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<PropsWithChildren, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SikhyaSetu UI failed to render.', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="mx-auto flex min-h-screen max-w-3xl items-center px-6">
          <section className="w-full rounded-2xl border border-red-500/40 bg-slate-900 p-8 text-slate-100">
            <h1 className="text-2xl font-bold">SikhyaSetu could not open this screen</h1>
            <p className="mt-3 text-slate-300">
              The application encountered a rendering error. Reload the page to try again.
            </p>
            <pre className="mt-4 overflow-auto rounded-xl bg-slate-950 p-4 text-sm text-red-200">
              {this.state.error.message}
            </pre>
            <button
              className="mt-5 rounded-xl bg-cyan-400 px-4 py-2 font-semibold text-slate-950"
              onClick={() => window.location.reload()}
            >
              Reload application
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
