import { Badge } from '@astryxdesign/core/Badge'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { Fragment } from 'react'
import type { SearchResult } from '../domain/search'
import { fold, formatDay } from '../domain/format'
import { nameIn, useApp } from '../state/store'
import * as I from '../components/icons'
import { EmptyHint, ProjectCode } from '../components/Primitives'

function highlight(text: string, query: string) {
  const tokens = fold(query).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return text
  const folded = fold(text)
  const marks: Array<[number, number]> = []
  for (const token of tokens) {
    let at = folded.indexOf(token)
    while (at >= 0) {
      marks.push([at, at + token.length])
      at = folded.indexOf(token, at + token.length)
    }
  }
  marks.sort((a, b) => a[0] - b[0])
  const out: React.ReactNode[] = []
  let cursor = 0
  for (const [start, end] of marks) {
    if (start < cursor) continue
    out.push(<Fragment key={start}>{text.slice(cursor, start)}</Fragment>, <mark key={'m' + start} className="ah-mark">{text.slice(start, end)}</mark>)
    cursor = end
  }
  out.push(<Fragment key="end">{text.slice(cursor)}</Fragment>)
  return out
}

export function SearchView({ results, query, selected, onOpen }: { results: SearchResult[]; query: string; selected: number; onOpen: (result: SearchResult) => void }) {
  const appearances = useApp((s) => s.appearances)
  const name = (project: string) => nameIn(appearances, project)
  if (query.trim() === '') {
    return <EmptyHint glyph={I.Search} title="Search the hub" message="Records, sessions, steps, fields and answers, across every project." />
  }
  if (results.length === 0) {
    return <EmptyHint glyph={I.Search} title="No results" message="Try fewer words, or search all projects." />
  }
  return (
    <div className="ah-scroll">
      <VStack gap={1.5} className="ah-column ah-pt-4 ah-pb-10">
        <Text size="sm" color="secondary">
          {results.length} {results.length === 1 ? 'result' : 'results'}
        </Text>
        {results.map((result, index) => (
          <button
            key={`${result.location.project}/${result.location.itemId}/${result.location.turn ?? ''}`}
            type="button"
            className="ah-need-row"
            data-focused={index === selected || undefined}
            data-search-row={index}
            onClick={() => onOpen(result)}
          >
            <ProjectCode project={result.location.project} />
            <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
              <HStack gap={2} align="center" wrap="wrap">
                <Text size="base" weight="semibold" className="ah-clamp-1">
                  {highlight(result.title, query)}
                </Text>
                <Badge variant="neutral" label={result.kind} />
                {result.status && <Badge variant="neutral" label={result.status} />}
                <span className="ah-grow" />
                <Text size="xsm" color="secondary">
                  {name(result.location.project)} · {formatDay(result.date.slice(0, 10))}
                </Text>
              </HStack>
              {result.snippet && (
                <Text size="sm" className="ah-soft ah-clamp-2">
                  {highlight(result.snippet, query)}
                </Text>
              )}
            </VStack>
          </button>
        ))}
      </VStack>
    </div>
  )
}

