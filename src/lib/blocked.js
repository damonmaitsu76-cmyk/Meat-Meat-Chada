// One row per table, not per phone: the phones are anonymous, so staff only need to know where
// they were turned away, how many, and when the last one is let back in. Tables in floor order.
export function groupBlocked(phones, now = Date.now()) {
  const groups = new Map()
  for (const phone of phones) {
    if (new Date(phone.blocked_until).getTime() <= now) continue // expired since the list loaded
    const key = phone.table_number ?? 'none'
    const group = groups.get(key) || { key, table: phone.table_number, ids: [], until: phone.blocked_until }
    group.ids.push(phone.block_id)
    if (phone.blocked_until > group.until) group.until = phone.blocked_until
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => (a.table ?? Infinity) - (b.table ?? Infinity))
}
