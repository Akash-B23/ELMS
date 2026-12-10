import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldCheck } from 'lucide-react';
import { apiFetch, ApiClientError } from '../../lib/api-client';
import { useAuth } from './AuthContext';
import { Button, Card, Input, Label } from '../../components/ui/primitives';

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Email or Employee ID is required'),
  password: z.string().min(1, 'Password is required'),
  organizationSlug: z.string().trim().optional(),
});

const mfaSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app'),
});

function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white shadow-sm">
            EL
          </span>
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">ELMS</div>
            <div className="text-xs text-slate-500">Enterprise Leave Management</div>
          </div>
        </div>
        <Card className="p-6 sm:p-7">
          <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </Card>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login, verifyMfa } = useAuth();
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  const mfaForm = useForm<z.infer<typeof mfaSchema>>({
    resolver: zodResolver(mfaSchema),
  });

  const onLoginSubmit = async (values: z.infer<typeof loginSchema>) => {
    setErrorMsg(null);
    try {
      const res = await login(values.identifier, values.password, values.organizationSlug);
      if (res.mfaRequired && res.mfaToken) {
        setMfaToken(res.mfaToken);
        return;
      }
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to sign in');
    }
  };

  const onMfaSubmit = async (values: z.infer<typeof mfaSchema>) => {
    if (!mfaToken) return;
    setErrorMsg(null);
    try {
      await verifyMfa(mfaToken, values.code);
      navigate('/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Invalid MFA code');
    }
  };

  if (mfaToken) {
    return (
      <AuthLayout title="Two-Factor Verification" subtitle="Enter the 6-digit TOTP code from your authenticator app.">
        <form onSubmit={mfaForm.handleSubmit(onMfaSubmit)} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}
          <div>
            <Label htmlFor="mfa-code">Verification Code</Label>
            <Input id="mfa-code" placeholder="123456" maxLength={6} {...mfaForm.register('code')} />
            {mfaForm.formState.errors.code && (
              <p className="mt-1 text-xs text-rose-600">{mfaForm.formState.errors.code.message}</p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={mfaForm.formState.isSubmitting}>
            <ShieldCheck className="h-4 w-4" />
            {mfaForm.formState.isSubmitting ? 'Verifying...' : 'Verify & Sign In'}
          </Button>
          <Button type="button" variant="ghost" className="w-full" onClick={() => setMfaToken(null)}>
            Back to Sign In
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Sign in to ELMS" subtitle="Use your official email or employee ID.">
      <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4">
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
        <div>
          <Label htmlFor="identifier">Official Email or Employee ID</Label>
          <Input id="identifier" placeholder="employee@acme.local or EMP-0004" {...loginForm.register('identifier')} />
          {loginForm.formState.errors.identifier && (
            <p className="mt-1 text-xs text-rose-600">{loginForm.formState.errors.identifier.message}</p>
          )}
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" placeholder="••••••••" {...loginForm.register('password')} />
          {loginForm.formState.errors.password && (
            <p className="mt-1 text-xs text-rose-600">{loginForm.formState.errors.password.message}</p>
          )}
        </div>
        <div>
          <Label htmlFor="orgSlug">Organization Slug (optional)</Label>
          <Input id="orgSlug" placeholder="acme-enterprise" {...loginForm.register('organizationSlug')} />
        </div>
        <Button type="submit" className="w-full" disabled={loginForm.formState.isSubmitting}>
          {loginForm.formState.isSubmitting ? 'Signing in...' : 'Sign In'}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs">
        <Link to="/forgot-password" className="font-medium text-indigo-600 hover:underline">
          Forgot password?
        </Link>
        <Link to="/activate" className="font-medium text-indigo-600 hover:underline">
          Activate invite
        </Link>
        <Link to="/register" className="font-medium text-indigo-600 hover:underline">
          Self-register
        </Link>
      </div>
    </AuthLayout>
  );
}

const activateSchema = z.object({
  token: z.string().trim().min(16, 'Valid activation token required'),
  password: z.string().min(8, 'Minimum 8 characters'),
});

export function ActivatePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const form = useForm<z.infer<typeof activateSchema>>({
    resolver: zodResolver(activateSchema),
    defaultValues: { token: params.get('token') ?? '' },
  });

  const onSubmit = async (values: z.infer<typeof activateSchema>) => {
    setErrorMsg(null);
    try {
      await apiFetch('/auth/activate', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify(values),
      });
      setDone(true);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Activation failed');
    }
  };

  return (
    <AuthLayout title="Activate Account" subtitle="Set your password using your invitation token.">
      {done ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Account activated! You can now sign in.
          </div>
          <Button className="w-full" onClick={() => navigate('/login')}>
            Go to Sign In
          </Button>
        </div>
      ) : (
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}
          <div>
            <Label>Activation Token</Label>
            <Input {...form.register('token')} placeholder="Paste invite token" />
          </div>
          <div>
            <Label>New Password</Label>
            <Input type="password" {...form.register('password')} placeholder="At least 10 chars with mixed case, digit & symbol" />
          </div>
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? 'Activating...' : 'Activate Account'}
          </Button>
          <div className="text-center text-xs">
            <Link to="/login" className="text-indigo-600 hover:underline">
              Back to Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}

