import { Component } from 'react'
import { configError } from '../supabaseClient.js'

// A newer deploy removes the files an open tab still points at, and a phone can lose its signal
// while a page loads. Both show up as this kind of error, and a reload fixes them.
const LOAD_FAILED = /dynamically imported module|importing a module script failed|error loading dynamically|failed to fetch/i

// Catches anything that breaks while the app draws, so the guest or staff member sees what to do
// instead of a blank page. The details are shown in development only.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('The app stopped because of an error:', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const message = String(error?.message || error)
    const loadFailed = LOAD_FAILED.test(message)
    return (
      <main className="center-screen crash-screen" role="alert">
        <h1>{loadFailed ? 'This page did not load' : 'Something went wrong'}</h1>
        <p>{loadFailed
          ? 'Check your internet connection, then reload the page.'
          : 'Reload the page to try again. If it keeps happening, please tell a staff member.'}</p>
        <button className="btn" type="button" onClick={() => window.location.reload()}>Reload page</button>
        {import.meta.env.DEV && <pre className="crash-detail">{message}</pre>}
      </main>
    )
  }
}

// Without the Supabase settings nothing can work. Throwing inside the error boundary shows the
// error screen instead of a blank page.
export function NeedsConfig({ children }) {
  if (configError) throw new Error(configError)
  return children
}
