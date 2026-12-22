import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Crosshair, Flame, Layers, List, MapPin, Phone, RefreshCw, ShieldAlert, Siren, Stethoscope } from 'lucide-react';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { api, errorMessage } from '../lib/api';
import type { AnalyticsOverview, Facility, FacilityResponse, Incident } from '../lib/types';
import { CATEGORY_OPTIONS, CITY_CENTER, RISK_META } from '../lib/constants';
import { getBrowserLocation } from '../lib/browser';
import { EmptyState, ErrorAlert, LoadingBlock, Notice, PageHeader, RiskBadge, Spinner, StatusBadge, cn } from '../components/ui';
import MapView from '../components/MapView';
import { timeAgo } from '../lib/utils';

const ACTIVE = ['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress'];

export default function EmergencyMap() {
  const { user } = useAuth();
  const { lastEvent } = useRealtime();
  const { toast } = useToast();
  const navigate = useNavigate();
  const isOps = user?.role !== 'citizen';

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [risk, setRisk] = useState('');
  const [category, setCategory] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [showHeat, setShowHeat] = useState(false);
  const [showFacilities, setShowFacilities] = useState(true);
  const [heat, setHeat] = useState<AnalyticsOverview['heatmap']>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [facilityNotice, setFacilityNotice] = useState('');
  const [facilityLoading, setFacilityLoading] = useState(false);
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [selected, setSelected] = useState<Incident | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const radius = 4000;

  const loadIncidents = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.get<Incident[]>('/incidents?scope=map&limit=500');
      setIncidents(data);
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHeat = useCallback(async () => {
    if (!isOps) return;
    try {
      const overview = await api.get<AnalyticsOverview>('/analytics/overview');
      setHeat(overview.heatmap || []);
    } catch {
      setHeat([]);
    }
  }, [isOps]);

  const loadFacilities = useCallback(async (lat: number, lng: number, silent = false) => {
    if (!silent) setFacilityLoading(true);
    try {
      const res = await api.get<FacilityResponse>(`/facilities/nearby?lat=${lat}&lng=${lng}&radius=${radius}`);
      setFacilities(res.facilities || []);
      setFacilityNotice(res.notice || '');
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setFacilities([]);
      if (!silent) toast({ kind: 'warning', title: 'Nearby services could not load', message: errorMessage(err) });
    } finally {
      setFacilityLoading(false);
    }
  }, [radius, toast]);

  useEffect(() => { loadIncidents(); loadHeat(); }, [loadIncidents, loadHeat]);

  // Load facilities around the city centre at first; the user can switch to their location.
  useEffect(() => {
    const lat = userLoc?.lat ?? CITY_CENTER.lat;
    const lng = userLoc?.lng ?? CITY_CENTER.lng;
    loadFacilities(lat, lng, !!userLoc);
  }, [userLoc, loadFacilities]);

  useEffect(() => {
    if (!lastEvent || !['incident:new', 'incident:update'].includes(lastEvent.type)) return;
    const t = window.setTimeout(() => { loadIncidents(true); loadHeat(); }, 500);
    return () => window.clearTimeout(t);
  }, [lastEvent, loadIncidents, loadHeat]);

  useEffect(() => {
    const timer = window.setInterval(() => { loadIncidents(true); }, 20000);
    return () => window.clearInterval(timer);
  }, [loadIncidents]);

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const loc = await getBrowserLocation();
      setUserLoc({ lat: loc.lat, lng: loc.lng });
      toast({ kind: 'success', title: 'Map centred on your location', message: 'Nearby emergency services are now sorted by distance from you.' });
    } catch (err) {
      toast({ kind: 'warning', title: 'Location not available', message: errorMessage(err) });
    } finally {
      setLocating(false);
    }
  };

  const filtered = useMemo(() => {
    return incidents.filter((i) => {
      if (activeOnly && !ACTIVE.includes(i.status)) return false;
      if (risk && i.riskLevel !== risk) return false;
      if (category && i.category !== category) return false;
      return true;
    });
  }, [incidents, activeOnly, risk, category]);

  const markers = useMemo(
    () => filtered
      .filter((i) => i.lat !== null && i.lng !== null)
      .map((i) => ({ id: i.id, code: i.code, title: i.title, category: i.category, riskLevel: i.riskLevel, status: i.status, lat: i.lat, lng: i.lng, locationLabel: i.locationLabel, isSimulated: i.isSimulated, sourceCount: i.sourceCount })),
    [filtered],
  );

  const handleIncidentClick = (point: { id: string }) => {
    const inc = filtered.find((i) => i.id === point.id);
    if (!inc) return;
    if (isOps) navigate(`/incidents/${inc.id}`);
    else setSelected(inc);
  };

  const facilityIcon = (type: string) => type === 'fire' ? Flame : type === 'police' ? ShieldAlert : Stethoscope;

  return (
    <div>
      <PageHeader
        eyebrow="Location intelligence"
        title="Emergency Map"
        subtitle={isOps ? 'Live incident map with risk filters, privacy-protected heat cells and nearby emergency services from OpenStreetMap.' : 'Public emergency incidents, your pinned location and nearby emergency services.'}
        actions={
          <>
            <button type="button" onClick={useMyLocation} disabled={locating} className="btn btn-dark btn-sm">{locating ? <Spinner className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}Centre on me</button>
            <button type="button" onClick={() => { loadIncidents(true); setRefreshKey((k) => k + 1); }} className="btn btn-dark btn-sm"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
          </>
        }
      />

      {userLoc ? (
        <Notice tone="info" className="mb-4">
          Using your location: {userLoc.lat.toFixed(4)}, {userLoc.lng.toFixed(4)}. Services are shown within {radius / 1000} km. Your location is not stored.
        </Notice>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-4">
          <div className="card flex flex-wrap items-end gap-3 p-4">
            <div>
              <label className="label" htmlFor="map-risk">Risk level</label>
              <select id="map-risk" className="input !w-auto !py-2" value={risk} onChange={(e) => setRisk(e.target.value)}>
                <option value="">All risk levels</option>
                {Object.entries(RISK_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="map-cat">Category</label>
              <select id="map-cat" className="input !w-auto !py-2" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All categories</option>
                {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-sm font-medium text-slate-700">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />Active only
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-sm font-medium text-slate-700">
              <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={showFacilities} onChange={(e) => setShowFacilities(e.target.checked)} />Emergency services
            </label>
            {isOps ? (
              <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-sm font-medium text-slate-700">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} />Heat cells
              </label>
            ) : null}
            <span className="ml-auto pb-2 text-xs font-medium text-slate-500">{markers.length} pin{markers.length === 1 ? '' : 's'}</span>
          </div>

          <div className="card overflow-hidden">
            <MapView
              key={refreshKey}
              incidents={markers}
              facilities={showFacilities ? facilities.map((f) => ({ id: f.id, type: f.type, name: f.name, lat: f.lat, lng: f.lng, address: f.address, phone: f.phone, distanceKm: f.distanceKm, source: f.source })) : []}
              heat={showHeat && isOps ? heat.map((h) => ({ id: h.id, lat: h.lat, lng: h.lng, count: h.count, label: h.label })) : []}
              userLocation={userLoc}
              center={userLoc ? [userLoc.lat, userLoc.lng] : [CITY_CENTER.lat, CITY_CENTER.lng]}
              zoom={userLoc ? 13 : 12}
              onIncidentClick={handleIncidentClick}
              height="560px"
              showIncidentLegend
              showFacilityLegend
              showHeatLegend={showHeat && isOps}
              className="rounded-none border-0"
            />
          </div>

          {loading ? <LoadingBlock dark label="Loading map incidents…" /> : null}
          {!loading && error ? <ErrorAlert message={error} onRetry={() => loadIncidents()} /> : null}

          <Notice tone="neutral" className="border-white/10 bg-white/[0.04] text-slate-300">
            Heat cells group reports into approximate 1.1 km areas so that no individual person or address is exposed. Simulated incidents are labelled.
          </Notice>
        </div>

        <div className="space-y-6">
          {selected ? (
            <div className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] font-semibold text-slate-500">{selected.code}</p>
                  <h2 className="mt-0.5 text-base font-bold text-slate-900">{selected.title}</h2>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="btn btn-ghost btn-sm">Close</button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <RiskBadge level={selected.riskLevel} />
                <StatusBadge status={selected.status} />
              </div>
              <p className="mt-2 text-xs text-slate-500">{selected.locationLabel || 'Location recorded'} · {timeAgo(selected.detectedAt)}</p>
              <Link to={`/incidents/${selected.id}`} className="btn btn-primary btn-sm mt-3 w-full">Open incident</Link>
            </div>
          ) : null}

          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Nearby emergency services</h2>
                <p className="text-xs text-slate-500">OpenStreetMap data around {userLoc ? 'your location' : 'the city centre'}</p>
              </div>
              <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
            </div>
            {facilityLoading ? <LoadingBlock label="Finding nearby services…" /> : facilities.length === 0 ? (
              <EmptyState icon={Siren} title="No services found" text="No police, medical or fire facilities were found in this radius. Try your own location." />
            ) : (
              <ul className="thin-scroll max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {facilities.map((f) => {
                  const Icon = facilityIcon(f.type);
                  return (
                    <li key={f.id} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
                      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white', f.type === 'fire' ? 'bg-red-600' : f.type === 'police' ? 'bg-blue-700' : 'bg-sky-600')}><Icon className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-bold text-slate-800">{f.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{f.type} · {typeof f.distanceKm === 'number' ? `${f.distanceKm.toFixed(1)} km` : 'distance unknown'}</p>
                        {f.address ? <p className="mt-0.5 truncate text-[11px] text-slate-400">{f.address}</p> : null}
                        {f.phone ? <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-600"><Phone className="h-3 w-3" />{f.phone}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {facilityNotice ? <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{facilityNotice}</p> : null}
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">This list is for information only. The app never calls these services automatically.</p>
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Incidents in view</h2>
              <List className="h-4 w-4 text-slate-400" />
            </div>
            {filtered.filter((i) => i.lat !== null && i.lng !== null).length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">No incidents match the current map filters.</p>
            ) : (
              <ul className="thin-scroll max-h-[320px] space-y-2 overflow-y-auto pr-1">
                {filtered.filter((i) => i.lat !== null && i.lng !== null).sort((a, b) => b.riskScore - a.riskScore).slice(0, 30).map((inc) => (
                  <li key={inc.id}>
                    <button
                      type="button"
                      onClick={() => (isOps ? navigate(`/incidents/${inc.id}`) : setSelected(inc))}
                      className="flex w-full items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-left transition hover:border-sky-300 hover:bg-sky-50"
                    >
                      <Layers className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-slate-500">{inc.code}</span>
                          <RiskBadge level={inc.riskLevel} />
                          {inc.isSimulated ? <span className="chip chip-indigo">Simulated</span> : null}
                        </span>
                        <span className="mt-1 block truncate text-[13px] font-semibold text-slate-800">{inc.title}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-slate-500">{inc.locationLabel || `${inc.lat?.toFixed(3)}, ${inc.lng?.toFixed(3)}`} · {timeAgo(inc.detectedAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
