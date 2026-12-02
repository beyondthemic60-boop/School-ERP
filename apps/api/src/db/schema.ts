/**
 * Database schema (PostgreSQL, Drizzle ORM). Column keys are camelCase in TypeScript and
 * snake_case in the database (see `casing` in db/index.ts and drizzle.config.ts).
 *
 * Multi-tenancy: every school-owned table carries school_id. All queries go through
 * helpers that filter on the caller's school (see crud/ and lib/tenant.ts).
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const money = () => numeric({ precision: 12, scale: 2 });
const schoolRef = () =>
  uuid()
    .notNull()
    .references(() => schools.id, { onDelete: 'cascade' });

// ── Tenancy, users, audit ──────────────────────────────────
export const schools = pgTable('schools', {
  id: id(),
  name: text().notNull(),
  code: text().notNull().unique(),
  board: text(),
  address: text(),
  phone: text(),
  email: text(),
  logoUrl: text(),
  settings: jsonb().$type<{ lowAttendanceThreshold?: number; receiptPrefix?: string; gstin?: string }>().default({}),
  createdAt: createdAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    schoolId: schoolRef(),
    name: text().notNull(),
    email: text(),
    phone: text(),
    passwordHash: text(),
    roles: jsonb().$type<string[]>().notNull().default([]),
    isActive: boolean().notNull().default(true),
    expoPushToken: text(),
    lastLoginAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('users_email').on(t.email), // email is the staff login, so unique across schools
    index('users_phone').on(t.phone),
  ],
);

export const otpCodes = pgTable('otp_codes', {
  id: id(),
  phone: text().notNull(),
  codeHash: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  attempts: integer().notNull().default(0),
  usedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const refreshTokens = pgTable('refresh_tokens', {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  revokedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    schoolId: schoolRef(),
    userId: uuid(),
    action: text().notNull(),
    entity: text().notNull(),
    entityId: text(),
    before: jsonb(),
    after: jsonb(),
    at: createdAt(),
  },
  (t) => [index('audit_school_at').on(t.schoolId, t.at)],
);

// ── Setup ──────────────────────────────────────────────────
export const academicYears = pgTable('academic_years', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  startDate: date().notNull(),
  endDate: date().notNull(),
  isCurrent: boolean().notNull().default(false),
  createdAt: createdAt(),
});

export const classes = pgTable('classes', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  sortOrder: integer().notNull().default(0),
  createdAt: createdAt(),
});

export const staff = pgTable(
  'staff',
  {
    id: id(),
    schoolId: schoolRef(),
    userId: uuid().references(() => users.id, { onDelete: 'set null' }),
    employeeNo: text().notNull(),
    name: text().notNull(),
    designation: text(),
    department: text(),
    phone: text().notNull(),
    email: text(),
    joinDate: date(),
    basicSalary: money(),
    allowances: money(),
    pfApplicable: boolean().default(true),
    bankAccount: text(),
    status: text().notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('staff_school_empno').on(t.schoolId, t.employeeNo)],
);

export const sections = pgTable('sections', {
  id: id(),
  schoolId: schoolRef(),
  classId: uuid()
    .notNull()
    .references(() => classes.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  classTeacherId: uuid().references(() => staff.id, { onDelete: 'set null' }),
  capacity: integer(),
  createdAt: createdAt(),
});

export const subjects = pgTable('subjects', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  code: text(),
  createdAt: createdAt(),
});

// ── Transport (before students, who reference stops) ──────
export const vehicles = pgTable('vehicles', {
  id: id(),
  schoolId: schoolRef(),
  regNo: text().notNull(),
  capacity: integer(),
  driverName: text(),
  driverPhone: text(),
  gpsDeviceId: text(),
  createdAt: createdAt(),
});

export const routes = pgTable('routes', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  vehicleId: uuid().references(() => vehicles.id, { onDelete: 'set null' }),
  annualFee: money(),
  createdAt: createdAt(),
});

export const stops = pgTable('stops', {
  id: id(),
  schoolId: schoolRef(),
  routeId: uuid()
    .notNull()
    .references(() => routes.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  sortOrder: integer().notNull().default(0),
  pickupTime: time(),
  lat: doublePrecision(),
  lng: doublePrecision(),
  createdAt: createdAt(),
});

export const vehicleLocations = pgTable(
  'vehicle_locations',
  {
    id: id(),
    schoolId: schoolRef(),
    vehicleId: uuid()
      .notNull()
      .references(() => vehicles.id, { onDelete: 'cascade' }),
    lat: doublePrecision().notNull(),
    lng: doublePrecision().notNull(),
    at: createdAt(),
  },
  (t) => [index('vehicle_loc_at').on(t.vehicleId, t.at)],
);

// ── Students & admissions ──────────────────────────────────
export const students = pgTable(
  'students',
  {
    id: id(),
    schoolId: schoolRef(),
    userId: uuid().references(() => users.id, { onDelete: 'set null' }),
    admissionNo: text().notNull(),
    firstName: text().notNull(),
    lastName: text(),
    dob: date(),
    gender: text(),
    sectionId: uuid()
      .notNull()
      .references(() => sections.id),
    rollNo: integer(),
    house: text(),
    bloodGroup: text(),
    address: text(),
    medicalNotes: text(),
    transportStopId: uuid().references(() => stops.id, { onDelete: 'set null' }),
    photoUrl: text(),
    admittedOn: date(),
    status: text().notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('students_school_admno').on(t.schoolId, t.admissionNo), index('students_section').on(t.sectionId)],
);

export const guardians = pgTable('guardians', {
  id: id(),
  schoolId: schoolRef(),
  userId: uuid().references(() => users.id, { onDelete: 'set null' }),
  name: text().notNull(),
  relation: text(),
  phone: text().notNull(),
  email: text(),
  occupation: text(),
  createdAt: createdAt(),
});

export const studentGuardians = pgTable(
  'student_guardians',
  {
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    guardianId: uuid()
      .notNull()
      .references(() => guardians.id, { onDelete: 'cascade' }),
    isPrimary: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.guardianId] })],
);

export const documents = pgTable('documents', {
  id: id(),
  schoolId: schoolRef(),
  ownerType: text().notNull(), // student | enquiry | staff
  ownerId: uuid().notNull(),
  name: text().notNull(),
  url: text().notNull(),
  uploadedBy: uuid(),
  createdAt: createdAt(),
});

export const enquiries = pgTable('enquiries', {
  id: id(),
  schoolId: schoolRef(),
  childName: text().notNull(),
  dob: date(),
  classId: uuid()
    .notNull()
    .references(() => classes.id),
  parentName: text().notNull(),
  phone: text().notNull(),
  email: text(),
  source: text().default('website'),
  stage: text().notNull().default('new'),
  followUpOn: date(),
  testScore: integer(),
  notes: text(),
  studentId: uuid().references(() => students.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ── Attendance & leave ─────────────────────────────────────
export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: id(),
    schoolId: schoolRef(),
    sectionId: uuid()
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    date: date().notNull(),
    period: integer(), // null = daily attendance
    takenBy: uuid(),
    submittedAt: createdAt(),
  },
  (t) => [uniqueIndex('att_session_unique').on(t.sectionId, t.date, sql`coalesce(${t.period}, 0)`)],
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    sessionId: uuid()
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: text().notNull(), // P A L H
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.studentId] }), index('att_rec_student').on(t.studentId)],
);

export const staffAttendance = pgTable(
  'staff_attendance',
  {
    id: id(),
    schoolId: schoolRef(),
    staffId: uuid()
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    date: date().notNull(),
    status: text().notNull().default('P'),
    checkInAt: timestamp({ withTimezone: true }),
    source: text().default('app'), // app | biometric | manual
  },
  (t) => [uniqueIndex('staff_att_unique').on(t.staffId, t.date)],
);

export const leaveTypes = pgTable('leave_types', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  annualQuota: integer().notNull().default(0),
  paid: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const leaveRequests = pgTable('leave_requests', {
  id: id(),
  schoolId: schoolRef(),
  kind: text().notNull(), // student | staff
  studentId: uuid().references(() => students.id, { onDelete: 'cascade' }),
  staffId: uuid().references(() => staff.id, { onDelete: 'cascade' }),
  leaveTypeId: uuid().references(() => leaveTypes.id),
  fromDate: date().notNull(),
  toDate: date().notNull(),
  reason: text().notNull(),
  status: text().notNull().default('pending'),
  requestedBy: uuid(),
  decidedBy: uuid(),
  decidedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

// ── Fees ───────────────────────────────────────────────────
export const feeHeads = pgTable('fee_heads', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  createdAt: createdAt(),
});

export const feeStructures = pgTable('fee_structures', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  academicYearId: uuid()
    .notNull()
    .references(() => academicYears.id),
  classId: uuid()
    .notNull()
    .references(() => classes.id),
  createdAt: createdAt(),
});

export const feeInstallments = pgTable('fee_installments', {
  id: id(),
  schoolId: schoolRef(),
  structureId: uuid()
    .notNull()
    .references(() => feeStructures.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  dueDate: date().notNull(),
  amount: money().notNull(),
  breakdown: jsonb().$type<{ headId: string; amount: number }[]>().default([]),
  lateFeePerDay: money().default('0'),
  createdAt: createdAt(),
});

/** One payable line per student (an instalment, transport, ad-hoc charge). */
export const studentFees = pgTable(
  'student_fees',
  {
    id: id(),
    schoolId: schoolRef(),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    installmentId: uuid().references(() => feeInstallments.id, { onDelete: 'set null' }),
    title: text().notNull(),
    amount: money().notNull(),
    discount: money().notNull().default('0'),
    paid: money().notNull().default('0'),
    dueDate: date().notNull(),
    status: text().notNull().default('due'), // due | partial | paid | waived
    lastReminderAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('student_fees_student').on(t.studentId),
    uniqueIndex('student_fees_inst_unique').on(t.studentId, t.installmentId),
  ],
);

