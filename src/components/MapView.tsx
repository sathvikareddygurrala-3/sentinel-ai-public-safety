import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { categoryMeta, CITY_CENTER, RISK_META } from '../lib/constants';

export interface MapIncidentPoint {
  id: string;
  code: string;
  title: string;
  category: string;
  riskLevel: string;
  status: string;
  lat: number | null;
  lng: number | null;
  locationLabel?: string | null;
  isSimulated?: boolean;
  sourceCount?: number;
}

export interface MapFacilityPoint {
  id: string;
  type: string;
  name: string;
  lat: number;
  lng: number;
  address?: string | null;
  phone?: string | null;
  distanceKm?: number;
  source?: string;
}

export interface MapHeatPoint {
  id: string;
  lat: number;
  lng: number;
  count: number;
  label?: string;
}

interface MapViewProps {
  incidents?: MapIncidentPoint[];
  facilities?: MapFacilityPoint[];
  heat?: MapHeatPoint[];
  userLocation?: { lat: number; lng: number } | null;
  pickLocation?: { lat: number; lng: number } | null;
  onIncidentClick?: (incident: MapIncidentPoint) => void;
  onMapClick?: (lat: number, lng: number) => void;
  center?: [number, number];
  zoom?: number;
  height?: string;
  showIncidentLegend?: boolean;
  showFacilityLegend?: boolean;
  showHeatLegend?: boolean;
  className?: string;
}

const ACTIVE_STATUSES = ['pending_verification', 'verified', 'dispatched', 'acknowledged', 'in_progress'];

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

const FACILITY_LETTER: Record<string, string> = { police: 'P', medical: 'H', fire: 'F' };

