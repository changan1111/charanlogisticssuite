import { useState, useEffect, useMemo } from 'react'
import JSZip from 'jszip'
import { fmt, cap, shortAddr, buildInvoice, invDateToTime, getQty, getPrice } from '../utils/helpers'
import { makeInvoicePDF } from '../utils/pdfGen'
import { sb } from '../supabase'

const PAGE_SIZES = [10, 25, 50, 100]

function getInvoiceYear(inv) {
  const date = inv.billingDate || inv.billing_date || inv.date || ''
  const parts = String(date).split(/[-\/]/)
  const year = parts[0]?.length === 4 ? Number(parts[0]) : parts[2]?.length === 4 ? Number(parts[2]) : NaN
  return Number.isInteger(year) && year > 0 ? year : null
}

function mkBadge(s) {
  const cls = { paid: 'b-paid', pending: 'b-pending', overdue: 'b-overdue' }[s] || 'b-pending'
  return <span className={`badge ${cls}`}><span className="bdot" />{cap(s)}</span>
}

export default function InvoicesPanel({ invoices, lineItemCache, loading, cfg, onFetchLineItems, onViewInv, onChartOpen, onReload, onDuplicateOpen }) {
  const [search,  setSearch]  = useState('')
  const [filter,  setFilter]  = useState('all')
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear())
  const [page,    setPage]    = useState(1)
  const [pgSize,  setPgSize]  = useState(25)

  // Date-range / amount-range filters
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo,   setDateTo]   = useState('')
  const [amtMin,   setAmtMin]   = useState('')
  const [amtMax,   setAmtMax]   = useState('')

  const hasAdvFilters = dateFrom || dateTo || amtMin !== '' || amtMax !== ''
  const clearAdvFilters = () => { setDateFrom(''); setDateTo(''); setAmtMin(''); setAmtMax('') }

  // Bulk "Download All (ZIP)" backup
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false)
  const [bulkProgress,    setBulkProgress]    = useState(null) // { done, total, failed }

  const all = useMemo(() => invoices.map(r => buildInvoice(r, lineItemCache)), [invoices, lineItemCache])
  const currentYear = new Date().getFullYear()
  const years = useMemo(() => {
    const availableYears = new Set(all.map(getInvoiceYear).filter(Boolean))
    availableYears.add(currentYear)
    availableYears.add(currentYear + 1)
    return [...availableYears].sort((a, b) => b - a)
  }, [all, currentYear])
  const yearInvoices = selectedYear === 'all'
    ? all
    : all.filter(inv => getInvoiceYear(inv) === selectedYear)

  const shown = useMemo(() => {
    const q = search.toLowerCase()
    const fromT = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null
    const toT   = dateTo   ? new Date(`${dateTo}T23:59:59`).getTime()   : null
    const minA  = amtMin !== '' ? parseFloat(amtMin) : null
    const maxA  = amtMax !== '' ? parseFloat(amtMax) : null
    return yearInvoices.filter(inv => {
      if (filter !== 'all' && inv.status !== filter) return false
      if (q && !(
        (inv.number ?? '').toLowerCase().includes(q) ||
        (inv.name   ?? '').toLowerCase().includes(q) ||
        (inv.addr   ?? '').toLowerCase().includes(q)
      )) return false
      if (fromT !== null || toT !== null) {
        const t = invDateToTime(inv.billingDate)
        if (isNaN(t)) return false
        if (fromT !== null && t < fromT) return false
        if (toT   !== null && t > toT)   return false
      }
      if (minA !== null && !(inv.total >= minA)) return false
      if (maxA !== null && !(inv.total <= maxA)) return false
      return true
    }).sort((a, b) => {
      // Sort by invoice number descending e.g. 2026/00162 > 2026/00001
      const numA = parseInt((a.number ?? '').split('/').pop() || '0')
      const numB = parseInt((b.number ?? '').split('/').pop() || '0')
      return numB - numA
    })
  }, [yearInvoices, search, filter, dateFrom, dateTo, amtMin, amtMax])

  // Stats
  const paid    = yearInvoices.filter(i => i.status === 'paid')
  const pending = yearInvoices.filter(i => i.status === 'pending')
  const totalVal = yearInvoices.reduce((s, i) => s + (i.total || 0), 0)
  const paidVal  = paid.reduce((s, i) => s + (i.total || 0), 0)
  const pendVal  = pending.reduce((s, i) => s + (i.total || 0), 0)

  const totalPages = Math.max(1, Math.ceil(shown.length / pgSize))
  const curPage    = Math.min(page, totalPages)
  const start      = (curPage - 1) * pgSize
  const pageItems  = shown.slice(start, start + pgSize)

  useEffect(() => setPage(1), [search, filter, selectedYear, pgSize, dateFrom, dateTo, amtMin, amtMax])

  // Preload line items for whatever invoices are on the current page. Keyed
  // on the actual invoice numbers shown (not just their count) — a filter
  // change (date range, amount range, status, search) can land on a
  // completely different set of invoices while the page happens to still
  // have the same number of rows, and a count-only dependency would then
  // silently skip re-fetching for the new set.
  const pageKey = pageItems.map(i => i.number).join(',')
  useEffect(() => {
    const nums = pageItems.map(i => i.number).filter(Boolean)
    if (nums.length) onFetchLineItems(nums)
  }, [pageKey])

  const handleView = async (inv) => {
    await onFetchLineItems([inv.number])
    // rebuild with fresh cache after fetch — parent will re-render
    onViewInv(buildInvoice(invoices.find(r => (r.number ?? r.invoice_number ?? r.id) == inv.number) || inv, lineItemCache))
  }

  const handlePDF = async (inv) => {
    await onFetchLineItems([inv.number])
    const full = buildInvoice(invoices.find(r => (r.number ?? r.invoice_number ?? r.id) == inv.number) || inv, lineItemCache)
    const blob = await makeInvoicePDF(full, cfg)
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    const runNum = (full.number || '').split('/').pop() || '0000'
    const cname  = (full.name || 'Client').replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_').trim()
    const bd     = (full.billingDate || '').replace(/[\/\-]/g, '-').trim()
    a.download   = `${runNum}_${cname}_Invoice_${bd}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Downloads the invoices on the CURRENT page only (i.e. however many the
  // "Per page" selector is set to — 25/50/100) as a single ZIP backup.
  const handleBulkDownload = async () => {
    const targets = pageItems
    if (!targets.length) return
    setBulkConfirmOpen(false)
    setBulkProgress({ done: 0, total: targets.length, failed: 0 })

    // Fetch whatever line items aren't cached yet, in chunks (keeps the
    // Supabase .in() query from getting too long for large backups) — and
    // page each chunk with .range() since the server caps rows per request
    // (commonly 1000 by default) regardless of a higher .limit() we ask for.
    const missing = [...new Set(targets.map(i => i.number).filter(n => n && !lineItemCache[n]))]
    const fetchedItems = {}
    const CHUNK = 150
    for (let i = 0; i < missing.length; i += CHUNK) {
      const chunk = missing.slice(i, i + CHUNK)
      try {
        let from = 0
        while (true) {
          const { data, error } = await sb
            .from('line_items')
            .select('*')
            .in('invoice_number', chunk)
            .range(from, from + 999)
          if (error) throw error
          ;(data || []).forEach(li => {
            if (!fetchedItems[li.invoice_number]) fetchedItems[li.invoice_number] = []
            fetchedItems[li.invoice_number].push(li)
          })
          if ((data || []).length < 1000) break
          from += 1000
        }
      } catch (e) {
        console.error('Bulk download: line items fetch error', e)
      }
    }

    const zip = new JSZip()
    let failed = 0
    for (let idx = 0; idx < targets.length; idx++) {
      const inv = targets[idx]
      try {
        const items = (lineItemCache[inv.number]?.length ? lineItemCache[inv.number] : fetchedItems[inv.number]) || inv.items || []
        const raw   = invoices.find(r => (r.number ?? r.invoice_number ?? r.id) == inv.number) || inv
        const full  = buildInvoice({ ...raw, items }, {})
        const blob  = await makeInvoicePDF(full, cfg)
        const runNum = (full.number || '').split('/').pop() || String(idx + 1).padStart(4, '0')
        const cname  = (full.name || 'Client').replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_').trim()
        const bd     = (full.billingDate || '').replace(/[\/\-]/g, '-').trim()
        zip.file(`${runNum}_${cname}_Invoice_${bd}.pdf`, blob)
      } catch (e) {
        console.error('Bulk download: PDF generation failed for', inv.number, e)
        failed++
      }
      setBulkProgress({ done: idx + 1, total: targets.length, failed })
    }

    try {
      const zipBlob = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(zipBlob)
      const a = document.createElement('a')
      a.href = url
      const stamp = new Date().toISOString().slice(0, 10)
      a.download = `Invoices_Backup_${stamp}.zip`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('Bulk download: zip generation failed', e)
      window.alert('Something went wrong creating the ZIP file. Please try again.')
    }

    setBulkProgress(null)
  }

  function PageRange() {
    const pages = []
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else if (curPage <= 4) {
      for (let i = 1; i <= 5; i++) pages.push(i)
      pages.push('...')
      pages.push(totalPages)
    } else if (curPage >= totalPages - 3) {
      pages.push(1); pages.push('...')
      for (let i = totalPages - 4; i <= totalPages; i++) pages.push(i)
    } else {
      pages.push(1); pages.push('...')
      for (let i = curPage - 1; i <= curPage + 1; i++) pages.push(i)
      pages.push('...'); pages.push(totalPages)
    }
    return pages.map((p, i) =>
      p === '...'
        ? <span key={i} style={{ padding: '0 .2rem', color: 'var(--muted)', fontSize: '.78rem' }}>…</span>
        : <button key={i} className={`page-btn${p === curPage ? ' active' : ''}`} onClick={() => setPage(p)}>{p}</button>
    )
  }

  return (
    <div className="page">
      {/* Stats */}
      <div className="stats">
        <div className="stat" style={{ animationDelay: '.05s' }}>
          <div className="stat-lbl">Total Invoices</div>
          <div className="stat-val">{yearInvoices.length}</div>
        </div>
        <div className="stat" style={{ animationDelay: '.1s' }}>
          <div className="stat-lbl">Total Value</div>
          <div className="stat-val">S$ {fmt(totalVal)}</div>
        </div>
        <div className="stat" style={{ animationDelay: '.15s' }}>
          <div className="stat-lbl">Paid</div>
          <div className="stat-val c-paid">{paid.length}</div>
          <div className="stat-sub">S$ {fmt(paidVal)}</div>
        </div>
        <div className="stat" style={{ animationDelay: '.2s' }}>
          <div className="stat-lbl">Pending</div>
          <div className="stat-val c-pend">{pending.length}</div>
          <div className="stat-sub">S$ {fmt(pendVal)}</div>
        </div>
        <div className="stat stat-perf" style={{ animationDelay: '.3s' }} onClick={onChartOpen}>
          <div className="stat-perf-ico">📊</div>
          <div className="stat-perf-lbl">Monthly Performance</div>
          <div className="stat-perf-sub">Click to view chart</div>
        </div>
      </div>

      {/* Table head */}
      <div className="dhead">
        <div className="dhead-title">{selectedYear === 'all' ? 'All Invoices' : `Invoices — ${selectedYear}`}</div>
        <div className="dhead-right">
          <div className="search">
            <span className="search-ico">🔍</span>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search invoice, client…"
            />
          </div>
          <div className="pills">
            {['all','paid','pending','overdue'].map(f => (
              <button key={f} className={`pill${filter === f ? ' a-' + f : ''}`} onClick={() => setFilter(f)}>
                {cap(f)}
              </button>
            ))}
          </div>
          <button className="btn btn-outline btn-sm" onClick={onDuplicateOpen}>⧉ Duplicate Invoice</button>
          <button className="btn btn-outline btn-sm" onClick={() => setBulkConfirmOpen(true)} disabled={!pageItems.length}>⬇ Download All (ZIP)</button>
        </div>
      </div>

      <div className="filters-row" aria-label="Filter invoices by year">
        <span className="ffield">
          <label>Year</label>
          <span className="pills">
            <button
              className={`pill${selectedYear === 'all' ? ' a-all' : ''}`}
              aria-pressed={selectedYear === 'all'}
              onClick={() => setSelectedYear('all')}
            >All Years</button>
            {years.map(year => (
              <button
                key={year}
                className={`pill${selectedYear === year ? ' a-all' : ''}`}
                aria-pressed={selectedYear === year}
                onClick={() => setSelectedYear(year)}
              >{year}</button>
            ))}
          </span>
        </span>
      </div>

      {/* Date-range / amount-range filters */}
      <div className="filters-row">
        <div className="ffield">
          <label>Date From</label>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
        </div>
        <div className="ffield">
          <label>Date To</label>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
        </div>
        <div className="ffield">
          <label>Amount Min (S$)</label>
          <input type="number" min="0" step="0.01" placeholder="0.00" value={amtMin} onChange={e => setAmtMin(e.target.value)} />
        </div>
        <div className="ffield">
          <label>Amount Max (S$)</label>
          <input type="number" min="0" step="0.01" placeholder="Any" value={amtMax} onChange={e => setAmtMax(e.target.value)} />
        </div>
        {hasAdvFilters && (
          <button className="btn btn-outline btn-sm btn-clear-filters" onClick={clearAdvFilters}>✕ Clear Filters</button>
        )}
      </div>

      <div className="tcard">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Client</th>
              <th>Date</th>
              <th className="r">Amount</th>
              <th>Status</th>
              <th className="c">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6}><div className="state"><div className="spin" /><div className="state-title">Loading…</div><div className="state-msg">Fetching your invoices</div></div></td></tr>
            ) : !pageItems.length ? (
              <tr><td colSpan={6}><div className="state"><div className="state-ico">🔍</div><div className="state-title">No Invoices Found</div><div className="state-msg">No invoices match the current filter or search term.</div></div></td></tr>
            ) : pageItems.map((inv, i) => (
              <tr key={inv.id ?? inv.number ?? i} style={{ animationDelay: `${i * 0.04}s` }} onClick={() => handleView(inv)}>
                <td><span className="inum">#{inv.number}</span></td>
                <td>
                  <span className="cname">{inv.name || '—'}</span>
                  <span className="caddr">{shortAddr(inv.addr)}</span>
                </td>
                <td style={{ color: 'var(--muted)', fontSize: '.81rem' }}>{inv.billingDate}</td>
                <td style={{ textAlign: 'right' }}><span className="amtcell">S$ {fmt(
                  (() => {
                    const its = lineItemCache[inv.number] || inv.items || []
                    const it = its.reduce((s, li) => s + getQty(li) * getPrice(li), 0)
                    return it > 0 ? it : (parseFloat(inv.total) || 0)
                  })()
                )}</span></td>
                <td>{mkBadge(inv.status)}</td>
                <td onClick={e => e.stopPropagation()}>
                  <div className="acts">
                    <button className="btn btn-sm btn-white" onClick={() => handleView(inv)}>View</button>
                    <button className="btn btn-sm btn-primary" onClick={() => handlePDF(inv)}>PDF</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {shown.length > 0 && (
          <div className="pagination-bar" id="paginationBar">
            <span className="pagination-info">
              Showing {start + 1}–{Math.min(start + pgSize, shown.length)} of {shown.length} invoices
            </span>
            <div className="pagination-controls">
              <button className="page-btn" onClick={() => setPage(p => p - 1)} disabled={curPage === 1}>‹</button>
              <PageRange />
              <button className="page-btn" onClick={() => setPage(p => p + 1)} disabled={curPage === totalPages}>›</button>
            </div>
            <div className="page-size-wrap">
              Per page:
              <select className="page-size-select" value={pgSize} onChange={e => setPgSize(Number(e.target.value))}>
                {PAGE_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Bulk ZIP download — confirmation */}
      {bulkConfirmOpen && (
        <div className="overlay open" onClick={e => { if (e.target === e.currentTarget) setBulkConfirmOpen(false) }}>
          <div className="modal" style={{ maxWidth: 460 }}>
            <div className="modal-bar">
              <span className="modal-bar-lbl">⬇ Download All as ZIP</span>
              <button className="xbtn" onClick={() => setBulkConfirmOpen(false)}>✕</button>
            </div>
            <div style={{ padding: '1.25rem 1.5rem' }}>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--ink)', margin: 0 }}>
                This will generate and download <strong>{pageItems.length}</strong> invoice PDF{pageItems.length === 1 ? '' : 's'} —
                page <strong>{curPage}</strong> of <strong>{totalPages}</strong> at <strong>{pgSize}</strong> per page.
              </p>
              <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 10, lineHeight: 1.5 }}>
                Only the invoices currently shown on this page are included. To back up more, switch "Per page" to 50 or 100, or move to another page and download again.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
                <button className="btn btn-white btn-sm" onClick={() => setBulkConfirmOpen(false)}>Cancel</button>
                <button className="btn btn-primary btn-sm" onClick={handleBulkDownload}>⬇ Download {pageItems.length} as ZIP</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk ZIP download — progress */}
      {bulkProgress && (
        <div className="overlay open">
          <div className="modal" style={{ maxWidth: 420 }}>
            <div className="modal-bar">
              <span className="modal-bar-lbl">⬇ Building ZIP…</span>
            </div>
            <div style={{ padding: '1.5rem' }}>
              <div style={{ fontSize: 14, marginBottom: 12, color: 'var(--ink)' }}>
                Generating PDF {Math.min(bulkProgress.done + 1, bulkProgress.total)} of {bulkProgress.total}
                {bulkProgress.failed ? ` · ${bulkProgress.failed} failed` : ''}…
              </div>
              <div style={{ height: 8, background: '#eef1f6', borderRadius: 6, overflow: 'hidden' }}>
                <div style={{
                  height: '100%',
                  width: `${Math.round((bulkProgress.done / bulkProgress.total) * 100)}%`,
                  background: 'var(--sky, #3b82c4)', transition: 'width .2s',
                }} />
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>Please keep this tab open until the download starts.</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