export const concessions = pgTable('concessions', {
  id: id(),
  schoolId: schoolRef(),
  studentId: uuid()
    .notNull()
    .references(() => students.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  kind: text().notNull(), // percent | amount
  value: numeric({ precision: 12, scale: 2 }).notNull(),
  status: text().notNull().default('pending'),
  decidedBy: uuid(),
  createdAt: createdAt(),
});

export const payments = pgTable(
  'payments',
  {
    id: id(),
    schoolId: schoolRef(),
    studentId: uuid()
      .notNull()
      .references(() => students.id),
    amount: money().notNull(),
    mode: text().notNull(),
    reference: text(),
    receiptNo: text(),
    status: text().notNull().default('success'), // pending | success | failed
    gatewayOrderId: text(),
    gatewayPaymentId: text(),
    paidAt: timestamp({ withTimezone: true }),
    collectedBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('payments_receipt').on(t.schoolId, t.receiptNo), index('payments_order').on(t.gatewayOrderId)],
);

export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    paymentId: uuid()
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    studentFeeId: uuid()
      .notNull()
      .references(() => studentFees.id, { onDelete: 'cascade' }),
    amount: money().notNull(),
  },
  (t) => [primaryKey({ columns: [t.paymentId, t.studentFeeId] })],
);

export const expenses = pgTable('expenses', {
  id: id(),
  schoolId: schoolRef(),
  category: text().notNull(),
  amount: money().notNull(),
  spentOn: date().notNull(),
  paidTo: text(),
  note: text(),
  createdAt: createdAt(),
});

