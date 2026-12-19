import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { DesktopAPI, Preferences, TreeItem } from '../shared/api'
import type { PluginValues } from '../shared/plugins'
import type { Plugin } from './registry'

// Only compiled-in components can use the sidebar. Local scripts still receive
// just the data explicitly granted to a command.
export interface SidebarHost {
  items: TreeItem[]
  pageId?: string
  creationLocation: string
  openItem: (item: TreeItem, newTab: boolean) => void
  listSearchCandidates: DesktopAPI['listSearchCandidates']
  calendarDates: Preferences['calendarDates']
  linkDate: (id: string, date: string | null) => void
  createForDate: (date: string, name: string) => void
}

export interface SidebarProps extends SidebarHost {
  settings: PluginValues
  change: (values: PluginValues) => void
  close: () => void
}

export interface SidebarContribution {
  Icon: LucideIcon
  Panel: ComponentType<SidebarProps>
  access: string
}

export function sidebarPanels(plugins: Plugin[], host: SidebarHost, update: (plugin: Plugin, values: PluginValues) => void) {
  return plugins.flatMap(plugin => {
    const sidebar = plugin.bundled?.sidebar
    if (!sidebar || !plugin.config.enabled) return []
    const { Panel, Icon } = sidebar
    const { id, name } = plugin.manifest
    const settings = plugin.config.values
    const change = (patch: PluginValues) => update(plugin, patch)
    const close = () => {
      change({ expanded: false })
      document.getElementById(id + '-toggle')?.focus()
    }
    return [{
      id, name, icon: <Icon aria-hidden="true" />,
      toggle: () => change({ expanded: !settings.expanded }),
      content: settings.expanded ? <Panel {...host} settings={settings} change={change} close={close} /> : null,
    }]
  })
}
