/**
 * Demo data: "Greenfield Public School" with ~500 students, 30 staff, fees, attendance,
 * exams, timetable, transport, library, inventory and hostel. Wipes the database first.
 *
 *   pnpm db:seed
 *
 * Logins (password for all staff: Password@123)
 *   admin@greenfield.school      Super Admin
 *   principal@greenfield.school  Principal
 *   office@greenfield.school     Office Admin
 *   accounts@greenfield.school   Accountant
 *   priya.nair@greenfield.school Teacher (class teacher of Grade 8 B)
 *   Parent (OTP login): 98765 43210 — Ananya Sharma (8 B) and Aarav Sharma (4 A)
 */
import { CBSE_BANDS, todayISO } from '@erp/shared';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { generateForStructure, settleLines } from '../lib/fees';
import { db, pool, schema } from './index';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');

// deterministic random
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00`);
  d.setDate(d.getDate() + n);
  return iso(d);
};

const BOYS = ['Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Reyansh', 'Ishaan', 'Kabir', 'Rohan', 'Vikram', 'Dev', 'Nikhil', 'Om', 'Pranav', 'Neel', 'Arnav', 'Mohammed', 'Rahul', 'Siddharth', 'Karthik', 'Yash'];
const GIRLS = ['Ananya', 'Diya', 'Ishita', 'Kavya', 'Meera', 'Riya', 'Sara', 'Tara', 'Zara', 'Aanya', 'Sana', 'Tanvi', 'Aditi', 'Pooja', 'Nisha', 'Lakshmi', 'Fatima', 'Sneha', 'Priya', 'Divya'];
const SURNAMES = ['Sharma', 'Mehta', 'Reddy', 'Das', 'Khan', 'Singh', 'Patel', 'Gupta', 'Iyer', 'Nair', 'Rao', 'Joshi', 'Kapoor', 'Menon', 'Verma', 'Bose', 'Pillai', 'Desai', 'Shah', 'Bhat'];
const FATHERS = ['Rakesh', 'Sunil', 'Imran', 'Harish', 'Vijay', 'Anil', 'Suresh', 'Manoj', 'Ravi', 'Sanjay', 'Ashok', 'Deepak'];

async function wipe() {
  const tables = await db.execute(sql`select tablename from pg_tables where schemaname = 'public' and tablename not like '__drizzle%'`);
  const names = (tables.rows as { tablename: string }[]).map((t) => `"${t.tablename}"`).join(', ');
  if (names) await db.execute(sql.raw(`truncate ${names} restart identity cascade`));
}

async function main() {
  console.log('Wiping database…');
  await wipe();
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const ayStart = Number(today.slice(5, 7)) >= 4 ? year : year - 1;
  const pw = await bcrypt.hash('Password@123', 10);

  const [school] = await db
    .insert(schema.schools)
    .values({
      name: 'Greenfield Public School',
      code: 'GPS',
      board: 'CBSE',
      address: '12 Lake Road, Bengaluru 560034',
      phone: '+91 80 4000 1234',
      email: 'office@greenfield.school',
      settings: { lowAttendanceThreshold: 75, receiptPrefix: 'GPS' },
    })
    .returning();
  const sid = school!.id;

  const [ay] = await db
    .insert(schema.academicYears)
    .values({ schoolId: sid, name: `${ayStart}–${String(ayStart + 1).slice(2)}`, startDate: `${ayStart}-04-01`, endDate: `${ayStart + 1}-03-31`, isCurrent: true })
    .returning();

  // ── Staff and logins ─────────────────────────────────────
  console.log('Staff…');
  const mkUser = async (name: string, email: string, roles: string[], phone: string) =>
    (await db.insert(schema.users).values({ schoolId: sid, name, email, phone, roles, passwordHash: pw }).returning())[0]!;
  const admin = await mkUser('School Admin', 'admin@greenfield.school', ['super_admin'], '+919000000001');
  const principalU = await mkUser('Dr. A. Rao', 'principal@greenfield.school', ['principal'], '+919000000002');
  const officeU = await mkUser('Meena Kulkarni', 'office@greenfield.school', ['office_admin'], '+919000000003');
  const accountsU = await mkUser('Ramesh Iyer', 'accounts@greenfield.school', ['accountant'], '+919000000004');
  const transportU = await mkUser('Joseph D’Souza', 'transport@greenfield.school', ['transport_manager'], '+919000000005');
  const libU = await mkUser('Kamala Devi', 'library@greenfield.school', ['librarian'], '+919000000006');

  const subjectNames = ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Computer Science', 'Kannada', 'Physical Education'];
  const subjects = await db.insert(schema.subjects).values(subjectNames.map((n, i) => ({ schoolId: sid, name: n, code: n.slice(0, 3).toUpperCase() + (i + 1) }))).returning();
  const subj = Object.fromEntries(subjects.map((s) => [s.name, s]));

  const teacherDefs: [string, string, string][] = [
    ['Priya Nair', 'priya.nair', 'Mathematics'],
    ['Rajesh Iyer', 'rajesh.iyer', 'Science'],
    ['Anita Desai', 'anita.desai', 'English'],
    ['Sunita Verma', 'sunita.verma', 'Hindi'],
    ['Farhan Ali', 'farhan.ali', 'Social Science'],
    ['Deepa Menon', 'deepa.menon', 'Computer Science'],
    ['Lakshmi Rao', 'lakshmi.rao', 'Kannada'],
    ['Vikas Thakur', 'vikas.thakur', 'Physical Education'],
    ['Neha Kapoor', 'neha.kapoor', 'Mathematics'],
    ['Arun Pillai', 'arun.pillai', 'Science'],
    ['Shalini Gupta', 'shalini.gupta', 'English'],
    ['Manoj Bhat', 'manoj.bhat', 'Social Science'],
    ['Rekha Shah', 'rekha.shah', 'Hindi'],
    ['Gopal Krishnan', 'gopal.krishnan', 'Mathematics'],
    ['Smita Joshi', 'smita.joshi', 'Science'],
    ['Kiran Bose', 'kiran.bose', 'English'],
    ['Usha Reddy', 'usha.reddy', 'Mathematics'],
    ['Imran Khan', 'imran.khan', 'Science'],
    ['Geeta Das', 'geeta.das', 'English'],
    ['Pooja Menon', 'pooja.menon', 'Social Science'],
  ];
  const teachers: { id: string; userId: string; subject: string; name: string }[] = [];
  let emp = 1;
  for (const [name, slug, subject] of teacherDefs) {
    const u = await mkUser(name, `${slug}@greenfield.school`, ['teacher'], `+9198450${String(10000 + emp).slice(-5)}`);
    const [st] = await db
      .insert(schema.staff)
      .values({ schoolId: sid, userId: u.id, employeeNo: `EMP${String(emp++).padStart(3, '0')}`, name, designation: `${subject} Teacher`, department: 'Academics', phone: u.phone!, email: u.email, joinDate: `${2015 + (emp % 8)}-06-01`, basicSalary: String(28000 + (emp % 6) * 3000), allowances: '8000', pfApplicable: true, bankAccount: String(1000 + emp * 37).slice(-4) })
      .returning();
    teachers.push({ id: st!.id, userId: u.id, subject, name });
  }
  const nonTeaching: [string, string, string, string | null][] = [
    ['Dr. A. Rao', 'Principal', 'Administration', principalU.id],
    ['Meena Kulkarni', 'Office Administrator', 'Administration', officeU.id],
    ['Ramesh Iyer', 'Accountant', 'Accounts', accountsU.id],
    ['Joseph D’Souza', 'Transport Manager', 'Transport', transportU.id],
    ['Kamala Devi', 'Librarian', 'Library', libU.id],
    ['Venkatesh', 'Driver', 'Transport', null],
    ['Shankar', 'Driver', 'Transport', null],
    ['Lalitha', 'Support staff', 'Housekeeping', null],
    ['Basavaraj', 'Security', 'Security', null],
    ['School Admin', 'IT Administrator', 'Administration', admin.id],
  ];
  for (const [name, designation, department, userId] of nonTeaching) {
    await db.insert(schema.staff).values({ schoolId: sid, userId, employeeNo: `EMP${String(emp++).padStart(3, '0')}`, name, designation, department, phone: `+9198451${String(10000 + emp).slice(-5)}`, joinDate: '2018-06-01', basicSalary: designation === 'Principal' ? '85000' : designation.includes('Driver') || department === 'Housekeeping' || department === 'Security' ? '14000' : '30000', allowances: designation === 'Principal' ? '20000' : '4000', pfApplicable: true });
  }
  await db.insert(schema.leaveTypes).values([
    { schoolId: sid, name: 'Casual leave', annualQuota: 12, paid: true },
    { schoolId: sid, name: 'Sick leave', annualQuota: 10, paid: true },
    { schoolId: sid, name: 'Leave without pay', annualQuota: 30, paid: false },
  ]);

  // ── Classes & sections ───────────────────────────────────
  console.log('Classes…');
  const classes = await db.insert(schema.classes).values(Array.from({ length: 10 }, (_, i) => ({ schoolId: sid, name: `Grade ${i + 1}`, sortOrder: i + 1 }))).returning();
  const sections: (typeof schema.sections.$inferSelect & { grade: number })[] = [];
  let tIdx = 0;
  for (const c of classes) {
    for (const name of ['A', 'B']) {
      const ct = c.name === 'Grade 8' && name === 'B' ? teachers[0]! : teachers[(tIdx++ % (teachers.length - 1)) + 1]!;
      const [s] = await db.insert(schema.sections).values({ schoolId: sid, classId: c.id, name, classTeacherId: ct.id, capacity: 40 }).returning();
      sections.push({ ...s!, grade: c.sortOrder });
    }
  }

  // ── Periods & timetable ──────────────────────────────────
  console.log('Timetable…');
  const times = [['08:00', '08:40'], ['08:40', '09:20'], ['09:30', '10:10'], ['10:10', '10:50'], ['11:10', '11:50'], ['11:50', '12:30'], ['13:10', '13:50'], ['13:50', '14:30']];
  const periods = await db.insert(schema.periods).values(times.map(([a, b], i) => ({ schoolId: sid, number: i + 1, startTime: a!, endTime: b! }))).returning();
  const busy = new Set<string>();
  // Priya's timetable is fixed below (8 B period 1 daily, 7 A and 9 A maths), so keep her out of the general pool
  const subjectTeachers = (s: string) => teachers.filter((t) => t.subject === s && t !== teachers[0]);
  for (const sec of sections.filter((s) => s.grade >= 6)) {
    for (let day = 1; day <= 6; day++) {
      for (const p of periods.slice(0, day === 6 ? 4 : 8)) {
        const sname = subjectNames[(p.number + day + sec.grade) % subjectNames.length]!;
        // Priya teaches Maths in 8B period 1 every day
        const candidates = sec.grade === 8 && sec.name === 'B' && p.number === 1 ? [teachers[0]!] : subjectTeachers(sname);
        const t = candidates.find((c) => !busy.has(`${c.id}:${day}:${p.id}`));
        if (!t) continue;
        busy.add(`${t.id}:${day}:${p.id}`);
        await db.insert(schema.timetableSlots).values({ schoolId: sid, sectionId: sec.id, day, periodId: p.id, subjectId: subj[sec.grade === 8 && sec.name === 'B' && p.number === 1 ? 'Mathematics' : sname]!.id, teacherId: t.id });
      }
    }
  }
  // Priya also teaches 7A and 9C-equivalent (9A) maths in periods 3 and 5
  for (const [grade, secName, pNo] of [[7, 'A', 3], [9, 'A', 5]] as const) {
    const sec = sections.find((s) => s.grade === grade && s.name === secName)!;
    for (let day = 1; day <= 5; day++) {
      const p = periods[pNo - 1]!;
      if (busy.has(`${teachers[0]!.id}:${day}:${p.id}`)) continue;
      await db.delete(schema.timetableSlots).where(sql`${schema.timetableSlots.sectionId} = ${sec.id} and ${schema.timetableSlots.day} = ${day} and ${schema.timetableSlots.periodId} = ${p.id}`);
      await db.insert(schema.timetableSlots).values({ schoolId: sid, sectionId: sec.id, day, periodId: p.id, subjectId: subj.Mathematics!.id, teacherId: teachers[0]!.id }).onConflictDoNothing();
      busy.add(`${teachers[0]!.id}:${day}:${p.id}`);
    }
  }

  // ── Transport ────────────────────────────────────────────
  console.log('Transport…');
  const vehicles = await db
    .insert(schema.vehicles)
    .values([
      { schoolId: sid, regNo: 'KA-01-AB-1234', capacity: 52, driverName: 'Venkatesh', driverPhone: '+919845112233' },
      { schoolId: sid, regNo: 'KA-01-AB-5678', capacity: 52, driverName: 'Shankar', driverPhone: '+919845445566' },
      { schoolId: sid, regNo: 'KA-03-CD-9012', capacity: 40, driverName: 'Ravi Kumar', driverPhone: '+919845778899' },
    ])
    .returning();
  const routeDefs = [
    { name: 'Route 1 · Koramangala', stops: [['Forum Mall', 12.9346, 77.6112, '07:10'], ['Sony Signal', 12.9367, 77.6245, '07:20'], ['St. John’s', 12.9306, 77.6198, '07:30']] },
    { name: 'Route 2 · HSR Layout', stops: [['HSR BDA Complex', 12.9116, 77.6389, '07:05'], ['Agara Lake', 12.9225, 77.6466, '07:15'], ['27th Main', 12.9149, 77.6458, '07:25']] },
    { name: 'Route 3 · Lake Road', stops: [['Lake Road', 12.9279, 77.6271, '07:25'], ['Jakkasandra', 12.9241, 77.6338, '07:35']] },
  ] as const;
  const allStops: string[] = [];
  for (const [i, r] of routeDefs.entries()) {
    const [route] = await db.insert(schema.routes).values({ schoolId: sid, name: r.name, vehicleId: vehicles[i]!.id, annualFee: '18000' }).returning();
    for (const [j, [name, lat, lng, t]] of r.stops.entries()) {
      const [s] = await db.insert(schema.stops).values({ schoolId: sid, routeId: route!.id, name, sortOrder: j + 1, lat, lng, pickupTime: t }).returning();
      allStops.push(s!.id);
    }
  }
  const lakeRoad = (await db.query.stops.findFirst({ where: eq(schema.stops.name, 'Lake Road') }))!;
  await db.insert(schema.vehicleLocations).values({ schoolId: sid, vehicleId: vehicles[2]!.id, lat: 12.9301, lng: 77.6225 });

  // ── Students & parents ───────────────────────────────────
  console.log('Students and parents…');
  const studentIds: { id: string; sectionId: string; grade: number; name: string }[] = [];
  let adm = 1;
  const { linkGuardian } = await import('../lib/family');
  for (const sec of sections) {
    const n = 22 + Math.floor(rnd() * 6);
    for (let r = 1; r <= n; r++) {
      const girl = rnd() < 0.5;
      const first = pick(girl ? GIRLS : BOYS);
      const last = pick(SURNAMES);
      const birthYear = ayStart - 5 - sec.grade;
      const [s] = await db
        .insert(schema.students)
        .values({
          schoolId: sid,
          admissionNo: `GPS-${birthYear + 6}-${String(adm++).padStart(4, '0')}`,
          firstName: first,
          lastName: last,
          dob: `${birthYear}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`,
          gender: girl ? 'female' : 'male',
          sectionId: sec.id,
          rollNo: r,
          house: pick(['Blue', 'Green', 'Red', 'Yellow']),
          bloodGroup: pick(['A+', 'B+', 'O+', 'AB+', 'O-']),
          address: `${Math.floor(rnd() * 200) + 1}, ${pick(['Koramangala', 'HSR Layout', 'BTM Layout', 'Indiranagar', 'Jayanagar'])}, Bengaluru`,
          transportStopId: rnd() < 0.22 ? pick(allStops) : null,
          admittedOn: `${birthYear + 6}-06-01`,
        })
        .returning();
      studentIds.push({ id: s!.id, sectionId: sec.id, grade: sec.grade, name: first });
      // ~60% of families have the app (a parent login); the rest are SMS-only guardians
      const phone = `+9199${String(10000000 + adm * 7919).slice(-8)}`;
      if (rnd() < 0.6) {
        await db.transaction((tx) => linkGuardian(tx, sid, s!.id, { name: `${pick(FATHERS)} ${last}`, phone, relation: 'father' }));
      } else {
        const [g] = await db.insert(schema.guardians).values({ schoolId: sid, name: `${pick(FATHERS)} ${last}`, phone, relation: 'father' }).returning();
        await db.insert(schema.studentGuardians).values({ studentId: s!.id, guardianId: g!.id, isPrimary: true });
      }
    }
  }
  // the demo family: Ananya (8B) and Aarav (4A)
  const s8b = sections.find((s) => s.grade === 8 && s.name === 'B')!;
  const s4a = sections.find((s) => s.grade === 4 && s.name === 'A')!;
  const [ananya] = await db
    .insert(schema.students)
    .values({ schoolId: sid, admissionNo: 'GPS-2019-0142', firstName: 'Ananya', lastName: 'Sharma', dob: `${ayStart - 13}-03-14`, gender: 'female', sectionId: s8b.id, rollNo: 30, house: 'Blue', bloodGroup: 'B+', address: '45, Lake Road, Bengaluru', transportStopId: lakeRoad.id, admittedOn: '2019-06-01' })
    .returning();
  const [aarav] = await db
    .insert(schema.students)
    .values({ schoolId: sid, admissionNo: 'GPS-2023-0311', firstName: 'Aarav', lastName: 'Sharma', dob: `${ayStart - 9}-08-02`, gender: 'male', sectionId: s4a.id, rollNo: 30, house: 'Blue', address: '45, Lake Road, Bengaluru', transportStopId: lakeRoad.id, admittedOn: '2023-06-01' })
    .returning();
  await db.transaction(async (tx) => {
    for (const kid of [ananya!, aarav!]) {
      await linkGuardian(tx, sid, kid.id, { name: 'Rakesh Sharma', phone: '9876543210', email: 'rakesh.sharma@example.com', relation: 'father', occupation: 'Engineer' });
      await linkGuardian(tx, sid, kid.id, { name: 'Pooja Sharma', phone: '9876543211', relation: 'mother' }, false);
    }
  });
  studentIds.push({ id: ananya!.id, sectionId: s8b.id, grade: 8, name: 'Ananya' }, { id: aarav!.id, sectionId: s4a.id, grade: 4, name: 'Aarav' });

  // ── Fees ─────────────────────────────────────────────────
  console.log('Fees…');
  const heads = await db.insert(schema.feeHeads).values(['Tuition', 'Lab', 'Activity', 'Exam'].map((name) => ({ schoolId: sid, name }))).returning();
  const head = Object.fromEntries(heads.map((h) => [h.name, h.id]));
  const termDates = [`${ayStart}-04-10`, `${ayStart}-08-10`, `${ayStart}-12-10`];
  for (const c of classes) {
    const tuition = 18000 + c.sortOrder * 1000;
    const [st] = await db.insert(schema.feeStructures).values({ schoolId: sid, name: `${c.name} fees ${ay!.name}`, academicYearId: ay!.id, classId: c.id }).returning();
    await db.insert(schema.feeInstallments).values(
      termDates.map((d, i) => ({
        schoolId: sid,
        structureId: st!.id,
        name: `Term ${i + 1}`,
        dueDate: d,
        amount: String(tuition + 4000),
        breakdown: [
          { headId: head.Tuition!, amount: tuition },
          { headId: head.Lab!, amount: 2500 },
          { headId: head.Activity!, amount: 1500 },
        ],
        lateFeePerDay: '10',
      })),
    );
    await db.transaction((tx) => generateForStructure(tx, sid, st!.id));
  }
  // pay: term 1 for ~95%, term 2 for ~80%, term 3 (if due) for ~55%
  const lines = await db.select().from(schema.studentFees).where(eq(schema.studentFees.schoolId, sid));
  const modes = ['upi', 'upi', 'card', 'netbanking', 'cash', 'cheque'];
  const pRate = [0.95, 0.8, 0.55];
  for (const l of lines) {
    if (l.studentId === ananya!.id && l.title === 'Term 3') continue; // demo: Ananya owes Term 3
    if (l.studentId === aarav!.id && l.title !== 'Term 1') continue;
    const idx = Number(l.title.slice(-1)) - 1;
    if (l.dueDate > addDays(today, 20)) continue;
    if (rnd() > pRate[idx]!) continue;
    const mode = pick(modes);
    const paidOn = addDays(l.dueDate, Math.floor(rnd() * 15) - 8);
    if (paidOn > today) continue; // not paid yet
    await db.transaction((tx) =>
      settleLines(tx, { schoolId: sid, studentId: l.studentId, lineIds: [l.id], mode, reference: mode === 'cheque' ? String(100000 + Math.floor(rnd() * 899999)) : null, collectedBy: accountsU.id, paidAt: new Date(`${paidOn}T${String(9 + Math.floor(rnd() * 7)).padStart(2, '0')}:15:00+05:30`) }),
    );
  }
  await db.insert(schema.concessions).values([
    { schoolId: sid, studentId: aarav!.id, name: 'Sibling discount 10%', kind: 'percent', value: '10', status: 'pending' },
    { schoolId: sid, studentId: studentIds[5]!.id, name: 'Staff ward', kind: 'percent', value: '50', status: 'pending' },
  ]);
  await db.insert(schema.expenses).values([
    { schoolId: sid, category: 'Electricity', amount: '48250', spentOn: addDays(today, -12), paidTo: 'BESCOM' },
    { schoolId: sid, category: 'Diesel', amount: '62000', spentOn: addDays(today, -9), paidTo: 'HP Petrol Pump' },
    { schoolId: sid, category: 'Lab supplies', amount: '18400', spentOn: addDays(today, -20), paidTo: 'Science House' },
    { schoolId: sid, category: 'Maintenance', amount: '9600', spentOn: addDays(today, -3), paidTo: 'Local contractor' },
  ]);

  // ── Attendance: last 12 school days ──────────────────────
  console.log('Attendance…');
  const schoolDays: string[] = [];
  for (let d = 1; schoolDays.length < 12; d++) {
    const day = addDays(today, -d);
    if (new Date(`${day}T00:00:00`).getDay() !== 0) schoolDays.push(day);
  }
  // also today for most sections (leave 3 unmarked so "pending" shows)
  const todayMarked = new Date(`${today}T00:00:00`).getDay() !== 0;
  for (const sec of sections) {
    const kids = studentIds.filter((s) => s.sectionId === sec.id);
    const days = [...schoolDays, ...(todayMarked && sec.grade !== 2 && !(sec.grade === 8 && sec.name === 'B') ? [today] : [])];
    for (const date of days) {
      const [sess] = await db.insert(schema.attendanceSessions).values({ schoolId: sid, sectionId: sec.id, date, takenBy: teachers[0]!.userId }).returning();
      await db.insert(schema.attendanceRecords).values(
        kids.map((k) => {
          const chronic = k.name.length % 11 === 0; // a few chronic absentees
          const r = rnd();
          return { sessionId: sess!.id, studentId: k.id, status: r < (chronic ? 0.3 : 0.05) ? 'A' : r < (chronic ? 0.35 : 0.08) ? 'L' : 'P' };
        }),
      );
    }
  }
  const allStaff = await db.select().from(schema.staff).where(eq(schema.staff.schoolId, sid));
  for (const date of [...schoolDays, ...(todayMarked ? [today] : [])]) {
    await db.insert(schema.staffAttendance).values(allStaff.map((s) => ({ schoolId: sid, staffId: s.id, date, status: rnd() < 0.05 ? 'A' : 'P', checkInAt: new Date(`${date}T07:${String(30 + Math.floor(rnd() * 25)).padStart(2, '0')}:00+05:30`), source: 'app' })));
  }
  const casual = (await db.query.leaveTypes.findFirst({ where: eq(schema.leaveTypes.name, 'Casual leave') }))!;
  await db.insert(schema.leaveRequests).values([
    { schoolId: sid, kind: 'staff', staffId: teachers[0]!.id, leaveTypeId: casual.id, fromDate: addDays(today, 1), toDate: addDays(today, 3), reason: 'Family function', status: 'pending', requestedBy: teachers[0]!.userId },
    { schoolId: sid, kind: 'staff', staffId: teachers[4]!.id, leaveTypeId: casual.id, fromDate: addDays(today, 5), toDate: addDays(today, 5), reason: 'Personal work', status: 'pending', requestedBy: teachers[4]!.userId },
    { schoolId: sid, kind: 'student', studentId: ananya!.id, fromDate: addDays(today, 7), toDate: addDays(today, 8), reason: 'Cousin’s wedding in Mysuru', status: 'pending' },
  ]);

  // ── Communication ────────────────────────────────────────
  console.log('Notices, events, homework…');
  await db.insert(schema.events).values([
    { schoolId: sid, title: 'Parent–teacher meeting (Grades 1–5)', kind: 'ptm', startDate: addDays(today, 4) },
    { schoolId: sid, title: 'Term 3 fee due', kind: 'fee_due', startDate: termDates[2]! > today ? termDates[2]! : addDays(today, 8) },
    { schoolId: sid, title: 'Half-yearly exams begin', kind: 'exam', startDate: addDays(today, 13) },
    { schoolId: sid, title: 'Annual Day', kind: 'event', startDate: addDays(today, 30) },
    { schoolId: sid, title: 'Christmas', kind: 'holiday', startDate: `${today.slice(0, 4)}-12-25` },
  ]);
  await db.insert(schema.notices).values([
    { schoolId: sid, title: 'Half-yearly exam schedule', body: `Exams for Grades 6–10 begin on ${addDays(today, 13)}. The full timetable and syllabus are attached.`, audience: { type: 'all' }, publishedBy: principalU.id },
    { schoolId: sid, title: 'PTM on Saturday', body: 'Please book a 10-minute slot between 9:00 am and 12:00 pm.', audience: { type: 'sections', ids: [s8b.id] }, publishedBy: teachers[0]!.userId },
    { schoolId: sid, title: 'Winter uniform', body: 'Students may wear the school sweater from Monday.', audience: { type: 'parents' }, publishedBy: officeU.id },
  ]);
  const hwDefs = [
    ['Mathematics', 'Exercise 6.2', 'Q1–Q10 in notebook', 1],
    ['English', 'Essay: My favourite festival', '300 words', 3],
    ['Science', 'Lab record: Refraction', 'Complete the observation table', 5],
  ] as const;
  for (const sec of sections.filter((s) => s.grade >= 6)) {
    for (const [sname, title, desc, due] of hwDefs) {
      const t = sname === 'Mathematics' && sec.id === s8b.id ? teachers[0]! : subjectTeachers(sname)[0] ?? teachers[0]!;
      await db.insert(schema.homework).values({ schoolId: sid, sectionId: sec.id, subjectId: subj[sname]!.id, teacherId: t.id, title, description: desc, dueDate: addDays(today, due) });
    }
  }
  const [hw8b] = await db.select().from(schema.homework).where(sql`${schema.homework.sectionId} = ${s8b.id}`).limit(1);
  const kids8b = studentIds.filter((s) => s.sectionId === s8b.id).slice(0, 12);
  await db.insert(schema.homeworkSubmissions).values(kids8b.map((k) => ({ homeworkId: hw8b!.id, studentId: k.id, text: 'Done — photo attached', status: 'submitted' })));
  for (const sec of sections.filter((s) => s.grade >= 6)) {
    for (const [i, topic] of ['Rational numbers', 'Linear equations', 'Quadrilaterals', 'Data handling', 'Squares and square roots'].entries()) {
      await db.insert(schema.lessonPlans).values({ schoolId: sid, sectionId: sec.id, subjectId: subj.Mathematics!.id, topic, plannedDate: addDays(today, (i - 3) * 7), status: i < 3 ? 'done' : i === 3 ? 'in_progress' : 'planned' });
    }
  }
  await db.insert(schema.studyMaterials).values(classes.slice(5).map((c) => ({ schoolId: sid, classId: c.id, subjectId: subj.Mathematics!.id, title: `${c.name} Mathematics — NCERT textbook`, url: 'https://ncert.nic.in/textbook.php' })));

  // ── Exams ────────────────────────────────────────────────
  console.log('Exams…');
  const [scale] = await db.insert(schema.gradingScales).values({ schoolId: sid, name: 'CBSE 9-point', bands: CBSE_BANDS }).returning();
  const [term1] = await db
    .insert(schema.exams)
    .values({ schoolId: sid, academicYearId: ay!.id, name: 'Term 1 examination', term: 'Term 1', startDate: `${ayStart}-09-15`, endDate: `${ayStart}-09-25`, gradingScaleId: scale!.id, status: 'published', publishedAt: new Date(`${ayStart}-10-05T10:00:00+05:30`) })
    .returning();
  const [half] = await db
    .insert(schema.exams)
    .values({ schoolId: sid, academicYearId: ay!.id, name: 'Half-yearly examination', term: 'Term 2', startDate: addDays(today, 13), endDate: addDays(today, 22), gradingScaleId: scale!.id, marksDeadline: addDays(today, 30), status: 'entry' })
    .returning();
  const coreSubjects = ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science'];
  for (const c of classes.filter((x) => x.sortOrder >= 6)) {
    for (const sname of coreSubjects) {
      const [p1] = await db.insert(schema.examSubjects).values({ schoolId: sid, examId: term1!.id, classId: c.id, subjectId: subj[sname]!.id, maxMarks: 80, passMarks: 27 }).returning();
      await db.insert(schema.examSubjects).values({ schoolId: sid, examId: half!.id, classId: c.id, subjectId: subj[sname]!.id, maxMarks: 80, passMarks: 27, paperDate: addDays(today, 13 + coreSubjects.indexOf(sname) * 2) });
      const kids = studentIds.filter((s) => sections.find((x) => x.id === s.sectionId)!.classId === c.id);
      await db.insert(schema.marks).values(
        kids.map((k) => {
          const ability = k.id === ananya!.id ? 0.88 : 0.45 + ((k.name.charCodeAt(0) + k.name.length) % 10) / 22;
          const m = Math.max(10, Math.min(80, Math.round(80 * ability + (rnd() - 0.5) * 16)));
          return { examSubjectId: p1!.id, studentId: k.id, marks: String(m), absent: false, enteredBy: teachers[0]!.userId };
        }),
      );
    }
  }
  await db.insert(schema.quizzes).values({
    schoolId: sid,
    sectionId: s8b.id,
    subjectId: subj.Mathematics!.id,
    title: 'Linear equations — quick check',
    dueDate: addDays(today, 6),
    questions: [
      { q: 'Solve: 2x + 3 = 11', options: ['x = 3', 'x = 4', 'x = 7'], answer: 1 },
      { q: 'Solve: x/5 = 3', options: ['x = 15', 'x = 8', 'x = 0.6'], answer: 0 },
      { q: 'If 3x − 7 = 2, then x =', options: ['1', '3', '9'], answer: 1 },
    ],
  });

  // ── Admissions pipeline ──────────────────────────────────
  const stages = ['new', 'new', 'new', 'contacted', 'contacted', 'visit_test', 'visit_test', 'offer', 'admitted', 'rejected'];
  const enquiryNames = ['Ishaan Verma', 'Meera Joshi', 'Kabir Malhotra', 'Tara Menon', 'Aditya Rao', 'Riya Kapoor', 'Dev Nair', 'Nikhil Bose', 'Zara Ali', 'Om Prakash', 'Saanvi Gupta', 'Advait Kulkarni', 'Myra Shetty', 'Vihaan Hegde'];
  await db.insert(schema.enquiries).values(
    enquiryNames.map((n, i) => ({
      schoolId: sid,
      childName: n,
      classId: classes[i % 10]!.id,
      parentName: `${pick(FATHERS)} ${n.split(' ')[1]}`,
      phone: `+9197${String(40000000 + i * 1311).slice(-8)}`,
      source: pick(['website', 'walk_in', 'referral', 'phone']),
      stage: stages[i % stages.length]!,
      followUpOn: i % 3 === 0 ? addDays(today, i % 5) : null,
      testScore: stages[i % stages.length] === 'visit_test' ? 60 + i : null,
      notes: i === 5 ? 'Transfer certificate pending from previous school' : null,
    })),
  );

  // ── Library, inventory, hostel ───────────────────────────
  console.log('Library, inventory, hostel…');
  const bookDefs = [['Wings of Fire', 'A. P. J. Abdul Kalam', 'Biography'], ['Malgudi Days', 'R. K. Narayan', 'Fiction'], ['The Story of My Experiments with Truth', 'M. K. Gandhi', 'Biography'], ['Panchatantra', 'Vishnu Sharma', 'Stories'], ['The Jungle Book', 'Rudyard Kipling', 'Fiction'], ['A Brief History of Time', 'Stephen Hawking', 'Science'], ['Discovery of India', 'Jawaharlal Nehru', 'History'], ['Gitanjali', 'Rabindranath Tagore', 'Poetry']];
  const books = await db.insert(schema.books).values(bookDefs.map(([title, author, category], i) => ({ schoolId: sid, accessionNo: `LIB-${String(1001 + i)}`, title: title!, author, category, copies: 4, available: 4 }))).returning();
  for (const [i, b] of books.slice(0, 4).entries()) {
    await db.update(schema.books).set({ available: 3 }).where(eq(schema.books.id, b.id));
    await db.insert(schema.bookIssues).values({ schoolId: sid, bookId: b.id, studentId: studentIds[i * 40]!.id, issuedOn: addDays(today, -20 + i * 3), dueOn: addDays(today, -6 + i * 4) });
  }
  await db.insert(schema.items).values([
    { schoolId: sid, name: 'Uniform shirt (size 28)', category: 'uniform', unit: 'pcs', stock: 42, reorderLevel: 20, price: '450' },
    { schoolId: sid, name: 'Uniform trousers (size 28)', category: 'uniform', unit: 'pcs', stock: 12, reorderLevel: 20, price: '550' },
    { schoolId: sid, name: 'Grade 8 textbook set', category: 'books', unit: 'sets', stock: 8, reorderLevel: 10, price: '2400' },
    { schoolId: sid, name: 'Whiteboard markers', category: 'stationery', unit: 'boxes', stock: 30, reorderLevel: 10, price: '180' },
    { schoolId: sid, name: 'Projector', category: 'asset', unit: 'pcs', stock: 14, reorderLevel: 0, price: '42000' },
  ]);
  const rooms = await db
    .insert(schema.hostelRooms)
    .values([
      { schoolId: sid, block: 'A', roomNo: 'A-101', capacity: 4, kind: 'boys' },
      { schoolId: sid, block: 'A', roomNo: 'A-102', capacity: 4, kind: 'boys' },
      { schoolId: sid, block: 'B', roomNo: 'B-101', capacity: 4, kind: 'girls' },
      { schoolId: sid, block: 'B', roomNo: 'B-102', capacity: 4, kind: 'girls' },
    ])
    .returning();
  const boarders = studentIds.filter((s) => s.grade >= 9).slice(0, 6);
  for (const [i, b] of boarders.entries()) {
    const room = rooms[i % 2 === 0 ? 0 : 2]!;
    await db.insert(schema.hostelAllocations).values({ schoolId: sid, roomId: room.id, studentId: b.id, fromDate: `${ayStart}-06-01` });
    await db.update(schema.hostelRooms).set({ occupied: sql`${schema.hostelRooms.occupied} + 1` }).where(eq(schema.hostelRooms.id, room.id));
  }

  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(schema.students)) as [{ n: number }];
  console.log(`\nSeeded ${school!.name}: ${n} students, ${allStaff.length} staff.`);
  console.log('Staff login: principal@greenfield.school / Password@123');
  console.log('Parent login: mobile 9876543210 (OTP is printed by the API in development)');
}

await main();
await pool.end();
