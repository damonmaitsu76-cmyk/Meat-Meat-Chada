import { Link } from 'react-router-dom'
import ContactLine from '../components/ContactLine.jsx'
import { PRICE_PER_PERSON, peso } from '../lib/price.js'
import usePageTitle from '../lib/usePageTitle.js'

const UPDATED = 'December 9, 2026'

// One page frame for both documents: the masthead, a paper sheet, and a way back.
function Page({ title, children }) {
  usePageTitle(`${title} | Samgyup Chada`)
  return (
    <div className="app legal">
      <header className="topbar">
        <Link className="brand" to="/">Samgyup Chada</Link>
      </header>
      <main className="content">
        <h1 className="customer-title">{title}</h1>
        <p className="hint">Last updated {UPDATED}</p>
        {children}
        <p><Link className="btn secondary" to="/">Back to home</Link></p>
      </main>
    </div>
  )
}

export function PrivacyPolicy() {
  return (
    <Page title="Privacy Policy">
      <p>Samgyup Chada (Rotary Park, Tagum City) runs this site to take reservations and table requests. This page says what we collect, why, and what you can ask of us.</p>

      <h2>What we collect</h2>
      <ul>
        <li>When you reserve: your name, your mobile number, the number of guests, and the date and time you choose.</li>
        <li>When you send a request from a table: the table number, the dishes and quantities, and any note you write.</li>
        <li>A random ID that your browser keeps. It is not linked to your name. It lets staff see that someone has a table&apos;s menu open, and lets them close the menu on a phone that is being misused.</li>
      </ul>

      <h2>How we use it</h2>
      <p>To confirm your booking, to prepare and track your requests, to run the floor, and to count reservations, no-shows and guests in our reports. Staff may text you from their own phone to confirm a booking. We do not sell your information and we do not use it for advertising.</p>

      <h2>How long we keep it</h2>
      <p>Your mobile number is removed from the booking 60 days after the reservation date. Your name and booking details stay in our records so that our reports stay complete. Table requests are kept for the same reason.</p>

      <h2>Who can see it</h2>
      <p>Our staff and managers, after they log in. The data is stored with Supabase, and Cloudflare serves the site. They handle it only to run the site for us.</p>

      <h2>Cookies and your browser</h2>
      <p>We do not use advertising or tracking cookies. Your browser&apos;s own storage keeps your reservation ID and the last four digits of your number (so the reservation page can show your booking) and the random ID above. Clearing your browser data removes them.</p>

      <h2>Your rights</h2>
      <p>Under the Data Privacy Act of 2012 (Republic Act 10173) you may ask to see, correct or delete your information, or object to how we use it. You may also file a complaint with the National Privacy Commission (privacy.gov.ph).</p>
      <p>You can also ask a staff member at the restaurant.</p>
      <ContactLine lead="To ask us about your data:" />

      <h2>Changes</h2>
      <p>If this policy changes, the new version goes on this page with a new date.</p>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms and Conditions">
      <p>By reserving a table or sending a request on this site you accept these terms.</p>

      <h2>Reservations</h2>
      <p>A reservation request is not a booking until staff approve it. Once approved, your reservation ID shows on the reservation page. Show it to the staff when you arrive. Staff may decline or cancel a booking, for example when no table is free. For a group bigger than our biggest table, contact us instead of booking online.</p>

      <h2>Arriving on time</h2>
      <p>We hold your table for a grace period after the booked time. It is set by the restaurant, usually 15 minutes. After that the booking is released and recorded as a no-show, and the table may go to another guest. If your plans change, cancel from the reservation page with your reservation ID and the last four digits of your number.</p>

      <h2>Price and payment</h2>
      <p>The unlimited grill is {peso(PRICE_PER_PERSON)} per person, paid at the restaurant. Reserving online does not charge you. Menu and prices may change.</p>

      <h2>Table requests</h2>
      <p>Requests are subject to availability. A dish marked &quot;Out for now&quot; cannot be ordered. Staff may reject a request that is not real. A phone that is misused may be blocked from the menu for 3 hours.</p>

      <h2>Your information</h2>
      <p>How we handle your name, number and requests is in our <Link to="/privacy">Privacy Policy</Link>.</p>

      <h2>Changes and law</h2>
      <p>We may update these terms; the new version goes on this page with a new date. They are governed by the laws of the Philippines.</p>
    </Page>
  )
}
