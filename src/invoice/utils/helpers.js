export const fmt = (n) =>
  Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')

// Local date, not UTC: early on 1 January, UTC is still in the previous year
export const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const shortAddr = (a) => {
  if (!a) return ''
  const p = a.split(',')
  return p.length > 2 ? p[0].trim() + ', ' + p[p.length - 1].trim() : a
}

export const prMf = (v) =>
  'S$ ' + (parseFloat(v) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export const prFmtMonth = (raw) => {
  if (!raw) return '—'
  const parts = String(raw).trim().slice(0, 7).split('-')
  if (parts.length < 2) return '—'
  const yyyy = parseInt(parts[0]), mm = parseInt(parts[1])
  if (isNaN(yyyy) || isNaN(mm)) return '—'
  const d = new Date(Date.UTC(yyyy, mm - 1, 1))
  if (isNaN(d)) return '—'
  return d.toLocaleString('default', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export const getLineItemDate = (li) =>
  li.date || li.delivery_date || li.item_date || li.li_date || ''

export const getQty   = (li) => parseFloat(li.qty   || li.quantity || li.units || 1) || 1
export const getPrice = (li) => parseFloat(li.unit_price || li.price || li.rate || li.amount || 0)
export const getDesc  = (li) => li.description || li.desc || li.item || ''

export const sortLineItems = (items) => {
  if (!items || !items.length) return []
  return [...items].sort((a, b) => {
    const parseDate = (li) => {
      const raw = getLineItemDate(li)
      if (!raw) return 0
      const [dd, mm, yyyy] = raw.split(/[-\/]/)
      if (!dd || !mm || !yyyy) return 0
      return new Date(`${yyyy}-${mm}-${dd}`).getTime()
    }
    const diff = parseDate(a) - parseDate(b)
    if (diff !== 0) return diff
    return (a.id ?? 0) - (b.id ?? 0)
  })
}

// Converts a stored date ("DD-MM-YYYY", "DD/MM/YYYY", or already "YYYY-MM-DD")
// into the "YYYY-MM-DD" value that <input type="date"> requires.
export const toDateInputValue = (raw) => {
  if (!raw) return ''
  const parts = String(raw).trim().split(/[-\/]/)
  if (parts.length !== 3) return ''
  if (parts[0].length === 4) return `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`
  const [d, m, y] = parts
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

// Parses a stored invoice/line-item date (DD-MM-YYYY, DD/MM/YYYY, or YYYY-MM-DD)
// into a comparable timestamp. Returns NaN if it can't be parsed.
export const invDateToTime = (raw) => {
  if (!raw) return NaN
  const parts = String(raw).trim().split(/[-\/]/)
  if (parts.length !== 3) return NaN
  let y, m, d
  if (parts[0].length === 4) { [y, m, d] = parts } else { [d, m, y] = parts }
  const t = new Date(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00`).getTime()
  return isNaN(t) ? NaN : t
}

// Normalizes a raw `clients` row (+ optional cached line items) into the
// shape used across the invoicing UI. Shared by InvoicesPanel and
// DuplicateInvoiceModal so "duplicate" always sees exactly what the table shows.
export const buildInvoice = (raw, lineItemCache) => {
  const invKey = raw.number ?? raw.invoice_number ?? raw.id
  const items = (lineItemCache && lineItemCache[invKey]) || raw.items || []
  const itemsTotal = items.reduce((s, li) => s + getQty(li) * getPrice(li), 0)
  const rawTotal = parseFloat(raw.total_amount ?? raw.total ?? raw.amount ?? 0)
  // Use items total only if items exist AND total > 0, else fall back to raw total
  const total = (items.length > 0 && itemsTotal > 0) ? itemsTotal : rawTotal
  return {
    ...raw,
    number:      raw.number ?? raw.invoice_number ?? raw.id,
    name:        raw.client_name ?? raw.name ?? '',
    addr:        raw.client_address ?? raw.address ?? raw.addr ?? '',
    attn:        raw.attn ?? raw.attention ?? '',
    status:      raw.status ?? 'pending',
    billingDate: raw.billing_date ?? raw.date ?? '',
    due:         raw.due_date ?? raw.due ?? '',
    total,
    items,
  }
}

export const loadImg = (src) =>
  new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width; c.height = img.height
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const ext = src.toLowerCase().endsWith('.png') ? 'PNG' : 'JPEG'
      resolve({ d: c.toDataURL('image/' + ext.toLowerCase()), ext })
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
