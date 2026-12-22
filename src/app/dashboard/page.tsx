"use client";

import { useEffect, useState, useCallback } from "react";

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

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "5");
      if (search.trim()) params.set("search", search.trim());
      if (serviceFilter) params.set("serviceId", serviceFilter);

      const res = await fetch(`/api/providers/${provider.id}/leads?${params.toString()}`);
      if (res.ok) {
        setLeads(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [provider.id, page, search, serviceFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, serviceFilter]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads, refreshKey]);

  const pct = Math.min(100, Math.round((provider.usedInPeriod / Math.max(1, provider.monthlyQuota)) * 100));

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {provider.name}{" "}
            {!provider.isActive && (
              <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">
                Inactive
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-500">
            Services: {provider.services.map((s) => s.id).join(", ")} · Sub:{" "}
            <span className={provider.subscription === "ACTIVE" ? "text-emerald-700" : "text-slate-600"}>
              {provider.subscription}
            </span>
          </p>
        </div>
        <div className="text-right text-xs text-slate-600">
          <div>
            Total: <strong className="text-slate-900">{provider.totalReceived}</strong>
          </div>
          <div>
            Remaining: <strong className="text-slate-900">{provider.remaining}</strong>
          </div>
        </div>
      </div>

      <div className="mt-3">
        <div className="flex justify-between text-xs text-slate-600">
          <span>Monthly Quota</span>
          <span>
            {provider.usedInPeriod} / {provider.monthlyQuota}
          </span>
        </div>
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full transition-all ${pct >= 100 ? "bg-red-500" : "bg-slate-900"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          <span>Leads ({leads?.total ?? 0})</span>
          {loading && <span>Updating...</span>}
        </div>

        <div className="mt-2 space-y-2">
          {leads && leads.items.length > 0 ? (
            leads.items.map((item) => (
              <div
                key={item.assignmentId}
                className="rounded border border-slate-100 bg-slate-50 p-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">
                    {item.name} · {item.phone}
                  </span>
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                    S{item.serviceId}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-600">
                  {item.city} · {new Date(item.assignedAt).toLocaleString()}
                </div>
                <p className="mt-1 line-clamp-2 text-slate-700">{item.description}</p>
              </div>
            ))
          ) : (
            <p className="py-2 text-xs text-slate-400">No leads matching filters.</p>
          )}
        </div>

        {leads && leads.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
            >
              Prev
            </button>
            <span className="text-slate-600">
              Page {leads.page} of {leads.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= leads.totalPages}
              onClick={() => setPage((p) => Math.min(leads.totalPages, p + 1))}
              className="rounded border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [period, setPeriod] = useState<string>("");
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    const es = new EventSource("/api/stream");

    es.addEventListener("open", () => {
      setConnected(true);
      fetchDashboard();
    });

    es.addEventListener("change", () => {
      fetchDashboard();
    });

    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
    };
  }, [fetchDashboard]);

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Provider Dashboard</h1>
          <p className="text-sm text-slate-600">
            Quota period: <strong>{period || "—"}</strong> (Asia/Kolkata)
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${
              connected ? "bg-emerald-500" : "bg-amber-400"
            }`}
          />
          <span className="text-slate-600">{connected ? "Live (SSE)" : "Reconnecting..."}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, mobile, or city..."
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm sm:max-w-xs"
        />
        <select
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All services</option>
          <option value="1">Service 1</option>
          <option value="2">Service 2</option>
          <option value="3">Service 3</option>
        </select>
      </div>

      {error && (
        <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {providers.map((p) => (
          <ProviderCard
            key={p.id}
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
