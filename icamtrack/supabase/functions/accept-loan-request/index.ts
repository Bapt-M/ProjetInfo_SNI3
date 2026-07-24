import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify, adminIds } from '../_shared/notify.ts'
import { crossesLowStock } from '../_shared/stock.ts'
import { resolveUnits } from '../_shared/allocate.ts'
import { makePickupCode } from '../_shared/pickupCode.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id }: { loan_id: string } = await req.json()

    const { data: items } = await supabase
      .from('loan_items')
      .select('id, category_id, equipment_id, category:categories(name)')
      .eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Demande introuvable ou vide' }, 400)

    const categoryIds = [...new Set(items.map(i => i.category_id as string))]
    const { data: units } = await supabase
      .from('equipment').select('id, name, category_id, status').in('category_id', categoryIds)

    const itemRefs = items.map(i => ({
      id: i.id as string,
      category_id: i.category_id as string,
      equipment_id: (i.equipment_id as string | null) ?? null,
      category_name: (i.category as { name?: string } | null)?.name,
    }))
    const result = resolveUnits(itemRefs, units ?? [])
    if (!result.ok) return json({ error: result.error }, 409)

    for (const r of result.resolved) {
      if (r.changed) await supabase.from('loan_items').update({ equipment_id: r.equipment_id }).eq('id', r.loan_item_id)
      await supabase.from('equipment').update({ status: 'reserved' }).eq('id', r.equipment_id)
    }

    // Code de retrait/rendu lisible (NOMDEFAMILLE-<10 chiffres>)
    const { data: loanRow } = await supabase.from('loan_requests')
      .select('student_id, profiles(full_name)').eq('id', loan_id).single()
    const fullName = (loanRow?.profiles as { full_name?: string } | null)?.full_name ?? ''

    let updated = false
    for (let attempt = 0; attempt < 5 && !updated; attempt++) {
      const code = makePickupCode(fullName)
      const { error } = await supabase.from('loan_requests')
        .update({ status: 'accepted', pickup_token: code }).eq('id', loan_id)
      if (!error) updated = true
      else if (attempt === 4) return json({ error: 'Génération du code de retrait impossible' }, 500)
    }

    // Alerte stock faible : la disponibilité baisse dès la réservation
    const byCategory = new Map<string, number>()
    for (const item of itemRefs) byCategory.set(item.category_id, (byCategory.get(item.category_id) ?? 0) + 1)
    for (const [categoryId, reservedCount] of byCategory) {
      const { count: total } = await supabase.from('equipment')
        .select('*', { count: 'exact', head: true }).eq('category_id', categoryId)
      const { count: available } = await supabase.from('equipment')
        .select('*', { count: 'exact', head: true }).eq('category_id', categoryId).eq('status', 'available')
      if (crossesLowStock((available ?? 0) + reservedCount, available ?? 0, total ?? 0)) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', categoryId).single()
        await notify(supabase, await adminIds(supabase), {
          type: 'low_stock',
          title: `Stock faible : ${cat?.name ?? 'catégorie'}`,
          body: `Il reste ${available ?? 0} matériel(s) disponible(s) sur ${total}.`,
          link: '/admin/materiel',
        })
      }
    }

    if (loanRow?.student_id) {
      await notify(supabase, [loanRow.student_id as string], {
        type: 'accepted',
        title: 'Demande acceptée',
        body: 'Votre demande est prête : présentez votre QR code pour retirer le matériel.',
        link: '/mes-demandes',
      })
    }

    return json({ success: true })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
