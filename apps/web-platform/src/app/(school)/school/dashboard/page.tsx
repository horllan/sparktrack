'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Badge,
  Building2,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Compass,
  FolderKanban,
  Input,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UsersRound,
} from '@sparktrack/ui';
import { createClient } from '../../../../lib/supabase/client';
import { KpiTile, PageHeader } from '../../../../components/console/primitives';
import {
  AnimatedTelemetryBars,
  CapabilityRadarChart,
  SignalDonutChart,
} from '../../../../components/charts/capability-charts';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

const EDUCATION_STAGES = [
  'JSS1',
  'JSS2',
  'JSS3',
  'SS1',
  'SS2',
  'SS3',
  'University / College',
  'Vocational / Apprenticeship',
  'Self-taught / no formal education',
  'Other',
];

const STUDENT_INTERESTS = [
  'Coding & Programming',
  'Robotics',
  'Graphic Design',
  'AI & Data Science',
  'Business & Entrepreneurship',
  'Cybersecurity',
  'Video Production',
  'Web Development',
];

interface InstitutionAnalytics {
  totals: {
    totalLearners: number;
    verifiedConsentLearners: number;
    sealedArtifacts: number;
    activeCohorts: number;
  };
  ledgerAudit: {
    totalEntries: number;
    allValid: boolean;
  };
  skillDistribution: Array<{
    code: string;
    name: string;
    category: string | null;
    learnerCount: number;
    averageScore: number;
  }>;
  optedInLearnerCount: number;
  organisations: Array<{
    id: string;
    name: string;
    orgType: string;
    countryCode: string;
    subscriptionTier: string;
  }>;
}

interface TalentPoolEntry {
  learnerId: string;
  displayName: string;
  educationStage: string;
  schoolName: string | null;
  declaredInterests: string[];
  allowPublicPortfolio: boolean;
  artifactCount: number;
}

interface ManagedStudent {
  learnerId: string;
  fullName: string;
  educationStage: string;
  dateOfBirth: string;
  consentStatus: string;
  declaredInterests: string[];
  schoolName: string | null;
  accessCode: string;
}

