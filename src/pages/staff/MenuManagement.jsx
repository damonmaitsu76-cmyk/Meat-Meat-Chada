import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabaseClient.js'
import { confirmDialog } from '../../components/dialogs.js'
import Modal from '../../components/Modal.jsx'
import { toast } from '../../components/toast.js'
import { EmptyState, Field, Notice, PageToolbar, Segmented, Skeleton, Switch } from '../../components/ui.jsx'
import { useAuth } from '../../auth/AuthContext.js'
import { ADMIN_ROLES } from '../../auth/roles.js'
import { plural } from '../../lib/floor.js'
import { CATEGORY_LABEL_MAX, DISH_NAME_MAX } from '../../lib/rules.js'
import { staffError } from '../../lib/errors.js'
import { useRetryOnReconnect } from '../../lib/useRetryOnReconnect.js'

const SAFETY_POLL_MS = 30000 // in case the live connection silently drops
const PHOTO_BUCKET = 'dish-photos'
const photoName = (url) => url.split('/').pop()

// Crops to a small square before upload, so a phone photo stays light on guests' data.
async function squarePhoto(file) {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 320
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'
  context.fillRect(0, 0, 320, 320)
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 320, 320)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('That photo could not be read.'))), 'image/jpeg', 0.8))
}

let channelSeq = 0

function friendly(error) {
  if (error.code === '23505') return 'That dish already exists in this category.'
  if (error.code === '23514') return 'Enter a dish name.'
  return staffError(error)
}

// Spaces tidied the way the database stores a category name.
const tidy = (text) => text.trim().replace(/\s+/g, ' ')

function categoryError(error) {
  if (error.code === '23505') return 'Another category already has that name.'
  if (error.code === '23503') return 'This category still has dishes. Move them to another category or delete them first.'
  return staffError(error)
}

