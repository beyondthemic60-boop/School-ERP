/**
 * Per-resource rules applied by the generic CRUD router: defaults, ownership and
 * cross-record checks that plain field validation can't express.
 */
import { and, eq, ne } from 'drizzle-orm';
import type { Request } from 'express';
import { db, schema } from '../db';
import { hasPerm } from '../lib/auth';
import { badRequest, conflict, forbidden } from '../lib/errors';

type Values = Record<string, unknown>;
interface Hook {
  beforeCreate?: (v: Values, req: Request) => Promise<Values> | Values;
  beforeUpdate?: (v: Values, existing: Values, req: Request) => Promise<Values> | Values;
  beforeDelete?: (existing: Values, req: Request) => Promise<void> | void;
}

const VALID_ROLES = new Set([
  'super_admin', 'principal', 'office_admin', 'accountant', 'teacher', 'parent', 'student',
  'transport_manager', 'librarian', 'hostel_warden', 'store_keeper',
]);

export const HOOKS: Record<string, Hook> = {
  users: {
    beforeCreate: (v, req) => {
      checkRoles(v.roles, req);
      return { ...v, roles: v.roles ?? [] };
    },
    beforeUpdate: (v, _e, req) => {
      if (v.roles !== undefined) checkRoles(v.roles, req);
      return v;
    },
    beforeDelete: (e, req) => {
      if (e.id === req.user?.id) throw badRequest('You cannot delete your own account');
    },
  },

  academicYears: {
    beforeCreate: async (v, req) => {
      if (v.isCurrent) await clearCurrentYear(req.user!.schoolId);
      return v;
    },
    beforeUpdate: async (v, _e, req) => {
      if (v.isCurrent) await clearCurrentYear(req.user!.schoolId);
      return v;
    },
  },

  enquiries: { beforeCreate: (v) => ({ stage: 'new', ...v }) },

  students: { beforeCreate: (v) => ({ status: 'active', ...v }) },

  leaveRequests: {
    beforeCreate: (v, req) => {
      const u = req.user!;
      if (v.kind === 'staff') {
        // staff without HR edit rights may only request leave for themselves
        if (!hasPerm(req, 'hr:edit')) {
          if (!u.staffId) throw forbidden('Only staff can request staff leave');
          v.staffId = u.staffId;
        }
        if (!v.staffId) throw badRequest('Choose a staff member');
      } else {
        if (!v.studentId) throw badRequest('Choose a student');
      }
      if (String(v.toDate) < String(v.fromDate)) throw badRequest('End date is before start date');
      return { ...v, status: 'pending', requestedBy: u.id };
    },
    beforeUpdate: (v, e) => {
      if (e.status !== 'pending') throw conflict('This request has already been decided');
      return v;
    },
  },

  concessions: { beforeCreate: (v) => ({ ...v, status: 'pending' }) },

  exams: {
    beforeCreate: (v) => ({ ...v, status: 'draft' }),
    beforeUpdate: (v, e) => {
      if (e.status === 'published') throw conflict('Published exams cannot be edited');
      return v;
    },
  },

  books: {
    beforeCreate: (v) => ({ ...v, available: v.copies ?? 1 }),
    beforeUpdate: async (v, e) => {
      if (v.copies !== undefined) {
        const issued = Number(e.copies) - Number(e.available);
        if (Number(v.copies) < issued) throw badRequest(`${issued} copies are issued; copies cannot be lower`);
        v.available = Number(v.copies) - issued;
      }
      return v;
    },
  },

  sections: {
    beforeCreate: async (v, req) => {
      const dup = await db.query.sections.findFirst({
        where: and(
          eq(schema.sections.schoolId, req.user!.schoolId),
          eq(schema.sections.classId, String(v.classId)),
          eq(schema.sections.name, String(v.name)),
        ),
      });
      if (dup) throw conflict('This section already exists for the class');
      return v;
    },
  },

  homework: { beforeCreate: (v, req) => ({ ...v, teacherId: req.user!.staffId }) },
  lessonPlans: { beforeCreate: (v, req) => ({ ...v, teacherId: req.user!.staffId }) },

  periods: {
    beforeCreate: (v) => {
      if (String(v.endTime) <= String(v.startTime)) throw badRequest('Period must end after it starts');
      return v;
    },
  },

  gradingScales: {
    beforeCreate: (v) => {
      checkBands(v.bands);
      return v;
    },
    beforeUpdate: (v) => {
      if (v.bands !== undefined) checkBands(v.bands);
      return v;
    },
  },

  quizzes: {
    beforeCreate: (v) => {
      checkQuestions(v.questions);
      return v;
    },
  },
};

function checkRoles(roles: unknown, req: Request) {
  if (!Array.isArray(roles) || roles.some((r) => !VALID_ROLES.has(String(r)))) throw badRequest('Unknown role');
  if (roles.includes('super_admin') && !req.user!.roles.includes('super_admin')) {
    throw forbidden('Only a Super Admin can grant Super Admin');
  }
}

async function clearCurrentYear(schoolId: string) {
  await db
    .update(schema.academicYears)
    .set({ isCurrent: false })
    .where(and(eq(schema.academicYears.schoolId, schoolId), ne(schema.academicYears.isCurrent, false)));
}

function checkBands(b: unknown) {
  if (!Array.isArray(b) || !b.length || b.some((x) => typeof x?.min !== 'number' || typeof x?.grade !== 'string')) {
    throw badRequest('Bands must be a list like [{"min":91,"grade":"A1"}]');
  }
}

function checkQuestions(q: unknown) {
  const ok =
    Array.isArray(q) &&
    q.length > 0 &&
    q.every(
      (x) =>
        typeof x?.q === 'string' &&
        Array.isArray(x.options) &&
        x.options.length >= 2 &&
        Number.isInteger(x.answer) &&
        x.answer >= 0 &&
        x.answer < x.options.length,
    );
  if (!ok) throw badRequest('Each question needs text, at least 2 options and the index of the right answer');
}
