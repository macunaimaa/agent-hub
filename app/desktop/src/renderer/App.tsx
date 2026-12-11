import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Theme } from '@astryxdesign/core/theme'
import { ToastViewport } from '@astryxdesign/core/Toast'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useMemo, useRef, useState } from 'react'
import { colorOf, back, clearError, getApp, init, openLocation, replaceRoute, routeProject, showActivity, showOverview, showToday, toggleTodayOnly, useApp, type Route } from './state/store'
import { allProjects } from './domain/sessions'
import { projectTheme } from './theme'
import { findItem, findProject } from './domain/location'
import { AppearanceDialog, SettingsDialog } from './components/Dialogs'
import { Inspector } from './components/Inspector'
import { Sidebar } from './components/Sidebar'
import { TopBar, type SearchScope } from './components/TopBar'
import { ActivityView } from './views/ActivityView'
import { ConversationsView } from './views/ConversationsView'
import { FolderView } from './views/FolderView'
import { HomeView } from './views/HomeView'
import { LibraryView } from './views/LibraryView'
import { ProjectView } from './views/ProjectView'
import { ReaderView } from './views/ReaderView'
import { SearchView } from './views/SearchView'
import { WelcomeView } from './views/WelcomeView'
import type { SearchResult } from './domain/search'

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null

export function App() {
  const info = useApp((s) => s.info)
  const snapshot = useApp((s) => s.snapshot)
  const error = useApp((s) => s.error)
  const route = useApp((s) => s.route)
  const history = useApp((s) => s.history)
  const searchIndex = useApp((s) => s.searchIndex)
  const [appearanceFor, setAppearanceFor] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [scope, setScope] = useState<SearchScope>('all')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => void init(), [])

  const projectName = routeProject(route)
  const workspace = useApp((s) => s.workspace)
  const colorOverride = useApp((s) => (projectName ? colorOf(s, projectName) : undefined))
  const theme = useMemo(() => projectTheme(searching ? null : projectName, searching ? undefined : colorOverride), [projectName, colorOverride, searching])

  const results = useMemo(
    () => (searching ? searchIndex.search(query, scope === 'project' ? projectName : null) : []),
    [searching, searchIndex, query, scope, projectName],
  )

  const closeSearch = () => {
    setSearching(false)
    setQuery('')
    inputRef.current?.blur()
  }
  const beginSearch = () => {
    setSearching(true)
    inputRef.current?.focus()
    inputRef.current?.select()
  }
  const openResult = (result: SearchResult) => {
    closeSearch()
    openLocation(result.location)
  }

  useEffect(() => window.hub.onCommand((command) => {
    if (command === 'search') beginSearch()
    else if (command === 'overview') (closeSearch(), showOverview())
    else if (command === 'today') (closeSearch(), showToday())
    else if (command === 'activity') (closeSearch(), showActivity())
    else setSettingsOpen(true)
  }), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod && !event.altKey && event.key.toLowerCase() === 't' && !isEditable(event.target) && !searching) {
        event.preventDefault()
        toggleTodayOnly()
      } else if (event.key === 'Escape') {
        if (searching) closeSearch()
        else if (history.length > 0 && !isEditable(event.target)) back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => setSelected(0), [query, scope])
  useEffect(() => {
    document.querySelector(`[data-search-row="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const project = projectName ? findProject(snapshot, projectName) : undefined
  const backTitle = history.length > 0 ? `Back · ${routeTitle(history[history.length - 1]!)}` : null

  const inspector = (() => {
    if (!project || searching) return null
    if (route.name === 'project' && (route.itemId || route.notes)) {
      return <Inspector project={project} itemId={route.itemId} turn={route.turn} onClose={() => replaceRoute({ name: 'project', project: project.name })} />
    }
    if (route.name === 'page' && route.inspector) {
      return <Inspector project={project} itemId={route.pageId} turn={undefined} onClose={() => replaceRoute({ ...route, inspector: false })} />
    }
    return null
  })()

  const content = (() => {
    if (searching) {
      return (
        <SearchView
          results={results}
          query={query}
          selected={selected}
          onOpen={openResult}
        />
      )
    }
    if (!snapshot) {
      if (error || (info && !info.installed)) return <WelcomeView info={info} error={error} />
      return (
        <VStack align="center" justify="center" className="ah-fill">
          <Spinner label="Loading the hub" />
        </VStack>
      )
    }
    switch (route.name) {
      case 'activity':
        return <ActivityView day={route.day} />
      case 'folder': {
        const folder = allProjects(workspace).find((p) => p.path === route.path)
        return folder ? <FolderView project={folder} session={route.session} /> : <ActivityView />
      }
      case 'home':
        return <HomeView />
      case 'conversations':
        return <ConversationsView />
      case 'library':
        return project ? <LibraryView key={project.name} project={project} /> : null
      case 'page': {
        const page = findItem(project, route.pageId)
        return project && page ? <ReaderView project={project} page={page} inspector={route.inspector} /> : null
      }
      case 'project':
        return project ? (
          <ProjectView project={project} selectedId={route.itemId} selectedTurn={route.turn} onAppearance={setAppearanceFor} />
        ) : null
    }
  })()

  const mac = info?.platform === 'darwin'
  return (
    <Theme theme={theme} mode="system">
      <ToastViewport position="bottomEnd">
        <VStack className="ah-root" data-mac={mac || undefined} gap={0}>
          <div className="ah-titlebar">
            <Text size="lg" weight="semibold" color="secondary" className="ah-titlebar-text">
              Agent Hub
            </Text>
          </div>
          <div className="ah-shell" data-inspector={inspector ? '' : undefined}>
            <Sidebar onAppearance={setAppearanceFor} onSearch={beginSearch} />
            <VStack className="ah-main" gap={0}>
              <TopBar
                query={query}
                onQuery={(value) => {
                  setQuery(value)
                  if (!searching) setSearching(true)
                }}
                scope={scope}
                onScope={setScope}
                searching={searching}
                onClose={closeSearch}
                inputRef={inputRef}
                canScopeProject={projectName !== null}
                backLabel={backTitle}
                onKeyDown={(event) => {
                  if (!searching) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setSelected((i) => Math.min(Math.max(i + (event.key === 'ArrowDown' ? 1 : -1), 0), Math.max(results.length - 1, 0)))
                  } else if (event.key === 'Enter') {
                    const hit = results[selected] ?? results[0]
                    if (hit) openResult(hit)
                  }
                }}
              />
              <VStack className="ah-content" gap={0}>
                {content}
              </VStack>
              {error && snapshot && (
                <div className="ah-error-banner">
                  <Banner
                    status="error"
                    title="Something went wrong"
                    description={error}
                    isDismissable
                    onDismiss={clearError}
                    endContent={<Button size="sm" label="Dismiss" variant="ghost" onClick={clearError} />}
                  />
                </div>
              )}
            </VStack>
            {inspector && <aside className="ah-inspector-col">{inspector}</aside>}
          </div>
          {appearanceFor && <AppearanceDialog project={appearanceFor} onClose={() => setAppearanceFor(null)} />}
          {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
        </VStack>
      </ToastViewport>
    </Theme>
  )
}

function routeTitle(route: Route): string {
  switch (route.name) {
    case 'home':
      return getApp().todayOnly ? 'Today' : 'Overview'
    case 'conversations':
      return 'Conversations'
    case 'activity':
      return 'Activity'
    case 'folder':
      return route.path.split(/[\\/]/).pop() ?? 'Folder'
    case 'library':
      return 'HTML files'
    case 'page':
      return 'Page'
    case 'project':
      return route.itemId ? route.itemId : 'Timeline'
  }
}

