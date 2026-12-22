"use client";

import { useState, useCallback, FormEvent } from "react";

interface LogEntry {
  id: number;
  action: string;
  status: number;
  body: unknown;
  at: string;
}

interface ProviderState {
  id: number;
  name: string;
  usedInPeriod: number;
  monthlyQuota: number;
  isActive: boolean;
  subscription: string;
}

interface TestState {
  appState: { version: number; failNotifications: boolean };
  providers: ProviderState[];
  pendingLeads: Array<{ id: string; serviceId: number; pendingReason: string | null }>;
  failedNotifications: Array<{ id: string; status: string; lastError: string | null }>;
  paymentEvents: Array<{ eventId: string; type: string; outcome: string }>;
}

function randomPhone(): string {
  const prefix = ["6", "7", "8", "9"][Math.floor(Math.random() * 4)];
  const rest = Math.floor(100_000_000 + Math.random() * 900_000_000);
  return `${prefix}${rest}`;
}

export default function TestToolsPage() {
  const [password, setPassword] = useState("");
  const [authed, setAuthed] = useState(false);
  const [state, setState] = useState<TestState | null>(null);
  const [selectedProvider, setSelectedProvider] = useState(1);
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [batchSummary, setBatchSummary] = useState<Array<{
    phone: string;
    serviceId: number;
    status: number;
    leadStatus?: string;
    providers?: number[];
  }>>([]);

  const addLog = useCallback((action: string, status: number, body: unknown) => {
    setLogs((prev) => [
      { id: Date.now() + Math.random(), action, status, body, at: new Date().toLocaleTimeString() },
      ...prev.slice(0, 49),
    ]);
  }, []);

  const refreshState = useCallback(async () => {
    const res = await fetch("/api/test/state", { cache: "no-store" });
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    if (res.ok) {
      setAuthed(true);
      setState(await res.json());
    }
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      addLog("POST /api/admin/login", res.status, data);
      if (res.ok) {
        setAuthed(true);
        setPassword("");
        await refreshState();
      }
    } finally {
      setBusy(false);
    }
  }

  async function callApi(path: string, method: "GET" | "POST", body?: unknown) {
    setBusy(true);
    try {
      const res = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      addLog(`${method} ${path}`, res.status, data);
      if (res.ok) {
        await refreshState();
      }
    } finally {
      setBusy(false);
    }
  }

  async function fireConcurrentLeads(count: number) {
    setBusy(true);
    setBatchSummary([]);
    try {
      const requests = Array.from({ length: count }, (_, i) => {
        const phone = randomPhone();
        const serviceId = (i % 3) + 1;
        return fetch("/api/leads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: `Batch User ${i + 1}`,
            phone,
            city: "Bengaluru",
            serviceId,
            description: "Concurrent load test lead submission.",
          }),
        }).then(async (res) => {
          const data = await res.json();
          return {
            phone,
            serviceId,
            status: res.status,
            leadStatus: data?.status as string | undefined,
            providers: data?.providerIds as number[] | undefined,
          };
        });
      });

      const results = await Promise.all(requests);
      setBatchSummary(results);
      const allocated = results.filter((r) => r.leadStatus === "ALLOCATED").length;
      const pending = results.filter((r) => r.leadStatus === "PENDING").length;
      const failed = results.filter((r) => r.status >= 400).length;
      addLog(`Batch ${count} concurrent leads`, 200, { allocated, pending, failed });
      await refreshState();
    } finally {
      setBusy(false);
    }
  }

  if (!authed) {
    return (
      <div className="mx-auto max-w-md py-4 sm:py-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Test tools</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Enter the admin password to access concurrency, webhook, retry, and reset controls.
          </p>
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <label className="block">
              <span className="block text-sm font-medium text-slate-700">Admin password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Admin password"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>
          <button
            type="button"
            onClick={refreshState}
            className="mt-4 text-sm text-slate-600 underline underline-offset-2 hover:text-slate-900"
          >
            Check existing session
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Test tools</h1>
          <p className="mt-1 text-sm text-slate-600">
            Version: {state?.appState.version ?? 0} · Fail notifications:{" "}
            <strong className="font-semibold text-slate-900">{state?.appState.failNotifications ? "ON" : "OFF"}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={refreshState}
          className="inline-flex items-center justify-center self-start rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          Refresh state
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Lead generation</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/leads", "POST", {})}
              className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              1 test lead
            </button>
            <button
              disabled={busy}
              onClick={() => fireConcurrentLeads(10)}
              className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              10 concurrent leads
            </button>
            <button
              disabled={busy}
              onClick={() => fireConcurrentLeads(20)}
              className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              20 concurrent leads
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Payment webhooks</h2>
          <div className="mt-3 flex items-center gap-2 text-sm">
            <label htmlFor="pay-provider" className="text-slate-600">Provider:</label>
            <select
              id="pay-provider"
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((id) => (
                <option key={id} value={id}>
                  Provider {id}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {(["success", "failure", "duplicate", "bad-signature"] as const).map((scenario) => (
              <button
                key={scenario}
                disabled={busy}
                onClick={() =>
                  callApi("/api/test/payment", "POST", {
                    providerId: selectedProvider,
                    scenario,
                  })
                }
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                {scenario}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Retries &amp; settings</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/retry-allocations", "POST")}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              Retry pending leads ({state?.pendingLeads.length ?? 0})
            </button>
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/retry-notifications", "POST")}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              Retry notifications ({state?.failedNotifications.length ?? 0})
            </button>
            <button
              disabled={busy}
              onClick={() =>
                callApi("/api/test/settings", "POST", {
                  failNotifications: !(state?.appState.failNotifications ?? false),
                })
              }
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50 transition-colors"
            >
              Toggle fail notifications
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-red-200 bg-red-50/50 p-5 shadow-sm">
          <h2 className="font-semibold text-red-900">Danger zone</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/reset", "POST", { confirm: "RESET" })}
              className="rounded-md bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              Reset all demo data
            </button>
            <button
              type="button"
              onClick={() => {
                setLogs([]);
                setBatchSummary([]);
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
            >
              Clear logs
            </button>
          </div>
        </div>
      </div>

      {state && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Provider quotas &amp; active toggles</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Provider</th>
                  <th className="py-2 pr-3 font-medium">Used / quota</th>
                  <th className="py-2 pr-3 font-medium">Subscription</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {state.providers.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 font-medium text-slate-900">{p.name}</td>
                    <td className="py-2 pr-3 text-slate-700">{p.usedInPeriod} / {p.monthlyQuota}</td>
                    <td className="py-2 pr-3 text-slate-700">{p.subscription}</td>
                    <td className="py-2 pr-3 text-slate-700">{p.isActive ? "Active" : "Inactive"}</td>
                    <td className="py-2">
                      <button
                        disabled={busy}
                        onClick={() =>
                          callApi("/api/test/settings", "POST", {
                            providerId: p.id,
                            isActive: !p.isActive,
                          })
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                      >
                        {p.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {batchSummary.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Last batch results</h2>
          <div className="mt-3 max-h-60 overflow-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Phone</th>
                  <th className="py-2 pr-3 font-medium">Service</th>
                  <th className="py-2 pr-3 font-medium">HTTP</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Providers</th>
                </tr>
              </thead>
              <tbody>
                {batchSummary.map((r, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3 text-slate-700">{r.phone}</td>
                    <td className="py-2 pr-3 text-slate-700">S{r.serviceId}</td>
                    <td className="py-2 pr-3 text-slate-700">{r.status}</td>
                    <td className="py-2 pr-3 text-slate-700">{r.leadStatus ?? "ERROR"}</td>
                    <td className="py-2 text-slate-700">{r.providers?.join(", ") ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-slate-900">Result log</h2>
        <div className="mt-3 max-h-80 space-y-2 overflow-auto">
          {logs.length === 0 ? (
            <p className="text-sm text-slate-500">No actions run yet.</p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                  <span className="text-slate-900">
                    {l.action} → HTTP {l.status}
                  </span>
                  <span className="text-slate-500">{l.at}</span>
                </div>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-[11px] text-slate-700">
                  {JSON.stringify(l.body, null, 2)}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
