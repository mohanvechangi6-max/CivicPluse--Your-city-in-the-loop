import L from 'leaflet';
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

const pinIcon = L.divIcon({ className: 'map-pin-icon', html: '<span></span>', iconSize: [25, 25], iconAnchor: [12, 22] });

function PickOnMap({ onPick }) {
  useMapEvents({ click: ({ latlng }) => onPick({ latitude: latlng.lat, longitude: latlng.lng }) });
  return null;
}

export default function MapPicker({ value, onChange, className = '' }) {
  const center = value?.latitude && value?.longitude ? [value.latitude, value.longitude] : [17.385, 78.4867];
  return <div className={`map-frame ${className}`}><MapContainer center={center} zoom={13} scrollWheelZoom className="map-view">
    <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    <PickOnMap onPick={onChange} />
    {value?.latitude && value?.longitude && <Marker position={[value.latitude, value.longitude]} icon={pinIcon} />}
  </MapContainer><div className="map-hint"><span className="map-hint-icon">⌖</span>Click the map to drop a pin</div></div>;
}
