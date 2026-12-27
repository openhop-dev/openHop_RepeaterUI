import type { Component } from 'vue'
import {
  LayoutDashboard, Megaphone, Activity, Cable, MapPin, Gauge,
  BarChart2, Server, Cpu, Settings, Antenna, Terminal,
  Users2, ScrollText, HelpCircle, Puzzle,
  ShieldCheck, Wrench, Radio, Timer, Percent, Globe, KeyRound, Eye, Scale,
  DatabaseBackup, Database, MemoryStick, Building2, Bot, Repeat2, Palette,
} from '@lucide/vue'

export type NavItemConfig = {
  id: string
  label: string
  /** Optional translation key; custom items can keep a literal label. */
  labelKey?: string
  icon?: Component
  /** Navigate to this route when clicked (leaf nodes only). */
  route?: string
  /** Query params merged into the route on navigation. */
  params?: Record<string, string>
  /**
   * Routes (exact or prefix) that cause this item — and its ancestors — to
   * show as active. Defaults to `[route]` when `route` is set.
   */
  activeOn?: string[]
  /** Child items. Presence makes this a collapsible group, not a link. */
  children?: NavItemConfig[]
  /**
   * Named action to invoke instead of navigating. The handler is registered
   * via provide/inject in the sidebar — the config stays decoupled from stores.
   */
  action?: string
  /**
   * Named capability that must be truthy for this item to appear.
   * Must be a key in knownCapabilities — enforced by the type and the test suite.
   */
  enabledWhen?: Capability
}

/**
 * Every optional device feature that nav items can gate on.
 * Adding a new `enabledWhen` value here is the only place you need to change
 * (plus registering it in Sidebar.vue's `capabilities` computed).
 */
export const knownCapabilities = ['gps', 'sensors', 'mcp'] as const
export type Capability = typeof knownCapabilities[number]

