import usePublicInfo, { facebookHref, telHref } from '../lib/publicInfo.js'

// "Call 0917 123 4567  Message us on Facebook" with working links, from Settings > Contact.
// Shows nothing until the restaurant enters at least one of the two.
export default function ContactLine({ lead = '', className = '' }) {
  const info = usePublicInfo()
  const phone = info?.phone || ''
  const tel = telHref(phone)
  const facebook = facebookHref(info?.facebook)
  if (!tel && !facebook) return null
  return (
    <p className={`contact-line ${className}`.trim()}>
      {lead && <span>{lead} </span>}
      {tel && <a href={tel}>Call {phone}</a>}
      {facebook && <a href={facebook} target="_blank" rel="noopener noreferrer">Message us on Facebook</a>}
    </p>
  )
}
