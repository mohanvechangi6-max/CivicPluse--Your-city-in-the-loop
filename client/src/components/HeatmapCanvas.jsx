import { useEffect } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet.heat';
import 'leaflet/dist/leaflet.css';

function HeatLayer({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!L.heatLayer) return undefined;
    const layer = L.heatLayer(points, { radius: 27, blur: 19, maxZoom: 16, minOpacity: 0.22, gradient: { 0.18: '#72c5aa', 0.45: '#b5d76b', 0.7: '#ffad65', 1: '#eb674c' } });
    layer.addTo(map);
    return () => map.removeLayer(layer);
  }, [map, points]);
  return null;
}

function BoundsListener({ onBoundsChange }) {
  const map = useMap();
  useMapEvents({ moveend: () => {
    const bounds = map.getBounds();
    onBoundsChange({ minLng: bounds.getWest(), minLat: bounds.getSouth(), maxLng: bounds.getEast(), maxLat: bounds.getNorth(), zoom: map.getZoom() });
  } });
  useEffect(() => {
    const bounds = map.getBounds();
    onBoundsChange({ minLng: bounds.getWest(), minLat: bounds.getSouth(), maxLng: bounds.getEast(), maxLat: bounds.getNorth(), zoom: map.getZoom() });
  }, [map, onBoundsChange]);
  return null;
}

export default function HeatmapCanvas({ center, points, onBoundsChange }) {
  return <><MapContainer center={center} zoom={12} scrollWheelZoom className="heatmap-view"><HeatLayer points={points} /><TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /><BoundsListener onBoundsChange={onBoundsChange} /></MapContainer><div className="heatmap-legend"><b>Report density</b><span>Fewer</span><i /><i /><i /><i /><span>More</span></div><div className="heatmap-credit">Public data · no personal information</div></>;
}
