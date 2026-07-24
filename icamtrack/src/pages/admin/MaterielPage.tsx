import { Fragment, useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, ChevronRight, ChevronDown } from 'lucide-react'
import { useEquipment, useCreateEquipment, useUpdateEquipment, useDeleteEquipment } from '../../hooks/useEquipment'
import { useCategories } from '../../hooks/useCategories'
import { EquipmentForm } from '../../components/EquipmentForm'
import { equipmentImageUrl, hideOnError } from '../../lib/equipmentImages'
import type { Equipment, EquipmentStatus } from '../../lib/types'

const statusLabel: Record<EquipmentStatus, { label: string; color: string }> = {
  available: { label: 'Disponible', color: 'border border-success text-success' },
  reserved: { label: 'Réservé', color: 'border border-cyan text-cyan' },
  borrowed: { label: 'Emprunté', color: 'border border-yellow-text text-yellow-text' },
  unavailable: { label: 'Indisponible', color: 'border border-pink text-pink' },
}

export function MaterielPage() {
  const [filterCat, setFilterCat] = useState('')
  const [filterStatus, setFilterStatus] = useState<EquipmentStatus | ''>('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Equipment | null>(null)

  const { data: equipment, isLoading } = useEquipment({
    categoryId: filterCat || undefined,
    status: filterStatus || undefined,
  })
  const { data: categories } = useCategories()
  const create = useCreateEquipment()
  const update = useUpdateEquipment()
  const del = useDeleteEquipment()

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  function toggle(name: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      next.has(name) ? next.delete(name) : next.add(name)
      return next
    })
  }

  // Regroupe les unités sous un même nom de produit.
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; category_name: string; units: Equipment[] }>()
    for (const eq of equipment ?? []) {
      const g = map.get(eq.name) ?? { name: eq.name, category_name: eq.category?.name ?? '—', units: [] }
      g.units.push(eq)
      map.set(eq.name, g)
    }
    return [...map.values()]
  }, [equipment])

  function openCreate() { setEditing(null); setShowForm(true) }
  function openEdit(eq: Equipment) { setEditing(eq); setShowForm(true) }

  async function handleSubmit(values: { name: string; category_id: string; status: EquipmentStatus; serial_number?: string; notes?: string }) {
    const payload: Omit<Equipment, 'id' | 'created_at' | 'category'> = {
      name: values.name,
      category_id: values.category_id,
      status: values.status,
      quality: editing?.quality ?? 'good',
      serial_number: values.serial_number ?? null,
      notes: values.notes ?? null,
    }
    if (editing) await update.mutateAsync({ id: editing.id, ...payload })
    else await create.mutateAsync(payload)
    setShowForm(false)
    setEditing(null)
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold uppercase tracking-[-0.5px] text-fg">Matériel</h1>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 text-[10px] font-bold uppercase tracking-[2px] bg-fg text-yellow hover:bg-yellow hover:text-black border-2 border-fg cursor-pointer transition-colors"
        >
          <Plus size={14} /> Nouveau matériel
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <select value={filterCat} onChange={e => setFilterCat(e.target.value)}
          className="w-full sm:w-auto bg-surface border-2 border-border px-3 py-2 text-sm text-fg focus:outline-none focus:border-fg transition-colors">
          <option value="">Toutes les catégories</option>
          {categories?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as EquipmentStatus | '')}
          className="w-full sm:w-auto bg-surface border-2 border-border px-3 py-2 text-sm text-fg focus:outline-none focus:border-fg transition-colors">
          <option value="">Tous les statuts</option>
          <option value="available">Disponible</option>
          <option value="reserved">Réservé</option>
          <option value="borrowed">Emprunté</option>
          <option value="unavailable">Indisponible</option>
        </select>
      </div>

      {showForm && (
        <div className="bg-surface border-2 border-border p-4 mb-4">
          <h2 className="text-[10px] font-bold uppercase tracking-[3px] text-muted mb-3">{editing ? 'Modifier' : 'Nouveau matériel'}</h2>
          <EquipmentForm
            defaultValues={editing ?? undefined}
            onSubmit={handleSubmit}
            onCancel={() => { setShowForm(false); setEditing(null) }}
          />
        </div>
      )}

      {isLoading ? <p className="text-muted text-[11px] font-bold uppercase">Chargement...</p> : (
        <div className="bg-bg border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border">
              <tr>
                <th className="text-left px-4 py-3 text-[9px] font-bold uppercase tracking-[2px] text-muted">Nom</th>
                <th className="hidden sm:table-cell text-left px-4 py-3 text-[9px] font-bold uppercase tracking-[2px] text-muted">Catégorie</th>
                <th className="hidden sm:table-cell text-left px-4 py-3 text-[9px] font-bold uppercase tracking-[2px] text-muted">N° série</th>
                <th className="text-left px-4 py-3 text-[9px] font-bold uppercase tracking-[2px] text-muted">Statut</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {groups.map(g => {
                const isOpen = expanded.has(g.name)
                const available = g.units.filter(u => u.status === 'available').length
                return (
                  <Fragment key={g.name}>
                    {/* Ligne produit — cliquable pour déplier */}
                    <tr
                      className="border-b border-border hover:bg-surface transition-colors cursor-pointer"
                      onClick={() => toggle(g.name)}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {isOpen
                            ? <ChevronDown size={14} className="text-muted shrink-0" />
                            : <ChevronRight size={14} className="text-muted shrink-0" />}
                          <img
                            src={equipmentImageUrl(g.name)}
                            alt=""
                            onError={hideOnError}
                            loading="lazy"
                            className="w-9 h-9 object-cover border border-border shrink-0"
                          />
                          <div>
                            <div className="font-bold uppercase text-xs tracking-wide text-fg">{g.name}</div>
                            <div className="text-muted text-[10px] font-mono mt-0.5 sm:hidden">
                              {g.category_name} · {g.units.length} unité{g.units.length > 1 ? 's' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3 text-muted text-xs">{g.category_name}</td>
                      <td className="hidden sm:table-cell px-4 py-3 text-muted font-mono text-xs">
                        {g.units.length} unité{g.units.length > 1 ? 's' : ''}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-[1px] ${available > 0 ? 'border border-success text-success' : 'border border-pink text-pink'}`}>
                          {available} / {g.units.length} dispo
                        </span>
                      </td>
                      <td className="px-4 py-3" />
                    </tr>

                    {/* Unités du produit */}
                    {isOpen && g.units.map(u => {
                      const s = statusLabel[u.status]
                      return (
                        <tr key={u.id} className="border-b border-border bg-surface/40">
                          <td className="px-4 py-2 pl-10">
                            <span className="font-mono text-xs text-muted sm:hidden">{u.serial_number ?? '—'}</span>
                          </td>
                          <td className="hidden sm:table-cell px-4 py-2" />
                          <td className="hidden sm:table-cell px-4 py-2 text-muted font-mono text-xs">{u.serial_number ?? '—'}</td>
                          <td className="px-4 py-2">
                            <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-[1px] ${s.color}`}>{s.label}</span>
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex gap-2 justify-end">
                              <button onClick={() => openEdit(u)} className="p-1.5 text-muted hover:text-fg cursor-pointer transition-colors"><Pencil size={14} /></button>
                              <button onClick={() => del.mutate(u.id)} className="p-1.5 text-muted hover:text-pink cursor-pointer transition-colors"><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          {equipment?.length === 0 && <p className="text-center text-muted py-8 text-[11px] font-bold uppercase tracking-[2px]">Aucun matériel.</p>}
        </div>
      )}
    </div>
  )
}
