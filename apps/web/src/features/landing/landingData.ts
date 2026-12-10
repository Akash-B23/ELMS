// TODO: Replace with your real sales/demo contact email address before deploying.
export const LANDING_CONTACT_EMAIL = 'demo@elms-example.local';

export const DEMO_MAILTO_HREF = `mailto:${LANDING_CONTACT_EMAIL}?subject=${encodeURIComponent(
  'ELMS Demo Request',
)}&body=${encodeURIComponent(
  'Hello ELMS team,\n\nWe would like to schedule a walkthrough of the Enterprise Leave Management System.\n\nOrganization:\nTeam size:\nPreferred timing:\n',
)}`;

export interface NavAnchorLink {
  label: string;
  href: string;
}

export const HEADER_LINKS: NavAnchorLink[] = [
  { label: 'Features', href: '#features' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Roles', href: '#roles' },
  { label: 'Security', href: '#security' },
  { label: 'FAQ', href: '#faq' },
];

export interface ValuePropItem {
  title: string;
  description: string;
  iconName: 'inbox' | 'route' | 'scale';
}

export const VALUE_STRIP_ITEMS: ValuePropItem[] = [
  {
    title: 'One place for every request',
    description:
      'Employees check eligibility, submit full-day, half-day, hourly, or WFH requests, and track every status change in one workspace.',
    iconName: 'inbox',
  },
  {
    title: "Approvals that don't stall",
    description:
      'Single, sequential, and parallel approval chains route automatically with out-of-office delegation, clarifications, and SLA escalations.',
    iconName: 'route',
  },
  {
    title: 'Balances you can trust',
    description:
      'Every reservation, deduction, accrual, carry-forward, and cancellation reversal is recorded in an append-only balance ledger.',
    iconName: 'scale',
  },
];

export interface FeatureItem {
  title: string;
  description: string;
  iconName:
    | 'tags'
    | 'calculator'
    | 'gitBranch'
    | 'bellRing'
    | 'wallet'
    | 'calendarDays'
    | 'users'
    | 'fileSpreadsheet';
}

export const FEATURE_ITEMS: FeatureItem[] = [
  {
    title: 'Flexible leave types and versioned policies',
    description:
      'Configure paid, unpaid, WFH, and statutory categories alongside draft-to-active policy versions with submission snapshots.',
    iconName: 'tags',
  },
  {
    title: 'Clear leave calculation before you submit',
    description:
      'Preview working days, scheduled off days, holidays, sandwich rules, and projected balance impact prior to sending.',
    iconName: 'calculator',
  },
  {
    title: 'Single and multi-level approvals with delegation',
    description:
      'Route requests across reporting managers, department heads, or HR with time-bound delegations and self-approval guards.',
    iconName: 'gitBranch',
  },
  {
    title: 'Reminders and escalation',
    description:
      'Background SLA checks escalate overdue steps to designated backups while in-app and email notifications keep everyone updated.',
    iconName: 'bellRing',
  },
  {
    title: 'Balance ledger with accrual and carry-forward',
    description:
      'Track opening, accrued, reserved, consumed, and expired balances with prorated onboarding credits and year-end carry-forward.',
    iconName: 'wallet',
  },
  {
    title: 'Holiday and work-week calendars',
    description:
      'Support Mon–Fri, Mon–Sat, custom schedules, or rotating shifts paired with location holiday calendars and timezone rules.',
    iconName: 'calendarDays',
  },
  {
    title: 'Team calendar and overlap view',
    description:
      'Spot concurrent team absences before approving requests while respecting privacy controls on sensitive reasons and attachments.',
    iconName: 'users',
  },
  {
    title: 'Reports and CSV export',
    description:
      'Analyze leave utilization, department summaries, pending SLA queues, and encashment batches with one-click CSV or PDF export.',
    iconName: 'fileSpreadsheet',
  },
];

export interface HowItWorksStep {
  stepNumber: string;
  title: string;
  description: string;
}

export const HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    stepNumber: '01',
    title: 'Apply',
    description:
      'Choose a leave type and date range. ELMS checks your work calendar, holidays, and policy rules in real time before submission.',
  },
  {
    stepNumber: '02',
    title: 'Review & approve',
    description:
      'The request routes to the right manager, delegate, or multi-step chain with context, day breakdown, and SLA tracking.',
  },
  {
    stepNumber: '03',
    title: 'Balance updates',
    description:
      'Pending reservations release and convert into consumed days inside a locked database transaction, or reverse cleanly on cancellation.',
  },
  {
    stepNumber: '04',
    title: 'Everyone notified',
    description:
      'Employees and approvers receive in-app alerts and reliable background email updates without holding up the approval transaction.',
  },
];

