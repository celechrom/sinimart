// If a screen hits a bug, show a calm page with Reload instead of a blank white screen.
// The ticket in progress, sales and settings are kept on the device, so nothing is lost by reloading.
import { Component } from 'react'
import { RotateCw } from 'lucide-react'
import { reportError } from './crash'

export class CrashGuard extends Component {
  constructor(props) {
    super(props)
    this.state = { err: null }
  }
  static getDerivedStateFromError(err) {
    return { err }
  }
  componentDidCatch(err, info) {
    reportError(err, info?.componentStack)
  }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <h2>Something went wrong on this screen</h2>
          <p>
            The ticket you were working on, your sales and your settings are saved on this device. Reload to carry on.
          </p>
          <button className="btn primary big" autoFocus onClick={() => location.reload()}>
            <RotateCw size={18} />
            RELOAD
          </button>
          <details>
            <summary>Details for support</summary>
            <pre>{String(this.state.err?.message || this.state.err)}</pre>
          </details>
        </div>
      </div>
    )
  }
}
