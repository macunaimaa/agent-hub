import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useRef, useState } from 'react'
import type { Item, Project } from '@shared/model'
import { daysBetween, fold, formatDay, parseIso, plural } from '../domain/format'
import { decisionExplainedBy, effectiveState, summaryOf } from '../domain/records'
import { colorOf, navigate, openLocation, reportError, setLayout, useApp } from '../state/store'
import * as I from '../components/icons'
import { EmptyHint, RecordChip, StateBadge } from '../components/Primitives'

interface Entry {
  page: Item
  date: Date | null
  link: { decision: Item; isExplanation: boolean } | undefined
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function groupTitle(date: Date | null, now: Date): string {
  if (!date) return 'No date'
  const ago = daysBetween(date, now)
  if (ago === 0) return 'Today'
  if (ago > 0 && ago < 7) return 'This week'
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) return 'This month'
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

/** The project's HTML pages as a gallery, grouped by period, each with a snapshot of the page. */
export function LibraryView({ project }: { project: Project }) {
  const layout = useApp((s) => s.layout)
  const [filter, setFilter] = useState('')
  const [importing, setImporting] = useState(false)
  const label = useApp((s) => s.appearances[project.name]?.name ?? project.name)
  const all: Entry[] = project.items
    .filter((i) => i.kind === 'viz')
    .map((page) => ({ page, date: parseIso(page.mtime) ?? parseIso(page.date), link: decisionExplainedBy(project, page) }))
    .sort((a, b) => (b.page.mtime || b.page.date).localeCompare(a.page.mtime || a.page.date) || b.page.file.localeCompare(a.page.file))
  const query = fold(filter.trim())
  const shown = query
    ? all.filter((e) => fold([e.page.title, e.page.file, e.link?.decision.id, e.link?.decision.title, e.link && summaryOf(e.link.decision)].filter(Boolean).join(' ')).includes(query))
    : all
  const now = new Date()
  const groups: Array<{ title: string; entries: Entry[] }> = []
  for (const entry of shown) {
    const title = groupTitle(entry.date, now)
    const last = groups[groups.length - 1]
    if (last?.title === title) last.entries.push(entry)
    else groups.push({ title, entries: [entry] })
  }

  const importHtml = async () => {
    setImporting(true)
    const result = await window.hub.importHtml(project.name)
    setImporting(false)
    if (!result.ok) reportError(result.error)
    else setFilter('')
  }

  return (
    <VStack gap={0} className="ah-fill">
      <div className="ah-gallery-column ah-gallery-head">
        <HStack gap={3} align="center">
          <VStack gap={0.5} className="ah-grow">
            <Text as="h1" size="3xl" weight="bold">
              HTML files
            </Text>
            <Text size="base" color="secondary">
              {project.name === label ? project.name : `${project.name} · ${label}`}
            </Text>
          </VStack>
          {all.length > 0 && (
            <SegmentedControl label="Layout" value={layout} onChange={(v) => setLayout(v === 'list' ? 'list' : 'grid')} size="sm">
              <SegmentedControlItem value="grid" label="Gallery" icon={<Icon icon={I.LayoutGrid} size="sm" />} isLabelHidden />
              <SegmentedControlItem value="list" label="List" icon={<Icon icon={I.List} size="sm" />} isLabelHidden />
            </SegmentedControl>
          )}
          <Button label={importing ? 'Importing…' : 'Import…'} icon={<Icon icon={I.Download} size="sm" />} isDisabled={importing} onClick={() => void importHtml()} />
        </HStack>
        {all.length > 0 && (
          <HStack gap={3} align="center" className="ah-pt-3">
            <div className="ah-grow">
              <TextInput label="Filter by title, file or decision" isLabelHidden placeholder="Filter by title, file or decision" startIcon="search" value={filter} onChange={setFilter} hasClear />
            </div>
            <Text size="sm" color="secondary" hasTabularNumbers>
              {plural(shown.length, 'page', 'pages')}
            </Text>
          </HStack>
        )}
      </div>
      <div className="ah-scroll ah-grow">
        <div className="ah-gallery-column ah-pb-10">
          {shown.length === 0 && (
            <EmptyHint
              glyph={I.Presentation}
              title={all.length === 0 ? 'No HTML in this project' : 'No page found'}
              message={all.length === 0 ? 'Import a page or ask the agent to save the HTML in viz/ for this project.' : 'Try another part of the title, the file or the decision ID.'}
            />
          )}
          <VStack gap={6} className="ah-pt-5">
            {groups.map((group) => (
              <VStack gap={3} key={group.title}>
                <HStack gap={2} className="ah-baseline">
                  <Text as="h2" size="xl" weight="bold" className="ah-serif">
                    {group.title}
                  </Text>
                  <Text size="sm" color="secondary">
                    {group.entries.length}
                  </Text>
                </HStack>
                <div className={layout === 'grid' ? 'ah-gallery-grid' : 'ah-gallery-list'}>
                  {group.entries.map((entry) => (
                    <PageCard key={entry.page.id} project={project} entry={entry} grid={layout === 'grid'} />
                  ))}
                </div>
              </VStack>
            ))}
          </VStack>
        </div>
      </div>
    </VStack>
  )
}

function Thumbnail({ page }: { page: Item }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!page.path) return
    let cancelled = false
    const node = ref.current
    const load = () =>
      void window.hub.thumbnail({ path: page.path, mtime: page.mtime }).then((url) => {
        if (cancelled) return
        if (url) setSrc(url)
        else setFailed(true)
      })
    // Capture only what scrolls into view; the main process queues the rest.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect()
        load()
      }
    })
    if (node) observer.observe(node)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [page.path, page.mtime])
  return (
    <div className="ah-thumb" ref={ref}>
      {src ? <img src={src} alt="" draggable={false} /> : <I.Presentation size={28} strokeWidth={1.2} className="ah-thumb-placeholder" data-failed={failed || undefined} />}
    </div>
  )
}

