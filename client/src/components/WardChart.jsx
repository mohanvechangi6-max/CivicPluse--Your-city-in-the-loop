import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function WardChart({ data }) {
  return <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 10, right: 8, left: -18, bottom: 2 }}><CartesianGrid strokeDasharray="3 6" vertical={false} stroke="#e7ede8" /><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: '#88958d', fontSize: 11 }} /><YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#88958d', fontSize: 10 }} /><Tooltip cursor={{ fill: '#f2f5f0' }} formatter={(value) => [`${value}%`, 'Score']} /><Bar dataKey="score" radius={[7, 7, 0, 0]} barSize={30}>{data.map((item, index) => <Cell key={item.name} fill={index === 0 ? '#167b57' : '#9bcbb5'} />)}</Bar></BarChart></ResponsiveContainer>;
}
