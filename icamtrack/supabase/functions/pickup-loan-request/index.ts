import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { notify } from '../_shared/notify.ts'
import { splitPickup, nextStatusAfterPickup } from '../_shared/fulfillment.ts'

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

    const { loan_id, present_item_ids, missing_item_ids }:
      { loan_id: string; present_item_ids?: string[]; missing_item_ids?: string[] } = await req.json()

    const { data: loan } = await supabase.from('loan_requests')
      .select('id, status, student_id').eq('id', loan_id).single()
    if (!loan || loan.status !== 'accepted') return json({ error: 'Demande non prête au retrait' }, 409)

    const { data: items } = await supabase.from('loan_items')
      .select('id, equipment_id, equipment:equipment(name)').eq('loan_id', loan_id)
    if (!items?.length) return json({ error: 'Demande vide' }, 400)

    const split = splitPickup(items.map(i => i.id as string), present_item_ids ?? [], missing_item_ids ?? [])
    if (!split.ok) return json({ error: split.error }, 400)

    const presentItems = items.filter(i => split.present.includes(i.id as string))
    const missingItems = items.filter(i => split.missing.includes(i.id as string))

    for (const it of presentItems) {
      if (it.equipment_id) await supabase.from('equipment').update({ status: 'borrowed' }).eq('id', it.equipment_id)
    }
    for (const it of missingItems) {
      if (it.equipment_id) await supabase.from('equipment').update({ status: 'unavailable' }).eq('id', it.equipment_id)
      await supabase.from('loan_items').delete().eq('id', it.id)
    }

    const status = nextStatusAfterPickup(presentItems.length)
    const patch = status === 'closed'
      ? { status, admin_note: 'Aucun objet disponible au retrait', closed_at: new Date().toISOString() }
      : { status }
    await supabase.from('loan_requests').update(patch).eq('id', loan_id)

    const pickedNames = presentItems.map(i => (i.equipment as { name?: string } | null)?.name).filter(Boolean).join(', ')
    const missingNote = missingItems.length ? ` (${missingItems.length} objet(s) manquant(s))` : ''
    await notify(supabase, [loan.student_id as string], {
      type: 'returned',
      title: 'Matériel retiré',
      body: pickedNames ? `Vous avez retiré : ${pickedNames}${missingNote}.` : 'Aucun objet n\'a pu être retiré (tous manquants).',
      link: '/mes-demandes',
    })

    return json({ success: true, status })
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