export const navigationItems: NavItemConfig[] = [
  { id: 'dashboard',   label: 'Dashboard', labelKey: 'navigation.dashboard',   icon: LayoutDashboard, route: '/' },
  { id: 'send-advert', label: 'Send Advert', labelKey: 'navigation.send-advert', icon: Megaphone,        action: 'sendAdvert' },
  {
    id: 'monitoring', label: 'Monitoring', labelKey: 'navigation.monitoring', icon: Activity,
    children: [
      { id: 'neighbors', label: 'Neighbors', labelKey: 'navigation.neighbors', icon: Users2,  route: '/neighbors' },
      { id: 'sessions',  label: 'Sessions', labelKey: 'navigation.sessions',  icon: Cable,   route: '/sessions' },
      { id: 'gps',       label: 'GPS', labelKey: 'navigation.gps',       icon: MapPin,  route: '/gps',     enabledWhen: 'gps' },
      { id: 'sensors',   label: 'Sensors', labelKey: 'navigation.sensors',   icon: Gauge,   route: '/sensors', enabledWhen: 'sensors' },
    ],
  },
  {
    id: 'analytics', label: 'Analytics', labelKey: 'navigation.analytics', icon: BarChart2,
    children: [
      { id: 'statistics', label: 'Statistics', labelKey: 'navigation.statistics', icon: BarChart2,  route: '/statistics' },
      { id: 'rf-health-correlation', label: 'RF Health Correlation', labelKey: 'navigation.rf-health-correlation', icon: BarChart2, route: '/rf-health-correlation' },
      { id: 'path-explorer', label: 'Path Explorer', labelKey: 'navigation.path-explorer', icon: Activity, route: '/path-explorer' },
      { id: 'neighbor-links', label: 'Neighbour Links', labelKey: 'navigation.neighbor-links', icon: Cable, route: '/neighbor-links' },
      { id: 'packet-archive', label: 'Packet Archive', labelKey: 'navigation.packet-archive', icon: ScrollText, route: '/packet-archive' },
      { id: 'logs',       label: 'Logs', labelKey: 'navigation.logs',       icon: ScrollText, route: '/logs' },
    ],
  },
  {
    id: 'system', label: 'System', labelKey: 'navigation.system', icon: Server,
    children: [
      {
        id: 'configuration', label: 'Configuration', labelKey: 'navigation.configuration', icon: Settings,
        activeOn: ['/configuration', '/cad-calibration'],
        children: [
          {
            id: 'config-radio', label: 'Radio', labelKey: 'navigation.config-radio', icon: Antenna,
            activeOn: ['/configuration'],
            children: [
              { id: 'config-radio-settings', label: 'Radio Settings', labelKey: 'navigation.config-radio-settings',    icon: Radio,    route: '/configuration', params: { tab: 'radio' },          activeOn: ['/configuration'] },
              { id: 'config-radio-hardware', label: 'Radio Hardware', labelKey: 'navigation.config-radio-hardware',    icon: Antenna,  route: '/configuration', params: { tab: 'radio-hardware' }, activeOn: ['/configuration'] },
              { id: 'config-repeater',       label: 'Repeater', labelKey: 'navigation.config-repeater',          icon: Repeat2,  route: '/configuration', params: { tab: 'repeater' },       activeOn: ['/configuration'] },
              { id: 'config-duty',           label: 'Duty Cycle', labelKey: 'navigation.config-duty',        icon: Percent,  route: '/configuration', params: { tab: 'duty' },           activeOn: ['/configuration'] },
              { id: 'config-delays',         label: 'TX Delays', labelKey: 'navigation.config-delays',         icon: Timer,    route: '/configuration', params: { tab: 'delays' },         activeOn: ['/configuration'] },
            ],
          },
          {
            id: 'config-access', label: 'Access', labelKey: 'navigation.config-access', icon: ShieldCheck,
            activeOn: ['/configuration'],
            children: [
              { id: 'config-advert',        label: 'Advert Limits', labelKey: 'navigation.config-advert',        icon: Megaphone, route: '/configuration', params: { tab: 'advert' },        activeOn: ['/configuration'] },
              { id: 'config-transport',     label: 'Regions/Keys', labelKey: 'navigation.config-transport',         icon: Globe,     route: '/configuration', params: { tab: 'transport' },     activeOn: ['/configuration'] },
              { id: 'config-api-tokens',    label: 'API Tokens', labelKey: 'navigation.config-api-tokens',           icon: KeyRound,  route: '/configuration', params: { tab: 'api-tokens' },    activeOn: ['/configuration'] },
              { id: 'config-mcp',           label: 'MCP',                  icon: Bot,       route: '/configuration', params: { tab: 'mcp' },           activeOn: ['/configuration'], enabledWhen: 'mcp' },
              { id: 'config-web',           label: 'Web Options', labelKey: 'navigation.config-web',          icon: Globe,     route: '/configuration', params: { tab: 'web' },           activeOn: ['/configuration'] },
              { id: 'config-observer',      label: 'Observer', labelKey: 'navigation.config-observer',             icon: Eye,       route: '/configuration', params: { tab: 'observer' },      activeOn: ['/configuration'] },
              { id: 'config-policy-engine', label: 'Policies', labelKey: 'navigation.config-policy-engine',             icon: Scale,     route: '/configuration', params: { tab: 'policy-engine' }, activeOn: ['/configuration'] },
            ],
          },
          {
            id: 'config-maintenance', label: 'Maintenance', labelKey: 'navigation.config-maintenance', icon: Wrench,
            activeOn: ['/configuration'],
            children: [
              { id: 'config-backup',   label: 'Backup', labelKey: 'navigation.config-backup',   icon: DatabaseBackup, route: '/configuration', params: { tab: 'backup' },   activeOn: ['/configuration'] },
              { id: 'config-database', label: 'Database', labelKey: 'navigation.config-database', icon: Database,       route: '/configuration', params: { tab: 'database' }, activeOn: ['/configuration'] },
              { id: 'config-memory',   label: 'Memory', labelKey: 'navigation.config-memory',   icon: MemoryStick,    route: '/configuration', params: { tab: 'memory' },   activeOn: ['/configuration'] },
              { id: 'config-sensors',  label: 'Sensor Manager', labelKey: 'navigation.config-sensors', icon: Gauge, route: '/configuration', params: { tab: 'sensormanager' }, activeOn: ['/configuration'] },
            ],
          },
          {
            id: 'config-interface', label: 'Interface', labelKey: 'navigation.config-interface', icon: Palette,
            activeOn: ['/configuration'],
            children: [
              { id: 'config-appearance', label: 'Appearance', labelKey: 'navigation.config-appearance', icon: Palette, route: '/configuration', params: { tab: 'appearance' }, activeOn: ['/configuration'] },
            ],
          },
        ],
      },
      { id: 'system-stats', label: 'System Stats', labelKey: 'navigation.system-stats', icon: Cpu,      route: '/system-stats' },
      { id: 'plugins',      label: 'Plugins', labelKey: 'navigation.plugins',      icon: Puzzle,   route: '/plugins' },
      { id: 'terminal',     label: 'Terminal', labelKey: 'navigation.terminal',     icon: Terminal,  route: '/terminal' },
    ],
  },
  {
    id: 'room', label: 'Rooms, Companions', labelKey: 'navigation.room', icon: Users2,
    children: [
      { id: 'room-servers', label: 'Room Servers', labelKey: 'navigation.room-servers', icon: Building2, route: '/room-servers' },
      { id: 'companions',   label: 'Companions', labelKey: 'navigation.companions',   icon: Bot,       route: '/companions' },
    ],
  },
  { id: 'help', label: 'Help', labelKey: 'navigation.help', icon: HelpCircle, route: '/help' },
]
