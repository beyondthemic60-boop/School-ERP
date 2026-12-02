import { z } from 'zod';
import { ATTENDANCE_STATUSES, ENQUIRY_STAGES, PAYMENT_MODES } from './resources';

const id = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const phone = z.string().regex(/^\+?\d{10,13}$/, 'Enter a valid mobile number');

// ── Auth ───────────────────────────────────────────────────
export const LoginSchema = z.object({ email: z.string().email(), password: z.string().min(6) });
export const OtpRequestSchema = z.object({ phone });
export const OtpVerifySchema = z.object({ phone, code: z.string().regex(/^\d{6}$/) });
export const RefreshSchema = z.object({ refreshToken: z.string().min(10) });

// ── Attendance ─────────────────────────────────────────────
export const MarkAttendanceSchema = z.object({
  sectionId: id,
  date: isoDate,
  period: z.number().int().min(1).max(12).nullable().default(null),
  /** only students who are NOT present need to be sent; everyone else is marked P */
  records: z.array(z.object({ studentId: id, status: z.enum(ATTENDANCE_STATUSES) })),
});
export type MarkAttendanceInput = z.infer<typeof MarkAttendanceSchema>;

export const StaffCheckInSchema = z.object({
  lat: z.number().optional(),
  lng: z.number().optional(),
});

// ── Fees ───────────────────────────────────────────────────
export const GenerateInvoicesSchema = z.object({ structureId: id });
export const CollectPaymentSchema = z.object({
  studentId: id,
  studentFeeIds: z.array(id).min(1),
  mode: z.enum(PAYMENT_MODES),
  reference: z.string().max(80).optional(),
  paidOn: isoDate.optional(),
});
export const CreateOrderSchema = z.object({ studentId: id, studentFeeIds: z.array(id).min(1) });
export const ConfirmOnlinePaymentSchema = z.object({
  orderId: z.string(),
  gatewayPaymentId: z.string(),
  signature: z.string(),
});
export const ReminderSchema = z.object({
  overdueDays: z.number().int().min(0).default(0),
  studentIds: z.array(id).optional(),
});

// ── Admissions ─────────────────────────────────────────────
export const PublicEnquirySchema = z.object({
  schoolCode: z.string().min(2),
  childName: z.string().min(2),
  dob: isoDate.optional(),
  classId: id,
  parentName: z.string().min(2),
  phone,
  email: z.string().email().optional(),
  notes: z.string().max(1000).optional(),
});
export const MoveEnquirySchema = z.object({ stage: z.enum(ENQUIRY_STAGES), followUpOn: isoDate.nullable().optional() });
export const AdmitSchema = z.object({
  sectionId: id,
  admissionNo: z.string().min(1),
  gender: z.enum(['male', 'female', 'other']).optional(),
  relation: z.enum(['father', 'mother', 'guardian']).default('guardian'),
});

// ── Communication ──────────────────────────────────────────
export const NoticeSchema = z.object({
  title: z.string().min(3).max(140),
  body: z.string().min(1).max(5000),
  audience: z.discriminatedUnion('type', [
    z.object({ type: z.literal('all') }),
    z.object({ type: z.literal('staff') }),
    z.object({ type: z.literal('parents') }),
    z.object({ type: z.literal('classes'), ids: z.array(id).min(1) }),
    z.object({ type: z.literal('sections'), ids: z.array(id).min(1) }),
  ]),
  attachmentUrl: z.string().url().optional(),
  sms: z.boolean().default(false),
});
export type NoticeInput = z.infer<typeof NoticeSchema>;
export const MessageSchema = z.object({ studentId: id, toUserId: id.optional(), body: z.string().min(1).max(2000) });

// ── Timetable ──────────────────────────────────────────────
export const SlotSchema = z.object({
  sectionId: id,
  day: z.number().int().min(1).max(6),
  periodId: id,
  subjectId: id,
  teacherId: id,
});
export const SubstitutionSchema = z.object({ slotId: id, date: isoDate, substituteTeacherId: id });

// ── Academics ──────────────────────────────────────────────
export const SubmitHomeworkSchema = z.object({
  studentId: id,
  text: z.string().max(5000).optional(),
  fileUrl: z.string().url().optional(),
});
export const ReviewHomeworkSchema = z.object({ status: z.enum(['checked', 'redo']), remarks: z.string().max(500).optional() });

// ── Exams ──────────────────────────────────────────────────
export const MarksEntrySchema = z.object({
  examSubjectId: id,
  sectionId: id,
  entries: z.array(
    z.object({ studentId: id, marks: z.number().min(0).nullable(), absent: z.boolean().default(false), remarks: z.string().max(200).optional() }),
  ),
});
export const QuizAttemptSchema = z.object({ studentId: id, answers: z.array(z.number().int().min(0)) });

// ── HR & payroll ───────────────────────────────────────────
export const DecisionSchema = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(300).optional() });
export const PayrollRunSchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM') });

// ── Transport ──────────────────────────────────────────────
export const LocationPingSchema = z.object({ vehicleId: id, lat: z.number(), lng: z.number() });

// ── Library / inventory / hostel ───────────────────────────
export const IssueBookSchema = z.object({ bookId: id, studentId: id.optional(), staffId: id.optional(), dueOn: isoDate });
export const StockMoveSchema = z.object({
  itemId: id,
  kind: z.enum(['in', 'out']),
  qty: z.number().int().positive(),
  note: z.string().max(200).optional(),
  studentId: id.optional(),
});
export const AllocateRoomSchema = z.object({ roomId: id, studentId: id, fromDate: isoDate });
export const HostelMovementSchema = z.object({ studentId: id, kind: z.enum(['out', 'in']), note: z.string().max(200).optional() });
