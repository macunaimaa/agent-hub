import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Theme } from '@astryxdesign/core/theme'
import { ToastViewport } from '@astryxdesign/core/Toast'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useMemo, useRef, useState } from 'react'
import { colorOf, back, clearError, displayName, identityKey, init, openLocation, openFolder, replaceRoute, routeProject, showActivity, useApp, type Route } from './state/store'
import { allProjects } from './domain/sessions'
import { projectTheme } from './theme'
import { findItem, findProject } from './domain/location'
import { AppearanceDialog, SettingsDialog } from './components/Dialogs'
import { Inspector } from './components/Inspector'
import { Sidebar } from './components/Sidebar'
import { ProjectCode } from './components/Primitives'
import { TopBar, type SearchScope } from './components/TopBar'
import { ActivityView } from './views/ActivityView'
import { ConversationsView } from './views/ConversationsView'
import { FolderView } from './views/FolderView'
import { LibraryView } from './views/LibraryView'
import { ProjectView } from './views/ProjectView'
import { ReaderView } from './views/ReaderView'
import { SearchView } from './views/SearchView'
import { WelcomeView } from './views/WelcomeView'
import type { SearchResult } from './domain/search'
import type { SessionHit } from '@shared/workspace'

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
  // The open project's identity: a hub project's name, or a folder's (its hub project's when linked).
  const folder = route.name === 'folder' ? allProjects(workspace).find((p) => p.path === route.path) : undefined
  const identity = folder ? identityKey(folder) : projectName
  const identityName = useApp((s) => (identity ? displayName(s, identity) : null))
  const colorOverride = useApp((s) => (identity ? colorOf(s, identity) : undefined))
  const theme = useMemo(() => projectTheme(searching ? null : identity, searching ? undefined : colorOverride), [identity, colorOverride, searching])

  const folderPath = route.name === 'folder' ? route.path : null
  const linkedProject = folder?.hubProject ?? projectName
  const linkedPath = folderPath ?? (projectName ? allProjects(workspace).find(p => p.hubProject === projectName)?.path : null)
  const results = useMemo(
    () => (searching && (scope === 'all' || linkedProject) ? searchIndex.search(query, scope === 'project' ? linkedProject : null) : []),
    [searching, searchIndex, query, scope, linkedProject],
  )
  const [sessionHits, setSessionHits] = useState<SessionHit[]>([])
  useEffect(() => {
    if (!searching || !query.trim() || (scope === 'project' && !linkedPath)) return setSessionHits([])
    setSessionHits([])
    let live = true
    const timer = setTimeout(() => void window.hub.searchSessions(query, scope === 'project' ? linkedPath ?? null : null).then((hits) => live && setSessionHits(hits)), 120)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [searching, query, scope, linkedPath])
  const total = results.length + sessionHits.length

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
  // Opening a result keeps the words: ⌘K brings the same search back.
  const leaveSearch = () => {
    setSearching(false)
    inputRef.current?.blur()
  }
  const openResult = (result: SearchResult) => {
    leaveSearch()
    openLocation(result.location)
  }
  const openHit = (hit: SessionHit) => {
    leaveSearch()
    if (hit.field === 'report') openFolder(hit.project)
    else openFolder(hit.project, hit.file, hit.turn)
  }
  // Session hits come first on screen, then hub records; the keyboard walks them in that order.
  const openAt = (index: number) => {
    if (index < sessionHits.length) openHit(sessionHits[index]!)
    else if (results[index - sessionHits.length]) openResult(results[index - sessionHits.length]!)
  }

  useEffect(() => window.hub.onCommand((command) => {
    if (command === 'search') beginSearch()
    else if (command === 'activity') (closeSearch(), showActivity())
    else setSettingsOpen(true)
  }), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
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
          sessionHits={sessionHits}
          query={query}
          selected={selected}
          onOpen={openResult}
          onOpenHit={openHit}
        />
      )
    }
    // Folders and sessions need no hub: they work before the hub CLI is installed.
    if (route.name === 'activity') return <ActivityView day={route.day} />
    if (route.name === 'folder') {
      const folder = allProjects(workspace).find((p) => p.path === route.path)
      return folder ? <FolderView key={JSON.stringify([folder.path, route.session, route.turn])} match={query} project={folder} session={route.session} turn={route.turn} onAppearance={setAppearanceFor} /> : <ActivityView />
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
            {identityName && !searching && (
              <span className="ah-titlebar-project">
                <ProjectCode project={identity!} />
                {identityName}
              </span>
            )}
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
                canScopeProject={projectName !== null || folderPath !== null}
                backLabel={backTitle}
                onKeyDown={(event) => {
                  if (!searching) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setSelected((i) => Math.min(Math.max(i + (event.key === 'ArrowDown' ? 1 : -1), 0), Math.max(total - 1, 0)))
                  } else if (event.key === 'Enter') {
                    openAt(selected < total ? selected : 0)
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

