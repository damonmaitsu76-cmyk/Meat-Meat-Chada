import { useState } from 'react'
import Modal from '../../components/Modal.jsx'
import { toast } from '../../components/toast.js'
import { Field } from '../../components/ui.jsx'
import { PASSWORD_MAX, PASSWORD_MIN, loginEmail, passwordProblem } from '../../lib/rules.js'
import { supabase } from '../../supabaseClient.js'
import { staffError } from '../../lib/errors.js'

// Any staff member changes their own password. The current password is checked first, so a
// tablet left logged in cannot be used to lock its owner out.
export default function ChangePassword({ username, onClose }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const problem = !current
      ? 'Enter your current password.'
      : passwordProblem(next) || (next !== repeat ? 'The two new passwords are not the same.' : '')
        || (next === current ? 'Choose a password that is different from the current one.' : '')
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError('')
    const check = await supabase.auth.signInWithPassword({ email: loginEmail(username), password: current })
    if (check.error) {
      setBusy(false)
      setError(check.error.message === 'Invalid login credentials' ? 'Your current password is wrong.' : staffError(check.error))
      return
    }
    const { error: updateError } = await supabase.auth.updateUser({ password: next })
    setBusy(false)
    if (updateError) {
      setError(staffError(updateError))
      return
    }
    supabase.rpc('log_own_password_change').then(() => {}) // the activity log; the change itself is done
    toast('Password changed. Use the new one next time you log in.')
    onClose()
  }

  return (
    <Modal title="Change your password" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="hint">Account: {username}</p>
        <Field label="Current password" type="password" autoComplete="current-password" autoFocus value={current} onChange={(event) => setCurrent(event.target.value)} />
        <Field label="New password" hint={`${PASSWORD_MIN}–${PASSWORD_MAX} characters`} type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
        <Field label="New password again" type="password" autoComplete="new-password" value={repeat} onChange={(event) => setRepeat(event.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn full" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
      </form>
    </Modal>
  )
}