export default function SchoolDashboardPage() {
  const [data, setData] = useState<InstitutionAnalytics | null>(null);
  const [students, setStudents] = useState<ManagedStudent[]>([]);
  const [talentPool, setTalentPool] = useState<TalentPoolEntry[]>([]);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [bulkResult, setBulkResult] = useState<{
    createdCount: number;
    errorCount: number;
    created: Array<{ fullName: string; educationStage: string; accessCode: string }>;
    errors: Array<{ index: number; fullName: string; reason: string }>;
  } | null>(null);

  // Add Student Form State (for School Admin / Organisation)
  const [studentName, setStudentName] = useState('');
  const [studentDob, setStudentDob] = useState('2012-09-10');
  const [studentStage, setStudentStage] = useState('JSS3');
  const [studentSchoolName, setStudentSchoolName] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [studentInterests, setStudentInterests] = useState<string[]>(['Robotics', 'Coding & Programming']);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const { data: sessionData } = await createClient().auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(`${API_URL}/v1/learning/institutions/analytics`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('Unable to load institutional analytics');
      const body = (await res.json()) as InstitutionAnalytics;
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load analytics.');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadManagedStudents = useCallback(async () => {
    try {
      const { data: sessionData } = await createClient().auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;
      const [childrenRes, talentRes] = await Promise.all([
        fetch(`${API_URL}/v1/auth/children`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/v1/learning/institutions/talent-pool`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (childrenRes.ok) {
        setStudents((await childrenRes.json()) as ManagedStudent[]);
      }
      if (talentRes.ok) {
        setTalentPool((await talentRes.json()) as TalentPoolEntry[]);
      }
    } catch {
      // Optional when browsing unauthenticated
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
    void loadManagedStudents();
    if (typeof window !== 'undefined' && window.location.search.includes('welcome=add-student')) {
      setShowAddStudent(true);
    }
  }, [loadAnalytics, loadManagedStudents]);

  const toggleStudentInterest = (interest: string) => {
    setStudentInterests((prev) =>
      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest],
    );
  };

  async function handleRegisterStudent() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data: sessionData } = await createClient().auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Please sign in with your School or Organisation account at /auth first.');

      const res = await fetch(`${API_URL}/v1/auth/children`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName: studentName.trim(),
          dateOfBirth: studentDob,
          educationStage: studentStage,
          ...(studentSchoolName.trim() ? { schoolName: studentSchoolName.trim() } : {}),
          declaredInterests: studentInterests,
          guardianName: guardianName.trim(),
          guardianPhone: guardianPhone.trim(),
          ...(guardianEmail.trim() ? { guardianEmail: guardianEmail.trim() } : {}),
        }),
      });
      const body = (await res.json()) as {
        learnerId?: string;
        fullName?: string;
        accessCode?: string;
        message?: string;
      };
      if (!res.ok) throw new Error(body.message ?? 'Could not register student.');

      setNotice(
        `Registered student ${body.fullName}! Student Access Code: ${body.accessCode} (Pending Guardian NDPA Consent).`,
      );
      setStudentName('');
      setGuardianName('');
      setGuardianPhone('');
      setGuardianEmail('');
      setShowAddStudent(false);
      await Promise.all([loadAnalytics(), loadManagedStudents()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not register student.');
    } finally {
      setBusy(false);
    }
  }

  function handleLoadSampleCsv() {
    setCsvText(
      [
        'fullName,dateOfBirth,educationStage,guardianName,guardianPhone,guardianEmail,interests',
        'Adaeze Nwosu,2013-03-15,JSS2,Mr. Emeka Nwosu,+2348031112233,emeka.nwosu@example.com,Robotics|Coding & Programming',
        'Ibrahim Danjuma,2012-07-22,JSS3,Mrs. Halima Danjuma,+2348032223344,halima.danjuma@example.com,Cybersecurity|AI & Data Science',
        'Toluwani Adeyinka,2011-11-05,SS1,Dr. Funke Adeyinka,+2348033334455,funke.adeyinka@example.com,Graphic Design|Business & Entrepreneurship',
      ].join('\n'),
    );
    setBulkResult(null);
  }

  async function handleCsvFileUpload(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setBulkResult(null);
  }

  async function handleBulkImportStudents() {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError('Paste CSV rows or load the sample template first.');
      return;
    }
    const dataRows = lines[0]!.toLowerCase().includes('fullname') ? lines.slice(1) : lines;
    const parsedStudents = dataRows
      .map((row) => {
        const cols = row.split(',').map((c) => c.trim());
        const [fullName, dateOfBirth, educationStage, gName, gPhone, gEmail, interestsRaw] = cols;
        if (!fullName || !dateOfBirth || !educationStage || !gName || !gPhone) return null;
        const declaredInterests = (interestsRaw ?? 'Robotics|Coding & Programming')
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          fullName,
          dateOfBirth,
          educationStage,
          ...(studentSchoolName.trim() ? { schoolName: studentSchoolName.trim() } : {}),
          guardianName: gName,
          guardianPhone: gPhone,
          ...(gEmail ? { guardianEmail: gEmail } : {}),
          declaredInterests: declaredInterests.length > 0 ? declaredInterests : ['Robotics'],
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (parsedStudents.length === 0) {
      setError(
        'No valid CSV rows found. Format: fullName,dateOfBirth(YYYY-MM-DD),educationStage,guardianName,guardianPhone,guardianEmail,interests',
      );
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data: sessionData } = await createClient().auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Please sign in with your School or Organisation account at /auth first.');

      const res = await fetch(`${API_URL}/v1/auth/children/bulk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ students: parsedStudents }),
      });
      const body = (await res.json()) as {
        createdCount?: number;
        errorCount?: number;
        created?: Array<{ fullName: string; educationStage: string; accessCode: string }>;
        errors?: Array<{ index: number; fullName: string; reason: string }>;
        message?: string;
      };
      if (!res.ok) throw new Error(body.message ?? 'Could not complete bulk import.');

      setBulkResult({
        createdCount: body.createdCount ?? 0,
        errorCount: body.errorCount ?? 0,
        created: body.created ?? [],
        errors: body.errors ?? [],
      });
      setNotice(`Imported ${body.createdCount ?? 0} students from CSV roster.`);
      await Promise.all([loadAnalytics(), loadManagedStudents()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bulk import failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="console-grid-glow px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1480px] space-y-6">
        <PageHeader
          eyebrow="School workspace"
          title="School overview"
          description="Register learners, link guardian consent and follow capability growth across your cohorts."
          actions={<><Link href="/demo?role=school">
              <Button variant="outline">
                <PlayCircle className="mr-1.5 h-4 w-4" />
                Interactive School Demo
              </Button>
            </Link>
            <Button onClick={() => setShowAddStudent((v) => !v)}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              {showAddStudent ? 'Close Student Form' : 'Register Student'}
            </Button>
            <Button variant="outline" onClick={() => setShowBulkImport((v) => !v)}>
              {showBulkImport ? 'Close CSV Import' : 'Bulk CSV Import'}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void loadAnalytics()}>
              <RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Refreshing…' : 'Refresh Data'}
            </Button></>}
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile label="Learners" value={data?.totals.totalLearners ?? students.length} sub={`${students.length} on your roster`} tone="blue" />
          <KpiTile label="Guardian consent verified" value={data?.totals.verifiedConsentLearners ?? 0} sub={data?.totals.totalLearners ? `${Math.round(((data.totals.verifiedConsentLearners ?? 0) / Math.max(1, data.totals.totalLearners)) * 100)}% of learners` : 'NDPA consent status'} tone="green" />
          <KpiTile label="Verified evidence" value={data?.totals.sealedArtifacts ?? 0} sub="Sealed projects & assessments" tone="cyan" />
          <KpiTile label="Active cohorts" value={data?.totals.activeCohorts ?? 0} sub={data ? (data.ledgerAudit.allValid ? 'Ledger integrity verified' : 'Ledger check needs review') : 'Waiting for data'} tone={data && !data.ledgerAudit.allValid ? 'amber' : 'violet'} />
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm font-medium text-emerald-900"
          >
            {notice}
          </p>
        )}

        {/* BULK CSV ROSTER IMPORT DRAWER */}
        {showBulkImport && (
          <Card className="border-spark-300 shadow-lg">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">Bulk Cohort CSV Import (JSS1–SS3)</CardTitle>
                  <CardDescription>
                    Upload a CSV file or paste rows to onboard an entire class cohort at once and generate student
                    access codes.
                  </CardDescription>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={handleLoadSampleCsv}>
                  Load Sample 3-Student CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="font-semibold text-slate-700">
                  Upload .csv file:
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => void handleCsvFileUpload(e.target.files?.[0])}
                    className="ml-2 text-xs"
                  />
                </label>
              </div>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="fullName,dateOfBirth,educationStage,guardianName,guardianPhone,guardianEmail,interests"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Columns: <code>fullName,dateOfBirth,educationStage,guardianName,guardianPhone,guardianEmail,interests</code>
                </p>
                <Button disabled={busy || !csvText.trim()} onClick={() => void handleBulkImportStudents()}>
                  {busy ? 'Importing Roster…' : 'Import Class Roster'}
                </Button>
              </div>

              {bulkResult && (
                <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                  <p className="font-bold text-emerald-950">
                    Imported {bulkResult.createdCount} student(s) • {bulkResult.errorCount} error(s)
                  </p>
                  {bulkResult.created.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      {bulkResult.created.map((c) => (
                        <div key={c.accessCode} className="rounded-xl border border-emerald-200 bg-white p-2.5">
                          <p className="font-bold text-slate-900">
                            {c.fullName} ({c.educationStage})
                          </p>
                          <p className="font-mono text-[11px] font-bold text-spark-700">Access Code: {c.accessCode}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* SCHOOL STUDENT REGISTRATION DRAWER */}
        {showAddStudent && (
          <Card className="border-spark-300 shadow-lg">
            <div className="h-1.5 bg-gradient-to-r from-violet-600 via-spark-600 to-cyan-500" />
            <CardHeader>
              <CardTitle className="text-lg">Register an Under-18 Learner &amp; Link Parent/Guardian</CardTitle>
              <CardDescription>
                Schools and partner organisations can onboard students directly. Guardian contact details are required
                so the parent retains NDPA 2023 consent control.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Student Full Name</label>
                  <Input
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="e.g. Chidinma Okafor"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Date of Birth</label>
                  <Input type="date" value={studentDob} onChange={(e) => setStudentDob(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Class / Education Stage</label>
                  <select
                    value={studentStage}
                    onChange={(e) => setStudentStage(e.target.value)}
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-sm text-slate-900"
                  >
                    {EDUCATION_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stage}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">School / Campus Name</label>
                  <Input
                    value={studentSchoolName}
                    onChange={(e) => setStudentSchoolName(e.target.value)}
                    placeholder="e.g. Queen's College Lagos"
                  />
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Parent / Guardian Full Name</label>
                  <Input
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    placeholder="e.g. Mr. Emeka Okafor"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Guardian Phone (+234…)</label>
                  <Input
                    type="tel"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    placeholder="+2348012345678"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Guardian Email (optional)</label>
                  <Input
                    type="email"
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    placeholder="parent@example.com"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Initial Curiosity &amp; Co-Curricular Areas:</p>
                <div className="flex flex-wrap gap-2">
                  {STUDENT_INTERESTS.map((interest) => {
                    const active = studentInterests.includes(interest);
                    return (
                      <button
                        key={interest}
                        type="button"
                        onClick={() => toggleStudentInterest(interest)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'border-spark-500 bg-spark-50 text-spark-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2.5">
                <Button variant="outline" onClick={() => setShowAddStudent(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={
                    busy ||
                    studentName.trim().length < 2 ||
                    guardianName.trim().length < 2 ||
                    guardianPhone.trim().length < 7 ||
                    studentInterests.length === 0
                  }
                  onClick={() => void handleRegisterStudent()}
                >
                  <UserPlus className="mr-1.5 h-4 w-4" />
                  {busy ? 'Registering Student…' : 'Register Student & Generate Access ID'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* REGISTERED SCHOOL STUDENTS ROSTER */}
        {students.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Institution Student Roster ({students.length})</CardTitle>
              <CardDescription>
                Students registered under your school or organisation along with their unique Learner Access Code.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {students.map((st) => (
                  <div
                    key={st.learnerId}
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {st.fullName} <span className="text-xs font-medium text-slate-500">({st.educationStage})</span>
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        ID: <code className="font-mono">{st.accessCode}</code>
                      </p>
                    </div>
                    <Badge variant={st.consentStatus === 'VERIFIED_ACTIVE' ? 'success' : 'warning'}>
                      {st.consentStatus === 'VERIFIED_ACTIVE' ? 'Consent Active' : 'Pending Parent'}
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {data && (
          <>
            {/* KPI Metric Strip */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardDescription>Onboarded Learners</CardDescription>
                    <span className="rounded-lg bg-spark-50 p-2 text-spark-600">
                      <UsersRound className="h-4 w-4" />
                    </span>
                  </div>
                  <CardTitle className="text-3xl font-extrabold text-slate-900">{data.totals.totalLearners}</CardTitle>
                </CardHeader>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardDescription>Guardian Consent Active</CardDescription>
                    <span className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
                      <ShieldCheck className="h-4 w-4" />
                    </span>
                  </div>
                  <CardTitle className="text-3xl font-extrabold text-emerald-700">
                    {data.totals.verifiedConsentLearners}
                  </CardTitle>
                </CardHeader>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardDescription>Verified Projects</CardDescription>
                    <span className="rounded-lg bg-cyan-50 p-2 text-cyan-600">
                      <FolderKanban className="h-4 w-4" />
                    </span>
                  </div>
                  <CardTitle className="text-3xl font-extrabold text-slate-900">
                    {data.totals.sealedArtifacts}
                  </CardTitle>
                </CardHeader>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardDescription>Active Cohorts</CardDescription>
                    <span className="rounded-lg bg-amber-50 p-2 text-amber-600">
                      <Sparkles className="h-4 w-4" />
                    </span>
                  </div>
                  <CardTitle className="text-3xl font-extrabold text-slate-900">{data.totals.activeCohorts}</CardTitle>
                </CardHeader>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardDescription>Evidence Chain Audit</CardDescription>
                    <span className="rounded-lg bg-slate-100 p-2 text-slate-700">
                      <Activity className="h-4 w-4" />
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-base">
                    <Badge variant={data.ledgerAudit.allValid ? 'success' : 'warning'}>
                      {data.ledgerAudit.allValid
                        ? `Verified (${data.ledgerAudit.totalEntries} records)`
                        : 'Integrity Alert'}
                    </Badge>
                  </CardTitle>
                </CardHeader>
              </Card>
            </div>

            {/* Interactive Visual Telemetry Strip */}
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Institution Skill Profile</CardTitle>
                  <CardDescription>
                    Shape of verified student capabilities across your school or training cohorts.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <CapabilityRadarChart
                    items={data.skillDistribution.map((s) => ({
                      label: s.name,
                      value: Math.round(s.averageScore * 100),
                      meta: s.category ?? 'Skill',
                      detail: `${s.learnerCount} ${s.learnerCount === 1 ? 'learner' : 'learners'}`,
                    }))}
                    emptyText="Skill profile will appear once learners submit and verify projects."
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Consent &amp; Sharing Readiness</CardTitle>
                  <CardDescription>
                    Guardian approval status across onboarded learners.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <SignalDonutChart
                    centerLabel={String(data.totals.totalLearners)}
                    centerSublabel="Total Learners"
                    segments={[
                      {
                        label: 'Consent Active',
                        value: data.totals.verifiedConsentLearners,
                        color: '#059669',
                      },
                      {
                        label: 'Pending / Restricted',
                        value: Math.max(0, data.totals.totalLearners - data.totals.verifiedConsentLearners),
                        color: '#d97706',
                      },
                      {
                        label: 'Partner Discovery Opt-In',
                        value: data.optedInLearnerCount,
                        color: '#2563eb',
                      },
                    ]}
                  />
                </CardContent>
              </Card>
            </div>

            {/* Aggregate cohort metrics */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Cohort Capability &amp; Skill Progression</CardTitle>
                  <CardDescription>
                    Active skill momentum across verified learners and mentor-reviewed evidence (vertical line shows 70% proficiency benchmark).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AnimatedTelemetryBars
                    items={data.skillDistribution.map((skill) => ({
                      label: skill.name,
                      value: Math.round(skill.averageScore * 100),
                      badge: `${skill.learnerCount} ${skill.learnerCount === 1 ? 'learner' : 'learners'}`,
                      subtitle: skill.category ? `Domain: ${skill.category}` : undefined,
                      benchmark: 70,
                    }))}
                    emptyText="No active skill states recorded yet."
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Shared Student Portfolios</CardTitle>
                  <CardDescription>
                    Learners whose parents have approved sharing their portfolios with partner schools and programmes ({data.optedInLearnerCount} opted in).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                    <p className="text-3xl font-extrabold text-slate-900">{data.optedInLearnerCount}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Learners with parent approval for partner discovery
                    </p>
                  </div>

                  {talentPool.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      {talentPool.map((learner) => (
                        <div
                          key={learner.learnerId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-900">{learner.displayName}</p>
                            <p className="text-slate-500">
                              {learner.schoolName ?? 'Independent Learner'} • {learner.artifactCount} verified projects
                            </p>
                            {learner.declaredInterests.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {learner.declaredInterests.slice(0, 3).map((interest) => (
                                  <Badge key={interest} variant="outline">
                                    {interest}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                          {learner.allowPublicPortfolio && (
                            <Link
                              href={`/student/portfolio?learnerId=${encodeURIComponent(learner.learnerId)}`}
                              className="rounded-lg border border-spark-200 bg-spark-50 px-2.5 py-1.5 font-semibold text-spark-700 hover:bg-spark-100"
                            >
                              View Portfolio →
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Registered Partner Organisations */}
            {data.organisations.length > 0 && (
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-spark-600" />
                    <CardTitle className="text-base">
                      Registered Partner Schools &amp; Sponsors ({data.organisations.length})
                    </CardTitle>
                  </div>
                  <CardDescription>
                    Institutions and youth development partners collaborating on SparkTrack cohorts.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {data.organisations.map((org) => (
                      <div
                        key={org.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{org.name}</p>
                          <p className="text-xs text-slate-500">
                            {org.orgType.replace(/_/g, ' ')} • {org.countryCode}
                          </p>
                        </div>
                        <Badge variant="outline">{org.subscriptionTier}</Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </main>
  );
}
