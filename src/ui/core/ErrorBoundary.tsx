import { Component } from 'react'
import type { ReactNode } from 'react'

/** A part that fails to draw shows `fallback` in its own place; the rest of the page stays. */
export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
