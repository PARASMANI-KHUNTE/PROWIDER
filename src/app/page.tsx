import Link from "next/link";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl py-10">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">
        Prowider Mini
      </h1>
      <p className="mt-2 text-slate-600">
        Lead generation and automatic distribution across 8 providers with quota limits,
        fair round-robin rotation, live dashboard updates, and simulated subscription payments.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Link
          href="/request-service"
          className="rounded-lg border border-slate-200 bg-white p-5 transition hover:border-slate-400"
        >
          <h2 className="font-semibold text-slate-900">Request Service</h2>
          <p className="mt-1 text-sm text-slate-600">
            Public customer enquiry form with automatic 3-provider allocation.
          </p>
        </Link>

        <Link
          href="/dashboard"
          className="rounded-lg border border-slate-200 bg-white p-5 transition hover:border-slate-400"
        >
          <h2 className="font-semibold text-slate-900">Dashboard</h2>
          <p className="mt-1 text-sm text-slate-600">
            Live view of all 8 providers, quotas, remaining slots, and leads.
          </p>
        </Link>

        <Link
          href="/test-tools"
          className="rounded-lg border border-slate-200 bg-white p-5 transition hover:border-slate-400"
        >
          <h2 className="font-semibold text-slate-900">Test Tools</h2>
          <p className="mt-1 text-sm text-slate-600">
            Protected console for concurrency tests, webhooks, retries, and reset.
          </p>
        </Link>
      </div>
    </div>
  );
}
