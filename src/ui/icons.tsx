import type { ReactNode } from 'react'
import type { Weather } from '../config/weather'

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const CLOUD = 'M7 17.5a4 4 0 0 1-.4-7.98 5.5 5.5 0 0 1 10.6-.9A4.45 4.45 0 0 1 17 17.5Z'
const HIGH = 'M7 14a3.7 3.7 0 0 1-.4-7.38 5.2 5.2 0 0 1 10-.85A4.15 4.15 0 0 1 16.6 14Z'

export const WeatherIcon: Record<Weather, ReactNode> = {
  sunny: (
    <Icon>
      <circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none" />
      <path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.35 5.35l1.85 1.85M16.8 16.8l1.85 1.85M5.35 18.65l1.85-1.85M16.8 7.2l1.85-1.85" />
    </Icon>
  ),
  cloudy: <Icon><path d={CLOUD} fill="currentColor" fillOpacity=".22" /></Icon>,
  rainy: <Icon><path d={HIGH} fill="currentColor" fillOpacity=".22" /><path d="m8.4 17-1.3 3.6M12.6 17l-1.3 3.6M16.8 17l-1.3 3.6" /></Icon>,
  foggy: <Icon><path d="M4 7h11M18.5 7H20M4 11.5h2.5M10 11.5h10M4 16h9M16.5 16H20M7 20.5h8" /></Icon>,
  snowy: <Icon><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.6 4.4 12 6.6l2.4-2.2M9.6 19.6l2.4-2.2 2.4 2.2M4.2 11.3l3.1-.9-.8-3.1M19.8 12.7l-3.1.9.8 3.1M19.8 11.3l-3.1-.9.8-3.1M4.2 12.7l3.1.9-.8 3.1" /></Icon>,
  night: <Icon><path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z" fill="currentColor" fillOpacity=".22" /><path d="M16.5 4.2v3M15 5.7h3" /></Icon>,
}

export const CarIcon = () => (
  <Icon>
    <path d="M3 15.5v-2.6c0-.8.5-1.5 1.3-1.7l2-.6 2.3-3.2c.5-.6 1.2-1 2-1h4.2c.8 0 1.6.4 2 1.1l1.7 3 1.6.6c.6.3.9.8.9 1.4v3c0 .6-.4 1-1 1h-1.2M15.2 16.5H8.8M4.8 16.5H4a1 1 0 0 1-1-1" />
    <circle cx="6.8" cy="16.5" r="2" />
    <circle cx="17.2" cy="16.5" r="2" />
    <path d="M7 10.6h10.6" />
  </Icon>
)
export const CameraIcon = () => <Icon><rect x="3" y="7.5" width="12.5" height="10" rx="2" /><path d="m15.5 11 5.5-3v9l-5.5-3" /></Icon>
export const WheelIcon = () => <Icon><circle cx="12" cy="12" r="8.8" /><circle cx="12" cy="12" r="2.2" /><path d="M3.6 10.4 9.9 11.4M20.4 10.4l-6.3 1M12 14.2v6.4" /></Icon>
export const MapIcon = () => <Icon><path d="M9.5 21 11 3M14.5 21 13 3M12 6v2M12 11.5v2M12 17v2M3.5 12.5c1.4-2 3-2 4.4 0M16.2 8.5c1.4-2 3-2 4.4 0" /></Icon>
export const PauseIcon = () => <Icon><path d="M8.5 5v14M15.5 5v14" strokeWidth="2.6" /></Icon>
export const GearIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5" strokeWidth="2.4" />
    <circle cx="12" cy="12" r="6.4" />
  </Icon>
)
export const SoundIcon = ({ off }: { off: boolean }) => (
  <Icon>
    <path d="M4 9.5v5h3.2L12 18.8V5.2L7.2 9.5Z" fill="currentColor" fillOpacity=".22" />
    {off ? <path d="m16 9.5 5 5M21 9.5l-5 5" /> : <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 6.6a7.6 7.6 0 0 1 0 10.8" />}
  </Icon>
)
export const ResetIcon = () => <Icon><path d="M4.5 5v4.6h4.6M4.9 9.6A8 8 0 1 1 4 13.5" /></Icon>
export const ArrowIcon = ({ turn }: { turn: number }) => (
  <Icon>
    <g transform={`rotate(${turn} 12 12)`}>
      <path d="M12 19V5M6 11l6-6 6 6" strokeWidth="2.6" />
    </g>
  </Icon>
)
