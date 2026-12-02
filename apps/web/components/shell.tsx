'use client';
import { ROLE_LABELS, isFamilyRole, type Permission } from '@erp/shared';
import clsx from 'clsx';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bus,
  CalendarClock,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Home,
  IndianRupee,
  LibraryBig,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Settings,
  UserPlus,
  Users,
  BedDouble,
  Briefcase,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { useGet } from '@/lib/hooks';
import { Spinner } from './ui';

const NAV: { href: string; label: string; icon: typeof Home; perm?: Permission }[] = [
  { href: '/dashboard', label: 'Dashboard', icon: Home },
  { href: '/admissions', label: 'Admissions', icon: UserPlus, perm: 'admissions:view' },
  { href: '/students', label: 'Students', icon: Users, perm: 'students:view' },
  { href: '/attendance', label: 'Attendance', icon: ClipboardCheck, perm: 'attendance:view' },
  { href: '/fees', label: 'Fees', icon: IndianRupee, perm: 'fees:view' },
  { href: '/exams', label: 'Exams and results', icon: GraduationCap, perm: 'exams:view' },
  { href: '/timetable', label: 'Timetable', icon: CalendarClock, perm: 'timetable:view' },
  { href: '/academics', label: 'Homework and lessons', icon: BookOpen, perm: 'academics:view' },
  { href: '/communication', label: 'Communication', icon: Megaphone, perm: 'communication:view' },
  { href: '/staff', label: 'Staff and payroll', icon: Briefcase, perm: 'hr:view' },
  { href: '/transport', label: 'Transport', icon: Bus, perm: 'transport:view' },
  { href: '/library', label: 'Library', icon: LibraryBig, perm: 'library:view' },
  { href: '/inventory', label: 'Inventory', icon: Package, perm: 'inventory:view' },
  { href: '/hostel', label: 'Hostel', icon: BedDouble, perm: 'hostel:view' },
  { href: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports:view' },
  { href: '/settings', label: 'Settings', icon: Settings, perm: 'setup:view' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, school, ready, logout, can } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const inbox = useGet<{ unread: number }>(user ? '/api/communication/inbox' : null, { refetchInterval: 60_000 });

  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);
  useEffect(() => setMenuOpen(false), [path]);

  if (!ready || !user) return <Spinner />;
  if (user.roles.every(isFamilyRole)) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <FileText size={32} className="text-muted" />
        <p className="max-w-sm">Parent and student accounts use the SchoolOS mobile app.</p>
        <button className="text-accent-ink" onClick={logout}>
          Sign out
        </button>
      </main>
    );
  }

  const nav = NAV.filter((n) => !n.perm || can(n.perm));
  return (
    <div className="flex min-h-screen flex-wrap">
      <nav
        aria-label="Main"
        className={clsx(
          'flex-col gap-1 border-r border-line bg-white px-3 py-5 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:overflow-y-auto',
          menuOpen ? 'flex w-full' : 'hidden',
        )}
      >
        <div className="flex items-center gap-2.5 px-2.5 pb-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent font-bold text-white">S</div>
          <div className="min-w-0">
            <div className="font-bold">SchoolOS</div>
            <div className="truncate text-xs text-muted">{school?.name}</div>
          </div>
        </div>
        {nav.map((n) => {
          const active = path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? 'page' : undefined}
              className={clsx('flex items-center gap-2.5 rounded-lg px-3 py-2.5', active ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink hover:bg-canvas')}
            >
              <n.icon size={16} aria-hidden />
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="flex min-w-0 flex-[999_1_560px] flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-white px-4 py-3.5 lg:px-8">
          <button aria-label="Menu" className="rounded-lg border border-field p-2 lg:hidden" onClick={() => setMenuOpen((o) => !o)}>
            <Menu size={18} />
          </button>
          <div className="flex-1" />
          <Link href="/communication?tab=inbox" aria-label="Notifications" className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-field bg-white">
            <Bell size={18} />
            {!!inbox.data?.unread && (
              <span className="absolute -top-1 -right-1 rounded-full bg-bad px-1.5 text-[11px] font-semibold text-white">{inbox.data.unread}</span>
            )}
          </Link>
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 rounded-full bg-line" aria-hidden />
            <div className="hidden sm:block">
              <div className="font-semibold">{user.name}</div>
              <div className="text-xs text-muted">{user.roles.map((r) => ROLE_LABELS[r]).join(', ')}</div>
            </div>
          </div>
          <button aria-label="Sign out" title="Sign out" onClick={logout} className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-canvas">
            <LogOut size={18} />
          </button>
        </header>
        <main className="flex flex-col gap-6 p-4 lg:px-8 lg:py-7">{children}</main>
      </div>
    </div>
  );
}
