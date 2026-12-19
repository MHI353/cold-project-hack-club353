import './App.css'
import { useEffect, useState, type FormEvent } from 'react'
import { supabase, supabaseConfigured } from './lib/supabase'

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

type Page =
  | 'dashboard'
  | 'milk-tracker'
  | 'products'
  | 'storage-units'
  | 'entry-form'
  | 'containers'
  | 'history'
  | 'estimates'
  | 'settings'

type EstimateSnapshot = {
  id?: number | string
  as_of_date: string
  window_days: number
  average_per_day: number
  estimated_days_remaining: number
}

type Product = {
  id: number
  product_code: string
  name: string
  category: string
  description: string
  is_active: boolean
}

type StorageUnit = {
  id: number
  unit_code: string
  name: string
  type: 'Chest freezer' | 'Upright freezer' | 'Walk-in freezer' | 'Refrigerator' | 'Cold room'
  location: string
  capacity: number
  capacity_unit: 'Litres' | 'Kilograms' | 'Cubic metres'
  target_temperature: number | null
  notes: string
  is_active: boolean
}

type TemperatureReading = {
  id: number
  storage_unit_id: number
  temperature: number
  temperature_unit: 'Celsius' | 'Fahrenheit'
  recorded_at: string
  note: string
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
  const [now] = useState(() => new Date())
  const [organizationName, setOrganizationName] = useState(() =>
    localStorage.getItem('coldstore.organizationName') ?? 'MHI353',
  )
  const [temperatureUnit, setTemperatureUnit] = useState<'Celsius' | 'Fahrenheit'>(() =>
    localStorage.getItem('coldstore.temperatureUnit') === 'Fahrenheit' ? 'Fahrenheit' : 'Celsius',
  )
  const [reminderHours, setReminderHours] = useState(() =>
    Number(localStorage.getItem('coldstore.reminderHours') ?? '12'),
  )
  const [compactMode, setCompactMode] = useState(() =>
    localStorage.getItem('coldstore.compactMode') === 'true',
  )
  const [confirmDestructiveActions, setConfirmDestructiveActions] = useState(() =>
    localStorage.getItem('coldstore.confirmDestructiveActions') !== 'false',
  )
  const [showCompletedContainers, setShowCompletedContainers] = useState(() =>
    localStorage.getItem('coldstore.showCompletedContainers') !== 'false',
  )
  const [successMessage, setSuccessMessage] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [storageUnits, setStorageUnits] = useState<StorageUnit[]>([])
  const [temperatureReadings, setTemperatureReadings] = useState<TemperatureReading[]>([])
  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productName, setProductName] = useState('')
  const [productCategory, setProductCategory] = useState('Fresh Milk')
  const [productDescription, setProductDescription] = useState('')
  const [showStorageForm, setShowStorageForm] = useState(false)
  const [editingStorageUnit, setEditingStorageUnit] = useState<StorageUnit | null>(null)
  const [unitName, setUnitName] = useState('')
  const [unitType, setUnitType] = useState<StorageUnit['type']>('Chest freezer')
  const [unitLocation, setUnitLocation] = useState('')
  const [unitCapacity, setUnitCapacity] = useState('')
  const [unitCapacityUnit, setUnitCapacityUnit] = useState<StorageUnit['capacity_unit']>('Litres')
  const [unitTemperature, setUnitTemperature] = useState('')
  const [unitNotes, setUnitNotes] = useState('')
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null)
  const [readingTemperature, setReadingTemperature] = useState('')
  const [readingNote, setReadingNote] = useState('')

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

  function getContainerStatus(entry: MilkEntry) {
    const thaw = getThawSchedule(entry)
    const freeze = getFreezeSchedule(entry)
    const currentTime = now.getTime()

    if (thaw && currentTime < thaw.latest.getTime()) {
      return 'Defrosting'
    }
    if (thaw && currentTime >= thaw.latest.getTime()) {
      return 'Completed'
    }
    if (!entry.removalTime && currentTime >= freeze.latest.getTime()) {
      return 'Needs checking'
    }
    if (!entry.removalTime && currentTime >= freeze.earliest.getTime()) {
      return 'Frozen'
    }
    return 'Freezing'
  }

  function getElapsedTime(entry: MilkEntry) {
    const start = new Date(`${entry.date}T${entry.time}`)
    const elapsedHours = Math.max(0, (now.getTime() - start.getTime()) / (1000 * 60 * 60))
    if (elapsedHours < 24) {
      return `${Math.floor(elapsedHours)}h elapsed`
    }
    return `${Math.floor(elapsedHours / 24)}d ${Math.floor(elapsedHours % 24)}h elapsed`
  }

  function getStatusClass(status: string) {
    if (status === 'Freezing') return 'status-freezing'
    if (status === 'Frozen') return 'status-frozen'
    if (status === 'Defrosting') return 'status-defrosting'
    if (status === 'Needs checking') return 'status-checking'
    return 'status-completed'
  }

  useEffect(() => {
    if (!supabaseConfigured) {
      setLoading(false)
      return
    }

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
    if (!supabaseConfigured) {
      return
    }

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

  useEffect(() => {
    if (!supabaseConfigured) {
      return
    }

    async function loadColdStoreData() {
      const [productResult, unitResult, readingResult] = await Promise.all([
        supabase
          .from('products')
          .select('id, product_code, name, category, description, is_active')
          .order('product_code'),
        supabase
          .from('storage_units')
          .select('id, unit_code, name, type, location, capacity, capacity_unit, target_temperature, notes, is_active')
          .order('unit_code'),
        supabase
          .from('storage_temperature_readings')
          .select('id, storage_unit_id, temperature, temperature_unit, recorded_at, note')
          .order('recorded_at', { ascending: false }),
      ])

      if (!productResult.error) {
        setProducts(productResult.data ?? [])
      }
      if (!unitResult.error) {
        setStorageUnits(
          (unitResult.data ?? []).map((unit) => ({
            ...unit,
            capacity: Number(unit.capacity),
            target_temperature: unit.target_temperature === null
              ? null
              : Number(unit.target_temperature),
          })),
        )
      }
      if (!readingResult.error) {
        setTemperatureReadings(
          (readingResult.data ?? []).map((reading) => ({
            ...reading,
            temperature: Number(reading.temperature),
          })),
        )
      }
    }

    void loadColdStoreData()
  }, [])

  function openProductForm(product?: Product) {
    setEditingProduct(product ?? null)
    setProductName(product?.name ?? '')
    setProductCategory(product?.category ?? 'Fresh Milk')
    setProductDescription(product?.description ?? '')
    setShowProductForm(true)
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')

    const payload = {
      name: productName.trim(),
      category: productCategory,
      description: productDescription.trim(),
    }

    if (editingProduct) {
      const { data, error } = await supabase
        .from('products')
        .update(payload)
        .eq('id', editingProduct.id)
        .select('id, product_code, name, category, description, is_active')
        .single()

      if (error) {
        setErrorMessage(error.message)
        return
      }
      setProducts((current) => current.map((product) =>
        product.id === editingProduct.id ? data : product,
      ))
    } else {
      const { data, error } = await supabase
        .from('products')
        .insert(payload)
        .select('id, product_code, name, category, description, is_active')
        .single()

      if (error) {
        setErrorMessage(error.message)
        return
      }
      setProducts((current) => [...current, data].sort((a, b) =>
        a.product_code.localeCompare(b.product_code),
      ))
    }

    setShowProductForm(false)
    setEditingProduct(null)
  }

  async function setProductActive(product: Product, isActive: boolean) {
    const { data, error } = await supabase
      .from('products')
      .update({ is_active: isActive })
      .eq('id', product.id)
      .select('id, product_code, name, category, description, is_active')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }
    setProducts((current) =>
      current.map((currentProduct) => currentProduct.id === product.id ? data : currentProduct),
    )
  }

  function openStorageForm(unit?: StorageUnit) {
    setEditingStorageUnit(unit ?? null)
    setUnitName(unit?.name ?? '')
    setUnitType(unit?.type ?? 'Chest freezer')
    setUnitLocation(unit?.location ?? '')
    setUnitCapacity(unit ? String(unit.capacity) : '')
    setUnitCapacityUnit(unit?.capacity_unit ?? 'Litres')
    setUnitTemperature(unit?.target_temperature === null || unit?.target_temperature === undefined
      ? ''
      : String(temperatureUnit === 'Fahrenheit'
        ? Number((unit.target_temperature * 9 / 5 + 32).toFixed(1))
        : unit.target_temperature))
    setUnitNotes(unit?.notes ?? '')
    setShowStorageForm(true)
  }

  async function saveStorageUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')

    const payload = {
      name: unitName.trim(),
      type: unitType,
      location: unitLocation.trim(),
      capacity: Number(unitCapacity),
      capacity_unit: unitCapacityUnit,
      target_temperature: unitTemperature.trim() === '' ? null : (
        temperatureUnit === 'Fahrenheit'
          ? (Number(unitTemperature) - 32) * 5 / 9
          : Number(unitTemperature)
      ),
      notes: unitNotes.trim(),
    }

    if (!payload.name || !payload.location || !Number.isFinite(payload.capacity) || payload.capacity <= 0) {
      setErrorMessage('Enter a name, location and positive capacity.')
      return
    }

    if (editingStorageUnit) {
      const { data, error } = await supabase
        .from('storage_units')
        .update(payload)
        .eq('id', editingStorageUnit.id)
        .select('id, unit_code, name, type, location, capacity, capacity_unit, target_temperature, notes, is_active')
        .single()

      if (error) {
        setErrorMessage(error.message)
        return
      }
      setStorageUnits((current) => current.map((unit) =>
        unit.id === editingStorageUnit.id
          ? { ...data, capacity: Number(data.capacity), target_temperature: data.target_temperature === null ? null : Number(data.target_temperature) }
          : unit,
      ))
    } else {
      const { data, error } = await supabase
        .from('storage_units')
        .insert(payload)
        .select('id, unit_code, name, type, location, capacity, capacity_unit, target_temperature, notes, is_active')
        .single()

      if (error) {
        setErrorMessage(error.message)
        return
      }
      setStorageUnits((current) => [...current, {
        ...data,
        capacity: Number(data.capacity),
        target_temperature: data.target_temperature === null ? null : Number(data.target_temperature),
      }].sort((a, b) => a.unit_code.localeCompare(b.unit_code)))
    }

    setShowStorageForm(false)
    setEditingStorageUnit(null)
  }

  async function setStorageUnitActive(unit: StorageUnit, isActive: boolean) {
    const { data, error } = await supabase
      .from('storage_units')
      .update({ is_active: isActive })
      .eq('id', unit.id)
      .select('id, unit_code, name, type, location, capacity, capacity_unit, target_temperature, notes, is_active')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }
    setStorageUnits((current) => current.map((currentUnit) =>
      currentUnit.id === unit.id
        ? { ...data, capacity: Number(data.capacity), target_temperature: data.target_temperature === null ? null : Number(data.target_temperature) }
        : currentUnit,
    ))
  }

  async function saveTemperatureReading(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage('')
    if (selectedUnitId === null) {
      setErrorMessage('Select a storage unit.')
      return
    }

    const enteredTemperature = Number(readingTemperature)
    const temperature = temperatureUnit === 'Fahrenheit'
      ? (enteredTemperature - 32) * 5 / 9
      : enteredTemperature
    if (!Number.isFinite(enteredTemperature) || !Number.isFinite(temperature)) {
      setErrorMessage('Enter a valid temperature.')
      return
    }

    const { data, error } = await supabase
      .from('storage_temperature_readings')
      .insert({
        storage_unit_id: selectedUnitId,
        temperature,
        temperature_unit: 'Celsius',
        note: readingNote.trim(),
      })
      .select('id, storage_unit_id, temperature, temperature_unit, recorded_at, note')
      .single()

    if (error) {
      setErrorMessage(error.message)
      return
    }

    setTemperatureReadings((current) => [{
      ...data,
      temperature: Number(data.temperature),
    }, ...current])
    setReadingTemperature('')
    setReadingNote('')
  }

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
    if (
      confirmDestructiveActions &&
      !window.confirm(`Delete the ${entry.quantity.toFixed(2)} L ${entry.type.toLowerCase()} entry?`)
    ) {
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

  const containerEntries = entries.filter((entry) => entry.type !== 'Usage')
  const containerStatuses = containerEntries.map((entry) => ({
    entry,
    status: getContainerStatus(entry),
  })).filter(({ status }) => showCompletedContainers || status !== 'Completed')
  const countByStatus = (status: string) =>
    containerStatuses.filter((item) => item.status === status).length

  function formatTemperature(value: number) {
    if (temperatureUnit === 'Fahrenheit') {
      return `${(value * 9 / 5 + 32).toFixed(1)} °F`
    }
    return `${value.toFixed(1)} °C`
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    localStorage.setItem('coldstore.organizationName', organizationName.trim() || 'MHI353')
    localStorage.setItem('coldstore.temperatureUnit', temperatureUnit)
    localStorage.setItem('coldstore.reminderHours', String(reminderHours))
    localStorage.setItem('coldstore.compactMode', String(compactMode))
    localStorage.setItem('coldstore.confirmDestructiveActions', String(confirmDestructiveActions))
    localStorage.setItem('coldstore.showCompletedContainers', String(showCompletedContainers))
    setOrganizationName(organizationName.trim() || 'MHI353')
    setSuccessMessage('Settings saved')
  }

  return (
    <div className={`app-shell${compactMode ? ' compact-mode' : ''}`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">{organizationName.charAt(0).toUpperCase()}</span>
          <span className="brand-name">ColdStore</span>
        </div>
        <p className="nav-label">Workspace</p>
        <nav aria-label="Main navigation">
          <button
            className={`nav-item ${activePage === 'dashboard' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('dashboard')}
          >
            <span className="nav-glyph">▦</span>
            <span>Dashboard</span>
          </button>
          <button
            className={`nav-item ${activePage === 'milk-tracker' || activePage === 'history' || activePage === 'containers' || activePage === 'entry-form' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('milk-tracker')}
          >
            <span className="nav-glyph">▤</span>
            <span>Milk Tracker</span>
          </button>
          <button
            className={`nav-item ${activePage === 'products' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('products')}
          >
            <span className="nav-glyph">P</span>
            <span>Products</span>
          </button>
          <button
            className={`nav-item ${activePage === 'storage-units' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('storage-units')}
          >
            <span className="nav-glyph">S</span>
            <span>Storage Units</span>
          </button>
          <button
            className={`nav-item ${activePage === 'history' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('history')}
          >
            <span className="nav-glyph">◷</span>
            <span>History</span>
          </button>
          <button
            className={`nav-item ${activePage === 'settings' ? 'active' : ''}`}
            type="button"
            onClick={() => setActivePage('settings')}
          >
            <span className="nav-glyph">⚙</span>
            <span>Settings</span>
          </button>
        </nav>
        <div className="sidebar-account">
          <span className="avatar">MH</span>
          <span className="account-copy">
            <div className="account-name">{organizationName}</div>
            <div className="account-role">Operations</div>
          </span>
        </div>
      </aside>

      <main className="main" id="main-content">
        <div className="topbar">
          <div className="topbar-heading">
            <p className="eyebrow">ColdStore operations</p>
            <h1>
              {activePage === 'entry-form'
                ? editingEntry
                  ? 'Edit Milk Entry'
                  : 'Add Milk Entry'
                : activePage === 'products'
                  ? 'Products'
                : activePage === 'storage-units'
                  ? 'Storage Units'
                : activePage === 'milk-tracker'
                  ? 'Milk Tracker'
                : activePage === 'history'
                  ? 'Entry History'
                  : activePage === 'estimates'
                    ? 'Estimates & Snapshots'
                    : activePage === 'settings'
                      ? 'Settings'
                    : 'Dashboard'}
            </h1>
          </div>
          <div className="topbar-actions">
            <span className="date-chip">
              {new Intl.DateTimeFormat(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              }).format(new Date())}
            </span>
            <button
              className="icon-button"
              type="button"
              aria-label="Refresh data"
              onClick={() => window.location.reload()}
            >
              ↻
            </button>
            {activePage === 'dashboard' && (
              <button className="button" type="button" onClick={openAddEntry}>
                + Add container
              </button>
            )}
          </div>
        </div>

        {errorMessage && (
          <p className="status-message status-error" role="alert">
            {errorMessage}
          </p>
        )}

        {!supabaseConfigured && (
          <section className="card" style={{ marginBottom: 16, padding: 18 }}>
            <h2>Supabase configuration needed</h2>
            <p className="muted">
              Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>
              {' '}in the Vercel project settings, then redeploy.
            </p>
          </section>
        )}

        {activePage === 'products' ? (
          <>
            <section className="card section-card">
              <div className="section-head">
                <div>
                  <h2>Product catalogue</h2>
                    <div className="section-meta">
                      {products.filter((product) => product.is_active).length} active
                      {products.filter((product) => product.is_active).length === 1 ? ' product' : ' products'}
                    </div>
                </div>
                <button className="button" type="button" onClick={() => openProductForm()}>
                  + Add product
                </button>
              </div>

              {showProductForm && (
                <form className="form-card" onSubmit={saveProduct}>
                  <div className="form-grid">
                    <div>
                      <label htmlFor="product-name">Product name</label>
                      <input id="product-name" value={productName} onChange={(event) => setProductName(event.target.value)} required />
                    </div>
                    <div>
                      <label htmlFor="product-category">Category</label>
                      <select id="product-category" value={productCategory} onChange={(event) => setProductCategory(event.target.value)}>
                        {['Fresh Milk', 'Cream', 'Butter', 'Yogurt', 'Cheese', 'Frozen Vegetables'].map((category) =>
                          <option key={category}>{category}</option>,
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="product-description">Description (optional)</label>
                      <textarea id="product-description" value={productDescription} onChange={(event) => setProductDescription(event.target.value)} />
                    </div>
                  </div>
                  <div className="actions">
                    <button className="button" type="submit">Save product</button>
                    <button className="button secondary" type="button" onClick={() => setShowProductForm(false)}>Cancel</button>
                  </div>
                </form>
              )}

              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product ID</th>
                      <th>Name</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((product) => (
                      <tr key={product.id}>
                        <td><span className="container-id">{product.product_code}</span></td>
                        <td>{product.name}</td>
                        <td>{product.category}</td>
                        <td>{product.description || '—'}</td>
                        <td>
                          <span className={`status-badge ${product.is_active ? 'status-frozen' : 'status-completed'}`}>
                            {product.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button className="button small secondary" type="button" onClick={() => openProductForm(product)}>Edit</button>
                            <button
                              className={`button small ${product.is_active ? 'danger' : ''}`}
                              type="button"
                              onClick={() => void setProductActive(product, !product.is_active)}
                            >
                              {product.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : activePage === 'storage-units' ? (
          <>
            <section className="card section-card">
              <div className="section-head">
                <div>
                  <h2>Storage units</h2>
                    <div className="section-meta">
                      {storageUnits.filter((unit) => unit.is_active).length} active
                      {storageUnits.filter((unit) => unit.is_active).length === 1 ? ' unit' : ' units'}
                    </div>
                </div>
                <button className="button" type="button" onClick={() => openStorageForm()}>
                  + Add storage unit
                </button>
              </div>

              {showStorageForm && (
                <form className="form-card" onSubmit={saveStorageUnit}>
                  <div className="form-grid">
                    <div>
                      <label htmlFor="unit-name">Storage unit name</label>
                      <input id="unit-name" value={unitName} onChange={(event) => setUnitName(event.target.value)} required />
                    </div>
                    <div>
                      <label htmlFor="unit-type">Type</label>
                      <select id="unit-type" value={unitType} onChange={(event) => setUnitType(event.target.value as StorageUnit['type'])}>
                        {['Chest freezer', 'Upright freezer', 'Walk-in freezer', 'Refrigerator', 'Cold room'].map((type) =>
                          <option key={type}>{type}</option>,
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="unit-location">Location</label>
                      <input id="unit-location" value={unitLocation} onChange={(event) => setUnitLocation(event.target.value)} required />
                    </div>
                    <div>
                      <label htmlFor="unit-capacity">Capacity</label>
                      <input id="unit-capacity" type="number" min="0.01" step="0.01" value={unitCapacity} onChange={(event) => setUnitCapacity(event.target.value)} required />
                    </div>
                    <div>
                      <label htmlFor="unit-capacity-unit">Capacity unit</label>
                      <select id="unit-capacity-unit" value={unitCapacityUnit} onChange={(event) => setUnitCapacityUnit(event.target.value as StorageUnit['capacity_unit'])}>
                        <option>Litres</option>
                        <option>Kilograms</option>
                        <option>Cubic metres</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="unit-temperature">Target temperature (optional)</label>
                      <input id="unit-temperature" type="number" step="0.1" value={unitTemperature} onChange={(event) => setUnitTemperature(event.target.value)} />
                    </div>
                    <div>
                      <label htmlFor="unit-notes">Notes (optional)</label>
                      <textarea id="unit-notes" value={unitNotes} onChange={(event) => setUnitNotes(event.target.value)} />
                    </div>
                  </div>
                  <div className="actions">
                    <button className="button" type="submit">Save storage unit</button>
                    <button className="button secondary" type="button" onClick={() => setShowStorageForm(false)}>Cancel</button>
                  </div>
                </form>
              )}

              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Unit ID</th>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Location</th>
                      <th>Capacity</th>
                      <th>Target</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {storageUnits.map((unit) => (
                      <tr key={unit.id}>
                        <td><span className="container-id">{unit.unit_code}</span></td>
                        <td>{unit.name}</td>
                        <td>{unit.type}</td>
                        <td>{unit.location}</td>
                        <td>{unit.capacity} {unit.capacity_unit}</td>
                        <td>{unit.target_temperature === null ? 'Not set' : formatTemperature(unit.target_temperature)}</td>
                        <td>
                          <span className={`status-badge ${unit.is_active ? 'status-frozen' : 'status-completed'}`}>
                            {unit.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div className="row-actions">
                            <button className="button small secondary" type="button" onClick={() => openStorageForm(unit)}>Edit</button>
                            <button className="button small secondary" type="button" onClick={() => setSelectedUnitId(unit.id)}>Readings</button>
                            <button
                              className={`button small ${unit.is_active ? 'danger' : ''}`}
                              type="button"
                              onClick={() => void setStorageUnitActive(unit, !unit.is_active)}
                            >
                              {unit.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedUnitId !== null && (
                <div className="section-card" style={{ margin: 18 }}>
                  <div className="section-head">
                    <h2>Temperature readings</h2>
                    <button className="button secondary" type="button" onClick={() => setSelectedUnitId(null)}>Close</button>
                  </div>
                  <form className="form-card" onSubmit={saveTemperatureReading}>
                    <div className="form-grid">
                      <div>
                        <label htmlFor="reading-temperature">Temperature {temperatureUnit === 'Celsius' ? '°C' : '°F'}</label>
                        <input id="reading-temperature" type="number" step="0.1" value={readingTemperature} onChange={(event) => setReadingTemperature(event.target.value)} required />
                      </div>
                      <div>
                        <label htmlFor="reading-note">Note (optional)</label>
                        <input id="reading-note" value={readingNote} onChange={(event) => setReadingNote(event.target.value)} />
                      </div>
                    </div>
                    <div className="actions">
                      <button className="button" type="submit">Record reading</button>
                    </div>
                  </form>
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>Recorded</th><th>Temperature</th><th>Note</th></tr></thead>
                      <tbody>
                        {temperatureReadings
                          .filter((reading) => reading.storage_unit_id === selectedUnitId)
                          .map((reading) => (
                            <tr key={reading.id}>
                              <td>{formatDateTime(new Date(reading.recorded_at))}</td>
                              <td>{formatTemperature(reading.temperature)}</td>
                              <td>{reading.note || '—'}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </>
        ) : activePage === 'entry-form' ? (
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
        ) : activePage === 'settings' ? (
          <form className="settings-layout" onSubmit={saveSettings}>
            {successMessage && (
              <p className="status-success" role="status" aria-live="polite">
                {successMessage}
              </p>
            )}

            <section className="card settings-section">
              <div className="settings-section-head">
                <div>
                  <h2>Workspace</h2>
                  <p>Information used across the ColdStore interface.</p>
                </div>
              </div>
              <div className="settings-fields">
                <label>
                  Organisation name
                  <input
                    value={organizationName}
                    onChange={(event) => setOrganizationName(event.target.value)}
                    maxLength={60}
                  />
                </label>
                <label>
                  Temperature unit
                  <select
                    value={temperatureUnit}
                    onChange={(event) => setTemperatureUnit(event.target.value as 'Celsius' | 'Fahrenheit')}
                  >
                    <option>Celsius</option>
                    <option>Fahrenheit</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="card settings-section">
              <div className="settings-section-head">
                <div>
                  <h2>Operations</h2>
                  <p>Control how reminders and container records are displayed.</p>
                </div>
              </div>
              <div className="settings-fields">
                <label>
                  Reminder lead time
                  <select
                    value={reminderHours}
                    onChange={(event) => setReminderHours(Number(event.target.value))}
                  >
                    <option value={6}>6 hours before</option>
                    <option value={12}>12 hours before</option>
                    <option value={24}>24 hours before</option>
                    <option value={48}>48 hours before</option>
                  </select>
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Show completed containers</strong>
                    <small>Keep completed records visible in container lists.</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={showCompletedContainers}
                    onChange={(event) => setShowCompletedContainers(event.target.checked)}
                  />
                </label>
                <label className="toggle-row">
                  <span>
                    <strong>Compact layout</strong>
                    <small>Reduce spacing to fit more operational information.</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={compactMode}
                    onChange={(event) => setCompactMode(event.target.checked)}
                  />
                </label>
              </div>
            </section>

            <section className="card settings-section">
              <div className="settings-section-head">
                <div>
                  <h2>Safety</h2>
                  <p>Prevent accidental changes to important records.</p>
                </div>
              </div>
              <div className="settings-fields">
                <label className="toggle-row">
                  <span>
                    <strong>Confirm destructive actions</strong>
                    <small>Ask before deleting milk entries.</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={confirmDestructiveActions}
                    onChange={(event) => setConfirmDestructiveActions(event.target.checked)}
                  />
                </label>
              </div>
            </section>

            <div className="settings-actions">
              <button className="button" type="submit">Save settings</button>
            </div>
          </form>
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
              <article className="card summary-card">
                <div className="summary-card-head">
                  <span className="summary-card-title">Freezing</span>
                  <span className="summary-icon ice">❄</span>
                </div>
                <div className="metric">{countByStatus('Freezing')}</div>
                <div className="summary-card-foot">Containers in progress</div>
              </article>
              <article className="card summary-card">
                <div className="summary-card-head">
                  <span className="summary-card-title">Frozen</span>
                  <span className="summary-icon">●</span>
                </div>
                <div className="metric">{countByStatus('Frozen')}</div>
                <div className="summary-card-foot">Ready for storage</div>
              </article>
              <article className="card summary-card">
                <div className="summary-card-head">
                  <span className="summary-card-title">Defrosting</span>
                  <span className="summary-icon amber">◷</span>
                </div>
                <div className="metric">{countByStatus('Defrosting')}</div>
                <div className="summary-card-foot">Currently thawing</div>
              </article>
              <article className="card summary-card">
                <div className="summary-card-head">
                  <span className="summary-card-title">Needs checking</span>
                  <span className="summary-icon orange">!</span>
                </div>
                <div className="metric">{countByStatus('Needs checking')}</div>
                <div className="summary-card-foot">Requires attention</div>
              </article>
            </section>

            <section className="card section-card" id="active-containers">
              <div className="section-head">
                <div>
                  <h2>Active containers</h2>
                  <div className="section-meta">{containerEntries.length} containers recorded</div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Container ID</th>
                      <th scope="col">Capacity</th>
                      <th scope="col">Recorded</th>
                      <th scope="col">Status</th>
                      <th scope="col">Elapsed time</th>
                      <th scope="col">Estimated completion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {containerStatuses.map(({ entry, status }) => {
                      const freeze = getFreezeSchedule(entry)
                      const thaw = getThawSchedule(entry)
                      const completion = status === 'Defrosting' && thaw
                        ? thaw.latest
                        : freeze.latest
                      return (
                        <tr key={entry.id ?? `${entry.entryCode}-${entry.date}-${entry.time}`}>
                          <td><span className="container-id">{entry.entryCode || 'Unassigned'}</span></td>
                          <td>{entry.quantity.toFixed(1)} L</td>
                          <td><span className="table-time">{entry.date} · {entry.time}</span></td>
                          <td>
                            <span className={`status-badge ${getStatusClass(status)}`}>
                              {status}
                            </span>
                          </td>
                          <td><span className="table-time">{getElapsedTime(entry)}</span></td>
                          <td><span className="table-time">{formatDateTime(completion)}</span></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card section-card">
              <div className="section-head">
                <div>
                  <h2>Reminders</h2>
                  <div className="section-meta">Containers needing attention</div>
                </div>
              </div>
              <div className="reminder-list">
                {containerStatuses
                  .filter(({ entry, status }) => {
                    if (status === 'Needs checking' || status === 'Defrosting') return true
                    const freeze = getFreezeSchedule(entry)
                    const hoursUntilCheck = (freeze.latest.getTime() - now.getTime()) / (1000 * 60 * 60)
                    return !entry.removalTime && hoursUntilCheck >= 0 && hoursUntilCheck <= reminderHours
                  })
                  .slice(0, 4)
                  .map(({ entry, status }) => (
                    <div className="reminder-row" key={entry.id ?? entry.entryCode}>
                      <div>
                        <div className="reminder-title">{entry.entryCode || 'Container'}</div>
                        <div className="reminder-copy">
                          {status === 'Defrosting'
                            ? 'Defrosting window is currently active.'
                            : status === 'Needs checking'
                              ? 'Check freezing completion and confirm storage status.'
                              : 'Freezing completion is approaching.'}
                        </div>
                      </div>
                      <span className={`status-badge ${getStatusClass(status)}`}>{status}</span>
                    </div>
                  ))}
                {containerStatuses.filter(({ entry, status }) => {
                  if (status === 'Needs checking' || status === 'Defrosting') return true
                  const freeze = getFreezeSchedule(entry)
                  const hoursUntilCheck = (freeze.latest.getTime() - now.getTime()) / (1000 * 60 * 60)
                  return !entry.removalTime && hoursUntilCheck >= 0 && hoursUntilCheck <= reminderHours
                }).length === 0 && (
                  <div className="reminder-row">
                    <div>
                      <div className="reminder-title">No active reminders</div>
                      <div className="reminder-copy">All containers are within their estimated process windows.</div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  )
}

export default App