// ── Communication ──────────────────────────────────────────
export const notices = pgTable('notices', {
  id: id(),
  schoolId: schoolRef(),
  title: text().notNull(),
  body: text().notNull(),
  audience: jsonb().$type<{ type: string; ids?: string[] }>().notNull(),
  attachmentUrl: text(),
  publishedBy: uuid(),
  publishedAt: createdAt(),
});

export const noticeReads = pgTable(
  'notice_reads',
  {
    noticeId: uuid()
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.userId] })],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    schoolId: schoolRef(),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    fromUserId: uuid().notNull(),
    toUserId: uuid().notNull(),
    body: text().notNull(),
    sentAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('messages_thread').on(t.studentId, t.sentAt)],
);

export const events = pgTable('events', {
  id: id(),
  schoolId: schoolRef(),
  title: text().notNull(),
  kind: text(),
  startDate: date().notNull(),
  endDate: date(),
  description: text(),
  createdAt: createdAt(),
});

/** Outbox of every notification sent (push, SMS, email) — also the in-app inbox. */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    schoolId: schoolRef(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    body: text().notNull(),
    data: jsonb().$type<Record<string, unknown>>().default({}),
    channels: jsonb().$type<string[]>().default(['push']),
    sentAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('notifications_user').on(t.userId, t.sentAt)],
);

// ── Timetable ──────────────────────────────────────────────
export const periods = pgTable('periods', {
  id: id(),
  schoolId: schoolRef(),
  number: integer().notNull(),
  startTime: time().notNull(),
  endTime: time().notNull(),
  createdAt: createdAt(),
});

