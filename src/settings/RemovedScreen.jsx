// What a device shows after the owner removed it.
import { LogOut } from 'lucide-react'
import { forget } from '../core/device'
import { REMOVED } from './thisDevice'

export function RemovedScreen() {
  return (
    <div className="login">
      <div className="login-card">
        <LogOut size={40} color="var(--danger)" />
        <h2>This device was removed</h2>
        <p className="muted">
          The owner removed this device from Sini Mart, so it was signed out and its shop data was deleted.
        </p>
        <button
          className="btn primary block"
          onClick={() => {
            forget(REMOVED)
            location.reload()
          }}
        >
          Set up this device again
        </button>
      </div>
    </div>
  )
}