export interface RoleTabItem {
  id: 'employee' | 'manager' | 'hr-admin' | 'super-admin';
  label: string;
  roleTitle: string;
  summary: string;
  capabilities: string[];
}

export const ROLE_TABS: RoleTabItem[] = [
  {
    id: 'employee',
    label: 'Employee',
    roleTitle: 'Self-service clarity for every team member',
    summary:
      'Employees apply for time off with transparent day calculations, monitor balances, and manage changes without chasing HR.',
    capabilities: [
      'Apply for full-day, half-day, hourly, or WFH leave with live balance and holiday previews',
      'Save drafts, attach supporting documents, reply to approver clarification requests, or withdraw pending leaves',
      'Cancel future approved leaves directly or submit date modification requests on approved leave',
      'Inspect personal calendars, location holidays, notification preferences, and the full balance transaction ledger',
      'Manage authenticator-app MFA and active sign-in sessions',
    ],
  },
  {
    id: 'manager',
    label: 'Manager',
    roleTitle: 'Faster team decisions with overlap context',
    summary:
      'Managers and approvers see who is out, review pending steps against SLA timers, and delegate authority when away.',
    capabilities: [
      'Monitor team availability today and upcoming absences over the next 14 days in Team Overview',
      'Approve, reject with a mandatory reason, or ask clarifying questions directly on queued requests and modifications',
      'Inspect team leave overlap schedules while sensitive employee reasons remain protected by permission scope',
      'Set date-bound approval delegations before traveling or taking leave',
      'Review team utilization, overlap reports, and pending SLA queues scoped to your reporting line',
    ],
  },
  {
    id: 'hr-admin',
    label: 'HR Admin',
    roleTitle: 'Configurable policy control and lifecycle accuracy',
    summary:
      'HR administrators manage policies, calendars, employee onboarding/offboarding, adjustments, and organization-wide reporting.',
    capabilities: [
      'Configure leave types, versioned leave policies, approval workflows, working shifts, and holiday calendars',
      'Onboard employees with prorated balances, process effective-dated transfers, offboard with impact previews, or rehire alumni',
      'Post audited ledger credits, debits, and reversals, approve encashments, and export payroll CSV batches',
      'Run idempotent accrual, year-end carry-forward, and mid-year expiry jobs',
      'Validate and import employees, opening balances, or holidays via CSV and XLSX bulk preview',
    ],
  },
  {
    id: 'super-admin',
    label: 'Super Admin',
    roleTitle: 'Organization governance, RBAC, and audit oversight',
    summary:
      'Super administrators govern tenant settings, role permissions, multi-organization boundaries, and immutable audit trails.',
    capabilities: [
      'Define custom roles and tune granular permission scopes across Self, Team, Department, Location, and Organization',
      'Inspect immutable audit logs capturing actor, action, target entity, timestamp, and request metadata',
      'Configure authentication security policies, lockout thresholds, session limits, leave year settings, and tenant SMTP',
      'Reassign stalled approvals or trigger SLA escalation checks alongside full HR and operational access',
    ],
  },
];

export interface SecurityItem {
  title: string;
  description: string;
  iconName: 'shieldCheck' | 'fileSearch' | 'building2' | 'lock' | 'mailCheck' | 'keyRound';
}