function PageCard({ project, entry, grid }: { project: Project; entry: Entry; grid: boolean }) {
  const { page, link } = entry
  const optimistic = useApp((s) => s.optimistic)
  const color = useApp((s) => colorOf(s, project.name))
  const isExplanation = link?.isExplanation === true
  const decision = link?.decision
  const title = isExplanation && decision?.title ? decision.title : page.title || page.file
  const summary = isExplanation && decision ? summaryOf(decision) : ''
  const date = formatDay((page.mtime || page.date).slice(0, 10))
  const state = decision ? effectiveState(decision, optimistic) : ''
  const open = () => openLocation({ project: project.name, itemId: page.id })
  const filePath = page.path || `${project.path}/${page.file}`
  const explanationTag = isExplanation && decision && (
    <span className="ah-explain-tag">
      <I.Presentation size={12} strokeWidth={2.4} />
      Explanation of {decision.id}
    </span>
  )
  const chips = decision && (
    <HStack gap={1.5} wrap="wrap" align="center">
      <RecordChip kind="decision" label={decision.id} onClick={() => navigate({ name: 'project', project: project.name, itemId: decision.id })} />
      {state && <StateBadge state={state} />}
    </HStack>
  )
  const menu = (
    <DropdownMenu
      renderTrigger={(props) => (
        <IconButton {...props} variant="ghost" size="sm" label="Open with" tooltip="Open with" icon={<Icon icon={I.ArrowUpRight} size="sm" />} />
      )}
      items={[
        { label: 'Open with the system app', onClick: () => void window.hub.openPath(filePath) },
        { label: 'Show in folder', onClick: () => void window.hub.showInFolder(filePath) },
      ]}
      placement="below"
      alignment="end"
    />
  )
  return (
    <div className="ah-page-card" data-grid={grid || undefined} data-explanation={isExplanation || undefined} style={{ ['--ah-project' as string]: color }}>
      <button type="button" className="ah-page-open" onClick={open} aria-label={title}>
        <div className="ah-thumb-wrap">
          <Thumbnail page={page} />
          <span className="ah-thumb-bar" />
          {grid && explanationTag}
        </div>
        <VStack gap={1} className="ah-page-text ah-start">
          {!grid && explanationTag}
          <Text size="base" weight="semibold" className="ah-clamp-2">
            {title}
          </Text>
          {summary ? (
            <Text size="sm" className="ah-soft ah-clamp-2">
              {summary}
            </Text>
          ) : (
            <Text size="xsm" color="secondary" className="ah-mono ah-clamp-2">
              {page.file}
            </Text>
          )}
          {!grid && chips}
        </VStack>
      </button>
      <HStack gap={1.5} align="center" className="ah-page-foot">
        {grid && chips}
        <span className="ah-grow" />
        <HStack gap={1} align="center">
          <span className="ah-dot" style={{ background: color }} />
          <Text size="xsm" color="secondary" hasTabularNumbers>
            {date}
          </Text>
        </HStack>
        {menu}
      </HStack>
    </div>
  )
}