export const timetableSlots = pgTable(
  'timetable_slots',
  {
    id: id(),
    schoolId: schoolRef(),
    sectionId: uuid()
      .notNull()
      .references(() => sections.id, { onDelete: 'cascade' }),
    day: integer().notNull(), // 1 = Monday … 6 = Saturday
    periodId: uuid()
      .notNull()
      .references(() => periods.id, { onDelete: 'cascade' }),
    subjectId: uuid()
      .notNull()
      .references(() => subjects.id),
    teacherId: uuid()
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('slot_section_unique').on(t.sectionId, t.day, t.periodId),
    uniqueIndex('slot_teacher_unique').on(t.teacherId, t.day, t.periodId),
  ],
);

export const substitutions = pgTable(
  'substitutions',
  {
    id: id(),
    schoolId: schoolRef(),
    slotId: uuid()
      .notNull()
      .references(() => timetableSlots.id, { onDelete: 'cascade' }),
    date: date().notNull(),
    substituteTeacherId: uuid()
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('subst_unique').on(t.slotId, t.date)],
);

// ── Academics ──────────────────────────────────────────────
export const homework = pgTable('homework', {
  id: id(),
  schoolId: schoolRef(),
  sectionId: uuid()
    .notNull()
    .references(() => sections.id, { onDelete: 'cascade' }),
  subjectId: uuid()
    .notNull()
    .references(() => subjects.id),
  teacherId: uuid(),
  title: text().notNull(),
  description: text(),
  dueDate: date().notNull(),
  attachmentUrl: text(),
  createdAt: createdAt(),
});

export const homeworkSubmissions = pgTable(
  'homework_submissions',
  {
    id: id(),
    homeworkId: uuid()
      .notNull()
      .references(() => homework.id, { onDelete: 'cascade' }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    text: text(),
    fileUrl: text(),
    status: text().notNull().default('submitted'), // submitted | checked | redo
    remarks: text(),
    submittedAt: createdAt(),
  },
  (t) => [uniqueIndex('hw_sub_unique').on(t.homeworkId, t.studentId)],
);

export const lessonPlans = pgTable('lesson_plans', {
  id: id(),
  schoolId: schoolRef(),
  sectionId: uuid()
    .notNull()
    .references(() => sections.id, { onDelete: 'cascade' }),
  subjectId: uuid()
    .notNull()
    .references(() => subjects.id),
  teacherId: uuid(),
  topic: text().notNull(),
  plannedDate: date(),
  status: text().notNull().default('planned'),
  notes: text(),
  createdAt: createdAt(),
});

export const studyMaterials = pgTable('study_materials', {
  id: id(),
  schoolId: schoolRef(),
  classId: uuid()
    .notNull()
    .references(() => classes.id, { onDelete: 'cascade' }),
  subjectId: uuid()
    .notNull()
    .references(() => subjects.id),
  title: text().notNull(),
  url: text().notNull(),
  createdAt: createdAt(),
});

// ── Exams ──────────────────────────────────────────────────
export const gradingScales = pgTable('grading_scales', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  bands: jsonb().$type<{ min: number; grade: string; point?: number }[]>().notNull(),
  createdAt: createdAt(),
});

export const exams = pgTable('exams', {
  id: id(),
  schoolId: schoolRef(),
  academicYearId: uuid()
    .notNull()
    .references(() => academicYears.id),
  name: text().notNull(),
  term: text(),
  startDate: date(),
  endDate: date(),
  gradingScaleId: uuid().references(() => gradingScales.id),
  marksDeadline: date(),
  status: text().notNull().default('draft'),
  publishedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

export const examSubjects = pgTable(
  'exam_subjects',
  {
    id: id(),
    schoolId: schoolRef(),
    examId: uuid()
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    classId: uuid()
      .notNull()
      .references(() => classes.id),
    subjectId: uuid()
      .notNull()
      .references(() => subjects.id),
    maxMarks: integer().notNull(),
    passMarks: integer(),
    paperDate: date(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('exam_subject_unique').on(t.examId, t.classId, t.subjectId)],
);

export const marks = pgTable(
  'marks',
  {
    examSubjectId: uuid()
      .notNull()
      .references(() => examSubjects.id, { onDelete: 'cascade' }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    marks: numeric({ precision: 6, scale: 2 }),
    absent: boolean().notNull().default(false),
    remarks: text(),
    enteredBy: uuid(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.examSubjectId, t.studentId] })],
);

export const quizzes = pgTable('quizzes', {
  id: id(),
  schoolId: schoolRef(),
  sectionId: uuid()
    .notNull()
    .references(() => sections.id, { onDelete: 'cascade' }),
  subjectId: uuid()
    .notNull()
    .references(() => subjects.id),
  title: text().notNull(),
  questions: jsonb().$type<{ q: string; options: string[]; answer: number }[]>().notNull(),
  dueDate: date(),
  createdAt: createdAt(),
});

export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: id(),
    quizId: uuid()
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    studentId: uuid()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    answers: jsonb().$type<number[]>().notNull(),
    score: integer().notNull(),
    total: integer().notNull(),
    submittedAt: createdAt(),
  },
  (t) => [uniqueIndex('quiz_attempt_unique').on(t.quizId, t.studentId)],
);

