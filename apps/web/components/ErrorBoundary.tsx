'use client';

import { Component, type ReactNode } from 'react';
import { track } from './Usage';

/** 한 탭이 깨져도 계산기 전체가 멈추지 않게 막는다. key를 바꾸면 다시 그린다 */
export class PanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('panel error', error);
    track('error', `panel: ${error instanceof Error ? error.message : String(error)}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="rounded-2xl border border-line bg-panel p-5">
        <p className="font-bold">이 화면을 그리다 문제가 생겼어요.</p>
        <p className="mt-1 text-sm text-mute">입력한 값은 그대로 있어요. 다시 시도하거나 다른 탭을 열어 보세요.</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="mt-3 min-h-11 rounded-lg border border-line px-4 text-sm hover:border-ink"
        >
          다시 시도
        </button>
      </div>
    );
  }
}
