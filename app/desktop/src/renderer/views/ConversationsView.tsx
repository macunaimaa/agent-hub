import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useState } from 'react'
import { authorLabel, relative } from '../domain/format'
import { allThreads, COMMENT_LABEL, THREAD_STATE_LABEL, isUnread } from '../domain/threads'
import { back, nameIn, openLocation, useApp } from '../state/store'
import * as I from '../components/icons'
import { EmptyHint, ProjectCode } from '../components/Primitives'
import { Inline } from '../components/Inline'

type Filter = 'all' | 'unread' | 'queued'

/** Every comment thread across projects: what you wrote, what the agent answered. */
export function ConversationsView() {
  const snapshot = useApp((s) => s.snapshot)!
  const readMarks = useApp((s) => s.readMarks)
  const appearances = useApp((s) => s.appearances)
  const [filter, setFilter] = useState<Filter>('all')
  const all = allThreads(snapshot).filter(({ thread }) => thread.state !== 'archived')
  const shown = all.filter(({ thread }) => (filter === 'unread' ? isUnread(thread, readMarks) : filter === 'queued' ? thread.state === 'queued' : true))
  return (
    <div className="ah-scroll">
      <VStack gap={4} className="ah-column ah-pb-10">
        <HStack gap={3} align="center" className="ah-pt-7">
          <Text as="h1" size="3xl" weight="bold" className="ah-grow">
            Conversations
          </Text>
          <Button variant="ghost" label="Back" icon={<Icon icon={I.ArrowLeft} size="sm" />} onClick={back} />
        </HStack>
        <SegmentedControl label="Filter" value={filter} onChange={(v) => setFilter(v as Filter)} size="sm">
          <SegmentedControlItem value="all" label={`All ${all.length}`} />
          <SegmentedControlItem value="unread" label={`Unread ${all.filter(({ thread }) => isUnread(thread, readMarks)).length}`} />
          <SegmentedControlItem value="queued" label={`In the agent queue ${all.filter(({ thread }) => thread.state === 'queued').length}`} />
        </SegmentedControl>
        {shown.length === 0 && <EmptyHint glyph={I.MessagesSquare} title="No conversations" message="Comment on any record, session or page. The agent answers in the next conversation of the project." />}
        <VStack gap={2}>
          {shown.map(({ project, thread }) => {
            const item = project.items.find((i) =>
              thread.target.type === 'item' ? i.id === thread.target.id : (thread.target.type === 'viz' || thread.target.type === 'session') && i.file === thread.target.file,
            )
            const last = thread.replies[thread.replies.length - 1]
            return (
              <button
                key={thread.id}
                type="button"
                className="ah-need-row"
                onClick={() => openLocation({ project: project.name, ...(item ? { itemId: item.id } : {}) })}
              >
                <ProjectCode project={project.name} />
                <VStack gap={0.5} className="ah-grow ah-min0 ah-start">
                  <HStack gap={2} align="center" wrap="wrap">
                    <Text size="sm" weight="semibold">
                      {nameIn(appearances, project.name)}
                    </Text>
                    <Text size="xsm" color="secondary" className="ah-mono">
                      {thread.target.type === 'item' ? thread.target.id : thread.target.type === 'project' ? 'Project' : thread.target.file}
                    </Text>
                    {thread.type !== 'comment' && thread.type in COMMENT_LABEL && <Badge variant="neutral" label={COMMENT_LABEL[thread.type as keyof typeof COMMENT_LABEL]} />}
                    {thread.state !== 'note' && <Badge variant={thread.state === 'queued' ? 'orange' : thread.state === 'answered' ? 'green' : 'neutral'} label={THREAD_STATE_LABEL[thread.state]} />}
                    {isUnread(thread, readMarks) && <Badge variant="red" label="New reply" />}
                    <span className="ah-grow" />
                    <Text size="xsm" color="secondary">
                      {relative(thread.lastT || thread.t)}
                    </Text>
                  </HStack>
                  <Text size="base" className="ah-clamp-2">
                    <Inline>{thread.text}</Inline>
                  </Text>
                  {last && (
                    <Text size="sm" className="ah-soft ah-clamp-2">
                      {authorLabel(last.author)}: <Inline>{last.text}</Inline>
                    </Text>
                  )}
                </VStack>
                <I.ChevronRight size={14} className="ah-chevron" />
              </button>
            )
          })}
        </VStack>
      </VStack>
    </div>
  )
}
