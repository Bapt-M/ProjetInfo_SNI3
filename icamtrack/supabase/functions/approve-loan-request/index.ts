import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify, adminIds } from '../_shared/notify.ts'
import { crossesLowStock } from '../_shared/stock.ts'
import { resolveUnits } from '../_shared/allocate.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response('Unauthorized', { status: 401 })

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: { user } } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''))
    if (!user) return new Response('Unauthorized', { status: 401 })

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return new Response('Forbidden', { status: 403 })

    const { loan_id }: { loan_id: string } = await req.json()

    // Items de la demande + unités des catégories concernées
    const { data: items } = await supabase
      .from('loan_items')
      .select('id, category_id, equipment_id, category:categories(name)')
      .eq('loan_id', loan_id)
    if (!items?.length) {
      return new Response(
        JSON.stringify({ error: 'Demande introuvable ou vide' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const categoryIds = [...new Set(items.map(i => i.category_id as string))]
    const { data: units } = await supabase
      .from('equipment')
      .select('id, name, category_id, status')
      .in('category_id', categoryIds)

    const itemRefs = items.map(i => ({
      id: i.id as string,
      category_id: i.category_id as string,
      equipment_id: (i.equipment_id as string | null) ?? null,
      category_name: (i.category as { name?: string } | null)?.name,
    }))
    const result = resolveUnits(itemRefs, units ?? [])
    if (!result.ok) {
      return new Response(
        JSON.stringify({ error: result.error }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    for (const r of result.resolved) {
      if (r.changed) {
        await supabase.from('loan_items').update({ equipment_id: r.equipment_id }).eq('id', r.loan_item_id)
      }
      await supabase.from('equipment').update({ status: 'borrowed' }).eq('id', r.equipment_id)
    }

    await supabase.from('loan_requests').update({ status: 'active' }).eq('id', loan_id)

    // Alerte stock faible : uniquement au franchissement du seuil de 20 %
    const resolvedByCategory = new Map<string, number>()
    for (const item of itemRefs) {
      resolvedByCategory.set(item.category_id, (resolvedByCategory.get(item.category_id) ?? 0) + 1)
    }

    for (const [categoryId, assignedCount] of resolvedByCategory) {
      const { count: total } = await supabase
        .from('equipment').select('*', { count: 'exact', head: true })
        .eq('category_id', categoryId)
      const { count: available } = await supabase
        .from('equipment').select('*', { count: 'exact', head: true })
        .eq('category_id', categoryId).eq('status', 'available')
      if (crossesLowStock((available ?? 0) + assignedCount, available ?? 0, total ?? 0)) {
        const { data: cat } = await supabase.from('categories').select('name').eq('id', categoryId).single()
        await notify(supabase, await adminIds(supabase), {
          type: 'low_stock',
          title: `Stock faible : ${cat?.name ?? 'catégorie'}`,
          body: `Il reste ${available ?? 0} matériel(s) disponible(s) sur ${total}.`,
          link: '/admin/materiel',
        })
      }
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err) {
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
