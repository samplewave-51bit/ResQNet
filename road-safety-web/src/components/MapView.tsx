import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  BENGALURU_DEFAULT_CENTER,
  type Coordinates,
  type GridCoverageItem,
} from '@samplewave-51bit/dispatch-core';
import { useTheme } from '../lib/theme-context';

interface MapViewProps {
  center?: Coordinates;
  incidentLocation?: Coordinates | null;
  responderLocation?: Coordinates | null;
  grids?: GridCoverageItem[];
  onPickLocation?: (coords: Coordinates) => void;
  heightClassName?: string;
}

export function MapView({
  center = BENGALURU_DEFAULT_CENTER,
  incidentLocation,
  responderLocation,
  grids = [],
  onPickLocation,
  heightClassName = 'h-72',
}: MapViewProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current).setView(
      [center.latitude, center.longitude],
      13,
    );

    const tileUrl =
      theme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
    const tile = L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileLayerRef.current = tile;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const tileUrl =
      theme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onPickLocation) return;
    const handler = (e: L.LeafletMouseEvent) => {
      onPickLocation({ latitude: e.latlng.lat, longitude: e.latlng.lng });
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [onPickLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const g of grids) {
      if (g.boundaryGeoJson.length >= 3) {
        L.polygon(g.boundaryGeoJson, {
          color: g.isUnderstaffed ? '#ef4444' : '#22c55e',
          fillColor: g.isUnderstaffed ? '#ef4444' : '#22c55e',
          fillOpacity: 0.25,
          weight: 2,
        })
          .bindPopup(
            `<strong>${g.name ?? g.gridId}</strong><br/>Available: ${g.availableAmbulances}/${g.minAmbulances}`,
          )
          .addTo(group);
      }
    }

    if (incidentLocation) {
      L.circleMarker([incidentLocation.latitude, incidentLocation.longitude], {
        radius: 10,
        color: '#ffffff',
        fillColor: '#dc2626',
        fillOpacity: 0.95,
        weight: 2,
      })
        .bindPopup('Crash Incident Location')
        .addTo(group);
    }

    if (responderLocation) {
      L.circleMarker([responderLocation.latitude, responderLocation.longitude], {
        radius: 8,
        color: '#ffffff',
        fillColor: '#2563eb',
        fillOpacity: 0.95,
        weight: 2,
      })
        .bindPopup('Assigned Responder')
        .addTo(group);
    }

    if (incidentLocation && responderLocation) {
      L.polyline(
        [
          [responderLocation.latitude, responderLocation.longitude],
          [incidentLocation.latitude, incidentLocation.longitude],
        ],
        {
          color: '#0284c7',
          weight: 3,
          dashArray: '6 8',
          opacity: 0.85,
        },
      ).addTo(group);
      map.fitBounds(
        L.latLngBounds(
          [incidentLocation.latitude, incidentLocation.longitude],
          [responderLocation.latitude, responderLocation.longitude],
        ),
        { padding: [36, 36], maxZoom: 15 },
      );
    } else if (incidentLocation) {
      map.setView([incidentLocation.latitude, incidentLocation.longitude], 14);
    }
  }, [incidentLocation, responderLocation, grids]);

  return (
    <div
      ref={containerRef}
      className={`relative z-0 isolate w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 shadow-xs overflow-hidden ${heightClassName}`}
      aria-label="Interactive emergency map"
    />
  );
}