// ── Payroll ────────────────────────────────────────────────
export const payrollRuns = pgTable(
  'payroll_runs',
  {
    id: id(),
    schoolId: schoolRef(),
    month: text().notNull(), // YYYY-MM
    status: text().notNull().default('draft'), // draft | approved | paid
    totalNet: money(),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('payroll_month_unique').on(t.schoolId, t.month)],
);

export const payslips = pgTable(
  'payslips',
  {
    id: id(),
    schoolId: schoolRef(),
    runId: uuid()
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    workingDays: integer().notNull(),
    paidDays: numeric({ precision: 5, scale: 1 }).notNull(),
    gross: money().notNull(),
    deductions: jsonb().$type<{ name: string; amount: number }[]>().notNull(),
    net: money().notNull(),
  },
  (t) => [uniqueIndex('payslip_unique').on(t.runId, t.staffId)],
);

// ── Library ────────────────────────────────────────────────
export const books = pgTable(
  'books',
  {
    id: id(),
    schoolId: schoolRef(),
    accessionNo: text().notNull(),
    title: text().notNull(),
    author: text(),
    isbn: text(),
    category: text(),
    copies: integer().notNull().default(1),
    available: integer().notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('books_accession').on(t.schoolId, t.accessionNo)],
);

export const bookIssues = pgTable('book_issues', {
  id: id(),
  schoolId: schoolRef(),
  bookId: uuid()
    .notNull()
    .references(() => books.id, { onDelete: 'cascade' }),
  studentId: uuid().references(() => students.id, { onDelete: 'cascade' }),
  staffId: uuid().references(() => staff.id, { onDelete: 'cascade' }),
  issuedOn: date().notNull(),
  dueOn: date().notNull(),
  returnedOn: date(),
  fine: money().default('0'),
  createdAt: createdAt(),
});

// ── Inventory ──────────────────────────────────────────────
export const items = pgTable('items', {
  id: id(),
  schoolId: schoolRef(),
  name: text().notNull(),
  category: text(),
  unit: text().default('pcs'),
  stock: integer().notNull().default(0),
  reorderLevel: integer().default(0),
  price: money(),
  createdAt: createdAt(),
});

export const stockMoves = pgTable('stock_moves', {
  id: id(),
  schoolId: schoolRef(),
  itemId: uuid()
    .notNull()
    .references(() => items.id, { onDelete: 'cascade' }),
  kind: text().notNull(), // in | out
  qty: integer().notNull(),
  note: text(),
  studentId: uuid().references(() => students.id, { onDelete: 'set null' }),
  by: uuid(),
  at: createdAt(),
});

// ── Hostel ─────────────────────────────────────────────────
export const hostelRooms = pgTable('hostel_rooms', {
  id: id(),
  schoolId: schoolRef(),
  block: text().notNull(),
  roomNo: text().notNull(),
  capacity: integer().notNull(),
  kind: text(),
  occupied: integer().notNull().default(0),
  createdAt: createdAt(),
});

export const hostelAllocations = pgTable('hostel_allocations', {
  id: id(),
  schoolId: schoolRef(),
  roomId: uuid()
    .notNull()
    .references(() => hostelRooms.id, { onDelete: 'cascade' }),
  studentId: uuid()
    .notNull()
    .references(() => students.id, { onDelete: 'cascade' }),
  fromDate: date().notNull(),
  toDate: date(),
  createdAt: createdAt(),
});

export const hostelMovements = pgTable('hostel_movements', {
  id: id(),
  schoolId: schoolRef(),
  studentId: uuid()
    .notNull()
    .references(() => students.id, { onDelete: 'cascade' }),
  kind: text().notNull(), // out | in
  note: text(),
  by: uuid(),
  at: createdAt(),
});