export default function MapView({
  incidents = [], facilities = [], heat = [], userLocation = null, pickLocation = null, onIncidentClick, onMapClick,
  center, zoom = 12, height = '420px', showIncidentLegend = false, showFacilityLegend = false, showHeatLegend = false, className = '',
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const clickRef = useRef(onMapClick);
  const incidentClickRef = useRef(onIncidentClick);
  const fittedRef = useRef(false);
  const lastFocusRef = useRef('');
  clickRef.current = onMapClick;
  incidentClickRef.current = onIncidentClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const start: [number, number] = center || [CITY_CENTER.lat, CITY_CENTER.lng];
    const map = L.map(containerRef.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: true, zoomAnimation: false, fadeAnimation: false }).setView(start, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => { clickRef.current?.(e.latlng.lat, e.latlng.lng); });
    mapRef.current = map;
    const t = window.setTimeout(() => map.invalidateSize(), 120);
    return () => {
      window.clearTimeout(t);
      layerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
    // Mount-only setup. Center/zoom changes are handled through pickLocation / userLocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    heat.forEach((h) => {
      if (!Number.isFinite(h.lat) || !Number.isFinite(h.lng)) return;
      const color = h.count >= 3 ? '#dc2626' : h.count === 2 ? '#ef4444' : '#f97316';
      const radius = Math.min(1500, 260 + Math.max(1, h.count) * 190);
      L.circle([h.lat, h.lng], { radius, color, weight: 1, fillColor: color, fillOpacity: 0.3 })
        .addTo(group)
        .bindTooltip(`${h.count} report${h.count === 1 ? '' : 's'} in this privacy-protected area cell`, { direction: 'top', sticky: true });
      bounds.push([h.lat, h.lng]);
    });

    facilities.forEach((f) => {
      if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng)) return;
      const type = ['police', 'medical', 'fire'].includes(f.type) ? f.type : 'medical';
      const html = `<div class="map-facility facility-${type}" aria-hidden="true">${FACILITY_LETTER[type]}</div>`;
      L.marker([f.lat, f.lng], { icon: L.divIcon({ className: '', html, iconSize: [24, 24], iconAnchor: [12, 12] }), zIndexOffset: 100 })
        .addTo(group)
        .bindTooltip(`${esc(f.name)}${f.distanceKm !== undefined ? ` · ${f.distanceKm.toFixed(1)} km` : ''}`, { direction: 'top' });
      bounds.push([f.lat, f.lng]);
    });

    incidents.forEach((inc) => {
      if (inc.lat === null || inc.lng === null || !Number.isFinite(inc.lat) || !Number.isFinite(inc.lng)) return;
      const meta = categoryMeta(inc.category);
      const active = ACTIVE_STATUSES.includes(inc.status);
      const critical = active && (inc.riskLevel === 'critical' || inc.riskLevel === 'high');
      const html = `<div class="map-pin ${meta.marker} ${critical ? 'pin-critical' : ''} ${active ? '' : 'pin-muted'}" role="button" aria-label="${esc(inc.title)}"><span>${esc(meta.short)}</span></div>`;
      const marker = L.marker([inc.lat, inc.lng], {
        icon: L.divIcon({ className: '', html, iconSize: [32, 32], iconAnchor: [16, 16] }),
        zIndexOffset: inc.riskLevel === 'critical' ? 600 : inc.riskLevel === 'high' ? 500 : 300,
      }).addTo(group);
      const tip = `${esc(inc.code)} · ${esc(inc.title)}<br/>${esc(RISK_META[inc.riskLevel]?.label || inc.riskLevel)} risk${inc.isSimulated ? ' · Simulated' : ''}`;
      marker.bindTooltip(tip, { direction: 'top', offset: [0, -10] });
      marker.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        incidentClickRef.current?.(inc);
      });
      bounds.push([inc.lat, inc.lng]);
    });

    if (userLocation) {
      L.marker([userLocation.lat, userLocation.lng], {
        icon: L.divIcon({ className: '', html: '<div class="map-user" aria-hidden="true"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 800,
      }).addTo(group).bindTooltip('Your shared location', { direction: 'top', offset: [0, -12] });
      bounds.push([userLocation.lat, userLocation.lng]);
    }
    if (pickLocation) {
      L.marker([pickLocation.lat, pickLocation.lng], {
        icon: L.divIcon({ className: '', html: '<div class="map-pick" aria-hidden="true">+</div>', iconSize: [28, 28], iconAnchor: [14, 26] }),
        zIndexOffset: 850,
      }).addTo(group).bindTooltip('Selected incident / search point', { direction: 'top', offset: [0, -22] });
      bounds.push([pickLocation.lat, pickLocation.lng]);
    }

    const focus = pickLocation ? `pick:${pickLocation.lat.toFixed(5)},${pickLocation.lng.toFixed(5)}` : userLocation ? `user:${userLocation.lat.toFixed(5)},${userLocation.lng.toFixed(5)}` : '';
    if (focus && focus !== lastFocusRef.current) {
      lastFocusRef.current = focus;
      const target = pickLocation || userLocation;
      if (target) map.setView([target.lat, target.lng], Math.max(map.getZoom(), 14), { animate: true });
    } else if (!fittedRef.current && bounds.length > 0) {
      fittedRef.current = true;
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 14 });
    }
  }, [incidents, facilities, heat, userLocation, pickLocation]);

  return (
    <div className={className}>
      <div ref={containerRef} style={{ height }} className="z-0 w-full overflow-hidden rounded-xl border border-slate-200 bg-sky-100" role="application" aria-label="Interactive emergency map" />
      {(showIncidentLegend || showFacilityLegend || showHeatLegend) ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          {showIncidentLegend ? (
            <>
              <span className="font-semibold text-slate-500">Incidents:</span>
              {Object.entries({ accident: 'Accident', violence: 'Violence', medical: 'Medical', fire: 'Fire', suspicious: 'Suspicious', other: 'Other' }).map(([key, label]) => (
                <span key={key} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: categoryMeta(key).color }} />{label}</span>
              ))}
            </>
          ) : null}
          {showFacilityLegend ? (
            <>
              <span className="font-semibold text-slate-500">Facilities:</span>
              <span className="inline-flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded bg-blue-700 text-[9px] font-bold text-white">P</span>Police</span>
              <span className="inline-flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded bg-sky-600 text-[9px] font-bold text-white">H</span>Hospital</span>
              <span className="inline-flex items-center gap-1.5"><span className="flex h-4 w-4 items-center justify-center rounded bg-red-700 text-[9px] font-bold text-white">F</span>Fire station</span>
            </>
          ) : null}
          {showHeatLegend ? (
            <>
              <span className="font-semibold text-slate-500">Report density:</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-orange-500" />1 report</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-red-500" />2</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded-full bg-red-700" />3+</span>
              <span className="text-slate-400">· approximate 1.1 km cells</span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