export const SECURITY_ITEMS: SecurityItem[] = [
  {
    title: 'Role-based permissions enforced on the server',
    description:
      'Every API endpoint verifies authenticated permissions and data scope on the backend rather than relying on UI menu visibility.',
    iconName: 'shieldCheck',
  },
  {
    title: 'Complete audit log',
    description:
      'System actions record actor, entity type, old and new snapshots, reason, timestamp, and IP metadata with database update protection.',
    iconName: 'fileSearch',
  },
  {
    title: 'Separate data per organization',
    description:
      'Tenant-scoped tables isolate every query and mutation by organization context so organizations never read or modify each other’s data.',
    iconName: 'building2',
  },
  {
    title: 'Append-only balance ledger',
    description:
      'Balance transaction rows are never deleted or overwritten; database triggers and services allow corrections only through reversal entries.',
    iconName: 'lock',
  },
  {
    title: 'Email failures never block a leave decision',
    description:
      'Leave submissions and approvals commit inside PostgreSQL first, then enqueue email notifications to BullMQ with retries and delivery logs.',
    iconName: 'mailCheck',
  },
  {
    title: 'Secure password handling',
    description:
      'Passwords use Argon2id hashing paired with lockout thresholds, rotating HttpOnly refresh cookies, CSRF tokens, and optional TOTP MFA.',
    iconName: 'keyRound',
  },
];

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-leave-types',
    question: 'Can leave types be customized?',
    answer:
      'Yes. ELMS includes 17 seeded enterprise leave and WFH types and lets HR admins create custom leave types with configurable codes, paid/unpaid status, half-day or hourly permissions, negative balance limits, backdating rules, and attachment thresholds.',
  },
  {
    id: 'faq-delegation',
    question: 'Can managers delegate approvals?',
    answer:
      'Yes. Managers and Super Admins can create active date-range delegations to a chosen colleague. While active, new approval steps route to the delegate, self-approval remains blocked, and delegations can be revoked early at any time.',
  },
  {
    id: 'faq-cancellation',
    question: 'What happens to the balance on cancellation?',
    answer:
      'Withdrawing a pending request releases any reserved balance back to available balance. Cancelling a future approved leave restores the consumed days via an append-only ledger reversal entry; ongoing or past leave cancellations route through approver confirmation first.',
  },
  {
    id: 'faq-holidays',
    question: 'How are holidays handled?',
    answer:
      'Holiday calendars assign public, regional, or company holidays (including half-day holidays) to locations and teams. Standard holidays inside a leave range count as zero working days unless a policy enables sandwich rules for intervening non-working days.',
  },
  {
    id: 'faq-bulk-import',
    question: 'Can HR import employees in bulk?',
    answer:
      'Yes. HR Admins can upload CSV or XLSX files for employees, employee updates, opening balances, or holidays, review row-by-row validation and duplicate checks with downloadable error reports, and commit only valid rows.',
  },
  {
    id: 'faq-multi-tenant',
    question: 'Is data separated between organizations?',
    answer:
      'Yes. Every tenant-owned record carries an organization identifier, and Express middleware plus service queries enforce organization isolation from the authenticated session context.',
  },
];

export const HERO_SAMPLE_BALANCES = [
  { label: 'Annual Leave', available: '14.0 d', meta: '18.0 entitled · 4.0 used', pct: 78 },
  { label: 'Casual Leave', available: '6.5 d', meta: '8.0 entitled · 1.5 used', pct: 81 },
  { label: 'Sick Leave', available: '9.0 d', meta: '10.0 entitled · 1.0 used', pct: 90 },
];

export const PRODUCT_PREVIEW_METADATA = {
  dashboard: {
    title: 'Employee & Manager Overview',
    caption: 'Live leave balances, pending requests, upcoming holidays, and quick workspace actions.',
  },
  apply: {
    title: 'Apply Leave with Live Calculation Preview',
    caption: 'Working days, weekends, holidays, sandwich detection, and balance impact computed before submit.',
  },
  approvals: {
    title: 'Pending Approvals Queue',
    caption: 'Multi-step routing, SLA countdowns, clarification comments, and atomic approval or rejection.',
  },
};