// Managers rename, add and delete the categories (the tabs on the guest menu). Each row saves on
// its own; a category keeps its dishes when it is renamed.
function CategoriesModal({ categories, dishCounts, onClose, onChanged }) {
  const [names, setNames] = useState({}) // edits in progress, by category key
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function rename(event, category) {
    event.preventDefault()
    const label = tidy(names[category.key] ?? category.label)
    if (!label) {
      setError('Enter a name for the category.')
      return
    }
    setBusy(true)
    const { data, error } = await supabase
      .from('menu_categories')
      .update({ label })
      .eq('category_key', category.key)
      .select('category_key')
    setBusy(false)
    if (error || data.length === 0) {
      setError(error ? categoryError(error) : 'The category was not renamed. Check your account role.')
      return
    }
    setError('')
    setNames((current) => {
      const next = { ...current }
      delete next[category.key]
      return next
    })
    toast(`${category.label} renamed to ${label}.`)
    onChanged()
  }

  async function remove(category) {
    const count = dishCounts[category.key] || 0
    if (count > 0) {
      setError(`${category.label} still has ${plural(count, 'dish', 'dishes')}. Move them to another category or delete them first.`)
      return
    }
    if (categories.length === 1) {
      setError('The menu needs at least one category.')
      return
    }
    const ok = await confirmDialog({
      title: `Delete ${category.label}?`,
      message: 'Its tab leaves the guest menu.',
      confirmLabel: 'Delete category',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    const { data, error } = await supabase
      .from('menu_categories')
      .delete()
      .eq('category_key', category.key)
      .select('category_key')
    setBusy(false)
    if (error || data.length === 0) {
      setError(error ? categoryError(error) : 'The category was not deleted. Check your account role.')
      return
    }
    setError('')
    toast(`${category.label} deleted.`)
    onChanged()
  }

  async function add(event) {
    event.preventDefault()
    const label = tidy(newName)
    if (!label) {
      setError('Enter a name for the new category.')
      return
    }
    setBusy(true)
    const { error } = await supabase.rpc('add_menu_category', { p_label: label })
    setBusy(false)
    if (error) {
      setError(categoryError(error))
      return
    }
    setError('')
    setNewName('')
    toast(`${label} added. Guests see its tab once it has a dish.`)
    onChanged()
  }

  return (
    <Modal title="Menu categories" onClose={onClose}>
      <ul className="mm-cat-list">
        {categories.map((category) => {
          const value = names[category.key] ?? category.label
          const changed = tidy(value) !== category.label
          return (
            <li key={category.key}>
              <form className="mm-cat-row" onSubmit={(event) => rename(event, category)}>
                <input
                  className="mm-cat-input"
                  type="text"
                  maxLength={CATEGORY_LABEL_MAX}
                  aria-label={`Name of the ${category.label} category`}
                  value={value}
                  onChange={(event) => setNames((current) => ({ ...current, [category.key]: event.target.value }))}
                />
                <span className="mm-cat-count">{plural(dishCounts[category.key] || 0, 'dish', 'dishes')}</span>
                <div className="mm-actions">
                  <button className="btn small" type="submit" disabled={busy || !changed}>Save</button>
                  <button className="btn small danger" type="button" disabled={busy} onClick={() => remove(category)}>Delete</button>
                </div>
              </form>
            </li>
          )
        })}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="mm-cat-add" onSubmit={add}>
        <Field label="New category" type="text" maxLength={CATEGORY_LABEL_MAX} placeholder="e.g. Rice bowls" value={newName} onChange={(event) => setNewName(event.target.value)} />
        <button className="btn full" type="submit" disabled={busy}>Add category</button>
      </form>
    </Modal>
  )
}

function AddDishModal({ categories, adding, onClose, onAdd }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState(categories[0]?.key ?? '')
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const message = await onAdd({ name, category })
    if (message) setError(message)
    else onClose()
  }

  return (
    <Modal title="Add dish" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="Dish name" type="text" maxLength={DISH_NAME_MAX} required autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        <div className="field"><span>Category</span><Segmented label="Category" items={categories} value={category} onChange={setCategory} /></div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn full" type="submit" disabled={adding}>{adding ? 'Adding…' : 'Add dish'}</button>
      </form>
    </Modal>
  )
}

export default function MenuManagement() {
  const { profile } = useAuth()
  const canEdit = ADMIN_ROLES.includes(profile.role) // staff only get the availability switches

  const [items, setItems] = useState(null)
  const [categories, setCategories] = useState(null) // [{ key, label }] in menu order
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [error, setError] = useState('') // problems loading the list
  const [actionError, setActionError] = useState('') // problems with a button press; a reload must not clear it
  const [live, setLive] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [edit, setEdit] = useState(null) // { id, name, category }
  const [search, setSearch] = useState('')

  const load = useCallback(
    () =>
      Promise.all([
        supabase
          .from('menu_items')
          .select('item_id, item_name, category, is_available, photo_url')
          .order('item_name'),
        supabase
          .from('menu_categories')
          .select('category_key, label')
          .order('sort_order')
          .order('label'),
      ]).then(([dishes, groups]) => {
        const failed = dishes.error || groups.error
        if (failed) setError(staffError(failed))
        else {
          setCategories(groups.data.map((c) => ({ key: c.category_key, label: c.label })))
          setItems(dishes.data)
          setError('')
        }
      }),
    []
  )
  useRetryOnReconnect(load, Boolean(error))

  // Load, then stay up to date: Supabase Realtime pushes a change, we reload the list.
  useEffect(() => {
    load()
    const channel = supabase
      .channel(`menu-items-${++channelSeq}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_categories' }, load)
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))
    const poll = setInterval(load, SAFETY_POLL_MS)
    return () => {
      clearInterval(poll)
      supabase.removeChannel(channel)
    }
  }, [load])

  async function toggle(item) {
    setBusyId(item.item_id)
    // switch right away; the reload below puts things right if the change was refused
    setItems((list) =>
      list.map((i) => (i.item_id === item.item_id ? { ...i, is_available: !i.is_available } : i))
    )
    const { error } = await supabase.rpc('set_dish_availability', {
      p_item_id: item.item_id,
      p_available: !item.is_available,
    })
    setBusyId(null)
    setActionError(error ? staffError(error) : '')
    load()
  }

  async function addDish({ name: dishName, category }) {
    const name = dishName.trim()
    if (!name) {
      return 'Enter a dish name.'
    }
    setAdding(true)
    const { error } = await supabase
      .from('menu_items')
      .insert({ item_name: name, category })
    setAdding(false)
    if (error) {
      return friendly(error)
    }
    setActionError('')
    toast(`${name} added.`)
    load()
    return ''
  }

  async function saveEdit() {
    const name = edit.name.trim()
    if (!name) {
      setActionError('Enter a dish name.')
      return
    }
    setBusyId(edit.id)
    const { data, error } = await supabase
      .from('menu_items')
      .update({ item_name: name, category: edit.category })
      .eq('item_id', edit.id)
      .select('item_id')
    setBusyId(null)
    if (error || data.length === 0) {
      setActionError(error ? friendly(error) : 'The change was not saved. Check your account role.')
      return
    }
    setActionError('')
    toast(`${name} saved.`)
    setEdit(null)
    load()
  }

  async function remove(item) {
    if (
      !(await confirmDialog({
        title: `Delete ${item.item_name}?`,
        message: 'It leaves the menu for good. Past requests keep its name.',
        confirmLabel: 'Delete dish',
      }))
    ) {
      return
    }
    setBusyId(item.item_id)
    const { data, error } = await supabase
      .from('menu_items')
      .delete()
      .eq('item_id', item.item_id)
      .select('item_id')
    setBusyId(null)
    if (error || data.length === 0) {
      setActionError(error ? friendly(error) : 'The dish was not deleted. Check your account role.')
      return
    }
    if (item.photo_url) await supabase.storage.from(PHOTO_BUCKET).remove([photoName(item.photo_url)])
    setActionError('')
    toast(`${item.item_name} deleted.`)
    load()
  }

  // Saves at once. file = null removes the photo.
  async function setPhoto(item, file) {
    setBusyId(item.item_id)
    try {
      let url = null
      if (file) {
        const name = `${item.item_id}-${Date.now()}.jpg`
        const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(name, await squarePhoto(file), { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (error) throw error
        url = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(name).data.publicUrl
      }
      const { data, error } = await supabase.from('menu_items').update({ photo_url: url }).eq('item_id', item.item_id).select('item_id')
      if (error || data.length === 0) throw error || new Error('The photo was not saved. Check your account role.')
      if (item.photo_url) await supabase.storage.from(PHOTO_BUCKET).remove([photoName(item.photo_url)])
      setActionError('')
      toast(file ? `Photo saved for ${item.item_name}.` : `Photo removed from ${item.item_name}.`)
    } catch (error) {
      setActionError(staffError(error))
    }
    setBusyId(null)
    load()
  }

  const all = items || []
  const dishCounts = {}
  for (const item of all) dishCounts[item.category] = (dishCounts[item.category] || 0) + 1
  // While searching, only dishes whose name matches are listed and empty categories are hidden.
  const query = search.trim().toLowerCase()
  const matches = (item) => !query || item.item_name.toLowerCase().includes(query)
  const nothingMatches = Boolean(items && query && !all.some(matches))

  return (
    <>
      <PageToolbar
        title="Menu"
        live={live}
        action={canEdit && categories && (
          <>
            <button className="btn secondary" type="button" onClick={() => { setActionError(''); setCategoriesOpen(true) }}>Categories</button>
            <button className="btn" type="button" onClick={() => { setActionError(''); setAddOpen(true) }}>Add dish</button>
          </>
        )}
      />

      {addOpen && <AddDishModal categories={categories} adding={adding} onClose={() => setAddOpen(false)} onAdd={addDish} />}
      {categoriesOpen && <CategoriesModal categories={categories} dishCounts={dishCounts} onClose={() => setCategoriesOpen(false)} onChanged={load} />}
      {(actionError || error) && <Notice tone="warn" action={!items ? <button className="btn secondary small" type="button" onClick={load}>Try again</button> : undefined}>{actionError || error}</Notice>}
      {items === null && !error && <Skeleton label="Loading dishes" variant="rows" count={8} />}

      {items && (
        <input
          className="search mm-search"
          type="search"
          aria-label="Search dishes by name"
          placeholder="Search dishes"
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {nothingMatches && <EmptyState>No dish matches your search. Check the spelling and try again.</EmptyState>}

      {items &&
        categories.map((c) => {
          const list = all.filter((i) => i.category === c.key && matches(i))
          if (query && list.length === 0) return null
          const unavailable = list.filter((i) => !i.is_available).length
          return (
            <section className="mm-section" key={c.key}>
              <h2>
                {c.label}{unavailable > 0 && <small className="mm-unavailable">{unavailable} unavailable</small>}
              </h2>

              {list.length === 0 && <p className="empty-state">No dishes in this category.</p>}

              {list.length > 0 && <ul className="mm-list">
                {list.map((item) => {
                  const editing = edit?.id === item.item_id
                  const busy = busyId === item.item_id
                  return (
                    <li key={item.item_id} className={`mm-row ${item.is_available ? '' : 'mm-off'}`}>
                      {editing ? (
                        <div className="mm-edit">
                          <input className="mm-edit-input" type="text" maxLength={DISH_NAME_MAX} aria-label="Dish name" value={edit.name} onChange={(event) => setEdit({ ...edit, name: event.target.value })} />
                          <Segmented label="Category" items={categories} value={edit.category} onChange={(category) => setEdit({ ...edit, category })} />
                          <div className="mm-actions">
                            <button className="btn small" type="button" disabled={busy} onClick={saveEdit}>Save</button>
                            <button className="btn small secondary" type="button" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
                            <button className="btn small danger" type="button" disabled={busy} onClick={() => remove(item)}>Delete</button>
                          </div>
                          <div className="mm-photo">
                            {item.photo_url && <img src={item.photo_url} alt="" width="48" height="48" />}
                            <label className="btn small secondary">
                              {item.photo_url ? 'Change photo' : 'Add photo (optional)'}
                              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) setPhoto(item, file) }} />
                            </label>
                            {item.photo_url && <button className="btn small ghost" type="button" disabled={busy} onClick={() => setPhoto(item, null)}>Remove photo</button>}
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="mm-name">{item.item_name}</span>
                          <div className="mm-row-actions">
                            <div className="mm-avail">
                              <Switch checked={item.is_available} label={`Set ${item.item_name} availability`} disabled={busy} onChange={() => toggle(item)} />
                            </div>
                            {canEdit && <button className="btn ghost small" type="button" disabled={busy} onClick={() => setEdit({ id: item.item_id, name: item.item_name, category: item.category })}>Edit</button>}
                          </div>
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>}
            </section>
          )
        })}
    </>
  )
}
