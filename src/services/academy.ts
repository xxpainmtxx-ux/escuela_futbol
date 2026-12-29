import { supabase } from '../lib/supabase'

export type MemberStatus = 'Activo' | 'Inactivo'
export type Member = {
  id: string
  name: string
  surname: string
  phone: string
  carnet: string
  category: string
  status: MemberStatus
  enrolledAt: string
  monthlyFee: number
  dueDate: string
}
export type Attendance = { id: string; memberId: string; date: string }
export type Payment = { id: string; memberId: string; date: string; amount: number; method: string }
export type MonthlyFee = { id: string; memberId: string; dueDate: string; amount: number; paidAmount: number }
export type AcademyData = { members: Member[]; attendance: Attendance[]; payments: Payment[]; monthlyFees: MonthlyFee[]; categories: string[] }
export type MemberHistory = { attendance: Attendance[]; payments: Payment[]; monthlyFees: MonthlyFee[] }

function throwOnError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

export async function loadAcademyData(): Promise<AcademyData> {
  const [membersResult, attendanceResult, paymentsResult, feesResult, categoriesResult] = await Promise.all([
    supabase.from('members')
      .select('id,name,surname,phone,carnet,category_id,status,enrolled_at,monthly_fee,due_date')
      .order('surname'),
    supabase.from('attendance')
      .select('id,member_id,attendance_date')
      .order('registered_at', { ascending: false })
      .limit(3000),
    supabase.from('payments')
      .select('id,member_id,payment_date,amount,method')
      .order('payment_date', { ascending: false })
      .limit(3000),
    supabase.from('monthly_fees')
      .select('id,member_id,due_date,amount,paid_amount')
      .neq('status', 'cancelled')
      .order('due_date'),
    supabase.from('categories')
      .select('id,name')
      .eq('is_active', true)
      .order('name'),
  ])
  throwOnError(membersResult.error)
  throwOnError(attendanceResult.error)
  throwOnError(paymentsResult.error)
  throwOnError(feesResult.error)
  throwOnError(categoriesResult.error)

  const categoryNames = new Map((categoriesResult.data ?? []).map(row => [row.id, row.name]))
  const members: Member[] = (membersResult.data ?? []).map(row => ({
    id: row.id,
    name: row.name,
    surname: row.surname,
    phone: row.phone,
    carnet: row.carnet,
    category: categoryNames.get(row.category_id) ?? 'Sin categoría',
    status: row.status === 'active' ? 'Activo' : 'Inactivo',
    enrolledAt: row.enrolled_at,
    monthlyFee: Number(row.monthly_fee),
    dueDate: row.due_date,
  }))
  return {
    members,
    attendance: (attendanceResult.data ?? []).map(row => ({ id: row.id, memberId: row.member_id, date: row.attendance_date })),
    payments: (paymentsResult.data ?? []).map(row => ({
      id: row.id,
      memberId: row.member_id,
      date: row.payment_date,
      amount: Number(row.amount),
      method: row.method === 'cash' ? 'Efectivo' : 'QR bancario',
    })),
    monthlyFees: (feesResult.data ?? []).map(row => ({
      id: row.id,
      memberId: row.member_id,
      dueDate: row.due_date,
      amount: Number(row.amount),
      paidAmount: Number(row.paid_amount),
    })),
    categories: (categoriesResult.data ?? []).map(row => row.name),
  }
}

export async function loadMemberHistory(memberId: string): Promise<MemberHistory> {
  const attendance: Attendance[] = []
  const payments: Payment[] = []
  const monthlyFees: MonthlyFee[] = []

  for (let offset = 0; ; offset += 1000) {
    const result = await supabase.from('attendance')
      .select('id,member_id,attendance_date')
      .eq('member_id', memberId)
      .order('attendance_date', { ascending: false })
      .range(offset, offset + 999)
    throwOnError(result.error)
    attendance.push(...(result.data ?? []).map(row => ({ id: row.id, memberId: row.member_id, date: row.attendance_date })))
    if ((result.data ?? []).length < 1000) break
  }

  for (let offset = 0; ; offset += 1000) {
    const result = await supabase.from('payments')
      .select('id,member_id,payment_date,amount,method')
      .eq('member_id', memberId)
      .order('payment_date', { ascending: false })
      .range(offset, offset + 999)
    throwOnError(result.error)
    payments.push(...(result.data ?? []).map(row => ({
      id: row.id,
      memberId: row.member_id,
      date: row.payment_date,
      amount: Number(row.amount),
      method: row.method === 'cash' ? 'Efectivo' : 'QR bancario',
    })))
    if ((result.data ?? []).length < 1000) break
  }

  for (let offset = 0; ; offset += 1000) {
    const result = await supabase.from('monthly_fees')
      .select('id,member_id,due_date,amount,paid_amount')
      .eq('member_id', memberId)
      .neq('status', 'cancelled')
      .order('due_date', { ascending: false })
      .range(offset, offset + 999)
    throwOnError(result.error)
    monthlyFees.push(...(result.data ?? []).map(row => ({
      id: row.id,
      memberId: row.member_id,
      dueDate: row.due_date,
      amount: Number(row.amount),
      paidAmount: Number(row.paid_amount),
    })))
    if ((result.data ?? []).length < 1000) break
  }

  return { attendance, payments, monthlyFees }
}

export async function createMember(input: {
  name: string
  surname: string
  phone: string
  carnet: string
  category: string
  monthlyFee: number
  dueDate: string
}) {
  const categoryResult = await supabase.from('categories').select('id').eq('name', input.category).single()
  throwOnError(categoryResult.error)
  if (!categoryResult.data) throw new Error('No se encontró la categoría seleccionada')
  const result = await supabase.from('members').insert({
    name: input.name,
    surname: input.surname,
    phone: input.phone,
    carnet: input.carnet,
    category_id: categoryResult.data.id,
    monthly_fee: input.monthlyFee,
    due_date: input.dueDate,
  })
  throwOnError(result.error)
}

export async function createAttendance(memberId: string) {
  const result = await supabase.from('attendance').insert({ member_id: memberId, source: 'staff' })
  throwOnError(result.error)
}

export async function createPayment(input: {
  memberId: string
  amount: number
  method: 'cash' | 'bank_qr'
  date: string
}) {
  const result = await supabase.rpc('record_payment', {
    p_member_id: input.memberId,
    p_amount: input.amount,
    p_method: input.method,
    p_payment_date: input.date,
  })
  throwOnError(result.error)
}
