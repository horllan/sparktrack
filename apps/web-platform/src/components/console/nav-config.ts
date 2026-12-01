import type { ComponentType } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CalendarRange,
  ClipboardCheck,
  FileCheck,
  FolderKanban,
  Gauge,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  LifeBuoy,
  Network,
  PlayCircle,
  Server,
  ShieldCheck,
  UserPlus,
  UsersRound,
} from '@sparktrack/ui';

export type ConsoleRole = 'admin' | 'school' | 'mentor' | 'parent' | 'student';

export interface ConsoleNavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; size?: number }>;
  /** Short hint shown in the command palette. */
  hint?: string;
}

export interface ConsoleNavSection {
  title: string;
  items: ConsoleNavItem[];
}

export interface ConsoleRoleConfig {
  role: ConsoleRole;
  product: string;
  workspace: string;
  /** Operator roles default to dark; family-facing roles default to light. */
  defaultTheme: 'dark' | 'light';
  sections: ConsoleNavSection[];
}

export const CONSOLE_ROLES: Record<ConsoleRole, ConsoleRoleConfig> = {
  admin: {
    role: 'admin',
    product: 'Operations Console',
    workspace: 'SparkTrack HQ',
    defaultTheme: 'dark',
    sections: [
      {
        title: 'Monitor',
        items: [
          { href: '/admin/dashboard?tab=overview', label: 'Overview', icon: Gauge, hint: 'KPIs and activity' },
          { href: '/admin/dashboard?tab=staging', label: 'System health', icon: Server, hint: 'Services, providers, API keys' },
          { href: '/admin/dashboard?tab=tickets', label: 'Support queue', icon: LifeBuoy, hint: 'Open tickets' },
        ],
      },
      {
        title: 'Programmes',
        items: [
          { href: '/admin/dashboard?tab=cohorts', label: 'Cohorts', icon: CalendarRange, hint: 'Create and track cohorts' },
          { href: '/admin/dashboard?tab=enrolment', label: 'Enrolment & mentors', icon: UserPlus, hint: 'Enrol learners, assign mentors' },
          { href: '/admin/dashboard?tab=partners', label: 'Schools & partners', icon: Building2, hint: 'Organisations and invitations' },
        ],
      },
      {
        title: 'Intelligence',
        items: [
          { href: '/admin/dashboard?tab=graph', label: 'Skills catalogue', icon: Network, hint: 'Capability graph' },
          { href: '/demo', label: 'Product demo', icon: PlayCircle, hint: 'Guided tour' },
        ],
      },
    ],
  },
  school: {
    role: 'school',
    product: 'School Console',
    workspace: 'School workspace',
    defaultTheme: 'dark',
    sections: [
      {
        title: 'School',
        items: [
          { href: '/school/dashboard', label: 'Overview', icon: LayoutDashboard, hint: 'Learners and cohort progress' },
          { href: '/p/demo', label: 'Verify a portfolio', icon: ShieldCheck, hint: 'Check a shared portfolio' },
          { href: '/demo?role=school', label: 'School demo', icon: PlayCircle },
        ],
      },
    ],
  },
  mentor: {
    role: 'mentor',
    product: 'Mentor Console',
    workspace: 'Mentor workspace',
    defaultTheme: 'dark',
    sections: [
      {
        title: 'Review',
        items: [
          { href: '/mentor/dashboard', label: 'Review queue', icon: ClipboardCheck, hint: 'Verify learner evidence' },
          { href: '/demo?role=mentor', label: 'Mentor demo', icon: PlayCircle },
        ],
      },
    ],
  },
  parent: {
    role: 'parent',
    product: 'Family Hub',
    workspace: 'Family',
    defaultTheme: 'light',
    sections: [
      {
        title: 'Family',
        items: [
          { href: '/parent/dashboard', label: 'My children', icon: HeartHandshake, hint: 'Progress and reports' },
          { href: '/parent/consent', label: 'Consent & privacy', icon: ShieldCheck, hint: 'Approve or withdraw consent' },
          { href: '/demo?role=parent', label: 'Parent demo', icon: PlayCircle },
        ],
      },
    ],
  },
  student: {
    role: 'student',
    product: 'My Workspace',
    workspace: 'Learner',
    defaultTheme: 'light',
    sections: [
      {
        title: 'Learn',
        items: [
          { href: '/student/dashboard', label: 'Home', icon: GraduationCap, hint: 'Projects and skills' },
          { href: '/student/portfolio', label: 'My portfolio', icon: FolderKanban, hint: 'Share verified work' },
          { href: '/student/onboarding', label: 'Profile setup', icon: BookOpen },
        ],
      },
    ],
  },
};

/** Routes rendered inside the console shell (everything else keeps the public site chrome). */
export function consoleRoleForPath(pathname: string): ConsoleRole | null {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/school')) return 'school';
  if (pathname.startsWith('/mentor')) return 'mentor';
  if (pathname === '/parent/dashboard' || pathname.startsWith('/parent/dashboard/')) return 'parent';
  if (pathname === '/student/dashboard' || pathname.startsWith('/student/dashboard/')) return 'student';
  return null;
}

export const GLOBAL_COMMANDS: ConsoleNavItem[] = [
  { href: '/', label: 'Public site', icon: Activity },
  { href: '/demo', label: 'Interactive demo', icon: PlayCircle },
  { href: '/legal', label: 'Privacy & terms', icon: FileCheck },
  { href: '/contact', label: 'Contact support', icon: UsersRound },
  { href: '/survey', label: 'Project discovery survey', icon: BarChart3 },
  { href: '/student/portfolio', label: 'Portfolio', icon: Award },
];