const forgotSchema = z.object({
  email: z.string().trim().email(),
  organizationSlug: z.string().trim().optional(),
});

export function ForgotPasswordPage() {
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);
  const form = useForm<z.infer<typeof forgotSchema>>({ resolver: zodResolver(forgotSchema) });

  const onSubmit = async (values: z.infer<typeof forgotSchema>) => {
    const res = await apiFetch<{ submitted: boolean; devResetToken?: string }>('/auth/forgot-password', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify(values),
    });
    setResultMsg('If the email exists in that organization, a reset link has been generated.');
    setDevToken(res.data.devResetToken ?? null);
  };

  return (
    <AuthLayout title="Forgot Password" subtitle="Request a secure password reset token.">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {resultMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <p>{resultMsg}</p>
            {devToken && (
              <p className="mt-2 font-mono text-xs break-all">Dev reset token: {devToken}</p>
            )}
          </div>
        )}
        <div>
          <Label>Official Email</Label>
          <Input {...form.register('email')} placeholder="you@company.com" />
        </div>
        <div>
          <Label>Organization Slug (optional)</Label>
          <Input {...form.register('organizationSlug')} placeholder="acme-enterprise" />
        </div>
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
          Send Reset Instructions
        </Button>
        <div className="flex justify-between text-xs">
          <Link to="/login" className="text-indigo-600 hover:underline">
            Back to Sign In
          </Link>
          <Link to="/reset-password" className="text-indigo-600 hover:underline">
            Have a token? Reset now
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}

const resetSchema = z.object({
  token: z.string().trim().min(16),
  newPassword: z.string().min(8),
});

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });

  const onSubmit = async (values: z.infer<typeof resetSchema>) => {
    setErrorMsg(null);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify(values),
      });
      setDone(true);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Reset failed');
    }
  };

  return (
    <AuthLayout title="Reset Password" subtitle="Enter your reset token and choose a new password.">
      {done ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Password updated successfully.
          </div>
          <Button className="w-full" onClick={() => navigate('/login')}>
            Sign In
          </Button>
        </div>
      ) : (
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {errorMsg}
            </div>
          )}
          <div>
            <Label>Reset Token</Label>
            <Input {...form.register('token')} />
          </div>
          <div>
            <Label>New Password</Label>
            <Input type="password" {...form.register('newPassword')} />
          </div>
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            Reset Password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

const registerSchema = z.object({
  organizationSlug: z.string().trim().min(1),
  officialEmail: z.string().trim().email(),
  employeeId: z.string().trim().min(2),
  legalName: z.string().trim().min(2),
  password: z.string().min(8),
});

export function RegisterPage() {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const form = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { organizationSlug: 'acme-enterprise' },
  });

  const onSubmit = async (values: z.infer<typeof registerSchema>) => {
    setErrorMsg(null);
    try {
      await apiFetch('/auth/register', {
        method: 'POST',
        skipAuthRefresh: true,
        body: JSON.stringify(values),
      });
      setSuccessMsg('Registration submitted! Verify your email and await HR approval.');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Registration failed');
    }
  };

  return (
    <AuthLayout title="Self-Registration" subtitle="Available only if enabled by your organization.">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            {successMsg}
          </div>
        )}
        <div>
          <Label>Organization Slug</Label>
          <Input {...form.register('organizationSlug')} />
        </div>
        <div>
          <Label>Employee ID</Label>
          <Input {...form.register('employeeId')} placeholder="EMP-0100" />
        </div>
        <div>
          <Label>Legal Name</Label>
          <Input {...form.register('legalName')} />
        </div>
        <div>
          <Label>Official Email</Label>
          <Input {...form.register('officialEmail')} />
        </div>
        <div>
          <Label>Password</Label>
          <Input type="password" {...form.register('password')} />
        </div>
        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
          Register
        </Button>
        <div className="text-center text-xs">
          <Link to="/login" className="text-indigo-600 hover:underline">
            Back to Sign In
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
