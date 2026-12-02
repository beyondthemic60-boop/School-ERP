import type { Module } from './permissions';

/**
 * Resource registry: one definition per record type drives
 *  - the API's generic CRUD routes and validation (apps/api/src/crud),
 *  - the web portal's list, form and detail screens (apps/web/app/(app)/m/[resource]).
 * Workflows that are more than CRUD (marking attendance, collecting fees, entering marks,
 * running payroll…) have dedicated routes and screens on top of this.
 */

export type FieldType =
  | 'text'
  | 'textarea'
  | 'email'
  | 'phone'
  | 'number'
  | 'money'
  | 'date'
  | 'time'
  | 'boolean'
  | 'select'
  | 'ref'
  | 'json';

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly string[];
  /** for type "ref": the resource key it points to */
  ref?: string;
  /** shown as a column in list views */
  list?: boolean;
  /** included in free-text search */
  search?: boolean;
  /** hidden in forms (set by the server) */
  readOnly?: boolean;
  min?: number;
  max?: number;
  help?: string;
}

export interface ResourceDef {
  key: string;
  label: string;
  singular: string;
  module: Module;
  /** field used to display a record when referenced elsewhere */
  titleField: string;
  fields: FieldDef[];
  defaultSort?: { field: string; dir: 'asc' | 'desc' };
  /** group in the web sidebar */
  nav?: string;
}

const f = (name: string, label: string, type: FieldType, extra: Partial<FieldDef> = {}): FieldDef => ({
  name,
  label,
  type,
  ...extra,
});

