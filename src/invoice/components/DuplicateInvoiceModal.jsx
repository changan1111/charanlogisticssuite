import { useState, useMemo } from 'react'
import { fmt, cap, shortAddr, buildInvoice } from '../utils/helpers'

function mkBadge(s) {
  const cls = { paid: 'b-paid', pending: 'b-pending', overdue: 'b-overdue' }[s] || 'b-pending'
  return <span className={`badge ${cls}`}><span className="bdot" />{cap(s)}</span>
}

// Step 1 of "Duplicate Invoice": ask the user which invoice to copy.
// Selecting one hands the full invoice (incl. whatever line items are
// already cached) back to the parent via onPick — the parent is
// responsible for filling in any line items that aren't cached yet.
export default function DuplicateInvoiceModal({ invoices, lineItemCache, onClose, onPick }) {
  const [search, setSearch] = useState('')
  const [picking, setPicking] = useState(null)

  const list = useMemo(() => {
    const q = search.toLowerCase()
    return invoices
      .map(r => buildInvoice(r, lineItemCache))
      .filter(inv => !q || (
        (inv.number ?? '').toLowerCase().includes(q) ||
        (inv.name   ?? '').toLowerCase().includes(q)
      ))
      .sort((a, b) => {
        const numA = parseInt((a.number ?? '').split('/').pop() || '0')
        const numB = parseInt((b.number ?? '').split('/').pop() || '0')
        return numB - numA
      })
      .slice(0, 300)
  }, [invoices, lineItemCache, search])

  const handlePick = async (inv) => {
    if (picking) return
    setPicking(inv.number)
    try {
      await onPick(inv)
    } finally {
      setPicking(null)
    }
  }

  return (
    <div className="overlay open" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-bar">
          <span className="modal-bar-lbl">⧉ Duplicate Invoice — Select Source Invoice</span>
          <button className="xbtn" onClick={onClose}>✕</button>
        </div>

        <div style={{ padding: '1.25rem 1.5rem' }}>
          <div className="pr-info-note">
            💡 Pick an invoice below. Its client, address, ATTN and line items will be copied into a new
            invoice — you'll only need to set a new Invoice Number, Billing Date and Status before saving.
          </div>

          <div className="search" style={{ width: '100%', margin: '2px 0 14px' }}>
            <span className="search-ico">🔍</span>
            <input
              style={{ width: '100%', boxSizing: 'border-box' }}
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search invoice number or client…"
              autoFocus
            />
          </div>

          <div style={{ maxHeight: '52vh', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
            {!list.length ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                No invoices match your search.
              </div>
            ) : list.map(inv => (
              <div
                key={inv.id ?? inv.number}
                onClick={() => handlePick(inv)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  padding: '.65rem 1rem', borderBottom: '1px solid var(--border)', cursor: 'pointer',
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#f7f9fc'}
                onMouseLeave={e => e.currentTarget.style.background = 'white'}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '.86rem', color: 'var(--ink)' }}>
                    #{inv.number} · {inv.name || '—'}
                  </div>
                  <div style={{ fontSize: '.76rem', color: 'var(--muted)' }}>
                    {shortAddr(inv.addr)}{inv.billingDate ? ` · ${inv.billingDate}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  <span style={{ fontWeight: 600, fontSize: '.84rem' }}>S$ {fmt(inv.total)}</span>
                  {mkBadge(inv.status)}
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={picking === inv.number}
                    onClick={e => { e.stopPropagation(); handlePick(inv) }}
                  >
                    {picking === inv.number ? '…' : 'Use'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
