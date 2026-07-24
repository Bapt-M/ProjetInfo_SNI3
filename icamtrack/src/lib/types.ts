export type UserRole = 'student' | 'admin'
export type EquipmentStatus = 'available' | 'reserved' | 'borrowed' | 'unavailable'
export type EquipmentQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'damaged'

// Libellés français simples de l'état du matériel (affichés à l'utilisateur).
export const QUALITY_LABELS: Record<EquipmentQuality, string> = {
  excellent: 'Comme neuf',
  good: 'Bon état',
  fair: 'État correct',
  poor: 'Usé',
  damaged: 'Endommagé',
}
export type LoanStatus = 'pending' | 'accepted' | 'active' | 'closed' | 'rejected'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  email: string
  created_at: string
}

export interface Category {
  id: string
  name: string
  description: string | null
}

export interface Equipment {
  id: string
  name: string
  category_id: string
  serial_number: string | null
  status: EquipmentStatus
  quality: EquipmentQuality
  notes: string | null
  created_at: string
  category?: Category
}

export interface LoanItem {
  id: string
  loan_id: string
  category_id: string
  equipment_id: string | null
  returned_at: string | null
  category?: Category
  equipment?: Equipment
}

export interface LoanRequest {
  id: string
  student_id: string
  status: LoanStatus
  due_date: string | null
  admin_note: string | null
  created_at: string
  closed_at: string | null
  pickup_token: string | null
  student?: Profile
  items?: LoanItem[]
}

export type NotificationType = 'request' | 'overdue' | 'returned' | 'due_date' | 'low_stock' | 'accepted'

export interface AppNotification {
  id: string
  user_id: string
  type: NotificationType
  title: string
  body: string | null
  link: string | null
  read: boolean
  created_at: string
}

export interface Pack {
  id: string
  name: string
  description: string | null
  created_at: string
  items?: PackItem[]
}

export interface PackItem {
  id: string
  pack_id: string
  equipment_id: string
  quantity: number
  equipment?: Equipment
}
