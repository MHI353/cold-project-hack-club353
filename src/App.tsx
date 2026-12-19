import './App.css'
import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './lib/supabase'

type MilkEntry = {
  id?: string
  date: string
  type: 'Purchase' | 'Usage' | 'Opening stock'
  quantity: number
  note: string
}

function App() {
  const [entries, setEntries] = useState<MilkEntry[]>([])
  const [showForm, setShowForm] = useState(false)
  const [date, setDate] = useState('2026-12-19')
  const [quantity, setQuantity] = useState('3.00')
  const [entryType, setEntryType] = useState<MilkEntry['type']>('Purchase')
  const [note, setNote] = useState('Weekend groceries')
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    async function loadEntries() {
      const { data, error } = await supabase
        .from('milk_entries')
        .select('id, entry_date, quantity, entry_type, note')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })

      if (error) {
        setErrorMessage(error.message)
      } else {
        setEntries(
          (data ?? []).map((entry) => ({
            id: entry.id,
            date: entry.entry_date,
            type: entry.entry_type as MilkEntry['type'],
            quantity: Number(entry.quantity),
            note: entry.note,
          })),
        )
      }

      setLoading(false)
    }

    void loadEntries()
  }, [])

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')

    const numericQuantity = Number(quantity)
    if (!Number.isFinite(numericQuantity) || numericQuantity <= 0) {
      setErrorMessage('Quantity must be greater than zero.')
      return
    }

    const newEntry: MilkEntry = {
      date,
      type: entryType,
      quantity: numericQuantity,
      note: note.trim() || 'No note',
    }

    const { data, error } = await supabase
      .from('milk_entries')
      .insert({
        entry_date: newEntry.date,
        quantity: newEntry.quantity,
        entry_type: newEntry.type,
        note: newEntry.note,
      })
      .select('id, entry_date, quantity, entry_type, note')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setEntries((currentEntries) => [
      {
        id: data.id,
        date: data.entry_date,
        type: data.entry_type as MilkEntry['type'],
        quantity: Number(data.quantity),
        note: data.note,
      },
      ...currentEntries,
    ])
    setShowForm(false)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">Milk Tracker</div>
        <nav aria-label="Main navigation">
          <button
            className="nav-item active"
            type="button"
            onClick={() => setShowForm(false)}
          >
            Dashboard
          </button>
          <button
            className="nav-item"
            type="button"
            onClick={() => setShowForm(true)}
          >
            Add Entry
          </button>
          <button className="nav-item" type="button">
            History
          </button>
          <button className="nav-item" type="button">
            Estimates
          </button>
        </nav>
      </aside>

      <main className="main" id="dashboard">
        <div className="topbar">
          <div>
            <p className="muted">Shared household</p>
            <h1>{showForm ? 'Add or Edit Milk Entry' : 'Dashboard'}</h1>
          </div>
          {!showForm && (
            <button
              className="button"
              type="button"
              onClick={() => setShowForm(true)}
            >
              Add entry
            </button>
          )}
        </div>

        {showForm ? (
          <form className="card form-card" onSubmit={saveEntry}>
            {errorMessage && (
              <p className="status-message status-error" role="alert">
                {errorMessage}
              </p>
            )}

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
                <label htmlFor="quantity">Quantity (liters)</label>
                <input
                  id="quantity"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  required
                />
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
                <label htmlFor="note">Note</label>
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
                onClick={() => setShowForm(false)}
              >
                Cancel
              </button>
            </div>
          </form>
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
                <p className="muted">Estimated daily usage</p>
                <div className="metric">1.8 L/day</div>
                <p className="muted">Based on 30 days</p>
              </article>

              <article className="card">
                <p className="muted">Current stock</p>
                <div className="metric">8.2 L</div>
                <p className="muted">4.6 days remaining</p>
              </article>

              <article className="card">
                <p className="muted">Latest entry</p>
                <div className="metric">
                  {entries[0] ? `${entries[0].quantity.toFixed(2)} L` : 'No entries'}
                </div>
                <p className="muted">
                  {entries[0]
                    ? `${entries[0].type} · ${entries[0].date}`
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
                      <th scope="col">Type</th>
                      <th scope="col">Quantity</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id ?? `${entry.date}-${entry.type}-${entry.quantity}-${entry.note}`}>
                        <td>{entry.date}</td>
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