export const GENDERS = ['male', 'female', 'other'] as const;
export const ENQUIRY_STAGES = ['new', 'contacted', 'visit_test', 'offer', 'admitted', 'rejected'] as const;
export const ENQUIRY_STAGE_LABELS: Record<(typeof ENQUIRY_STAGES)[number], string> = {
  new: 'New',
  contacted: 'Contacted',
  visit_test: 'Visit / test',
  offer: 'Offer made',
  admitted: 'Admitted',
  rejected: 'Rejected',
};
export const ATTENDANCE_STATUSES = ['P', 'A', 'L', 'H'] as const; // present, absent, late, half-day
export const PAYMENT_MODES = ['cash', 'cheque', 'upi', 'card', 'netbanking', 'bank_transfer', 'online'] as const;
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const EXAM_STATUSES = ['draft', 'entry', 'locked', 'published'] as const;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const RESOURCES: ResourceDef[] = [
  // ── School setup ─────────────────────────────────────────
  {
    key: 'academicYears', label: 'Academic years', singular: 'Academic year', module: 'setup', titleField: 'name', nav: 'Setup',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, help: 'e.g. 2026–27' }),
      f('startDate', 'Start date', 'date', { required: true, list: true }),
      f('endDate', 'End date', 'date', { required: true, list: true }),
      f('isCurrent', 'Current year', 'boolean', { list: true }),
    ],
    defaultSort: { field: 'startDate', dir: 'desc' },
  },
  {
    key: 'classes', label: 'Classes', singular: 'Class', module: 'setup', titleField: 'name', nav: 'Setup',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true, help: 'e.g. Grade 8' }),
      f('sortOrder', 'Order', 'number', { list: true }),
    ],
    defaultSort: { field: 'sortOrder', dir: 'asc' },
  },
  {
    key: 'sections', label: 'Sections', singular: 'Section', module: 'setup', titleField: 'name', nav: 'Setup',
    fields: [
      f('classId', 'Class', 'ref', { ref: 'classes', required: true, list: true }),
      f('name', 'Section', 'text', { required: true, list: true, help: 'e.g. B' }),
      f('classTeacherId', 'Class teacher', 'ref', { ref: 'staff', list: true }),
      f('capacity', 'Capacity', 'number', { list: true, min: 1 }),
    ],
  },
  {
    key: 'subjects', label: 'Subjects', singular: 'Subject', module: 'setup', titleField: 'name', nav: 'Setup',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('code', 'Code', 'text', { list: true }),
    ],
  },
  {
    key: 'users', label: 'Users', singular: 'User', module: 'users', titleField: 'name', nav: 'Setup',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('email', 'Email', 'email', { list: true, search: true }),
      f('phone', 'Mobile', 'phone', { list: true, search: true }),
      f('roles', 'Roles', 'json', { list: true, help: 'e.g. ["teacher"]' }),
      f('isActive', 'Active', 'boolean', { list: true }),
    ],
  },

  // ── Students & admissions ────────────────────────────────
  {
    key: 'students', label: 'Students', singular: 'Student', module: 'students', titleField: 'firstName', nav: 'Students',
    fields: [
      f('admissionNo', 'Admission no.', 'text', { required: true, list: true, search: true }),
      f('firstName', 'First name', 'text', { required: true, list: true, search: true }),
      f('lastName', 'Last name', 'text', { list: true, search: true }),
      f('dob', 'Date of birth', 'date'),
      f('gender', 'Gender', 'select', { options: GENDERS }),
      f('sectionId', 'Class & section', 'ref', { ref: 'sections', required: true, list: true }),
      f('rollNo', 'Roll no.', 'number', { list: true }),
      f('house', 'House', 'text'),
      f('bloodGroup', 'Blood group', 'text'),
      f('address', 'Address', 'textarea'),
      f('medicalNotes', 'Medical notes', 'textarea'),
      f('transportStopId', 'Transport stop', 'ref', { ref: 'stops' }),
      f('admittedOn', 'Admitted on', 'date'),
      f('status', 'Status', 'select', { options: ['active', 'left', 'alumni'], list: true }),
    ],
    defaultSort: { field: 'firstName', dir: 'asc' },
  },
  {
    key: 'guardians', label: 'Guardians', singular: 'Guardian', module: 'students', titleField: 'name', nav: 'Students',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('relation', 'Relation', 'select', { options: ['father', 'mother', 'guardian'], list: true }),
      f('phone', 'Mobile', 'phone', { required: true, list: true, search: true }),
      f('email', 'Email', 'email', { list: true }),
      f('occupation', 'Occupation', 'text'),
    ],
  },
  {
    key: 'enquiries', label: 'Admission enquiries', singular: 'Enquiry', module: 'admissions', titleField: 'childName', nav: 'Admissions',
    fields: [
      f('childName', 'Child name', 'text', { required: true, list: true, search: true }),
      f('dob', 'Date of birth', 'date'),
      f('classId', 'Grade applied', 'ref', { ref: 'classes', required: true, list: true }),
      f('parentName', 'Parent name', 'text', { required: true, list: true, search: true }),
      f('phone', 'Mobile', 'phone', { required: true, list: true, search: true }),
      f('email', 'Email', 'email'),
      f('source', 'Source', 'select', { options: ['website', 'walk_in', 'referral', 'phone', 'social', 'other'], list: true }),
      f('stage', 'Stage', 'select', { options: ENQUIRY_STAGES, list: true }),
      f('followUpOn', 'Follow up on', 'date', { list: true }),
      f('testScore', 'Test score', 'number'),
      f('notes', 'Notes', 'textarea'),
    ],
    defaultSort: { field: 'createdAt', dir: 'desc' },
  },

  // ── Attendance & leave ───────────────────────────────────
  {
    key: 'leaveRequests', label: 'Leave requests', singular: 'Leave request', module: 'hr', titleField: 'reason', nav: 'Attendance',
    fields: [
      f('kind', 'For', 'select', { options: ['student', 'staff'], required: true, list: true }),
      f('studentId', 'Student', 'ref', { ref: 'students', list: true }),
      f('staffId', 'Staff', 'ref', { ref: 'staff', list: true }),
      f('leaveTypeId', 'Leave type', 'ref', { ref: 'leaveTypes' }),
      f('fromDate', 'From', 'date', { required: true, list: true }),
      f('toDate', 'To', 'date', { required: true, list: true }),
      f('reason', 'Reason', 'textarea', { required: true }),
      f('status', 'Status', 'select', { options: LEAVE_STATUSES, list: true, readOnly: true }),
    ],
    defaultSort: { field: 'createdAt', dir: 'desc' },
  },

  // ── Fees ─────────────────────────────────────────────────
  {
    key: 'feeHeads', label: 'Fee heads', singular: 'Fee head', module: 'fees', titleField: 'name', nav: 'Fees',
    fields: [f('name', 'Name', 'text', { required: true, list: true, help: 'e.g. Tuition, Lab, Transport' })],
  },
  {
    key: 'feeStructures', label: 'Fee structures', singular: 'Fee structure', module: 'fees', titleField: 'name', nav: 'Fees',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true }),
      f('academicYearId', 'Academic year', 'ref', { ref: 'academicYears', required: true, list: true }),
      f('classId', 'Class', 'ref', { ref: 'classes', required: true, list: true }),
    ],
  },
  {
    key: 'feeInstallments', label: 'Fee instalments', singular: 'Instalment', module: 'fees', titleField: 'name', nav: 'Fees',
    fields: [
      f('structureId', 'Fee structure', 'ref', { ref: 'feeStructures', required: true, list: true }),
      f('name', 'Name', 'text', { required: true, list: true, help: 'e.g. Term 1' }),
      f('dueDate', 'Due date', 'date', { required: true, list: true }),
      f('amount', 'Amount (₹)', 'money', { required: true, list: true, min: 0 }),
      f('breakdown', 'Breakdown by head', 'json', { help: '[{"headId":"…","amount":24000}]' }),
      f('lateFeePerDay', 'Late fee per day (₹)', 'money', { min: 0 }),
    ],
    defaultSort: { field: 'dueDate', dir: 'asc' },
  },
  {
    key: 'concessions', label: 'Concessions', singular: 'Concession', module: 'fees', titleField: 'name', nav: 'Fees',
    fields: [
      f('studentId', 'Student', 'ref', { ref: 'students', required: true, list: true }),
      f('name', 'Name', 'text', { required: true, list: true, help: 'e.g. Sibling 10%' }),
      f('kind', 'Type', 'select', { options: ['percent', 'amount'], required: true, list: true }),
      f('value', 'Value', 'number', { required: true, list: true, min: 0 }),
      f('status', 'Status', 'select', { options: LEAVE_STATUSES, list: true, readOnly: true }),
    ],
  },
  {
    key: 'expenses', label: 'Expenses', singular: 'Expense', module: 'fees', titleField: 'category', nav: 'Fees',
    fields: [
      f('category', 'Category', 'text', { required: true, list: true, search: true }),
      f('amount', 'Amount (₹)', 'money', { required: true, list: true, min: 0 }),
      f('spentOn', 'Date', 'date', { required: true, list: true }),
      f('paidTo', 'Paid to', 'text', { list: true, search: true }),
      f('note', 'Note', 'textarea'),
    ],
    defaultSort: { field: 'spentOn', dir: 'desc' },
  },

  // ── Communication ────────────────────────────────────────
  {
    key: 'events', label: 'Calendar events', singular: 'Event', module: 'communication', titleField: 'title', nav: 'Communication',
    fields: [
      f('title', 'Title', 'text', { required: true, list: true, search: true }),
      f('kind', 'Type', 'select', { options: ['holiday', 'exam', 'ptm', 'event', 'fee_due'], list: true }),
      f('startDate', 'Date', 'date', { required: true, list: true }),
      f('endDate', 'End date', 'date'),
      f('description', 'Description', 'textarea'),
    ],
    defaultSort: { field: 'startDate', dir: 'asc' },
  },

  // ── Timetable ────────────────────────────────────────────
  {
    key: 'periods', label: 'Periods', singular: 'Period', module: 'timetable', titleField: 'number', nav: 'Timetable',
    fields: [
      f('number', 'Period', 'number', { required: true, list: true, min: 1 }),
      f('startTime', 'Starts', 'time', { required: true, list: true }),
      f('endTime', 'Ends', 'time', { required: true, list: true }),
    ],
    defaultSort: { field: 'number', dir: 'asc' },
  },

  // ── Academics ────────────────────────────────────────────
  {
    key: 'homework', label: 'Homework', singular: 'Homework', module: 'academics', titleField: 'title', nav: 'Academics',
    fields: [
      f('sectionId', 'Class & section', 'ref', { ref: 'sections', required: true, list: true }),
      f('subjectId', 'Subject', 'ref', { ref: 'subjects', required: true, list: true }),
      f('title', 'Title', 'text', { required: true, list: true, search: true }),
      f('description', 'Instructions', 'textarea'),
      f('dueDate', 'Due date', 'date', { required: true, list: true }),
      f('attachmentUrl', 'Attachment link', 'text'),
    ],
    defaultSort: { field: 'dueDate', dir: 'desc' },
  },
  {
    key: 'lessonPlans', label: 'Lesson plans', singular: 'Lesson plan', module: 'academics', titleField: 'topic', nav: 'Academics',
    fields: [
      f('sectionId', 'Class & section', 'ref', { ref: 'sections', required: true, list: true }),
      f('subjectId', 'Subject', 'ref', { ref: 'subjects', required: true, list: true }),
      f('topic', 'Topic', 'text', { required: true, list: true, search: true }),
      f('plannedDate', 'Planned for', 'date', { list: true }),
      f('status', 'Status', 'select', { options: ['planned', 'in_progress', 'done'], list: true }),
      f('notes', 'Notes', 'textarea'),
    ],
  },
  {
    key: 'studyMaterials', label: 'Study material', singular: 'Study material', module: 'academics', titleField: 'title', nav: 'Academics',
    fields: [
      f('classId', 'Class', 'ref', { ref: 'classes', required: true, list: true }),
      f('subjectId', 'Subject', 'ref', { ref: 'subjects', required: true, list: true }),
      f('title', 'Title', 'text', { required: true, list: true, search: true }),
      f('url', 'Link', 'text', { required: true }),
    ],
  },

  // ── Exams ────────────────────────────────────────────────
  {
    key: 'gradingScales', label: 'Grading scales', singular: 'Grading scale', module: 'exams', titleField: 'name', nav: 'Exams',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, help: 'e.g. CBSE 9-point' }),
      f('bands', 'Bands', 'json', { required: true, help: '[{"min":91,"grade":"A1","point":10}, …] highest first' }),
    ],
  },
  {
    key: 'exams', label: 'Exams', singular: 'Exam', module: 'exams', titleField: 'name', nav: 'Exams',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('academicYearId', 'Academic year', 'ref', { ref: 'academicYears', required: true, list: true }),
      f('term', 'Term', 'text', { list: true }),
      f('startDate', 'Starts', 'date', { list: true }),
      f('endDate', 'Ends', 'date'),
      f('gradingScaleId', 'Grading scale', 'ref', { ref: 'gradingScales' }),
      f('marksDeadline', 'Marks entry deadline', 'date'),
      f('status', 'Status', 'select', { options: EXAM_STATUSES, list: true, readOnly: true }),
    ],
    defaultSort: { field: 'startDate', dir: 'desc' },
  },
  {
    key: 'examSubjects', label: 'Exam papers', singular: 'Exam paper', module: 'exams', titleField: 'subjectId', nav: 'Exams',
    fields: [
      f('examId', 'Exam', 'ref', { ref: 'exams', required: true, list: true }),
      f('classId', 'Class', 'ref', { ref: 'classes', required: true, list: true }),
      f('subjectId', 'Subject', 'ref', { ref: 'subjects', required: true, list: true }),
      f('maxMarks', 'Max marks', 'number', { required: true, list: true, min: 1 }),
      f('passMarks', 'Pass marks', 'number', { list: true, min: 0 }),
      f('paperDate', 'Date', 'date', { list: true }),
    ],
  },
  {
    key: 'quizzes', label: 'Online tests', singular: 'Online test', module: 'exams', titleField: 'title', nav: 'Exams',
    fields: [
      f('sectionId', 'Class & section', 'ref', { ref: 'sections', required: true, list: true }),
      f('subjectId', 'Subject', 'ref', { ref: 'subjects', required: true, list: true }),
      f('title', 'Title', 'text', { required: true, list: true, search: true }),
      f('questions', 'Questions', 'json', { required: true, help: '[{"q":"2+2?","options":["3","4"],"answer":1}]' }),
      f('dueDate', 'Due date', 'date', { list: true }),
    ],
  },

  // ── HR & payroll ─────────────────────────────────────────
  {
    key: 'staff', label: 'Staff', singular: 'Staff member', module: 'hr', titleField: 'name', nav: 'Staff',
    fields: [
      f('employeeNo', 'Employee no.', 'text', { required: true, list: true, search: true }),
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('designation', 'Designation', 'text', { list: true, search: true }),
      f('department', 'Department', 'text', { list: true }),
      f('phone', 'Mobile', 'phone', { required: true, list: true, search: true }),
      f('email', 'Email', 'email'),
      f('joinDate', 'Joined on', 'date'),
      f('basicSalary', 'Basic salary (₹/month)', 'money', { min: 0 }),
      f('allowances', 'Allowances (₹/month)', 'money', { min: 0 }),
      f('pfApplicable', 'PF applicable', 'boolean'),
      f('bankAccount', 'Bank account (last 4)', 'text', { help: 'Store only the last 4 digits here' }),
      f('status', 'Status', 'select', { options: ['active', 'left'], list: true }),
    ],
    defaultSort: { field: 'name', dir: 'asc' },
  },
  {
    key: 'leaveTypes', label: 'Leave types', singular: 'Leave type', module: 'hr', titleField: 'name', nav: 'Staff',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true }),
      f('annualQuota', 'Days per year', 'number', { required: true, list: true, min: 0 }),
      f('paid', 'Paid leave', 'boolean', { list: true }),
    ],
  },

  // ── Transport ────────────────────────────────────────────
  {
    key: 'vehicles', label: 'Vehicles', singular: 'Vehicle', module: 'transport', titleField: 'regNo', nav: 'Transport',
    fields: [
      f('regNo', 'Registration no.', 'text', { required: true, list: true, search: true }),
      f('capacity', 'Seats', 'number', { list: true, min: 1 }),
      f('driverName', 'Driver', 'text', { list: true, search: true }),
      f('driverPhone', 'Driver mobile', 'phone', { list: true }),
      f('gpsDeviceId', 'GPS device id', 'text'),
    ],
  },
  {
    key: 'routes', label: 'Routes', singular: 'Route', module: 'transport', titleField: 'name', nav: 'Transport',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('vehicleId', 'Vehicle', 'ref', { ref: 'vehicles', list: true }),
      f('annualFee', 'Annual fee (₹)', 'money', { list: true, min: 0 }),
    ],
  },
  {
    key: 'stops', label: 'Stops', singular: 'Stop', module: 'transport', titleField: 'name', nav: 'Transport',
    fields: [
      f('routeId', 'Route', 'ref', { ref: 'routes', required: true, list: true }),
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('sortOrder', 'Order', 'number', { list: true }),
      f('pickupTime', 'Pickup time', 'time', { list: true }),
      f('lat', 'Latitude', 'number'),
      f('lng', 'Longitude', 'number'),
    ],
    defaultSort: { field: 'sortOrder', dir: 'asc' },
  },

  // ── Library ──────────────────────────────────────────────
  {
    key: 'books', label: 'Books', singular: 'Book', module: 'library', titleField: 'title', nav: 'Library',
    fields: [
      f('accessionNo', 'Accession no.', 'text', { required: true, list: true, search: true }),
      f('title', 'Title', 'text', { required: true, list: true, search: true }),
      f('author', 'Author', 'text', { list: true, search: true }),
      f('isbn', 'ISBN', 'text', { search: true }),
      f('category', 'Category', 'text', { list: true }),
      f('copies', 'Copies', 'number', { required: true, list: true, min: 0 }),
      f('available', 'Available', 'number', { list: true, readOnly: true }),
    ],
  },

  // ── Inventory ────────────────────────────────────────────
  {
    key: 'items', label: 'Inventory items', singular: 'Item', module: 'inventory', titleField: 'name', nav: 'Inventory',
    fields: [
      f('name', 'Name', 'text', { required: true, list: true, search: true }),
      f('category', 'Category', 'select', { options: ['uniform', 'books', 'stationery', 'asset', 'lab', 'other'], list: true }),
      f('unit', 'Unit', 'text', { list: true }),
      f('stock', 'In stock', 'number', { list: true, readOnly: true }),
      f('reorderLevel', 'Reorder level', 'number', { list: true, min: 0 }),
      f('price', 'Price (₹)', 'money', { list: true, min: 0 }),
    ],
  },

  // ── Hostel ───────────────────────────────────────────────
  {
    key: 'hostelRooms', label: 'Hostel rooms', singular: 'Room', module: 'hostel', titleField: 'roomNo', nav: 'Hostel',
    fields: [
      f('block', 'Block', 'text', { required: true, list: true }),
      f('roomNo', 'Room no.', 'text', { required: true, list: true, search: true }),
      f('capacity', 'Beds', 'number', { required: true, list: true, min: 1 }),
      f('kind', 'Type', 'select', { options: ['boys', 'girls', 'staff'], list: true }),
      f('occupied', 'Occupied', 'number', { list: true, readOnly: true }),
    ],
  },
];

export const RESOURCE_MAP: Record<string, ResourceDef> = Object.fromEntries(RESOURCES.map((r) => [r.key, r]));

export function getResource(key: string): ResourceDef | undefined {
  return RESOURCE_MAP[key];
}
