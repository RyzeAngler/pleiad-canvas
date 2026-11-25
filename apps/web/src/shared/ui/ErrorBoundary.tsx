import { Component, type ErrorInfo, type ReactNode } from "react";
import { WarningCircle, ArrowClockwise } from "@phosphor-icons/react";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Pleiad Canvas] Unhandled UI error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="error-boundary" role="alert">
        <WarningCircle size={28} weight="duotone" aria-hidden="true" />
        <div>
          <h3>{this.props.fallbackTitle ?? "界面渲染出现异常"}</h3>
          <p>{this.state.error.message || "请重试或刷新当前页面，草稿数据不受影响。"}</p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
          >
            <ArrowClockwise size={15} />
            重试渲染
          </button>
        </div>
      </section>
    );
  }
}
