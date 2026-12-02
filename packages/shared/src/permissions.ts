/**
 * Role-based access control shared by the API (enforcement) and the clients (hiding UI).
 * A permission is "<module>:<action>". "*" grants every permission.
 */

export const MODULES = [
  'setup',
  'users',
  'admissions',
  'students',
  'attendance',
  'fees',
  'communication',
  'timetable',
  'academics',
  'exams',
  'hr',
  'payroll',
  'transport',
  'library',
  'inventory',
  'hostel',
  'reports',
  'audit',
] as const;
export type Module = (typeof MODULES)[number];

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;
export type Action = (typeof ACTIONS)[number];

export type Permission = `${Module}:${Action}` | '*';

export const ROLES = [
  'super_admin',
  'principal',
  'office_admin',
  'accountant',
  'teacher',
  'parent',
  'student',
  'transport_manager',
  'librarian',
  'hostel_warden',
  'store_keeper',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super Admin',
  principal: 'Principal',
  office_admin: 'Office Admin',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
  transport_manager: 'Transport Manager',
  librarian: 'Librarian',
  hostel_warden: 'Hostel Warden',
  store_keeper: 'Store Keeper',
};

const all = (m: Module): Permission[] => ACTIONS.map((a) => `${m}:${a}` as Permission);
const view = (...ms: Module[]): Permission[] => ms.map((m) => `${m}:view` as Permission);

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: ['*'],
  principal: [
    ...MODULES.flatMap((m) => [`${m}:view`, `${m}:approve`, `${m}:export`] as Permission[]),
    'communication:create',
    'communication:edit',
    'admissions:create',
    'admissions:edit',
  ],
  office_admin: [
    ...all('admissions'),
    ...all('students'),
    ...all('communication'),
    ...all('timetable'),
    'attendance:view',
    'attendance:create',
    'attendance:edit',
    ...view('setup', 'fees', 'exams', 'transport', 'hr', 'reports'),
    'reports:export',
  ],
  accountant: [
    ...all('fees'),
    ...all('payroll'),
    ...all('inventory'),
    ...view('students', 'hr', 'transport', 'hostel', 'reports', 'setup'),
    'reports:export',
  ],
  teacher: [
    ...view('students', 'timetable', 'setup', 'communication', 'hr'),
    'attendance:view',
    'attendance:create',
    'attendance:edit',
    ...all('academics'),
    'exams:view',
    'exams:create',
    'exams:edit',
    'communication:create',
    'hr:create', // own leave requests
  ],
  parent: [], // parents are scoped by guardian links, see API "family" routes
  student: [],
  transport_manager: [...all('transport'), ...view('students')],
  librarian: [...all('library'), ...view('students')],
  hostel_warden: [...all('hostel'), ...view('students')],
  store_keeper: [...all('inventory')],
};

export function permissionsFor(roles: Role[]): Set<Permission> {
  const set = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r] ?? []) set.add(p);
  return set;
}

export function can(perms: Set<Permission> | Permission[], perm: Permission): boolean {
  const s = perms instanceof Set ? perms : new Set(perms);
  return s.has('*') || s.has(perm);
}

/** Family roles use the mobile app's Family mode; everyone else uses Staff mode. */
export const isFamilyRole = (r: Role) => r === 'parent' || r === 'student';
