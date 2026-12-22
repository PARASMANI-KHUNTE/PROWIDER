"use client";

import { useEffect, useState, useCallback, useRef } from "react";

interface ProviderSummary {
  id: number;
  name: string;
  services: Array<{ id: number; name: string }>;
  monthlyQuota: number;
  usedInPeriod: number;
  remaining: number;
  totalReceived: number;
  isActive: boolean;
  subscription: string;
}

interface LeadItem {
  assignmentId: string;
  assignedAt: string;
  leadId: string;
  name: string;
  phone: string;
  city: string;
  serviceId: number;
  serviceName: string;
  description: string;
  notificationStatus: string;
}

interface ProviderLeadsResponse {
  providerId: number;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: LeadItem[];
}

function ProviderCard({
  provider,
  search,
  serviceFilter,
  refreshKey,
}: {
  provider: ProviderSummary;
  search: string;
  serviceFilter: string;
  refreshKey: number;
}) {
  const [page, setPage] = useState(1);
  const [leads, setLeads] = useState<ProviderLeadsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("pageSize", "5");
        if (search.trim()) params.set("search", search.trim());
        if (serviceFilter) params.set("serviceId", serviceFilter);

        const res = await fetch(`/api/providers/${provider.id}/leads?${params.toString()}`);
        if (res.ok && !cancelled) {
          setLeads(await res.json());
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [provider.id, page, search, serviceFilter, refreshKey]);

  const quotaUsed = provider.usedInPeriod;
  const quotaTotal = provider.monthlyQuota;
  const pct = Math.min(100, Math.round((quotaUsed / Math.max(1, quotaTotal)) * 100));
  const quotaColor = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-slate-900";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {provider.name}{" "}
            {!provider.isActive && (
              <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
                Inactive
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Services: {provider.services.map((s) => s.name || `Service ${s.id}`).join(", ")} · Sub:{" "}
            <span className={provider.subscription === "ACTIVE" ? "font-medium text-emerald-700" : "text-slate-500"}>
              {provider.subscription}
            </span>
          </p>
        </div>
        <div className="text-sm text-slate-600 sm:text-right">
          <div>
            Total: <strong className="text-slate-900">{provider.totalReceived}</strong>
          </div>
          <div>
            Remaining: <strong className="text-slate-900">{provider.remaining}</strong>
          </div>
        </div>
      </header>

      <div className="space-y-4">
        <div>
          <div className="flex justify-between text-xs text-slate-500">
            <span>Monthly quota</span>
            <span>
              {quotaUsed} / {quotaTotal}
            </span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div className={`h-full transition-all duration-300 ${quotaColor}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-xs text-slate-500">
            <span>{pct}% used</span>
            <span>{provider.remaining} remaining</span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Leads ({leads?.total ?? 0})</span>
            {loading && <span className="text-slate-400">Updating...</span>}
          </div>

          <div className="mt-2 space-y-2">
            {leads && leads.items.length > 0 ? (
              leads.items.map((item) => (
                <div
                  key={item.assignmentId}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-900">
                      {item.name} · {item.phone}
                    </span>
                    <span className="rounded bg-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700">
                      S{item.serviceId}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{item.description}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {item.city} · {new Date(item.assignedAt).toLocaleString()}
                  </p>
                </div>
              ))
            ) : (
              <p className="rounded-lg border border-dashed border-slate-200 py-4 text-center text-xs text-slate-500">
                No leads matching filters.
              </p>
            )}
          </div>
        </div>
      </div>

      {leads && leads.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-slate-500">
            Page {leads.page} of {leads.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= leads.totalPages}
            onClick={() => setPage((p) => Math.min(leads.totalPages, p + 1))}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [period, setPeriod] = useState<string>("");
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [pageResetKey, setPageResetKey] = useState(0);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const didInitialLoad = useRef(false);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (!res.ok) {
        setError("Failed to load dashboard data.");
        return;
      }
      const data = await res.json();
      setProviders(data.providers ?? []);
      setPeriod(data.period ?? "");
      setError(null);
      setRefreshKey((k) => k + 1);
    } catch {
      setError("Network error loading dashboard.");
    }
  }, []);

  useEffect(() => {
    if (didInitialLoad.current) return;
    didInitialLoad.current = true;
    void fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    const es = new EventSource("/api/stream");

    es.addEventListener("open", () => {
      setConnected(true);
      void fetchDashboard();
    });

    es.addEventListener("change", () => {
      void fetchDashboard();
    });

    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
    };
  }, [fetchDashboard]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Provider dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Quota period: <strong className="font-semibold text-slate-900">{period || "—"}</strong> (Asia/Kolkata)
          </p>
        </div>

        <div className="flex items-center gap-2 text-sm">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-400"}`}
            aria-hidden="true"
          />
          <span className="text-slate-600">{connected ? "Live (SSE)" : "Reconnecting..."}</span>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="flex-1 sm:max-w-xs">
          <span className="sr-only">Search leads</span>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPageResetKey((k) => k + 1);
            }}
            placeholder="Search name, mobile, or city..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
          />
        </label>
        <label className="sm:max-w-xs">
          <span className="sr-only">Filter by service</span>
          <select
            value={serviceFilter}
            onChange={(e) => {
              setServiceFilter(e.target.value);
              setPageResetKey((k) => k + 1);
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
          >
            <option value="">All services</option>
            <option value="1">Service 1</option>
            <option value="2">Service 2</option>
            <option value="3">Service 3</option>
          </select>
        </label>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {providers.map((p) => (
          <ProviderCard
            key={`${p.id}-${pageResetKey}`}
            provider={p}
            search={search}
            serviceFilter={serviceFilter}
            refreshKey={refreshKey}
          />
        ))}
      </div>
    </div>
  );
}
