import { Component, type ReactNode } from 'react'
import { emit } from '../logger'

type Props = { children: ReactNode; fallback: ReactNode }

/** emit-io-react has no error boundary: this one reports render errors with `captureError`. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(err: Error) {
    emit.captureError('App', 'render-error', true, err)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
