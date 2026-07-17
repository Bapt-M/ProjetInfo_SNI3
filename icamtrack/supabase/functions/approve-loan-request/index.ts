import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify, adminIds } from '../_shared/notify.ts'
import { crossesLowStock } from '../_shared/stock.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface Assignment { loan_item_id: string; equipment_id: string }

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

    const { loan_id, assignments }: { loan_id: string; assignments: Assignment[] } = await req.json()

    for (const a of assignments) {
      await supabase.from('loan_items').update({ equipment_id: a.equipment_id }).eq('id', a.loan_item_id)
      await supabase.from('equipment').update({ status: 'borrowed' }).eq('id', a.equipment_id)
    }

    await supabase.from('loan_requests').update({ status: 'active' }).eq('id', loan_id)

    // Alerte stock faible : uniquement au franchissement du seuil de 20 %
    const { data: assignedItems } = await supabase
      .from('loan_items')
      .select('category_id')
      .in('id', assignments.map(a => a.loan_item_id))
    const assignedByCategory = new Map<string, number>()
    for (const it of assignedItems ?? []) {
      const cid = it.category_id as string
      assignedByCategory.set(cid, (assignedByCategory.get(cid) ?? 0) + 1)
    }

    for (const [categoryId, assignedCount] of assignedByCategory) {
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
