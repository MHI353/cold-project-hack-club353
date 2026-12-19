import './App.css'
import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './lib/supabase'

type MilkEntry = {
  id?: number | string
  date: string
  time: string
  entryCode: string
  type: 'Purchase' | 'Usage' | 'Opening stock'
  quantity: number
  note: string
  removalTime?: string | null
}

type Page = 'dashboard' | 'entry-form' | 'history' | 'estimates'

type EstimateSnapshot = {
  id?: number | string
  as_of_date: string
  window_days: number
  average_per_day: number
  estimated_days_remaining: number
}

const freezeRanges: Record<number, [number, number]> = {
  1.5: [6, 12],
  5: [12, 24],
  10: [24, 36],
  20: [36, 60],
  40: [60, 96],
}

const thawRanges: Record<number, [number, number]> = {
  1.5: [12, 24],
  5: [24, 48],
  10: [36, 60],
  20: [48, 72],
  40: [72, 120],
}

function App() {
  const [entries, setEntries] = useState<MilkEntry[]>([])
  const [activePage, setActivePage] = useState<Page>('dashboard')
  const [date, setDate] = useState('2026-12-19')
  const [time, setTime] = useState('09:00')
  const [containerSize, setContainerSize] = useState('1.5')
  const [entryType, setEntryType] = useState<MilkEntry['type']>('Purchase')
  const [note, setNote] = useState('')
  const [editingEntry, setEditingEntry] = useState<MilkEntry | null>(null)
  const [historyFilter, setHistoryFilter] = useState<'All' | MilkEntry['type']>('All')
  const [historySearch, setHistorySearch] = useState('')
  const [estimateWindow, setEstimateWindow] = useState(30)
  const [snapshots, setSnapshots] = useState<EstimateSnapshot[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')

  function formatContainerSize(value: number) {
    return String(value)
  }

  function getNextEntrySequence() {
    const sequences = entries
      .map((entry) => Number(entry.entryCode.match(/(\d{4})$/)?.[1] ?? 0))
    return Math.max(0, ...sequences) + 1
  }

  function formatDateTime(date: Date) {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date)
  }

  function getFreezeSchedule(entry: MilkEntry) {
    const range = freezeRanges[entry.quantity] ?? [6, 12]
    const start = new Date(`${entry.date}T${entry.time}`)
    return {
      earliest: new Date(start.getTime() + range[0] * 60 * 60 * 1000),
      latest: new Date(start.getTime() + range[1] * 60 * 60 * 1000),
    }
  }

  function getThawSchedule(entry: MilkEntry) {
    if (!entry.removalTime) {
      return null
    }

    const range = thawRanges[entry.quantity] ?? [12, 24]
    const start = new Date(entry.removalTime)
    return {
      earliest: new Date(start.getTime() + range[0] * 60 * 60 * 1000),
      latest: new Date(start.getTime() + range[1] * 60 * 60 * 1000),
    }
  }

  useEffect(() => {
    async function loadEntries() {
      const { data, error } = await supabase
        .from('milk_entries')
        .select('id, entry_date, entry_time, entry_code, quantity, entry_type, note, removal_time')
        .order('entry_date', { ascending: false })
        .order('entry_time', { ascending: false })
        .order('created_at', { ascending: false })

      if (error) {
        setErrorMessage(error.message)
      } else {
        setEntries(
          (data ?? []).map((entry) => ({
            id: entry.id,
            date: entry.entry_date,
            time: entry.entry_time ?? '09:00',
            entryCode: entry.entry_code ?? '',
            type: entry.entry_type as MilkEntry['type'],
            quantity: Number(entry.quantity),
            note: entry.note,
            removalTime: entry.removal_time,
          })),
        )
      }

      setLoading(false)
    }

    void loadEntries()
  }, [])

  useEffect(() => {
    async function loadSnapshots() {
      const { data, error } = await supabase
        .from('estimate_snapshots')
        .select('id, as_of_date, window_days, average_per_day, estimated_days_remaining')
        .order('created_at', { ascending: false })

      if (!error) {
        setSnapshots(
          (data ?? []).map((snapshot) => ({
            id: snapshot.id,
            as_of_date: snapshot.as_of_date,
            window_days: snapshot.window_days,
            average_per_day: Number(snapshot.average_per_day),
            estimated_days_remaining: Number(snapshot.estimated_days_remaining),
          })),
        )
      }
    }

    void loadSnapshots()
  }, [])

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')

    const numericQuantity = Number(containerSize)
    if (!Number.isFinite(numericQuantity) || numericQuantity <= 0) {
      setErrorMessage('Choose a valid container size.')
      return
    }

    const newEntry: MilkEntry = {
      date,
      time,
      entryCode: '',
      type: entryType,
      quantity: numericQuantity,
      note: note.trim() || 'No note',
    }

    const existingSequence = editingEntry?.entryCode.match(/(\d{4})$/)?.[1]
    const nextSequence = existingSequence
      ? Number(existingSequence)
      : getNextEntrySequence()
    const entryCode = `MILK ${formatContainerSize(numericQuantity)} ltr ${String(nextSequence).padStart(4, '0')}`
    newEntry.entryCode = entryCode

    const { data, error } = editingEntry
      ? await supabase
          .from('milk_entries')
          .update({
            entry_date: newEntry.date,
            entry_time: newEntry.time,
            entry_code: newEntry.entryCode,
            quantity: newEntry.quantity,
            entry_type: newEntry.type,
            note: newEntry.note,
            removal_time: editingEntry.removalTime ?? null,
          })
          .eq('id', editingEntry.id!)
          .select('id, entry_date, entry_time, entry_code, quantity, entry_type, note, removal_time')
          .single()
      : await supabase
          .from('milk_entries')
          .insert({
            entry_date: newEntry.date,
            entry_time: newEntry.time,
            entry_code: newEntry.entryCode,
            quantity: newEntry.quantity,
            entry_type: newEntry.type,
            note: newEntry.note,
            removal_time: null,
          })
          .select('id, entry_date, entry_time, entry_code, quantity, entry_type, note, removal_time')
          .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setEntries((currentEntries) => {
      const savedEntry: MilkEntry = {
        id: data.id,
        date: data.entry_date,
        time: data.entry_time ?? newEntry.time,
        entryCode: data.entry_code ?? newEntry.entryCode,
        type: data.entry_type as MilkEntry['type'],
        quantity: Number(data.quantity),
        note: data.note,
        removalTime: data.removal_time,
      }

      if (editingEntry) {
        return currentEntries
          .map((entry) => (entry.id === editingEntry.id ? savedEntry : entry))
          .sort((a, b) => b.date.localeCompare(a.date))
      }

      return [savedEntry, ...currentEntries]
    })
    setEditingEntry(null)
    setActivePage('dashboard')
  }

  function openEditEntry(entry: MilkEntry) {
    setEditingEntry(entry)
    setDate(entry.date)
    setTime(entry.time)
    setContainerSize(String(entry.quantity))
    setEntryType(entry.type)
    setNote(entry.note)
    setActivePage('entry-form')
  }

  async function deleteEntry(entry: MilkEntry) {
    if (!window.confirm(`Delete the ${entry.quantity.toFixed(2)} L ${entry.type.toLowerCase()} entry?`)) {
      return
    }

    const { error } = await supabase
      .from('milk_entries')
      .delete()
      .eq('id', entry.id!)

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setEntries((currentEntries) =>
      currentEntries.filter((currentEntry) => currentEntry.id !== entry.id),
    )
  }

  async function markEntryRemoved(entry: MilkEntry) {
    const removalTime = new Date().toISOString()
    const { data, error } = await supabase
      .from('milk_entries')
      .update({ removal_time: removalTime })
      .eq('id', entry.id!)
      .select('removal_time')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setEntries((currentEntries) =>
      currentEntries.map((currentEntry) =>
        currentEntry.id === entry.id
          ? { ...currentEntry, removalTime: data.removal_time }
          : currentEntry,
      ),
    )
  }

  function openAddEntry() {
    setEditingEntry(null)
    setDate(new Date().toISOString().slice(0, 10))
    const now = new Date()
    setTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
    setContainerSize('1.5')
    setEntryType('Purchase')
    setNote('')
    setActivePage('entry-form')
  }

  const today = new Date()
  const windowStart = new Date(today)
  windowStart.setDate(windowStart.getDate() - estimateWindow)

  const estimateEntries = entries.filter((entry) => {
    const entryDate = new Date(`${entry.date}T00:00:00`)
    return entryDate >= windowStart && entryDate <= today
  })

  const openingStock = estimateEntries
    .filter((entry) => entry.type === 'Opening stock')
    .reduce((total, entry) => total + entry.quantity, 0)
  const purchases = estimateEntries
    .filter((entry) => entry.type === 'Purchase')
    .reduce((total, entry) => total + entry.quantity, 0)
  const usage = estimateEntries
    .filter((entry) => entry.type === 'Usage')
    .reduce((total, entry) => total + entry.quantity, 0)
  const dailyUsage = usage / estimateWindow
  const remainingStock = openingStock + purchases - usage
  const estimatedDaysRemaining = dailyUsage > 0
    ? Math.max(0, remainingStock / dailyUsage)
    : 0

  const allOpeningStock = entries
    .filter((entry) => entry.type === 'Opening stock')
    .reduce((total, entry) => total + entry.quantity, 0)
  const allPurchases = entries
    .filter((entry) => entry.type === 'Purchase')
    .reduce((total, entry) => total + entry.quantity, 0)
  const allUsage = entries
    .filter((entry) => entry.type === 'Usage')
    .reduce((total, entry) => total + entry.quantity, 0)
  const currentStock = allOpeningStock + allPurchases - allUsage

  let workdayCount = 0
  for (let day = new Date(windowStart); day <= today; day.setDate(day.getDate() + 1)) {
    if (day.getDay() !== 0 && day.getDay() !== 6) {
      workdayCount += 1
    }
  }
  const workdayUsage = workdayCount > 0 ? usage / workdayCount : 0
  const workdaysRemaining = workdayUsage > 0
    ? Math.max(0, currentStock / workdayUsage)
    : 0

  async function saveEstimateSnapshot() {
    const asOfDate = today.toISOString().slice(0, 10)
    const { data, error } = await supabase
      .from('estimate_snapshots')
      .insert({
        as_of_date: asOfDate,
        window_days: estimateWindow,
        average_per_day: dailyUsage,
        estimated_days_remaining: estimatedDaysRemaining,
      })
      .select('id, as_of_date, window_days, average_per_day, estimated_days_remaining')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setSnapshots((currentSnapshots) => [
      {
        id: data.id,
        as_of_date: data.as_of_date,
        window_days: data.window_days,
        average_per_day: Number(data.average_per_day),
        estimated_days_remaining: Number(data.estimated_days_remaining),
      },
      ...currentSnapshots,
    ])
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">Milk Tracker</div>
        <nav aria-label="Main navigation">
          <button
            className={`nav-item ${activePage === 'dashboard' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('dashboard')}
          >
            Dashboard
          </button>
          <button
            className={`nav-item ${activePage === 'entry-form' ? 'active' : ''}`}
            type="button"
            onClick={openAddEntry}
          >
            Add Entry
          </button>
          <button
            className={`nav-item ${activePage === 'history' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('history')}
          >
            History
          </button>
          <button
            className={`nav-item ${activePage === 'estimates' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('estimates')}
          >
            Estimates
          </button>
        </nav>
      </aside>

      <main className="main" id="dashboard">
        <div className="topbar">
          <div>
            <p className="muted">Shared household</p>
            <h1>
              {activePage === 'entry-form'
                ? editingEntry
                  ? 'Edit Milk Entry'
                  : 'Add Milk Entry'
                : activePage === 'history'
                  ? 'Entry History'
                  : activePage === 'estimates'
                    ? 'Estimates & Snapshots'
                    : 'Dashboard'}
            </h1>
          </div>
          {activePage === 'dashboard' && (
            <button
              className="button"
              type="button"
              onClick={openAddEntry}
            >
              Add entry
            </button>
          )}
        </div>

        {errorMessage && (
          <p className="status-message status-error" role="alert">
            {errorMessage}
          </p>
        )}

        {activePage === 'entry-form' ? (
          <form className="card form-card" onSubmit={saveEntry}>
            <div className="form-grid">
              <div>
                <label htmlFor="date">Date</label>
                <input
                  id="date"
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  required
                />
              </div>

              <div>
                <label htmlFor="time">Time</label>
                <input
                  id="time"
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  required
                />
              </div>

              <div>
                <label htmlFor="container">Container size</label>
                <select
                  id="container"
                  value={containerSize}
                  onChange={(event) => setContainerSize(event.target.value)}
                >
                  <option value="1.5">1.5 litres</option>
                  <option value="5">5 litres</option>
                  <option value="10">10 litres</option>
                  <option value="20">20 litres</option>
                  <option value="40">40 litres</option>
                </select>
              </div>

              <div>
                <label htmlFor="type">Entry type</label>
                <select
                  id="type"
                  value={entryType}
                  onChange={(event) =>
                    setEntryType(event.target.value as MilkEntry['type'])
                  }
                >
                  <option>Purchase</option>
                  <option>Usage</option>
                  <option>Opening stock</option>
                </select>
              </div>

              <div>
                <label htmlFor="note">Note (optional)</label>
                <textarea
                  id="note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
            </div>

            <div className="actions">
              <button className="button" type="submit">
                Save entry
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setActivePage('dashboard')}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : activePage === 'history' ? (
          <section className="card">
            <div className="history-toolbar">
              <label>
                Entry type
                <select
                  value={historyFilter}
                  onChange={(event) =>
                    setHistoryFilter(event.target.value as 'All' | MilkEntry['type'])
                  }
                >
                  <option>All</option>
                  <option>Purchase</option>
                  <option>Usage</option>
                  <option>Opening stock</option>
                </select>
              </label>
              <label>
                Search notes
                <input
                  type="search"
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Search entries"
                />
              </label>
            </div>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Time</th>
                    <th scope="col">Milk number</th>
                    <th scope="col">Type</th>
                    <th scope="col">Container</th>
                    <th scope="col">Note</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {entries
                    .filter((entry) =>
                      historyFilter === 'All' || entry.type === historyFilter,
                    )
                    .filter((entry) =>
                      entry.note.toLowerCase().includes(historySearch.toLowerCase()),
                    )
                    .map((entry) => (
                      <tr key={entry.id ?? `${entry.date}-${entry.type}-${entry.quantity}-${entry.note}`}>
                        <td>{entry.date}</td>
                        <td>{entry.time}</td>
                        <td>{entry.entryCode || 'Not assigned'}</td>
                        <td>{entry.type}</td>
                        <td>{entry.quantity.toFixed(2)} L</td>
                        <td>{entry.note}</td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="button small"
                              type="button"
                              onClick={() => openEditEntry(entry)}
                            >
                              Edit
                            </button>
                            <button
                              className="button danger small"
                              type="button"
                              onClick={() => void deleteEntry(entry)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : activePage === 'estimates' ? (
          <>
            <section className="estimate-layout">
              <article className="card estimate-controls">
                <h2>Calculation window</h2>
                <label htmlFor="estimate-window">Days</label>
                <select
                  id="estimate-window"
                  value={estimateWindow}
                  onChange={(event) => setEstimateWindow(Number(event.target.value))}
                >
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                  <option value={90}>90 days</option>
                </select>
                <button
                  className="button full-width"
                  type="button"
                  onClick={() => void saveEstimateSnapshot()}
                >
                  Save snapshot
                </button>
              </article>

              <article className="card estimate-results">
                <h2>Current estimate</h2>
                <dl className="estimate-grid">
                  <div>
                    <dt>Opening stock</dt>
                    <dd>{openingStock.toFixed(2)} L</dd>
                  </div>
                  <div>
                    <dt>Purchases</dt>
                    <dd>{purchases.toFixed(2)} L</dd>
                  </div>
                  <div>
                    <dt>Usage</dt>
                    <dd>{usage.toFixed(2)} L</dd>
                  </div>
                  <div>
                    <dt>Daily usage</dt>
                    <dd>{dailyUsage.toFixed(2)} L/day</dd>
                  </div>
                  <div>
                    <dt>Remaining stock</dt>
                    <dd>{remainingStock.toFixed(2)} L</dd>
                  </div>
                  <div>
                    <dt>Days remaining</dt>
                    <dd>{estimatedDaysRemaining.toFixed(1)} days</dd>
                  </div>
                </dl>
              </article>
            </section>

            <section className="card section-space">
              <h2>Freezing & defrosting schedule</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Entry</th>
                      <th scope="col">Container</th>
                      <th scope="col">Freeze by</th>
                      <th scope="col">Removal</th>
                      <th scope="col">Ready after defrosting</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries
                      .filter((entry) => entry.type !== 'Usage')
                      .map((entry) => {
                        const freeze = getFreezeSchedule(entry)
                        const thaw = getThawSchedule(entry)
                        return (
                          <tr key={entry.id ?? `${entry.entryCode}-${entry.date}-${entry.time}`}>
                            <td>{entry.entryCode || `${entry.date} ${entry.time}`}</td>
                            <td>{entry.quantity.toFixed(1)} L</td>
                            <td>
                              {formatDateTime(freeze.earliest)}
                              <br />
                              to {formatDateTime(freeze.latest)}
                            </td>
                            <td>
                              {entry.removalTime
                                ? formatDateTime(new Date(entry.removalTime))
                                : 'Still stored'}
                            </td>
                            <td>
                              {thaw
                                ? `${formatDateTime(thaw.earliest)} to ${formatDateTime(thaw.latest)}`
                                : 'Mark removal to estimate'}
                            </td>
                            <td>
                              <button
                                className="button small"
                                type="button"
                                disabled={Boolean(entry.removalTime)}
                                onClick={() => void markEntryRemoved(entry)}
                              >
                                {entry.removalTime ? 'Removed' : 'Remove now'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card section-space">
              <h2>Saved snapshots</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">As of</th>
                      <th scope="col">Window</th>
                      <th scope="col">Average</th>
                      <th scope="col">Days remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshots.map((snapshot) => (
                      <tr key={snapshot.id ?? `${snapshot.as_of_date}-${snapshot.window_days}`}>
                        <td>{snapshot.as_of_date}</td>
                        <td>{snapshot.window_days} days</td>
                        <td>{snapshot.average_per_day.toFixed(2)} L/day</td>
                        <td>{snapshot.estimated_days_remaining.toFixed(1)} days</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <>
            {loading && <p className="status-message">Loading milk entries...</p>}
            {errorMessage && (
              <p className="status-message status-error" role="alert">
                {errorMessage}
              </p>
            )}

            <section className="card-grid" aria-label="Milk summary">
              <article className="card">
                <p className="muted">Current stock</p>
                <div className="metric">{Math.max(0, currentStock).toFixed(2)} L</div>
                <p className="muted">
                  {workdaysRemaining.toFixed(1)} workdays remaining
                </p>
              </article>

              <article className="card">
                <p className="muted">Latest entry</p>
                <div className="metric">
                  {entries[0] ? `${entries[0].quantity.toFixed(2)} L` : 'No entries'}
                </div>
                <p className="muted">
                  {entries[0]
                    ? `${entries[0].type} · ${entries[0].date} · ${entries[0].time}`
                    : 'Add a milk entry'}
                </p>
              </article>
            </section>

            <section className="card section-space" id="history">
              <h2>Recent activity</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Time</th>
                      <th scope="col">Milk number</th>
                      <th scope="col">Type</th>
                      <th scope="col">Container</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id ?? `${entry.date}-${entry.type}-${entry.quantity}-${entry.note}`}>
                        <td>{entry.date}</td>
                        <td>{entry.time}</td>
                        <td>{entry.entryCode || 'Not assigned'}</td>
                        <td>{entry.type}</td>
                        <td>{entry.quantity.toFixed(2)} L</td>
                        <td>{entry.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

export default App
