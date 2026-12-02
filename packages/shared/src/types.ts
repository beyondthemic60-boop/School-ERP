import type { Permission, Role } from './permissions';

export interface AuthUser {
  id: string;
  schoolId: string;
  name: string;
  email: string | null;
  phone: string | null;
  roles: Role[];
  permissions: Permission[];
  staffId: string | null;
  guardianId: string | null;
  studentId: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiError {
  error: string;
  details?: unknown;
}

export interface DashboardSummary {
  date: string;
  students: { total: number; present: number; absent: number; late: number; marked: number; sectionsPending: number };
  staff: { total: number; present: number; onLeave: number };
  fees: { collectedThisMonth: number; dueThisMonth: number; outstanding: number; overdue30Count: number };
  approvals: { leave: number; concessions: number; marks: number };
  attendanceWeek: { date: string; percent: number | null }[];
  overdue: { studentId: string; name: string; section: string; amount: number; daysOverdue: number }[];
  upcoming: { id: string; title: string; startDate: string; kind: string | null }[];
}

export interface ChildSummary {
  student: { id: string; name: string; section: string; rollNo: number | null; admissionNo: string };
  today: { status: 'P' | 'A' | 'L' | 'H' | null; markedAt: string | null };
  attendancePercent: number | null;
  feesDue: { total: number; nextDueDate: string | null };
  homework: { id: string; title: string; subject: string; dueDate: string; submitted: boolean }[];
  notices: { id: string; title: string; publishedAt: string; read: boolean }[];
}
