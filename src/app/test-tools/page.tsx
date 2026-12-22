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
      <div className="mx-auto max-w-md py-10">
        <h1 className="text-2xl font-bold text-slate-900">Test Tools (Protected)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter the admin password to access concurrency, webhook, retry, and reset controls.
        </p>
        <form
          onSubmit={handleLogin}
          className="mt-6 space-y-4 rounded-lg border border-slate-200 bg-white p-6"
        >
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin password"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? "Signing in..." : "Sign In"}
          </button>
        </form>
        <button
          type="button"
          onClick={refreshState}
          className="mt-3 text-xs text-slate-600 underline"
        >
          Check existing session
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Test Tools</h1>
          <p className="text-sm text-slate-600">
            Version: {state?.appState.version ?? 0} · Fail Notifications:{" "}
            <strong>{state?.appState.failNotifications ? "ON" : "OFF"}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={refreshState}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
        >
          Refresh State
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Lead Generation</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/leads", "POST", {})}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              1 Test Lead
            </button>
            <button
              disabled={busy}
              onClick={() => fireConcurrentLeads(10)}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              10 Concurrent Leads
            </button>
            <button
              disabled={busy}
              onClick={() => fireConcurrentLeads(20)}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              20 Concurrent Leads
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Payment Webhooks</h2>
          <div className="mt-2 flex items-center gap-2 text-xs">
            <label htmlFor="pay-provider">Provider:</label>
            <select
              id="pay-provider"
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(Number(e.target.value))}
              className="rounded border border-slate-300 px-2 py-1"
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
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {scenario}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Retries & Settings</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/retry-allocations", "POST")}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              Retry Pending Leads ({state?.pendingLeads.length ?? 0})
            </button>
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/retry-notifications", "POST")}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              Retry Notifications ({state?.failedNotifications.length ?? 0})
            </button>
            <button
              disabled={busy}
              onClick={() =>
                callApi("/api/test/settings", "POST", {
                  failNotifications: !(state?.appState.failNotifications ?? false),
                })
              }
              className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              Toggle Fail Notifications
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-red-200 bg-red-50/40 p-4">
          <h2 className="font-semibold text-red-900">Danger Zone</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy}
              onClick={() => callApi("/api/test/reset", "POST", { confirm: "RESET" })}
              className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              Reset All Demo Data
            </button>
            <button
              type="button"
              onClick={() => {
                setLogs([]);
                setBatchSummary([]);
              }}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
            >
              Clear Logs
            </button>
          </div>
        </div>
      </div>

      {state && (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Provider Quotas & Active Toggles</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-3">Provider</th>
                  <th className="py-1.5 pr-3">Used / Quota</th>
                  <th className="py-1.5 pr-3">Subscription</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5">Action</th>
                </tr>
              </thead>
              <tbody>
                {state.providers.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 font-medium">{p.name}</td>
                    <td className="py-1.5 pr-3">
                      {p.usedInPeriod} / {p.monthlyQuota}
                    </td>
                    <td className="py-1.5 pr-3">{p.subscription}</td>
                    <td className="py-1.5 pr-3">{p.isActive ? "Active" : "Inactive"}</td>
                    <td className="py-1.5">
                      <button
                        disabled={busy}
                        onClick={() =>
                          callApi("/api/test/settings", "POST", {
                            providerId: p.id,
                            isActive: !p.isActive,
                          })
                        }
                        className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50"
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
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Last Batch Results</h2>
          <div className="mt-2 max-h-60 overflow-auto text-xs">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1 pr-3">Phone</th>
                  <th className="py-1 pr-3">Service</th>
                  <th className="py-1 pr-3">HTTP</th>
                  <th className="py-1 pr-3">Status</th>
                  <th className="py-1">Providers</th>
                </tr>
              </thead>
              <tbody>
                {batchSummary.map((r, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-1 pr-3">{r.phone}</td>
                    <td className="py-1 pr-3">S{r.serviceId}</td>
                    <td className="py-1 pr-3">{r.status}</td>
                    <td className="py-1 pr-3">{r.leadStatus ?? "ERROR"}</td>
                    <td className="py-1">{r.providers?.join(", ") ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="font-semibold text-slate-900">Result Log</h2>
        <div className="mt-2 max-h-80 space-y-2 overflow-auto">
          {logs.length === 0 ? (
            <p className="text-xs text-slate-400">No actions run yet.</p>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="rounded bg-slate-50 p-2 text-xs">
                <div className="flex justify-between font-medium">
                  <span>
                    {l.action} → HTTP {l.status}
                  </span>
                  <span className="text-slate-400">{l.at}</span>
                </div>
                <pre className="mt-1 overflow-x-auto text-[11px] text-slate-700">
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
